/**
 * Google Drive backup (appDataFolder, Tampermonkey-style). Loaded via importScripts in background.js.
 */
'use strict';

const DRIVE_APPDATA_PARENT = 'appDataFolder';
const BACKUP_NAME_PREFIX = 'twitch-live-notifier-backup';
const MAX_DRIVE_BACKUPS = 30;
const OAUTH_PLACEHOLDER = 'YOUR_CLIENT_ID';

let tsnLocaleOverride = null;
function tsnFormatLocaleMessage(entry, subs) {
  let msg = entry?.message || '';
  const list = subs == null ? [] : (Array.isArray(subs) ? subs : [subs]);
  if (entry?.placeholders) {
    for (const [name, ph] of Object.entries(entry.placeholders)) {
      const m = /^\$(\d+)$/.exec(ph?.content || '');
      const val = m ? (list[Number(m[1]) - 1] ?? '') : '';
      msg = msg.split('$' + name + '$').join(String(val));
    }
  }
  list.forEach((s, i) => { msg = msg.split('$' + (i + 1)).join(String(s)); });
  return msg.split('$$').join('$');
}
function tsnDetectBrowserLocale() {
  const ui = String(chrome.i18n.getUILanguage?.() || '').toLowerCase();
  if (ui.startsWith('zh-tw') || ui.startsWith('zh-hk') || ui.startsWith('zh-hant') || ui.startsWith('zh-mo')) return 'zh_TW';
  if (ui.startsWith('zh')) return 'zh_CN';
  if (ui.startsWith('ja')) return 'ja';
  if (ui.startsWith('ko')) return 'ko';
  if (ui.startsWith('en')) return 'en';
  return null;
}
async function tsnLoadLocaleOverride(lang) {
  const valid = ['zh_TW', 'zh_CN', 'en', 'ja', 'ko'].includes(lang) ? lang : 'auto';
  const target = valid === 'auto' ? tsnDetectBrowserLocale() : valid;
  if (!target) { tsnLocaleOverride = null; return; }
  try {
    const res = await fetch(chrome.runtime.getURL(`_locales/${target}/messages.json`));
    tsnLocaleOverride = await res.json();
  } catch (_) {
    tsnLocaleOverride = null;
  }
}
function tsnI18n(key, substitutions) {
  try {
    const entry = tsnLocaleOverride?.[key];
    if (entry?.message) return tsnFormatLocaleMessage(entry, substitutions);
    const msg = chrome.i18n.getMessage(key, substitutions);
    return msg || key;
  } catch (_) {
    return key;
  }
}

function isOAuthConfigured() {
  try {
    const oauth2 = chrome.runtime.getManifest()?.oauth2;
    const id = String(oauth2?.client_id || '').trim();
    if (!id || id.includes(OAUTH_PLACEHOLDER)) return false;
    return id.endsWith('.apps.googleusercontent.com');
  } catch (_) {
    return false;
  }
}

function oauthNotConfiguredError() {
  return new Error(tsnI18n('driveNotConfigured'));
}

const DRIVE_TOKEN_KEY = 'tsn_drive_token';
const GOOGLE_HL = { zh_TW: 'zh-TW', zh_CN: 'zh-CN', en: 'en', ja: 'ja', ko: 'ko' };

async function getGoogleHl() {
  try {
    const data = await new Promise((resolve) => chrome.storage.local.get(['tsn_settings'], resolve));
    const lang = data?.tsn_settings?.language;
    const valid = ['zh_TW', 'zh_CN', 'en', 'ja', 'ko'].includes(lang) ? lang : tsnDetectBrowserLocale();
    return GOOGLE_HL[valid] || 'en';
  } catch (_) {
    return 'en';
  }
}

async function getCachedDriveToken() {
  try {
    const data = await new Promise((resolve) => chrome.storage.local.get([DRIVE_TOKEN_KEY], resolve));
    const rec = data?.[DRIVE_TOKEN_KEY];
    if (rec?.token && rec.expiresAt > Date.now() + 60000) return rec.token;
  } catch (_) {}
  return null;
}

async function cacheDriveToken(token, expiresInSec) {
  try {
    const expiresAt = Date.now() + Math.max(60, Number(expiresInSec) || 3600) * 1000;
    await new Promise((resolve) => chrome.storage.local.set({ [DRIVE_TOKEN_KEY]: { token, expiresAt } }, resolve));
  } catch (_) {}
}

async function clearDriveToken() {
  try {
    await new Promise((resolve) => chrome.storage.local.remove([DRIVE_TOKEN_KEY], resolve));
  } catch (_) {}
}

// Chrome 同一時間只允許一個 web auth flow；所有授權流程排隊執行，
// 排隊期間前一個流程若已取得 token，後面的直接用快取，不再開新流程。
let authFlowQueue = Promise.resolve();
function launchAuthFlow(interactive, force = false) {
  const run = authFlowQueue.catch(() => {}).then(async () => {
    const cached = await getCachedDriveToken();
    if (cached && !force) return cached;
    return launchAuthFlowRaw(interactive);
  });
  authFlowQueue = run.catch(() => {});
  return run;
}

const DRIVE_LOGIN_HINT_KEY = 'tsn_drive_login_hint';

async function getDriveLoginHint() {
  try {
    const data = await new Promise((resolve) => chrome.storage.local.get([DRIVE_LOGIN_HINT_KEY], resolve));
    const hint = String(data?.[DRIVE_LOGIN_HINT_KEY] || '').trim();
    return hint || null;
  } catch (_) {
    return null;
  }
}

async function setDriveLoginHint(email) {
  const value = String(email || '').trim();
  if (!value) return;
  try {
    await new Promise((resolve) => chrome.storage.local.set({ [DRIVE_LOGIN_HINT_KEY]: value }, resolve));
  } catch (_) {}
}

async function clearDriveLoginHint() {
  try {
    await new Promise((resolve) => chrome.storage.local.remove([DRIVE_LOGIN_HINT_KEY], resolve));
  } catch (_) {}
}

async function launchAuthFlowRaw(interactive) {
  const oauth2 = chrome.runtime.getManifest()?.oauth2 || {};
  const hl = await getGoogleHl();
  const loginHint = await getDriveLoginHint();
  const params = new URLSearchParams({
    client_id: String(oauth2.client_id || '').trim(),
    response_type: 'token',
    redirect_uri: chrome.identity.getRedirectURL(),
    scope: (oauth2.scopes || []).join(' '),
    hl,
    include_granted_scopes: 'true'
  });
  // 帶上次登入帳號：靜默續期直接對該帳號發 token，多帳號不再卡選帳號；
  // 互動登入有 hint 時不強制選帳號，瀏覽器已登入該帳號就直接進同意畫面。
  if (loginHint) params.set('login_hint', loginHint);
  if (!interactive) params.set('prompt', 'none');
  else if (!loginHint) params.set('prompt', 'select_account');
  const url = `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  const redirect = await new Promise((resolve, reject) => {
    chrome.identity.launchWebAuthFlow({ url, interactive: !!interactive }, (r) => {
      const err = chrome.runtime.lastError;
      if (err) {
        const msg = String(err.message || err);
        if (/did not approve|user cancelled|canceled|closed/i.test(msg)) reject(new Error(tsnI18n('driveAuthCancelled')));
        else reject(new Error(msg));
        return;
      }
      resolve(r || '');
    });
  });
  const hash = redirect.split('#')[1] || '';
  const frag = new URLSearchParams(hash);
  const token = frag.get('access_token');
  if (!token) {
    const desc = frag.get('error_description') || frag.get('error') || '';
    throw new Error(desc || tsnI18n('driveAuthTokenFailed'));
  }
  await cacheDriveToken(token, frag.get('expires_in'));
  return token;
}

async function getAuthToken(interactive) {
  if (!isOAuthConfigured()) throw oauthNotConfiguredError();
  const cached = await getCachedDriveToken();
  if (cached) return cached;
  try {
    return await launchAuthFlow(false);
  } catch (e) {
    if (!interactive) throw e;
  }
  return launchAuthFlow(true);
}

async function driveFetchWithTimeout(url, init = {}, timeoutMs = 20000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try { return await fetch(url, { ...init, signal: controller.signal }); }
  finally { clearTimeout(timer); }
}
async function driveApiFetch(path, options = {}, retryState = {}) {
  const state = {
    unauthorized: retryState.unauthorized === true,
    forbidden: retryState.forbidden === true
  };
  const token = options._forceInteractiveAuth === true
    ? await launchAuthFlow(true)
    : await getAuthToken(options.interactive !== false);
  const url = path.startsWith('http') ? path : `https://www.googleapis.com/drive/v3${path}`;
  const headers = { ...(options.headers || {}), Authorization: `Bearer ${token}` };
  const { interactive, retryForbidden, _forceInteractiveAuth, ...fetchOptions } = options;
  const res = await driveFetchWithTimeout(url, { ...fetchOptions, headers });
  if (res.status === 401 && !state.unauthorized) {
    await clearDriveToken();
    return driveApiFetch(path, options, { ...state, unauthorized: true });
  }
  if (res.status === 403 && options.retryForbidden === true && !state.forbidden) {
    await clearDriveToken();
    return driveApiFetch(
      path,
      { ...options, interactive: true, _forceInteractiveAuth: true },
      { ...state, forbidden: true }
    );
  }
  if (!res.ok) {
    let detail = res.statusText || `HTTP ${res.status}`;
    let reason = '';
    try {
      const body = await res.json();
      detail = body?.error?.message || detail;
      reason = body?.error?.errors?.[0]?.reason || body?.error?.status || '';
    } catch (_) {}
    const err = new Error(detail);
    err.status = res.status;
    if (reason) err.driveReason = reason;
    throw err;
  }
  return res;
}

function defaultBackupFileName() {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  return `${BACKUP_NAME_PREFIX}-${stamp}.json`;
}

async function fetchGoogleUserInfo(token) {
  const res = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
    headers: { Authorization: `Bearer ${token}` }
  });
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  const data = await res.json();
  if (data?.email) await setDriveLoginHint(data.email);
  return data;
}

async function getGoogleUserEmail() {
  try {
    const token = await getAuthToken(false);
    const data = await fetchGoogleUserInfo(token);
    return data?.email || null;
  } catch (_) {
    return null;
  }
}

async function getCloudDriveAuthStatus() {
  if (!isOAuthConfigured()) {
    return { configured: false, signedIn: false, email: null };
  }
  try {
    const token = await getAuthToken(false);
    let data;
    try {
      data = await fetchGoogleUserInfo(token);
    } catch (e) {
      if (e?.status !== 401) throw e;
      // 快取 token 已失效：清掉後靜默重取一次，避免假登入狀態。
      await clearDriveToken();
      const fresh = await getAuthToken(false);
      data = await fetchGoogleUserInfo(fresh);
    }
    return { configured: true, signedIn: true, email: data?.email || null };
  } catch (_) {
    return { configured: true, signedIn: false, email: null };
  }
}

async function uploadTsnDriveBackup(json, fileName) {
  const name = String(fileName || '').trim() || defaultBackupFileName();
  const bodyText = String(json || '');
  if (!bodyText) throw new Error(tsnI18n('driveBackupEmpty'));

  const token = await getAuthToken(true);
  const boundary = `tsnbackup${crypto.randomUUID().replace(/-/g, '')}`;
  const meta = JSON.stringify({
    name,
    mimeType: 'application/json',
    parents: [DRIVE_APPDATA_PARENT]
  });
  const multipart =
    `--${boundary}\r\n` +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    meta +
    '\r\n' +
    `--${boundary}\r\n` +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    bodyText +
    `\r\n--${boundary}--`;

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,modifiedTime,size',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': `multipart/related; boundary=${boundary}`
      },
      body: multipart
    }
  );

  if (!res.ok) {
    let detail = res.statusText || `HTTP ${res.status}`;
    try {
      const body = await res.json();
      detail = body?.error?.message || detail;
    } catch (_) {}
    throw new Error(detail);
  }

  const file = await res.json();
  try { await pruneTsnDriveBackups(MAX_DRIVE_BACKUPS); } catch (_) {}
  return file;
}

async function listTsnDriveBackupsInSpace(space, extraQuery = '') {
  const q = [
    `name contains '${BACKUP_NAME_PREFIX}'`,
    "mimeType='application/json'",
    'trashed=false',
    extraQuery
  ]
    .filter(Boolean)
    .join(' and ');
  const params = new URLSearchParams({
    q,
    fields: 'files(id,name,modifiedTime,size)',
    orderBy: 'modifiedTime desc',
    pageSize: '50',
    spaces: space
  });
  const res = await driveApiFetch(`/files?${params}`, { interactive: false });
  const data = await res.json();
  return Array.isArray(data?.files) ? data.files : [];
}

async function listTsnDriveBackups() {
  const appdata = await listTsnDriveBackupsInSpace('appDataFolder');

  let legacyRoot = [];
  try {
    legacyRoot = await listTsnDriveBackupsInSpace('drive', "'root' in parents");
  } catch (_) {
    // drive.appdata 無法存取 spaces=drive；略過舊版根目錄備份即可
  }

  const byId = new Map();
  for (const f of [...appdata, ...legacyRoot]) {
    if (f?.id) byId.set(f.id, f);
  }
  return [...byId.values()].sort(
    (a, b) => new Date(b.modifiedTime || 0) - new Date(a.modifiedTime || 0)
  );
}

async function pruneTsnDriveBackups(maxCount = MAX_DRIVE_BACKUPS) {
  const files = await listTsnDriveBackups();
  if (files.length <= maxCount) return;
  const toRemove = files.slice(maxCount);
  for (const f of toRemove) {
    if (f?.id) {
      await deleteTsnDriveBackup(f.id);
    }
  }
}

async function downloadTsnDriveBackup(fileId, fetchOptions = {}) {
  const id = String(fileId || '').trim();
  if (!id) throw new Error(tsnI18n('driveMissingFileId'));
  const res = await driveApiFetch(`/files/${encodeURIComponent(id)}?alt=media`, {
    interactive: false,
    ...fetchOptions
  });
  const text = await res.text();
  if (text.length > 5 * 1024 * 1024) throw new Error(tsnI18n('driveImportInvalidFormat'));
  return text;
}

async function deleteTsnDriveBackup(fileId, fetchOptions = {}) {
  const id = String(fileId || '').trim();
  if (!id) throw new Error(tsnI18n('driveMissingFileId'));
  await driveApiFetch(`/files/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    interactive: false,
    ...fetchOptions
  });
}

const PRO_BINDING_FILE_NAME = 'twitch-live-pro-binding.json';
let proBindingCache = { at: 0, value: null };
let lastProBindingError = null;

function formatDriveErrorDetail(error) {
  if (!error) return 'unknown_error';
  const message = String(error.message || error).trim() || 'unknown_error';
  const status = Number(error.status || 0);
  const reason = String(error.driveReason || '').trim();
  let detail = status ? `HTTP ${status}: ${message}` : message;
  if (reason && !detail.includes(reason)) detail += ` (${reason})`;
  return detail;
}

function getLastProBindingError() {
  return lastProBindingError;
}

function noteProBindingError(error) {
  lastProBindingError = formatDriveErrorDetail(error);
  console.warn('Pro Drive binding failed:', lastProBindingError);
  return lastProBindingError;
}

function clearProBindingError() {
  lastProBindingError = null;
}

function proBindingFetchOptions(options = {}) {
  return {
    interactive: options.interactiveRetry === true,
    retryForbidden: options.interactiveRetry === true
  };
}

async function proKeyHash(key) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(key || '')));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function findProBindingFileId(options = {}) {
  const q = `name='${PRO_BINDING_FILE_NAME}' and trashed=false`;
  const params = new URLSearchParams({
    q,
    fields: 'files(id,name,modifiedTime)',
    orderBy: 'modifiedTime desc',
    pageSize: '5',
    spaces: DRIVE_APPDATA_PARENT
  });
  const res = await driveApiFetch(`/files?${params}`, proBindingFetchOptions(options));
  const data = await res.json();
  return data?.files?.[0]?.id || '';
}

async function readProBindingDetailed(force = false, options = {}) {
  if (!force && Date.now() - proBindingCache.at < 60000) {
    return { value: proBindingCache.value, error: null };
  }
  try {
    let value = null;
    const id = await findProBindingFileId(options);
    if (id) {
      const text = await downloadTsnDriveBackup(id, proBindingFetchOptions(options));
      const obj = JSON.parse(text);
      if (obj && typeof obj === 'object' && obj.keyHash) value = obj;
    }
    proBindingCache = { at: Date.now(), value };
    return { value, error: null };
  } catch (e) {
    const error = noteProBindingError(e);
    proBindingCache = { at: 0, value: null };
    return { value: null, error };
  }
}

async function readProBinding(force = false, options = {}) {
  return (await readProBindingDetailed(force, options)).value;
}

async function writeProBinding(binding, options = {}) {
  try {
    const fetchOptions = proBindingFetchOptions(options);
    const bodyText = JSON.stringify(binding);
    const id = await findProBindingFileId(options);
    if (id) {
      await driveApiFetch(`https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(id)}?uploadType=media`, {
        ...fetchOptions,
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: bodyText
      });
    } else {
      const boundary = `tsnbinding${crypto.randomUUID().replace(/-/g, '')}`;
      const meta = JSON.stringify({
        name: PRO_BINDING_FILE_NAME,
        mimeType: 'application/json',
        parents: [DRIVE_APPDATA_PARENT]
      });
      const multipart =
        `--${boundary}\r\n` +
        'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
        meta +
        '\r\n' +
        `--${boundary}\r\n` +
        'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
        bodyText +
        `\r\n--${boundary}--`;
      await driveApiFetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', {
        ...fetchOptions,
        method: 'POST',
        headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
        body: multipart
      });
    }

    const verified = await readProBindingDetailed(true, options);
    if (verified.error) {
      proBindingCache = { at: 0, value: null };
      return { ok: false, error: verified.error };
    }
    if (!verified.value
      || verified.value.keyHash !== binding.keyHash
      || verified.value.deviceId !== binding.deviceId
      || (binding.key && verified.value.key !== binding.key)) {
      proBindingCache = { at: Date.now(), value: verified.value || null };
      noteProBindingError(new Error('verify_failed'));
      return { ok: false, error: 'verify_failed' };
    }

    proBindingCache = { at: Date.now(), value: verified.value };
    clearProBindingError();
    return { ok: true };
  } catch (e) {
    proBindingCache = { at: 0, value: null };
    return { ok: false, error: noteProBindingError(e) };
  }
}

async function deleteProBinding(options = {}) {
  try {
    const id = await findProBindingFileId(options);
    if (id) await deleteTsnDriveBackup(id, proBindingFetchOptions(options));
    proBindingCache = { at: Date.now(), value: null };
    clearProBindingError();
    return true;
  } catch (e) {
    noteProBindingError(e);
    proBindingCache = { at: 0, value: null };
    return false;
  }
}

// 背景提前續期：token 剩不到 20 分鐘就靜默換新，避免使用中途過期掉登入。
// 只在曾經登入過（有 login hint）時運作；失敗不吵使用者，下次狀態檢查會再試。
async function renewDriveTokenIfNeeded() {
  try {
    if (!isOAuthConfigured()) return;
    const hint = await getDriveLoginHint();
    if (!hint) return;
    const data = await new Promise((resolve) => chrome.storage.local.get([DRIVE_TOKEN_KEY], resolve));
    const rec = data?.[DRIVE_TOKEN_KEY];
    if (rec?.token && rec.expiresAt > Date.now() + 20 * 60 * 1000) return;
    // 強制靜默換新 token；失敗時舊 token 仍保留，不會提早掉登入。
    await launchAuthFlow(false, true);
  } catch (_) {}
}

async function signInGoogleDrive() {
  // 使用者主動按登入時，必須真的走授權流程或確認 token 有效；
  // 快取 token 若已失效，清掉後開互動登入頁重新授權，不能無聲假裝登入。
  const token = await getAuthToken(true);
  try {
    await fetchGoogleUserInfo(token);
  } catch (e) {
    if (e?.status !== 401) throw e;
    await clearDriveToken();
    const fresh = await launchAuthFlow(true);
    await fetchGoogleUserInfo(fresh);
  }
  return getCloudDriveAuthStatus();
}

async function revokeGoogleDriveAccess() {
  if (!isOAuthConfigured()) return;

  const token = await getCachedDriveToken();

  if (token) {
    try {
      await driveFetchWithTimeout('https://oauth2.googleapis.com/revoke', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token }) });
    } catch (_) {}
    await new Promise((resolve) => {
      chrome.identity.removeCachedAuthToken({ token }, () => resolve());
    });
  }

  await clearDriveToken();
  await clearDriveLoginHint();
  await new Promise((resolve) => {
    chrome.identity.clearAllCachedAuthTokens(() => resolve());
  });
}
