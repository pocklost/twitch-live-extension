importScripts('cloud-drive.js');
const TSN_DEBUG = false;
const debugLog = (...args) => { if (TSN_DEBUG) console.log(...args); };

const TWITCH_API_BASE = 'https://api.twitch.tv/helix';
const TWITCH_OAUTH_BASE = 'https://id.twitch.tv/oauth2/authorize';
const TWITCH_TOKEN_BASE = 'https://id.twitch.tv/oauth2/token';

const TWITCH_CLIENT_ID = 'pujtelt7e3go829amtruwhoeido1rx';
const TWITCH_GQL_CLIENT_ID = 'kimne78kx3ncx6brgo4mv6wki5h1ko';
const REDIRECT_URI = chrome.identity ? chrome.identity.getRedirectURL() : 'https://www.twitch.tv';

const KICK_CLIENT_ID = '01KMMHREMH5MS721D9P2F2GP9Y';
const KICK_CLIENT_SECRET = '1264c5e1975402a40b526b7d3613118e36bf218c826ea32dab2d69c49dc30a46';
const AUTO_AUTH_BLOCK_MS = 12 * 60 * 60 * 1000;

const STORAGE = {
  channels: 'tsn_channels',
  kickChannels: 'tsn_kick_channels',
  onlineIndex: 'tsn_online_index',
  lastNotifiedAt: 'tsn_last_notified_at',
  settings: 'tsn_settings',
  accessToken: 'tsn_access_token',
  tokenExpiry: 'tsn_token_expiry',
  notificationSettings: 'tsn_notification_settings',
  followDates: 'tsn_follow_dates',
  lastStreamTimes: 'tsn_last_stream_times',
  cachedStreams: 'tsn_cached_streams',
  cachedAt: 'tsn_cached_at',
  countdownStartTime: 'tsn_countdown_start_time',
  pollInterval: 'tsn_poll_interval',
  authAutoBlockedUntil: 'tsn_auth_auto_blocked_until',
  authBlockReason: 'tsn_auth_block_reason',
  audioPlayback: 'tsn_audio_playback',
  audioVolume: 'tsn_audio_volume',
  proLicense: 'tsn_pro_license',
  proVodSeen: 'tsn_pro_vod_seen',
  proVodLastCheck: 'tsn_pro_vod_last_check',
  proVodNotifUrls: 'tsn_pro_vod_notif_urls',
  scheduleCache: 'tsn_schedule_cache',
  scheduleSegments: 'tsn_schedule_segments',
  userIdCache: 'tsn_user_id_cache',
  userInfoCache: 'tsn_user_info_cache',
  rateLimitedUntil: 'tsn_rate_limited_until',
  proDecisionLog: 'tsn_pro_decision_log',
  proDeferState: 'tsn_pro_defer_state',
  viewerHistory: 'tsn_viewer_history',
  streamSessions: 'tsn_stream_sessions',
  vodSessions: 'tsn_vod_sessions',
  watchStats: 'tsn_watch_stats',
  followerHistory: 'tsn_follower_history',
  clipsCache: 'tsn_clips_cache',
  clipsWeekCache: 'tsn_clips_week_cache',
  clipsSync: 'tsn_clips_sync',
  audioTick: 'tsn_audio_tick'
};


const DISPOSABLE_STORAGE_KEYS = [
  'googleFontsCatalogV3',
  'chatTranslationCache',
  'tsn_vod_list_cache',
  'tsn_user_desc_cache',
  STORAGE.scheduleCache,
  STORAGE.clipsCache,
  'tsn_followed_cache'
];
const STORAGE_SAFE_BYTES = 8.5 * 1024 * 1024;
function isStorageQuotaError(error) {
  return /quota/i.test(String(error?.message || error || ''));
}
async function storageBytesInUse() {
  try { return await chrome.storage.local.getBytesInUse(null); } catch (_) { return 0; }
}
async function pruneDisposableStorage(excludeKeys = new Set(), force = false) {
  for (const key of DISPOSABLE_STORAGE_KEYS) {
    if (excludeKeys.has(key)) continue;
    if (!force) {
      const bytes = await storageBytesInUse();
      if (bytes > 0 && bytes <= STORAGE_SAFE_BYTES) break;
    }
    try { await chrome.storage.local.remove([key]); } catch (_) {}
    if (force) {
      const bytes = await storageBytesInUse();
      if (bytes > 0 && bytes <= STORAGE_SAFE_BYTES) break;
    }
  }
}
async function dropOldestClipsWeeksForQuota() {
  try {
    const keys = [];
    for (let offset = 13; offset <= 20; offset++) keys.push(clipsWeekStorageKey(clipsWeekRange(offset).key));
    await chrome.storage.local.remove(keys);
  } catch (_) {}
}
async function storageLocalSet(values) {
  try {
    await chrome.storage.local.set(values);
    return;
  } catch (error) {
    if (!isStorageQuotaError(error)) throw error;
  }
  await pruneDisposableStorage(new Set(Object.keys(values || {})), true);
  try {
    await chrome.storage.local.set(values);
    return;
  } catch (error) {
    if (!isStorageQuotaError(error)) throw error;
    if (values && Object.keys(values).some((key) => key.startsWith('tsn_clips_week_'))) {
      await dropOldestClipsWeeksForQuota();
      await chrome.storage.local.set(values);
      return;
    }
    throw error;
  }
}
async function cleanupStorageIfNeeded() {
  try {
    const unlimited = await chrome.permissions?.contains?.({ permissions: ['unlimitedStorage'] }).catch(() => false);
    if (unlimited) return;
    const bytes = await storageBytesInUse();
    if (bytes > STORAGE_SAFE_BYTES) await pruneDisposableStorage();
  } catch (_) {}
}

let rateLimitedUntilCache = 0;
function rateLimitedResponse() {
  const res = new Response(null, { status: 429 });
  res.__tsnRateLimitSynthetic = true;
  return res;
}

async function noteRateLimit(response) {
  if (response?.__tsnRateLimitSynthetic) return;
  let until = Date.now() + 60000;
  const reset = Number(response?.headers?.get?.('Ratelimit-Reset'));
  if (Number.isFinite(reset) && reset > 0) {
    until = Math.min(reset * 1000, Date.now() + 120000);
  } else {
    const retryAfter = Number(response?.headers?.get?.('Retry-After'));
    if (Number.isFinite(retryAfter) && retryAfter > 0) {
      until = Date.now() + Math.min(retryAfter * 1000, 120000);
    }
  }
  until = Math.max(until, Date.now() + 5000);
  if (until <= rateLimitedUntilCache) return;
  rateLimitedUntilCache = until;
  try { await storageLocalSet({ [STORAGE.rateLimitedUntil]: until }); } catch (_) {}
  console.warn(`[Twitch API] rate limited, pausing Twitch requests until ${new Date(until).toLocaleTimeString()}`);
}

async function isRateLimited() {
  if (Date.now() < rateLimitedUntilCache) return true;
  const obj = await chrome.storage.local.get([STORAGE.rateLimitedUntil]);
  rateLimitedUntilCache = Number(obj[STORAGE.rateLimitedUntil] || 0);
  return Date.now() < rateLimitedUntilCache;
}

const TWITCH_PRIORITY = { live: 0, channels: 1, user: 2, normal: 3, low: 4, background: 5 };
const TWITCH_QUEUE_GAP_MS = 350;
const twitchQueue = [];
const twitchInflightGets = new Map();
const twitchInflightItems = new Map();
let twitchQueueRunning = false;
let twitchQueueSeq = 0;
let twitchLastSentAt = 0;
let twitchForegroundSinceBackground = 0;

function twitchUrlInfo(url) {
  try { return new URL(String(url)); } catch (_) { return null; }
}
function isTwitchRequestUrl(url) {
  const u = twitchUrlInfo(url);
  return !!u && (u.hostname === 'api.twitch.tv' || u.hostname === 'gql.twitch.tv');
}
function isTwitchHelixUrl(url) {
  const u = twitchUrlInfo(url);
  return !!u && u.hostname === 'api.twitch.tv';
}
function normalizeTwitchPriority(value, fallback) {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.min(5, Math.max(0, Math.round(value)));
  if (typeof value === 'string' && value in TWITCH_PRIORITY) return TWITCH_PRIORITY[value];
  return fallback;
}
function inferTwitchPriority(url, init = {}, explicit) {
  if (explicit !== undefined) return normalizeTwitchPriority(explicit, TWITCH_PRIORITY.normal);
  const u = twitchUrlInfo(url);
  if (!u) return TWITCH_PRIORITY.normal;
  if (u.hostname === 'gql.twitch.tv') {
    const body = String(init?.body || '');
    if (body.includes('PlaybackAccessToken')) return TWITCH_PRIORITY.user;
    if (body.includes('GetFollowerTotal')) return TWITCH_PRIORITY.background;
    if (body.includes('GetChannelChattersCount')) return TWITCH_PRIORITY.normal;
    return TWITCH_PRIORITY.low;
  }
  const path = u.pathname;
  if (path.endsWith('/streams')) return TWITCH_PRIORITY.live;
  if (path.endsWith('/users') || path.endsWith('/channels/followed')) return TWITCH_PRIORITY.channels;
  if (path.endsWith('/schedule')) return TWITCH_PRIORITY.normal;
  if (path.endsWith('/clips') || path.endsWith('/videos') || path.endsWith('/channels/followers')) {
    return TWITCH_PRIORITY.background;
  }
  return TWITCH_PRIORITY.normal;
}
function twitchGetDedupeKey(url, init = {}) {
  const method = String(init?.method || 'GET').toUpperCase();
  if (method !== 'GET' || init?.body) return null;
  let auth = '';
  const headers = init?.headers;
  if (headers && typeof headers.get === 'function') {
    auth = headers.get('Authorization') || headers.get('authorization') || '';
  } else if (headers && typeof headers === 'object') {
    const key = Object.keys(headers).find((k) => k.toLowerCase() === 'authorization');
    if (key) auth = String(headers[key] || '');
  }
  return `${url}\n${auth}`;
}
async function runTwitchQueue() {
  if (twitchQueueRunning) return;
  twitchQueueRunning = true;
  try {
    while (twitchQueue.length) {
      const now = Date.now();
      let bestIdx = 0;
      let bestEff = Infinity;
      let bestSeq = Infinity;
      twitchQueue.forEach((item, idx) => {
        const eff = item.priority > TWITCH_PRIORITY.normal
          ? Math.max(TWITCH_PRIORITY.low, item.priority - Math.floor((now - item.enqueuedAt) / 60000))
          : item.priority;
        if (eff < bestEff || (eff === bestEff && item.seq < bestSeq)) {
          bestEff = eff;
          bestSeq = item.seq;
          bestIdx = idx;
        }
      });
      if (twitchQueue[bestIdx].priority <= TWITCH_PRIORITY.normal && twitchForegroundSinceBackground >= 20) {
        let bgIdx = -1;
        twitchQueue.forEach((item, idx) => {
          if (item.priority >= TWITCH_PRIORITY.background && now - item.enqueuedAt >= 60000
            && (bgIdx < 0 || item.seq < twitchQueue[bgIdx].seq)) bgIdx = idx;
        });
        if (bgIdx >= 0) bestIdx = bgIdx;
      }
      const [item] = twitchQueue.splice(bestIdx, 1);
      if (item.priority >= TWITCH_PRIORITY.background) twitchForegroundSinceBackground = 0;
      else if (item.priority <= TWITCH_PRIORITY.normal) twitchForegroundSinceBackground++;
      try {
        item.resolve(await item.run());
      } catch (e) {
        item.reject(e);
      }
    }
  } finally {
    twitchQueueRunning = false;
    if (twitchQueue.length) runTwitchQueue();
  }
}
function enqueueTwitchRequest(priority, run, onItem) {
  return new Promise((resolve, reject) => {
    const item = { priority, seq: twitchQueueSeq++, enqueuedAt: Date.now(), run, resolve, reject };
    twitchQueue.push(item);
    if (onItem) onItem(item);
    runTwitchQueue();
  });
}
async function queuedTwitchFetch(url, init = {}, timeoutMs = 12000, explicitPriority) {
  const dedupeKey = twitchGetDedupeKey(url, init);
  const priority = inferTwitchPriority(url, init, explicitPriority);
  if (dedupeKey && twitchInflightGets.has(dedupeKey)) {
    const queued = twitchInflightItems.get(dedupeKey);
    if (queued && priority < queued.priority) queued.priority = priority;
    const shared = await twitchInflightGets.get(dedupeKey);
    return shared.clone();
  }
  const isHelix = isTwitchHelixUrl(url);
  let dedupeResolve = null;
  let dedupeReject = null;
  if (dedupeKey) {
    const sharedPromise = new Promise((resolve, reject) => { dedupeResolve = resolve; dedupeReject = reject; });
    sharedPromise.catch(() => {});
    twitchInflightGets.set(dedupeKey, sharedPromise);
  }
  const clearDedupe = () => {
    if (dedupeKey && twitchInflightGets.get(dedupeKey)) twitchInflightGets.delete(dedupeKey);
    if (dedupeKey) twitchInflightItems.delete(dedupeKey);
  };
  if (isHelix && await isRateLimited()) {
    const res = rateLimitedResponse();
    if (dedupeResolve) dedupeResolve(res);
    clearDedupe();
    return dedupeKey ? res.clone() : res;
  }
  const task = enqueueTwitchRequest(priority, async () => {
    if (isHelix && await isRateLimited()) return rateLimitedResponse();
    const waitMs = TWITCH_QUEUE_GAP_MS - (Date.now() - twitchLastSentAt);
    if (twitchLastSentAt && waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs));
    if (isHelix && await isRateLimited()) return rateLimitedResponse();
    twitchLastSentAt = Date.now();
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { ...init, signal: controller.signal });
      if (isHelix && res.status === 429) await noteRateLimit(res);
      return res;
    } finally {
      clearTimeout(timeoutId);
    }
  }, (item) => { if (dedupeKey) twitchInflightItems.set(dedupeKey, item); });
  if (dedupeKey) {
    task.then(dedupeResolve, dedupeReject);
    try {
      const shared = await task;
      return shared.clone();
    } finally {
      clearDedupe();
    }
  }
  return task;
}

const PAYHIP_PRODUCT_SECRET = 'prod_sk_NljLZ_63110e3c9cf1b80cd665887365837ac7908792c9';
function tokenFingerprint(token) {
  let h = 0x811c9dc5;
  const str = String(token || '');
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16);
}
const OWN_USER_INFO_CACHE_MS = 24 * 60 * 60 * 1000;
async function getOwnTwitchUserInfo(accessToken) {
  if (!accessToken) return null;
  const fp = tokenFingerprint(accessToken);
  const obj = await chrome.storage.local.get(['tsn_twitch_user_info']);
  const cache = obj.tsn_twitch_user_info || null;
  const cached = cache && cache.fp === fp ? cache.info : null;
  if (cached && Date.now() - Number(cache.ts || 0) < OWN_USER_INFO_CACHE_MS) return cached;
  if (await isRateLimited()) return cached;
  let res = null;
  try {
    res = await fetchWithTimeout(`${TWITCH_API_BASE}/users`, {
      headers: { 'Authorization': `Bearer ${accessToken}`, 'Client-Id': TWITCH_CLIENT_ID }
    }, 12000, 'channels');
  } catch (_) {
    return cached;
  }
  if (res.status === 401) {
    await tracker.handleUnauthorizedToken('token_invalid');
    return null;
  }
  if (!res.ok) return cached;
  const data = await res.json().catch(() => null);
  const user = data?.data?.[0];
  if (!user) return cached;
  const info = {
    id: user.id,
    login: user.login,
    display_name: user.display_name,
    description: user.description,
    profile_image_url: user.profile_image_url,
    email: user.email,
    created_at: user.created_at
  };
  await storageLocalSet({
    tsn_twitch_user_info: { fp, ts: Date.now(), info },
    tsn_twitch_user_id: user.id
  });
  return info;
}

const PAYHIP_CHECKOUT_URL = 'https://twitnot.qzz.io/pro';
const PRO_MAX_USES = 1;
const PRO_REVALIDATE_MS = 24 * 60 * 60 * 1000;
const PRO_REVALIDATE_POPUP_MS = 60 * 60 * 1000;
const PRO_GRACE_MS = 30 * 24 * 60 * 60 * 1000;
const PRO_UNLOCKED_FLAG_KEY = 'tsn_pro_unlocked';
const PRO_RESTORE_RETRY_MS = 10 * 60 * 1000;
const PRO_RESTORE_ATTEMPT_KEY = 'tsn_pro_restore_attempt';
const PRO_TAKEN_OVER_KEY = 'tsn_pro_taken_over';
const PRO_VOD_CHECK_MS = 30 * 60 * 1000;
const SCHEDULE_CACHE_MS = 60 * 60 * 1000;

async function payhipVerifyLicense(licenseKey) {
  if (!PAYHIP_PRODUCT_SECRET) return { state: 'not_configured' };
  try {
    const res = await fetchWithTimeout(
      `https://payhip.com/api/v2/license/verify?license_key=${encodeURIComponent(licenseKey)}`,
      { headers: { 'product-secret-key': PAYHIP_PRODUCT_SECRET } }
    );
    const text = await res.text();
    if (!text) return { state: 'invalid' };
    let json = null;
    try { json = JSON.parse(text); } catch (_) { return { state: 'invalid' }; }
    const data = json?.data;
    if (!data || Array.isArray(data) || typeof data.enabled !== 'boolean') return { state: 'invalid' };
    return { state: data.enabled ? 'valid' : 'disabled', data };
  } catch (_) {
    return { state: 'network' };
  }
}

async function payhipAdjustUsage(licenseKey, delta) {
  if (!PAYHIP_PRODUCT_SECRET) return false;
  try {
    const path = delta > 0 ? 'usage' : 'decrease';
    const res = await fetchWithTimeout(`https://payhip.com/api/v2/license/${path}`, {
      method: 'PUT',
      headers: {
        'product-secret-key': PAYHIP_PRODUCT_SECRET,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: new URLSearchParams({ license_key: licenseKey }).toString()
    });
    return res.ok;
  } catch (_) {
    return false;
  }
}

async function getProLicense() {
  try {
    const synced = await chrome.storage.sync.get([STORAGE.proLicense]);
    if (synced[STORAGE.proLicense]) return synced[STORAGE.proLicense];
  } catch (_) {}
  const obj = await chrome.storage.local.get([STORAGE.proLicense]);
  const license = obj[STORAGE.proLicense] || null;
  if (license) await saveProLicense(license);
  return license;
}

async function saveProLicense(license) {
  try {
    await chrome.storage.sync.set({ [STORAGE.proLicense]: license });
    await chrome.storage.local.remove([STORAGE.proLicense]);
  } catch (_) {
    await storageLocalSet({ [STORAGE.proLicense]: license });
  }
  await syncProUnlockedFlag(license);
}

async function clearProLicense() {
  try { await chrome.storage.sync.remove([STORAGE.proLicense]); } catch (_) {}
  await chrome.storage.local.remove([STORAGE.proLicense]);
  await syncProUnlockedFlag(null);
}

async function getDeviceId() {
  const obj = await chrome.storage.local.get(['tsn_device_id']);
  if (obj.tsn_device_id) return obj.tsn_device_id;
  const id = (crypto?.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
  await storageLocalSet({ tsn_device_id: id });
  return id;
}

async function getAccountHash() {
  try {
    if (!chrome.identity?.getProfileUserInfo) return '';
    const info = await chrome.identity.getProfileUserInfo({ accountStatus: 'ANY' });
    const id = String(info?.id || '');
    if (!id) return '';
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(id));
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch (_) {
    return '';
  }
}

function isProUnlocked(license) {
  if (!license?.key) return false;
  if (license.enabled === false) return false;
  const last = Number(license.lastValidatedAt || 0);
  return Date.now() - last < PRO_GRACE_MS;
}

async function syncProUnlockedFlag(license) {
  const unlocked = isProUnlocked(license);
  try {
    const current = await chrome.storage.local.get([PRO_UNLOCKED_FLAG_KEY]);
    if (current[PRO_UNLOCKED_FLAG_KEY] !== unlocked) {
      await storageLocalSet({ [PRO_UNLOCKED_FLAG_KEY]: unlocked });
    }
  } catch (_) {}
  return unlocked;
}

let lastProBindError = null;

function noteProBindResult(result) {
  lastProBindError = result?.ok
    ? null
    : (result?.error || getLastProBindingError() || null);
  return lastProBindError;
}

async function getProRestoreAttempt() {
  try {
    const obj = await chrome.storage.local.get([PRO_RESTORE_ATTEMPT_KEY]);
    return obj[PRO_RESTORE_ATTEMPT_KEY] || null;
  } catch (_) {
    return null;
  }
}

async function setProRestoreAttempt(keyHash, error) {
  try {
    await storageLocalSet({
      [PRO_RESTORE_ATTEMPT_KEY]: { keyHash: String(keyHash || ''), at: Date.now(), error: String(error || '') }
    });
  } catch (_) {}
}

async function clearProRestoreAttempt() {
  try { await chrome.storage.local.remove([PRO_RESTORE_ATTEMPT_KEY]); } catch (_) {}
}

async function getProTakenOverMarker() {
  try {
    const obj = await chrome.storage.local.get([PRO_TAKEN_OVER_KEY]);
    return obj[PRO_TAKEN_OVER_KEY] || null;
  } catch (_) {
    return null;
  }
}

async function setProTakenOverMarker() {
  try {
    await storageLocalSet({ [PRO_TAKEN_OVER_KEY]: { at: Date.now() } });
  } catch (_) {}
}

async function clearProTakenOverMarker() {
  try { await chrome.storage.local.remove([PRO_TAKEN_OVER_KEY]); } catch (_) {}
}

async function getProStatus() {
  let license = await getProLicense();
  if (license?.key && Date.now() - Number(license.lastValidatedAt || 0) >= PRO_REVALIDATE_POPUP_MS) {
    try {
      await maybeRevalidateProLicense(true);
      license = await getProLicense();
    } catch (_) {}
  }
  let driveBound = false;
  let driveSignedIn = false;
  let bindError = null;
  let restored = false;
  let bindingExists = false;
  if (!(license?.key && isProUnlocked(license))) {
    const authStatus = await getCloudDriveAuthStatus();
    driveSignedIn = authStatus?.signedIn === true;
    if (driveSignedIn) {
      const restoreResult = await restoreProFromBinding();
      if (restoreResult?.ok && restoreResult.restored) {
        restored = true;
        license = await getProLicense();
      } else if (restoreResult?.bindingExists) {
        bindingExists = true;
      }
    }
  }
  if (license?.key && isProUnlocked(license)) {
    const authStatus = await getCloudDriveAuthStatus();
    driveSignedIn = authStatus?.signedIn === true;
    const keyHash = await proKeyHash(license.key);
    const deviceId = await getDeviceId();
    const binding = await readProBinding();
    driveBound = !!(binding?.keyHash && binding.deviceId
      && binding.keyHash === keyHash
      && binding.deviceId === deviceId);

    if (driveBound && driveSignedIn && !binding.key) {
      await ensureProBinding();
    }
    if (!driveBound && driveSignedIn) {
      const ensured = await ensureProBinding();
      if (ensured?.ok) {
        driveBound = true;
      } else {
        bindError = noteProBindResult(ensured);
      }
    }

    if (driveBound) {
      bindError = null;
      lastProBindError = null;
    } else if (driveSignedIn) {
      bindError = bindError || lastProBindError || getLastProBindingError();
    } else {
      bindError = null;
    }
  }
  await syncProUnlockedFlag(license);
  return {
    unlocked: isProUnlocked(license),
    configured: !!PAYHIP_PRODUCT_SECRET,
    checkoutUrl: PAYHIP_CHECKOUT_URL || '',
    hasKey: !!license?.key,
    driveBound,
    bindError,
    driveSignedIn,
    bindingExists,
    restored,
    restorePending: proRestorePending === true || !!proRestoreInFlight || proRestoreTransient === true
  };
}

async function getProfileEmail() {
  try {
    if (!chrome.identity?.getProfileUserInfo) return '';
    const info = await chrome.identity.getProfileUserInfo({ accountStatus: 'ANY' });
    return String(info?.email || '').trim().toLowerCase();
  } catch (_) {
    return '';
  }
}

async function payhipZeroUses(key) {
  for (let i = 0; i < 10; i++) {
    const check = await payhipVerifyLicense(key);
    if (check.state !== 'valid' || Number(check.data?.uses || 0) <= 0) return;
    const ok = await payhipAdjustUsage(key, -1);
    if (!ok) return;
  }
}

async function activateProLicense(rawKey) {
  const key = String(rawKey || '').trim();
  if (!key) return { ok: false, error: 'empty' };
  const existing = await getProLicense();
  const result = await payhipVerifyLicense(key);
  if (result.state === 'not_configured') return { ok: false, error: 'not_configured' };
  if (result.state === 'network') return { ok: false, error: 'network' };
  if (result.state === 'invalid') return { ok: false, error: 'invalid' };
  if (result.state === 'disabled') return { ok: false, error: 'disabled' };

  const uses = Number(result.data?.uses || 0);
  const deviceId = await getDeviceId();
  const accountHash = await getAccountHash();

  const buyerEmail = String(result.data?.buyer_email || '').trim().toLowerCase();
  const googleEmail = await getProfileEmail();
  const sameRecord = existing?.key === key && existing?.counted === true;
  const sameAccount = !!(existing?.key === key && accountHash && existing?.accountHash && existing.accountHash === accountHash);
  const sameBuyer = !!(buyerEmail && googleEmail && buyerEmail === googleEmail);
  const sameComputer = sameRecord || sameAccount || sameBuyer;

  const keyHash = await proKeyHash(key);
  let driveBinding = null;
  if (sameComputer) {
    if (uses > 1) {
      await payhipZeroUses(key);
      await payhipAdjustUsage(key, +1);
    } else if (uses === 0) {
      await payhipAdjustUsage(key, +1);
    }
  } else if (uses >= PRO_MAX_USES) {
    driveBinding = await readProBinding(true, { interactiveRetry: true });
    if (driveBinding?.keyHash !== keyHash) return { ok: false, error: 'limit' };
    await payhipZeroUses(key);
    await payhipAdjustUsage(key, +1);
  } else {
    await payhipAdjustUsage(key, +1);
  }
  await saveProLicense({
    key,
    enabled: true,
    counted: true,
    deviceId,
    accountHash: accountHash || existing?.accountHash || '',
    activatedAt: existing?.key === key ? (existing.activatedAt || Date.now()) : Date.now(),
    lastValidatedAt: Date.now()
  });
  let driveBound = false;
  let bindError = null;
  const driveAuth = await getCloudDriveAuthStatus();
  if (driveAuth?.signedIn) {
    if (!driveBinding) driveBinding = await readProBinding(false, { interactiveRetry: true });
    let bindResult = await writeProBinding({
      v: 2,
      keyHash,
      key,
      deviceId,
      boundAt: driveBinding?.keyHash === keyHash ? (driveBinding.boundAt || Date.now()) : Date.now(),
      updatedAt: Date.now()
    }, { interactiveRetry: true });
    if (!bindResult.ok) {
      bindResult = await ensureProBinding({ interactiveRetry: true });
    }
    driveBound = bindResult.ok === true;
    bindError = noteProBindResult(bindResult);
  } else {
    lastProBindError = null;
  }
  await clearProTakenOverMarker();
  await clearProRestoreAttempt();
  await pruneProOnlineIndex();
  return { ok: true, driveBound, bindError: driveBound ? null : bindError };
}

async function ensureProBinding(options = {}) {
  try {
    const license = await getProLicense();
    if (!license?.key || !isProUnlocked(license)) {
      return { ok: false, error: 'not_unlocked' };
    }
    const keyHash = await proKeyHash(license.key);
    const deviceId = await getDeviceId();
    const binding = await readProBinding(true, options);
    if (binding) {
      if (binding.keyHash === keyHash && binding.deviceId === deviceId) {
        if (binding.key !== license.key) {
          const upgraded = await writeProBinding({
            v: 2,
            keyHash,
            key: license.key,
            deviceId,
            boundAt: binding.boundAt || Date.now(),
            updatedAt: Date.now()
          }, options);
          noteProBindResult(upgraded);
          return upgraded;
        }
        lastProBindError = null;
        return { ok: true };
      }
      lastProBindError = 'binding_conflict';
      return { ok: false, error: 'binding_conflict' };
    }
    const result = await writeProBinding({
      v: 2,
      keyHash,
      key: license.key,
      deviceId,
      boundAt: Date.now(),
      updatedAt: Date.now()
    }, options);
    noteProBindResult(result);
    return result;
  } catch (e) {
    const error = String(e?.message || e);
    lastProBindError = error;
    return { ok: false, error };
  }
}

let proRestoreInFlight = null;
let proRestorePending = false;
let proRestoreTransient = false;
let proRestoreRetryTimer = null;

function scheduleProRestoreRetry() {
  if (proRestoreRetryTimer) return;
  proRestoreRetryTimer = setTimeout(async () => {
    proRestoreRetryTimer = null;
    try { await restoreProFromBinding({ interactiveRetry: true }); } catch (_) {}
    try { await chrome.runtime.sendMessage({ type: 'pro:stateChanged' }); } catch (_) {}
  }, 4000);
}

async function restoreProFromBinding(options = {}) {
  if (proRestoreInFlight) return proRestoreInFlight;
  proRestoreInFlight = (async () => {
    try {
      const license = await getProLicense();
      if (license?.key && isProUnlocked(license)) {
        return { ok: false, error: 'already_unlocked' };
      }
      if (await getProTakenOverMarker()) {
        proRestoreTransient = false;
        return { ok: false, error: 'taken_over' };
      }
      const authStatus = await getCloudDriveAuthStatus();
      if (authStatus?.signedIn !== true) {
        return { ok: false, error: 'not_signed_in' };
      }
      let bindingRead = await readProBindingDetailed(true, options);
      if (bindingRead.error) {
        await new Promise((resolve) => setTimeout(resolve, 2500));
        bindingRead = await readProBindingDetailed(true, { interactiveRetry: true });
      }
      const binding = bindingRead.value;
      if (!binding) {
        if (bindingRead.error) {
          proRestoreTransient = true;
          scheduleProRestoreRetry();
          return { ok: false, error: bindingRead.error, transient: true };
        }
        proRestoreTransient = false;
        return { ok: false, error: 'no_binding' };
      }
      proRestoreTransient = false;
      const keyHash = String(binding.keyHash || '');
      const attempt = await getProRestoreAttempt();
      if (attempt?.keyHash === keyHash
        && Date.now() - Number(attempt.at || 0) < PRO_RESTORE_RETRY_MS) {
        return { ok: false, error: attempt.error || 'restore_throttled' };
      }
      if (!binding.key) {
        await setProRestoreAttempt(keyHash, 'no_key_in_binding');
        return { ok: false, error: 'no_key_in_binding', bindingExists: true };
      }
      if (await proKeyHash(binding.key) !== keyHash) {
        await setProRestoreAttempt(keyHash, 'binding_key_mismatch');
        return { ok: false, error: 'binding_key_mismatch' };
      }
      const result = await activateProLicense(binding.key);
      if (result.ok) {
        await clearProRestoreAttempt();
        return { ok: true, restored: true, driveBound: result.driveBound === true };
      }
      await setProRestoreAttempt(keyHash, result.error || 'restore_failed');
      return { ok: false, error: result.error || 'restore_failed' };
    } catch (e) {
      return { ok: false, error: String(e?.message || e) };
    }
  })().finally(() => { proRestoreInFlight = null; });
  return proRestoreInFlight;
}

async function deactivateProLicense() {
  const license = await getProLicense();
  if (license?.key && license.counted) {
    for (let i = 0; i < 10; i++) {
      const ok = await payhipAdjustUsage(license.key, -1);
      if (!ok) break;
      const check = await payhipVerifyLicense(license.key);
      if (check.state !== 'valid' || Number(check.data?.uses || 0) <= 0) break;
    }
  }
  await clearProLicense();
  await clearProRestoreAttempt();
  await clearProTakenOverMarker();
  return { ok: true };
}

async function pruneProOnlineIndex() {
  try {
    const license = await getProLicense();
    if (!isProUnlocked(license)) return;
    const obj = await tracker.read([STORAGE.settings, STORAGE.onlineIndex, STORAGE.lastNotifiedAt, STORAGE.cachedStreams]);
    const settings = obj[STORAGE.settings] || {};
    const index = obj[STORAGE.onlineIndex] || {};
    const lastTimes = obj[STORAGE.lastNotifiedAt] || {};
    const cached = Array.isArray(obj[STORAGE.cachedStreams]) ? obj[STORAGE.cachedStreams] : [];
    let changed = false;
    for (const item of cached) {
      if (!item?.channel) continue;
      const login = String(item.username || '').toLowerCase();
      if (!login) continue;
      const id = item.platform === 'kick' ? `kick:${login}` : login;
      if (!index[id]) continue;
      const startedAt = item.created_at ? new Date(item.created_at).getTime() : 0;
      const notifiedThisSession = startedAt > 0 && Number(lastTimes[id] || 0) >= startedAt;
      const { decision } = proDecisionFor(item, settings, id, Number(lastTimes[id] || 0));
      if (decision === 'defer' || (decision === 'allow' && !notifiedThisSession)) {
        delete index[id];
        changed = true;
      }
    }
    if (changed) await tracker.write({ [STORAGE.onlineIndex]: index });
  } catch (e) {
    console.warn('pruneProOnlineIndex failed:', e?.message || e);
  }
}

const INSIGHTS_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
const INSIGHTS_SESSION_MS = 90 * 24 * 60 * 60 * 1000;

function insightsWeekKey(date = new Date()) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

function creditWatchHour(watchStats, weekKey, delta) {
  if (!watchStats[weekKey]) watchStats[weekKey] = {};
  if (!watchStats[weekKey]._hours) watchStats[weekKey]._hours = {};
  const h = String(new Date().getHours());
  watchStats[weekKey]._hours[h] = Number(watchStats[weekKey]._hours[h] || 0) + delta;
}

async function recordInsights(liveMap, { twitchOk = true, kickOk = true } = {}) {
  try {
    const settingsObj = await tracker.read([STORAGE.settings]);
    const settings = settingsObj[STORAGE.settings] || {};
    if (settings.proInsightsRecord === false) return;

    const now = Date.now();
    const hourKey = String(Math.floor(now / 3600000));
    const obj = await tracker.read([STORAGE.viewerHistory, STORAGE.streamSessions, STORAGE.watchStats, STORAGE.audioTick, STORAGE.onlineIndex, STORAGE.audioPlayback]);
    const history = obj[STORAGE.viewerHistory] || {};
    const sessions = obj[STORAGE.streamSessions] || {};
    const watchStats = obj[STORAGE.watchStats] || {};
    const previous = obj[STORAGE.onlineIndex] || {};

    const liveIds = Object.keys(liveMap || {}).filter((id) => liveMap[id]?.channel);
    const liveSet = new Set(liveIds);

    for (const id of liveIds) {
      const s = liveMap[id];
      const viewers = Number(s.viewers || 0);
      if (!history[id]) history[id] = {};
      history[id][hourKey] = Math.max(Number(history[id][hourKey] || 0), viewers);

      if (!previous[id]) {
        if (!sessions[id]) sessions[id] = [];
        const open = sessions[id].find((x) => x && !x.end);
        if (!open) {
          const start = s.created_at ? new Date(s.created_at).getTime() : now;
          sessions[id].push({ start: Number.isFinite(start) ? start : now, end: null });
        }
      }
    }

    Object.keys(sessions).forEach((id) => {
      const isKick = id.startsWith('kick:');
      if ((isKick && !kickOk) || (!isKick && !twitchOk)) return;
      if (liveSet.has(id)) return;
      const open = (sessions[id] || []).find((x) => x && !x.end);
      if (open) open.end = now;
    });

    const historyCutoff = Math.floor((now - INSIGHTS_RETENTION_MS) / 3600000);
    Object.keys(history).forEach((id) => {
      Object.keys(history[id]).forEach((h) => {
        if (Number(h) < historyCutoff) delete history[id][h];
      });
      if (!Object.keys(history[id]).length) delete history[id];
    });
    const sessionCutoff = now - INSIGHTS_SESSION_MS;
    Object.keys(sessions).forEach((id) => {
      sessions[id] = (sessions[id] || []).filter((x) => x && (x.end || x.start) >= sessionCutoff).slice(-200);
      if (!sessions[id].length) delete sessions[id];
    });

    const weekKey = insightsWeekKey();
    if (!watchStats[weekKey]) watchStats[weekKey] = {};
    const audioState = obj[STORAGE.audioPlayback];
    const lastTick = Number(obj[STORAGE.audioTick] || 0);
    if (audioState?.playing && audioState.username && lastTick > 0) {
      const pollMs = clampPollMinutes(settings.pollMinutes) * 60000;
      const delta = Math.min(now - lastTick, pollMs * 3);
      if (delta > 0) {
        const id = String(audioState.username).toLowerCase();
        if (!watchStats[weekKey][id]) watchStats[weekKey][id] = { audioMs: 0, opens: 0 };
        watchStats[weekKey][id].audioMs += delta;
        creditWatchHour(watchStats, weekKey, delta);
      }
    }
    try {
      const twitchTabs = await chrome.tabs.query({ url: 'https://www.twitch.tv/*' }).catch(() => []);
      const RESERVED_PATHS = new Set(['directory', 'videos', 'settings', 'subscriptions', 'following', 'search', 'p', 'popout', 'embed', 'login', 'signup', 'turbo', 'prime', 'wallet', 'drops', 'bits', 'friends', 'messages', 'notifications', 'clips', 'clip', 'event', 'team', 'teams', 'store', 'jobs', 'press', 'legal', 'privacy', 'terms', 'cookies', 'about', 'partners', 'creators', 'developer', 'extensions', 'community', 'watch', 'moderator', 'u', 'collections', 'dashboard', 'broadcast', 'whisper', 'inventory', 'achievements']);
      for (const tab of twitchTabs || []) {
        if (!tab?.audible || !tab.url) continue;
        const fresh = watchTickByTab.get(tab.id);
        if (fresh && now - fresh.ts < 25000) continue;
        let login = '';
        try { login = (new URL(tab.url).pathname.split('/').filter(Boolean)[0] || '').toLowerCase(); } catch (_) {}
        if (!/^[a-z0-9_]{1,30}$/.test(login) || RESERVED_PATHS.has(login)) continue;
        const pollMs = clampPollMinutes(settings.pollMinutes) * 60000;
        const delta = Math.min(now - lastTick, pollMs * 3);
        if (delta <= 0) continue;
        if (!watchStats[weekKey][login]) watchStats[weekKey][login] = { audioMs: 0, opens: 0, watchMs: 0 };
        watchStats[weekKey][login].watchMs = Number(watchStats[weekKey][login].watchMs || 0) + delta;
        creditWatchHour(watchStats, weekKey, delta);
      }
    } catch (_) {}

    const weekKeys = Object.keys(watchStats).sort();
    while (weekKeys.length > 14) delete watchStats[weekKeys.shift()];

    await tracker.write({
      [STORAGE.viewerHistory]: history,
      [STORAGE.streamSessions]: sessions,
      [STORAGE.watchStats]: watchStats,
      [STORAGE.audioTick]: now
    });
  } catch (e) {
    console.warn('recordInsights failed:', e?.message || e);
  }
}

async function recordStreamOpen(id) {
  try {
    const clean = String(id || '').toLowerCase();
    if (!/^(kick:)?[a-z0-9_]{1,30}$/.test(clean)) return;
    const obj = await tracker.read([STORAGE.watchStats]);
    const watchStats = obj[STORAGE.watchStats] || {};
    const weekKey = insightsWeekKey();
    if (!watchStats[weekKey]) watchStats[weekKey] = {};
    if (!watchStats[weekKey][clean]) watchStats[weekKey][clean] = { audioMs: 0, opens: 0 };
    watchStats[weekKey][clean].opens += 1;
    await tracker.write({ [STORAGE.watchStats]: watchStats });
  } catch (_) {}
}

const watchTickByTab = new Map();

async function recordWatchTick(msg, sender) {
  try {
    const login = String(msg?.login || '').toLowerCase();
    if (!/^[a-z0-9_]{1,30}$/.test(login)) return;
    const tabId = sender?.tab?.id;
    if (tabId === undefined || tabId === null) return;
    const now = Date.now();
    const prev = watchTickByTab.get(tabId);
    watchTickByTab.set(tabId, { login, ts: now, playing: msg?.playing === true });
    if (!msg?.playing || !prev || prev.login !== login) return;
    const settingsObj = await tracker.read([STORAGE.settings]);
    if ((settingsObj[STORAGE.settings] || {}).proInsightsRecord === false) return;
    const credit = Math.min(now - prev.ts, 20000);
    if (credit <= 0) return;
    const obj = await tracker.read([STORAGE.watchStats]);
    const watchStats = obj[STORAGE.watchStats] || {};
    const weekKey = insightsWeekKey();
    if (!watchStats[weekKey]) watchStats[weekKey] = {};
    if (!watchStats[weekKey][login]) watchStats[weekKey][login] = { audioMs: 0, opens: 0, watchMs: 0 };
    watchStats[weekKey][login].watchMs = Number(watchStats[weekKey][login].watchMs || 0) + credit;
    creditWatchHour(watchStats, weekKey, credit);
    await tracker.write({ [STORAGE.watchStats]: watchStats });
  } catch (_) {}
}

function computePatternHours(sessionsForId) {
  const starts = (sessionsForId || []).map((x) => x?.start).filter(Boolean);
  if (starts.length < 3) return null;
  const now = Date.now();
  if (Math.max(...starts) < now - 7 * 24 * 60 * 60 * 1000) return null;
  const dayKey = (ts) => { const d = new Date(ts); return d.getFullYear() * 372 + d.getMonth() * 31 + d.getDate(); };
  const minuteOfDay = (ts) => { const d = new Date(ts); return d.getHours() * 60 + d.getMinutes(); };
  const recent = starts.filter((ts) => ts >= now - 5 * 24 * 60 * 60 * 1000);
  const recentDays = new Set(recent.map(dayKey));
  if (recentDays.size < 3) return null;
  let best = null;
  recent.forEach((ts) => {
    const startMin = minuteOfDay(ts);
    const inWindow = recent.filter((x) => {
      const m = minuteOfDay(x);
      return startMin + 90 >= 1440 ? (m >= startMin || m <= (startMin + 90) % 1440) : (m >= startMin && m <= startMin + 90);
    });
    if (inWindow.length < 3) return;
    const latestInWindow = Math.max(...inWindow);
    if (!best || inWindow.length > best.list.length || (inWindow.length === best.list.length && latestInWindow > best.latest)) {
      best = { list: inWindow, latest: latestInWindow, startMin };
    }
  });
  if (!best) return null;
  const offset = (ts) => (minuteOfDay(ts) - best.startMin + 1440) % 1440;
  const hours = [...new Set(best.list.slice().sort((a, b) => offset(a) - offset(b)).map((ts) => new Date(ts).getHours()))];
  return hours;
}

function computePatternRange(sessionsForId, kind) {
  const starts = (sessionsForId || []).map((x) => x?.start).filter(Boolean);
  if (starts.length < 3) return null;
  const now = Date.now();
  if (Math.max(...starts) < now - 7 * 24 * 60 * 60 * 1000) return null;
  const dayKey = (ts) => { const d = new Date(ts); return d.getFullYear() * 372 + d.getMonth() * 31 + d.getDate(); };
  const minuteOfDay = (ts) => { const d = new Date(ts); return d.getHours() * 60 + d.getMinutes(); };
  const isWeekend = (ts) => { const d = new Date(ts).getDay(); return d === 0 || d === 6; };
  const windowMs = (kind === 'weekend' ? 14 : 5) * 24 * 60 * 60 * 1000;
  const recent = starts.filter((ts) => ts >= now - windowMs
    && (kind === 'all' || (kind === 'weekend') === isWeekend(ts)));
  if (new Set(recent.map(dayKey)).size < 3) return null;
  let best = null;
  recent.forEach((ts) => {
    const startMin = minuteOfDay(ts);
    const inWindow = recent.filter((x) => {
      const m = minuteOfDay(x);
      return startMin + 90 >= 1440 ? (m >= startMin || m <= (startMin + 90) % 1440) : (m >= startMin && m <= startMin + 90);
    });
    if (inWindow.length < 3) return;
    const latestInWindow = Math.max(...inWindow);
    if (!best || inWindow.length > best.list.length || (inWindow.length === best.list.length && latestInWindow > best.latest)) {
      best = { list: inWindow, latest: latestInWindow, startMin };
    }
  });
  if (!best) return null;
  const offsets = best.list.map((ts) => (minuteOfDay(ts) - best.startMin + 1440) % 1440);
  const rangeStartMin = (best.startMin + Math.min(...offsets)) % 1440;
  const rangeEndMin = (best.startMin + Math.max(...offsets)) % 1440;
  const hours = [...new Set(best.list.slice().sort((a, b) => ((minuteOfDay(a) - best.startMin + 1440) % 1440) - ((minuteOfDay(b) - best.startMin + 1440) % 1440)).map((ts) => new Date(ts).getHours()))];
  return { kind, rangeStartMin, rangeEndMin, hours, count: best.list.length };
}

function computeWeekdayPattern(sessionsForId) {
  const byDay = [[], [], [], [], [], [], []];
  (sessionsForId || []).forEach((x) => {
    if (!x?.start || !x?.end || x.end <= x.start) return;
    const d = new Date(x.start);
    const dayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    byDay[d.getDay()].push({
      startMin: Math.round((x.start - dayStart) / 60000),
      endMin: Math.round((x.end - dayStart) / 60000)
    });
  });
  const median = (arr) => {
    const sorted = [...arr].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  };
  return byDay.map((list) => {
    if (list.length < 2) return null;
    return {
      start: median(list.map((x) => x.startMin)),
      end: median(list.map((x) => x.endMin)),
      count: list.length
    };
  });
}

const VOD_SESSIONS_CACHE_MS = 6 * 60 * 60 * 1000;
function vodSessionsTtlMs(entry, now = Date.now()) {
  const sessions = entry?.sessions || [];
  if (!sessions.length) return 24 * 60 * 60 * 1000;
  const latestEnd = Math.max(...sessions.map((x) => Number(x?.end || x?.start || 0)));
  return latestEnd >= now - 14 * 24 * 60 * 60 * 1000 ? VOD_SESSIONS_CACHE_MS : 24 * 60 * 60 * 1000;
}

function parseVodDurationMs(duration) {
  const m = String(duration || '').match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
  if (!m) return 0;
  return ((Number(m[1]) || 0) * 3600 + (Number(m[2]) || 0) * 60 + (Number(m[3]) || 0)) * 1000;
}

async function fetchVodSessions(login, accessToken, priority = 'background') {
  try {
    const userId = await getTwitchUserIdCached(login, accessToken, priority);
    if (!userId) return null;
    const res = await fetchWithRetry(`${TWITCH_API_BASE}/videos?user_id=${userId}&type=archive&first=20&sort=time`, {
      headers: { 'Authorization': `Bearer ${accessToken}`, 'Client-Id': TWITCH_CLIENT_ID }
    }, 'vod sessions', { maxAttempts: 2, priority });
    if (res.status === 429) {
      await noteRateLimit(res);
      return null;
    }
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    return (data?.data || []).map((vod) => {
      const start = Date.parse(vod?.created_at);
      const dur = parseVodDurationMs(vod?.duration);
      return Number.isFinite(start) && dur > 0
        ? { start, end: start + dur, id: String(vod?.id || ''), url: String(vod?.url || ''), title: String(vod?.title || '') }
        : null;
    }).filter(Boolean);
  } catch (_) {
    return null;
  }
}

let vodRefreshInFlight = null;
let vodRefreshState = 'idle';
let vodRefreshBlockedUntil = 0;

async function readVodSessionsCache(logins) {
  const obj = await tracker.read([STORAGE.vodSessions]);
  const cache = obj[STORAGE.vodSessions] || {};
  const now = Date.now();
  const map = {};
  const fetchedFresh = new Set();
  let hasStale = false;
  logins.forEach((login) => {
    map[login] = cache[login]?.sessions || [];
    if (!cache[login] || now - Number(cache[login].ts || 0) > vodSessionsTtlMs(cache[login], now)) hasStale = true;
    if (cache[login] && now - Number(cache[login].ts || 0) < 24 * 60 * 60 * 1000) fetchedFresh.add(login);
  });
  return { map, hasStale, fetchedFresh };
}

function refreshVodSessionsInBackground(logins, priority = 'background') {
  if (vodRefreshInFlight || Date.now() < vodRefreshBlockedUntil) return;
  vodRefreshState = 'pending';
  vodRefreshInFlight = getVodSessionsMap(logins, priority)
    .then(() => {
      try {
        const p = chrome.runtime.sendMessage({ type: 'insights:update' });
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch (_) {}
    })
    .catch(() => {})
    .finally(() => {
      if (vodRefreshState === 'pending' || vodRefreshState === 'fetching') vodRefreshState = 'idle';
      vodRefreshInFlight = null;
    });
}

async function getVodSessionsMap(logins, priority = 'background') {
  const obj = await tracker.read([STORAGE.vodSessions]);
  const cache = obj[STORAGE.vodSessions] || {};
  const now = Date.now();
  const stale = [...new Set(logins)].filter((login) => !cache[login] || now - Number(cache[login].ts || 0) > vodSessionsTtlMs(cache[login], now));
  if (!stale.length) {
    vodRefreshState = 'idle';
    vodRefreshBlockedUntil = 0;
  } else if (await isRateLimited()) {
    vodRefreshState = 'blocked';
    vodRefreshBlockedUntil = Math.max(rateLimitedUntilCache, Date.now() + 5000);
  } else {
    const accessToken = await tracker.ensureAccessToken({ interactive: false }).catch(() => null);
    if (!accessToken) {
      vodRefreshState = 'blocked';
      vodRefreshBlockedUntil = Date.now() + 60000;
    } else {
      vodRefreshState = 'fetching';
      vodRefreshBlockedUntil = 0;
      for (const login of stale) {
        if (await isRateLimited()) break;
        const sessions = await fetchVodSessions(login, accessToken, priority);
        if (sessions) {
          cache[login] = { ts: Date.now(), sessions };
          await tracker.write({ [STORAGE.vodSessions]: cache });
        }
      }
      vodRefreshState = 'idle';
    }
  }
  const map = {};
  logins.forEach((login) => {
    map[login] = cache[login]?.sessions || [];
  });
  return map;
}


const CLIPS_CACHE_MS = 30 * 60 * 1000;
const CLIPS_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const CLIPS_CACHE_VERSION = 9;
function followerDayKey(ts = Date.now()) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
async function fetchFollowerTotal(login, accessToken) {
  if (await isRateLimited()) return null;
  const gqlRes = await fetchWithTimeout('https://gql.twitch.tv/gql', {
    method: 'POST',
    headers: { 'Client-ID': TWITCH_GQL_CLIENT_ID, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      operationName: 'GetFollowerTotal',
      variables: { login },
      query: 'query GetFollowerTotal($login: String!) { user(login: $login) { followers { totalCount } } }'
    })
  }, 12000, 'background').catch(() => null);
  if (gqlRes?.ok) {
    const json = await gqlRes.json().catch(() => null);
    const total = json?.data?.user?.followers?.totalCount;
    if (Number.isFinite(Number(total)) && total !== null && total !== undefined) return Number(total);
  }
  if (await isRateLimited()) return null;
  const userId = await getTwitchUserIdCached(login, accessToken);
  if (!userId) return null;
  const res = await fetchWithTimeout(`${TWITCH_API_BASE}/channels/followers?broadcaster_id=${userId}&first=1`, {
    headers: { 'Authorization': `Bearer ${accessToken}`, 'Client-Id': TWITCH_CLIENT_ID }
  }, 12000, 'background').catch(() => null);
  if (res?.status === 429) { await noteRateLimit(res); return null; }
  if (res?.ok) {
    const data = await res.json().catch(() => null);
    if (Number.isFinite(Number(data?.total)) && data?.total !== null && data?.total !== undefined) return Number(data.total);
  }
  return null;
}
async function fetchClipsPaged(login, accessToken, startMs, endMs, maxClips = 0, priority = 'background') {
  if (await isRateLimited()) return null;
  const userId = await getTwitchUserIdCached(login, accessToken, priority);
  if (!userId) return null;
  const startedAt = new Date(startMs).toISOString();
  const endedAt = new Date(Math.min(Date.now(), endMs - 1000)).toISOString();
  const clips = [];
  const seenIds = new Set();
  let cursor = '';
  for (;;) {
    if (await isRateLimited()) return null;
    const after = cursor ? `&after=${encodeURIComponent(cursor)}` : '';
    const res = await fetchWithTimeout(`${TWITCH_API_BASE}/clips?broadcaster_id=${userId}&first=${maxClips > 0 ? Math.min(100, maxClips) : 100}&started_at=${encodeURIComponent(startedAt)}&ended_at=${encodeURIComponent(endedAt)}${after}`, {
      headers: { 'Authorization': `Bearer ${accessToken}`, 'Client-Id': TWITCH_CLIENT_ID }
    }, 12000, priority).catch(() => null);
    if (res?.status === 429) { await noteRateLimit(res); return null; }
    if (!res?.ok) return null;
    const data = await res.json().catch(() => null);
    const page = Array.isArray(data?.data) ? data.data : [];
    page.forEach((clip) => {
      const id = String(clip?.id || '');
      if (id && seenIds.has(id)) return;
      if (id) seenIds.add(id);
      clips.push({
        id,
        title: String(clip?.title || ''),
        url: String(clip?.url || ''),
        thumbnail: String(clip?.thumbnail_url || ''),
        views: Number(clip?.view_count || 0),
        duration: Math.round(Number(clip?.duration || 0)),
        createdAt: String(clip?.created_at || ''),
        login
      });
    });
    cursor = String(data?.pagination?.cursor || '');
    if (maxClips > 0 || !cursor || !page.length) break;
  }
  return clips.filter((clip) => {
    const ms = Date.parse(clip.createdAt);
    return clip.url && Number.isFinite(ms) && ms >= startMs && ms < endMs;
  });
}

const CLIPS_MAX_OFFSET_WEEKS = 12;
const CLIPS_CACHE_MAX_OFFSET_WEEKS = CLIPS_MAX_OFFSET_WEEKS + 4;
function clipsWeekRange(offsetWeeks = 0) {
  const offset = Math.max(0, Math.min(CLIPS_CACHE_MAX_OFFSET_WEEKS, Math.floor(Number(offsetWeeks) || 0)));
  const d = new Date(); d.setHours(0, 0, 0, 0);
  const dow = d.getDay() || 7;
  d.setDate(d.getDate() - (dow - 1) - offset * 7);
  const startMs = d.getTime();
  const endMs = startMs + 7 * 24 * 60 * 60 * 1000;
  return { offset, startMs, endMs, key: String(startMs) };
}
async function fetchClipsInRange(login, accessToken, startMs, endMs, priority = 'background') {
  return fetchClipsPaged(login, accessToken, startMs, endMs, 0, priority);
}
function clipsWeekKeyForMs(ms) {
  const d = new Date(ms); d.setHours(0, 0, 0, 0);
  const dow = d.getDay() || 7;
  d.setDate(d.getDate() - (dow - 1));
  return String(d.getTime());
}
const CLIPS_THUMB_PREFIXES = [
  'https://static-cdn.jtvnw.net/twitch-clips-thumbnails-prod/',
  'https://clips-media-assets2.twitch.tv/'
];
function slimClipThumbnail(url) {
  const value = String(url || '');
  for (let i = 0; i < CLIPS_THUMB_PREFIXES.length; i++) {
    if (value.startsWith(CLIPS_THUMB_PREFIXES[i])) return `${i}:${value.slice(CLIPS_THUMB_PREFIXES[i].length)}`;
  }
  return value;
}
function expandClipThumbnail(value) {
  const text = String(value || '');
  const m = /^([01]):(.+)$/.exec(text);
  return m ? CLIPS_THUMB_PREFIXES[Number(m[1])] + m[2] : text;
}
function clipCreatedMs(clip) {
  const ms = Number(clip?.ts) || Date.parse(clip?.createdAt || clip?.created_at || '');
  return Number.isFinite(ms) ? ms : 0;
}
function slimClip(clip) {
  if (!clip || typeof clip !== 'object') return clip;
  return {
    id: String(clip.id || ''),
    title: String(clip.title || ''),
    thumbnail: slimClipThumbnail(clip.thumbnail),
    views: Number(clip.views || 0),
    duration: Math.round(Number(clip.duration || 0)),
    ts: clipCreatedMs(clip)
  };
}
function expandClip(clip, login) {
  const id = String(clip?.id || '');
  const ms = clipCreatedMs(clip);
  return {
    id,
    title: String(clip?.title || ''),
    url: String(clip?.url || (id ? `https://clips.twitch.tv/${id}` : '')),
    thumbnail: expandClipThumbnail(clip?.thumbnail),
    views: Number(clip?.views || 0),
    duration: Math.round(Number(clip?.duration || 0)),
    createdAt: ms ? new Date(ms).toISOString() : '',
    login: String(clip?.login || login || '')
  };
}
function slimClipsWeekEntry(entry) {
  if (!entry || typeof entry !== 'object' || !entry.byLogin) return entry;
  Object.values(entry.byLogin).forEach((e) => {
    if (e && Array.isArray(e.clips)) e.clips = e.clips.map(slimClip);
  });
  return entry;
}
function clipsWeekStorageKey(weekKey) {
  return `tsn_clips_week_${weekKey}`;
}
let clipsCacheMigrationPromise = null;
function ensureClipsCacheMigrated() {
  if (clipsCacheMigrationPromise) return clipsCacheMigrationPromise;
  clipsCacheMigrationPromise = (async () => {
    const obj = await chrome.storage.local.get([STORAGE.clipsWeekCache, STORAGE.clipsCache]);
    const legacyWeek = obj[STORAGE.clipsWeekCache];
    const legacy = obj[STORAGE.clipsCache];
    if (!legacyWeek && !legacy) return;
    const weekCache = legacyWeek && typeof legacyWeek === 'object' ? legacyWeek : {};
    if (legacy && typeof legacy === 'object') {
      Object.values(legacy).forEach((entry) => {
        if (entry && typeof entry === 'object') {
          delete entry.migratedAt;
          if (entry.v === CLIPS_CACHE_VERSION) entry.v = CLIPS_CACHE_VERSION - 1;
        }
      });
      migrateLegacyClipsCache(legacy, weekCache);
    }
    const cutoff = clipsWeekRange(CLIPS_CACHE_MAX_OFFSET_WEEKS).startMs;
    const writes = {};
    Object.entries(weekCache).forEach(([key, entry]) => {
      if (Number(key) >= cutoff) writes[clipsWeekStorageKey(key)] = slimClipsWeekEntry(entry);
    });
    const existing = await chrome.storage.local.get(Object.keys(writes));
    Object.keys(existing || {}).forEach((key) => { delete writes[key]; });
    if (Object.keys(writes).length) await storageLocalSet(writes);
    await chrome.storage.local.remove([STORAGE.clipsWeekCache, STORAGE.clipsCache]);
  })().catch(() => { clipsCacheMigrationPromise = null; });
  return clipsCacheMigrationPromise;
}
async function readClipsWeeks(weekKeys) {
  await ensureClipsCacheMigrated();
  const keys = [...new Set((weekKeys || []).map(String))];
  if (!keys.length) return {};
  const obj = await chrome.storage.local.get(keys.map(clipsWeekStorageKey));
  const out = {};
  keys.forEach((key) => { out[key] = obj[clipsWeekStorageKey(key)]; });
  return out;
}
async function writeClipsWeek(weekKey, entry) {
  await storageLocalSet({ [clipsWeekStorageKey(weekKey)]: slimClipsWeekEntry(entry) });
}
function pruneOldClipsWeekKeys() {
  const keys = [];
  for (let offset = CLIPS_CACHE_MAX_OFFSET_WEEKS + 1; offset <= CLIPS_CACHE_MAX_OFFSET_WEEKS + 14; offset++) {
    keys.push(clipsWeekStorageKey(clipsWeekRange(offset).key));
  }
  chrome.storage.local.remove(keys).catch(() => {});
}
function migrateLegacyClipsCache(legacy, weekCache) {
  let changed = false;
  Object.entries(legacy || {}).forEach(([login, entry]) => {
    if (!entry || entry.v === CLIPS_CACHE_VERSION || entry.migratedAt || !Array.isArray(entry.clips)) return;
    entry.clips.forEach((clip) => {
      const ms = Date.parse(clip?.createdAt || clip?.created_at || '');
      if (!Number.isFinite(ms)) return;
      const key = clipsWeekKeyForMs(ms);
      if (Number(key) < clipsWeekRange(CLIPS_CACHE_MAX_OFFSET_WEEKS).startMs) return;
      if (!weekCache[key]) weekCache[key] = { attempt: 0, byLogin: {} };
      weekCache[key].byLogin = weekCache[key].byLogin || {};
      const prev = weekCache[key].byLogin[login];
      const normalized = slimClip(clip);
      if (prev && prev.v === CLIPS_CACHE_VERSION && !prev.partial) {
        prev.clips = mergeClipsById(prev.clips || [], [normalized]);
      } else {
        weekCache[key].byLogin[login] = {
          ts: Number(prev?.ts || entry.ts || 0),
          wm: Number(prev?.wm || entry.ts || 0),
          v: CLIPS_CACHE_VERSION,
          partial: true,
          clips: mergeClipsById(prev?.clips || [], [normalized])
        };
      }
      changed = true;
    });
    entry.migratedAt = Date.now();
    changed = true;
  });
  return changed;
}
function normalizeClipsLatestRange() {
  return '30d';
}
function clipsLatestRange(clipsRange, latestRange = '30d') {
  const endMs = clipsRange.offset === 0 ? Date.now() + 1000 : clipsRange.endMs;
  const days = 30;
  const endDate = new Date(clipsRange.offset === 0 ? Date.now() : clipsRange.endMs - 1);
  endDate.setHours(0, 0, 0, 0);
  const startDate = new Date(endDate);
  startDate.setDate(startDate.getDate() - (days - 1));
  return { startMs: startDate.getTime(), endMs };
}
function clipsLatestWeekOffsets(clipsRange, latestRange = '30d') {
  const latest = clipsLatestRange(clipsRange, latestRange);
  const offsets = [];
  for (let offset = clipsRange.offset; offset <= CLIPS_CACHE_MAX_OFFSET_WEEKS; offset++) {
    const range = clipsWeekRange(offset);
    if (range.endMs <= latest.startMs) break;
    if (range.startMs < latest.endMs) offsets.push(offset);
  }
  return offsets;
}
const clipsWeekInFlight = new Set();
const clipsWeekPending = new Map();
function notifyClipsRefreshDone() {
  try { const p = chrome.runtime.sendMessage({ type: 'clips:refreshDone' }); if (p && typeof p.catch === 'function') p.catch(() => {}); } catch (_) {}
}

const CLIPS_WM_OVERLAP_MS = 60 * 60 * 1000;
const CLIPS_INACTIVE_MS = 2 * 60 * 60 * 1000;
async function clipsActivityScores(logins, range) {
  const scores = new Map(logins.map((login) => [login, 3]));
  try {
    const obj = await tracker.read([STORAGE.cachedStreams, STORAGE.streamSessions, STORAGE.vodSessions]);
    const now = Date.now();
    (Array.isArray(obj[STORAGE.cachedStreams]) ? obj[STORAGE.cachedStreams] : []).forEach((item) => {
      const login = String(item?.username || '').toLowerCase();
      if (item?.channel && scores.has(login)) scores.set(login, 0);
    });
    const sessions = obj[STORAGE.streamSessions] || {};
    logins.forEach((login) => {
      if (scores.get(login) <= 1) return;
      const hit = (sessions[login] || []).some((x) => x && Number(x.end || x.start || 0) >= range.startMs);
      if (hit) scores.set(login, 1);
    });
    const vod = obj[STORAGE.vodSessions] || {};
    logins.forEach((login) => {
      if (scores.get(login) <= 2) return;
      const hit = (vod[login]?.sessions || []).some((x) => x && Number(x.end || x.start || 0) >= now - 14 * 24 * 60 * 60 * 1000);
      if (hit) scores.set(login, 2);
    });
  } catch (_) {}
  return scores;
}
function orderByClipsActivity(logins, scores) {
  return logins.map((login, i) => ({ login, i })).sort((a, b) => (scores.get(a.login) - scores.get(b.login)) || (a.i - b.i)).map((x) => x.login);
}
async function fetchClipsViewsByIds(ids, accessToken) {
  const unique = [...new Set((ids || []).map(String).filter(Boolean))].slice(0, 100);
  if (!unique.length || (await isRateLimited())) return null;
  const qs = unique.map((id) => `id=${encodeURIComponent(id)}`).join('&');
  const res = await fetchWithTimeout(`${TWITCH_API_BASE}/clips?${qs}`, {
    headers: { 'Authorization': `Bearer ${accessToken}`, 'Client-Id': TWITCH_CLIENT_ID }
  }, 12000, 'low').catch(() => null);
  if (res?.status === 429) { await noteRateLimit(res); return null; }
  if (!res?.ok) return null;
  const data = await res.json().catch(() => null);
  const byId = new Map();
  (Array.isArray(data?.data) ? data.data : []).forEach((clip) => {
    if (clip?.id) byId.set(String(clip.id), { views: Number(clip.view_count || 0), title: String(clip.title || ''), thumbnail: String(clip.thumbnail_url || '') });
  });
  return byId;
}
async function updateClipsViewsBatch(range, accessToken) {
  const cache = await readClipsWeeks([range.key]);
  const entry = cache[range.key];
  if (!entry?.byLogin) return;
  if (Date.now() - Number(entry.viewsTs || 0) < CLIPS_CACHE_MS) return;
  const candidates = [];
  Object.values(entry.byLogin).forEach((e) => (e?.clips || []).forEach((clip) => { if (clip?.id) candidates.push(clip); }));
  candidates.sort((a, b) => Number(b.views || 0) - Number(a.views || 0));
  const byId = await fetchClipsViewsByIds(candidates.slice(0, 100).map((c) => c.id), accessToken);
  if (!byId) return;
  const c2 = await readClipsWeeks([range.key]);
  const e2 = c2[range.key];
  if (!e2?.byLogin) return;
  Object.values(e2.byLogin).forEach((e) => (e?.clips || []).forEach((clip) => {
    const hit = clip?.id ? byId.get(String(clip.id)) : null;
    if (hit) { clip.views = hit.views; if (hit.title) clip.title = hit.title; if (hit.thumbnail) clip.thumbnail = hit.thumbnail; }
  }));
  e2.viewsTs = Date.now();
  await writeClipsWeek(range.key, e2);
}
async function waitForScheduleRefresh() {
  while (typeof scheduleRefreshInFlight !== 'undefined' && scheduleRefreshInFlight) {
    await scheduleRefreshInFlight.catch(() => {});
  }
}
function refreshClipsWeekInBackground(logins, offsetWeeks = 0, force = false, notifyDone = true) {
  const range = clipsWeekRange(offsetWeeks);
  const unique = [...new Set((logins || []).map((l) => String(l || '').toLowerCase()).filter(Boolean))];
  if (!unique.length) { if (force && notifyDone) notifyClipsRefreshDone(); return; }
  if (clipsWeekInFlight.has(range.key)) {
    const pending = clipsWeekPending.get(range.key) || { logins: [], offsetWeeks: range.offset, force: false, notifyDone: false };
    pending.logins = [...new Set([...pending.logins, ...unique])];
    pending.force = pending.force || force;
    pending.notifyDone = pending.notifyDone || (force && notifyDone);
    clipsWeekPending.set(range.key, pending);
    return;
  }
  clipsWeekInFlight.add(range.key);
  return (async () => {
    pruneOldClipsWeekKeys();
    const cache = await readClipsWeeks([range.key]);
    if (!cache[range.key]) cache[range.key] = { attempt: 0, byLogin: {} };
    const entry = cache[range.key];
    entry.byLogin = entry.byLogin || {};
    const now = Date.now();
    const scores = await clipsActivityScores(unique, range);
    const ordered = orderByClipsActivity(unique, scores);
    const need = force ? ordered : ordered.filter((login) => {
      const e = entry.byLogin[login];
      if (!e || e.v !== CLIPS_CACHE_VERSION || e.partial) return true;
      if (range.offset !== 0) return false;
      let staleMs = scores.get(login) >= 3 ? CLIPS_INACTIVE_MS : CLIPS_CACHE_MS;
      if (!(e.clips || []).length && scores.get(login) >= 3) staleMs = 6 * 60 * 60 * 1000;
      return now - Number(e.ts || 0) > staleMs;
    });
    if (!need.length || (await isRateLimited())) { await writeClipsWeek(range.key, entry); if (force && notifyDone) notifyClipsRefreshDone(); return; }
    if (!force && need.length > 1 && now - Number(entry.attempt || 0) < 60 * 1000 && need.every((login) => !entry.byLogin[login]) && Number(entry.attempt || 0) > 0) return;
    entry.attempt = now;
    entry.progress = { done: 0, total: need.length, updatedAt: now };
    await writeClipsWeek(range.key, entry);
    const accessToken = await tracker.ensureAccessToken({ interactive: false }).catch(() => null);
    if (!accessToken) { if (force && notifyDone) notifyClipsRefreshDone(); return; }
    let fetched = false;
    const pendingEntries = {};
    const flushPending = async (doneCount, nextLogin) => {
      if (!Object.keys(pendingEntries).length) return;
      const fresh = await readClipsWeeks([range.key]);
      const target = fresh[range.key] || { attempt: entry.attempt, byLogin: {} };
      target.byLogin = target.byLogin || {};
      Object.assign(target.byLogin, pendingEntries);
      target.progress = { done: doneCount, total: need.length, updatedAt: Date.now(), nextLogin: nextLogin || '' };
      Object.keys(pendingEntries).forEach((key) => { delete pendingEntries[key]; });
      await writeClipsWeek(range.key, target);
    };
    for (let i = 0; i < need.length; i++) {
      if (!force) await waitForScheduleRefresh();
      if (await isRateLimited()) break;
      const login = need[i];
      const prev = entry.byLogin[login];
      const incremental = !force && range.offset === 0 && prev && prev.v === CLIPS_CACHE_VERSION && !prev.partial;
      const wm = Number(prev?.wm || prev?.ts || 0);
      const fetchStart = incremental && wm > range.startMs ? Math.max(range.startMs, wm - CLIPS_WM_OVERLAP_MS) : range.startMs;
      const clips = await fetchClipsInRange(login, accessToken, fetchStart, range.endMs, force ? 'user' : (range.offset === 0 ? 'normal' : 'low'));
      if (clips) {
        const merged = incremental ? mergeClipsById(prev.clips || [], clips).filter((clip) => {
          const ms = clipCreatedMs(clip);
          return ms >= range.startMs && ms < range.endMs;
        }) : clips;
        const doneAt = Date.now();
        pendingEntries[login] = { ts: doneAt, wm: range.offset === 0 ? doneAt : range.endMs, v: CLIPS_CACHE_VERSION, clips: merged.map(slimClip) };
        entry.byLogin[login] = pendingEntries[login];
        fetched = true;
        if ((i + 1) % 5 === 0 || i === need.length - 1) await flushPending(i + 1, need[i + 1] || '');
        if ((i + 1) % 5 === 0 && i < need.length - 1) {
          try {
            const p = chrome.runtime.sendMessage({ type: 'insights:update' });
            if (p && typeof p.catch === 'function') p.catch(() => {});
          } catch (_) {}
        }
      }
      if (i < need.length - 1) await new Promise((resolve) => setTimeout(resolve, EXTRAS_STEP_GAP_MS));
    }
    await flushPending(need.length, '');
    if (fetched && range.offset === 0 && !(await isRateLimited())) {
      await updateClipsViewsBatch(range, accessToken).catch(() => {});
    }
    if (fetched || force) {
      try {
        const p = chrome.runtime.sendMessage({ type: 'insights:update' });
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch (_) {}
    }
    if (force && notifyDone) notifyClipsRefreshDone();
  })().catch(() => { if (force && notifyDone) notifyClipsRefreshDone(); }).finally(() => {
    clipsWeekInFlight.delete(range.key);
    const pending = clipsWeekPending.get(range.key);
    if (pending) { clipsWeekPending.delete(range.key); refreshClipsWeekInBackground(pending.logins, pending.offsetWeeks, pending.force, pending.notifyDone); }
  });
}

let clipsLimitedRefreshInFlight = false;
function mergeClipsById(existing, fresh) {
  const byId = new Map();
  (existing || []).forEach((clip, i) => { if (clip) byId.set(clip.id ? String(clip.id) : `__noid_${i}`, clip); });
  (fresh || []).forEach((clip) => { if (clip && clip.id) byId.set(String(clip.id), clip); });
  return [...byId.values()];
}
async function refreshClipsLimitedInBackground(logins, offsetWeeks = 0, mode = 'hot') {
  if (clipsLimitedRefreshInFlight) { notifyClipsRefreshDone(); return; }
  const unique = [...new Set((logins || []).map((l) => String(l || '').toLowerCase()).filter(Boolean))];
  if (!unique.length) { notifyClipsRefreshDone(); return; }
  clipsLimitedRefreshInFlight = true;
  try {
    const range = clipsWeekRange(Math.max(0, Math.min(CLIPS_MAX_OFFSET_WEEKS, Math.floor(Number(offsetWeeks) || 0))));
    const endMs = mode === 'new' ? (range.offset === 0 ? Date.now() + 1000 : range.endMs) : range.endMs;
    const startMs = mode === 'new' ? endMs - 24 * 60 * 60 * 1000 : range.startMs;
    const accessToken = await tracker.ensureAccessToken({ interactive: false }).catch(() => null);
    if (!accessToken || (await isRateLimited())) return;
    const scores = await clipsActivityScores(unique, range);
    const activityOrdered = orderByClipsActivity(unique, scores);
    const syncObj = await tracker.read([STORAGE.clipsSync]);
    const sync = syncObj[STORAGE.clipsSync] || {};
    const weekEntry = (await readClipsWeeks([range.key]))[range.key]?.byLogin || {};
    const missing = activityOrdered.filter((login) => !weekEntry[login]);
    const ordered = missing.length ? [...missing, ...activityOrdered.filter((login) => weekEntry[login])] : activityOrdered;
    const cursorKey = `${mode}:${range.key}`;
    let index = missing.length ? 0 : Number(sync[cursorKey] || 0) % ordered.length;
    const fetchedByLogin = new Map();
    let total = 0;
    let scanned = 0;
    while (total < 30 && scanned < Math.min(30, unique.length)) {
      if (await isRateLimited()) break;
      const batch = [];
      for (let i = 0; i < 3 && scanned + batch.length < Math.min(30, unique.length); i++) {
        batch.push(ordered[(index + scanned + batch.length) % ordered.length]);
      }
      const results = await Promise.all(batch.map(async (login) => {
        const wm = Number(weekEntry[login]?.wm || 0);
        const fetchStart = mode === 'new' && wm > startMs ? Math.max(startMs, wm - CLIPS_WM_OVERLAP_MS) : startMs;
        const clips = await fetchClipsPaged(login, accessToken, fetchStart, endMs, 10, 'user');
        return { login, clips };
      }));
      results.forEach(({ login, clips }) => {
        scanned++;
        if (Array.isArray(clips) && clips.length) {
          fetchedByLogin.set(login, clips);
          total += clips.length;
        }
      });
    }
    sync[cursorKey] = (index + scanned) % ordered.length;
    sync.progress = { mode, weekKey: range.key, scanned, total: ordered.length, updatedAt: Date.now() };
    await tracker.write({ [STORAGE.clipsSync]: sync });
    if (fetchedByLogin.size) {
      const cache = await readClipsWeeks([range.key]);
      if (!cache[range.key]) cache[range.key] = { attempt: 0, byLogin: {} };
      cache[range.key].byLogin = cache[range.key].byLogin || {};
      fetchedByLogin.forEach((clips, login) => {
        const prev = cache[range.key].byLogin[login];
        const prevClips = prev?.clips || [];
        const wasComplete = Boolean(prev && prev.v === CLIPS_CACHE_VERSION && !prev.partial);
        const notTruncated = clips.length < 10;
        const complete = wasComplete || (mode === 'hot' && notTruncated);
        cache[range.key].byLogin[login] = {
          ts: complete ? Date.now() : Number(prev?.ts || 0),
          wm: notTruncated ? Math.max(Number(prev?.wm || 0), mode === 'new' ? Date.now() : range.endMs) : Number(prev?.wm || 0),
          v: CLIPS_CACHE_VERSION,
          ...(complete ? {} : { partial: true }),
          clips: mergeClipsById(prevClips, clips).map(slimClip)
        };
      });
      await writeClipsWeek(range.key, cache[range.key]);
    }
  } catch (_) {
  } finally {
    clipsLimitedRefreshInFlight = false;
    try {
      const p = chrome.runtime.sendMessage({ type: 'insights:update' });
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch (_) {}
    notifyClipsRefreshDone();
  }
}
const clipsLatestInFlight = new Set();
const clipsLatestPending = new Map();
function refreshClipsLatestInBackground(logins, offsetWeeks = 0, force = false, latestRange = '30d') {
  const selected = Math.max(0, Math.min(CLIPS_MAX_OFFSET_WEEKS, Math.floor(Number(offsetWeeks) || 0)));
  const guardKey = `${selected}:${normalizeClipsLatestRange(latestRange)}:${force ? 'force' : 'auto'}`;
  if (clipsLatestInFlight.has(guardKey)) {
    const pending = clipsLatestPending.get(guardKey) || { logins: [], offsetWeeks: selected, force, latestRange };
    pending.logins = [...new Set([...pending.logins, ...(logins || []).map((l) => String(l || '').toLowerCase()).filter(Boolean)])];
    clipsLatestPending.set(guardKey, pending);
    return;
  }
  clipsLatestInFlight.add(guardKey);
  (async () => {
    const offsets = clipsLatestWeekOffsets(clipsWeekRange(selected), latestRange);
    for (let i = 0; i < offsets.length; i++) {
      const syncObj = await tracker.read([STORAGE.clipsSync]);
      const sync = syncObj[STORAGE.clipsSync] || {};
      sync.latest = { offsetWeeks: offsets[i], index: i, total: offsets.length, updatedAt: Date.now() };
      await tracker.write({ [STORAGE.clipsSync]: sync });
      await refreshClipsWeekInBackground(logins, offsets[i], force, i === offsets.length - 1);
    }
    if (force && !offsets.length) notifyClipsRefreshDone();
  })().catch(() => { if (force) notifyClipsRefreshDone(); }).finally(() => {
    clipsLatestInFlight.delete(guardKey);
    const pending = clipsLatestPending.get(guardKey);
    if (pending) { clipsLatestPending.delete(guardKey); refreshClipsLatestInBackground(pending.logins, pending.offsetWeeks, pending.force, pending.latestRange); }
  });
}
let insightsExtrasInFlight = null;
let extrasPendingLogins = new Set();
let extrasPendingClips = false;
let extrasActiveLogins = new Set();
const FOLLOWER_FAIL_COOLDOWN_MS = 60 * 60 * 1000;
const EXTRAS_STEP_GAP_MS = 350;
function refreshInsightsExtrasInBackground(logins, includeClips = true) {
  const unique = [...new Set((logins || []).map((l) => String(l || '').toLowerCase()).filter(Boolean))];
  if (!unique.length) return;
  if (insightsExtrasInFlight) {
    unique.forEach((login) => { if (!extrasActiveLogins.has(login)) extrasPendingLogins.add(login); });
    if (includeClips) extrasPendingClips = true;
    return;
  }
  extrasActiveLogins = new Set(unique);
  insightsExtrasInFlight = (async () => {
    const today = followerDayKey();
    const now = Date.now();
    const obj = await tracker.read([STORAGE.followerHistory]);
    const followerHistory = obj[STORAGE.followerHistory] || {};
    const attemptObj = await chrome.storage.local.get(['tsn_follower_attempt']);
    const followerAttempt = attemptObj.tsn_follower_attempt || {};
    Object.keys(followerAttempt).forEach((login) => {
      if (now - Number(followerAttempt[login] || 0) > 7 * 24 * 60 * 60 * 1000) delete followerAttempt[login];
    });
    const favObj = await chrome.storage.local.get(['tsn_favorites']).catch(() => ({}));
    const favMap = favObj.tsn_favorites || {};
    const needFollowers = unique.filter((login) =>
      followerHistory[login]?.days?.[today] === undefined &&
      now - Number(followerAttempt[login] || 0) >= FOLLOWER_FAIL_COOLDOWN_MS)
      .sort((a, b) => Number(Boolean(favMap[b])) - Number(Boolean(favMap[a])));
    if (!needFollowers.length || (await isRateLimited())) return;
    const accessToken = await tracker.ensureAccessToken({ interactive: false }).catch(() => null);
    if (!accessToken) return;
    const notifyUpdate = () => {
      try {
        const p = chrome.runtime.sendMessage({ type: 'insights:update' });
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch (_) {}
    };
    for (let i = 0; i < needFollowers.length; i++) {
      await waitForScheduleRefresh();
      if (await isRateLimited()) break;
      const login = needFollowers[i];
      const total = await fetchFollowerTotal(login, accessToken);
      if (total !== null) {
        if (!followerHistory[login]) followerHistory[login] = { days: {} };
        followerHistory[login].days[today] = total;
        const cutoff = followerDayKey(now - 90 * 24 * 60 * 60 * 1000);
        Object.keys(followerHistory[login].days).forEach((day) => {
          if (day < cutoff) delete followerHistory[login].days[day];
        });
        delete followerAttempt[login];
        await tracker.write({ [STORAGE.followerHistory]: followerHistory });
        await storageLocalSet({ tsn_follower_attempt: followerAttempt });
        notifyUpdate();
      } else if (!(await isRateLimited())) {
        followerAttempt[login] = Date.now();
        await storageLocalSet({ tsn_follower_attempt: followerAttempt });
      }
      if (i < needFollowers.length - 1) await new Promise((resolve) => setTimeout(resolve, EXTRAS_STEP_GAP_MS));
    }
    notifyUpdate();
  })().catch(() => {}).finally(() => {
    insightsExtrasInFlight = null;
    extrasActiveLogins = new Set();
    if (extrasPendingLogins.size) {
      const pending = [...extrasPendingLogins];
      const withClips = extrasPendingClips;
      extrasPendingLogins = new Set();
      extrasPendingClips = false;
      refreshInsightsExtrasInBackground(pending, withClips);
    }
  });
}
function followerSummary(historyEntry, rangeDays) {
  const days = historyEntry?.days || {};
  const keys = Object.keys(days).sort();
  if (!keys.length) return { followerTotal: null, followerDelta: null, followerDays: 0 };
  const latest = days[keys[keys.length - 1]];
  const cutoff = followerDayKey(Date.now() - rangeDays * 24 * 60 * 60 * 1000);
  const baseKey = keys.filter((day) => day <= cutoff).pop() || (keys.length > 1 ? keys[0] : null);
  return {
    followerTotal: latest,
    followerDelta: baseKey && baseKey !== keys[keys.length - 1] ? latest - days[baseKey] : null,
    followerDays: keys.length
  };
}

function mergeSessions(tracked, vodSessions) {
  const merged = [...(vodSessions || [])];
  (tracked || []).forEach((session) => {
    if (!session?.start) return;
    const duplicated = merged.some((vod) => Math.abs(vod.start - session.start) < 30 * 60000);
    if (!duplicated) merged.push(session);
  });
  return merged.sort((a, b) => a.start - b.start);
}

function formatPatternText(hours) {
  if (!hours?.length) return '';
  const fmt = (h) => `${String(h).padStart(2, '0')}:00`;
  const range = hours.length === 1 ? fmt(hours[0]) : `${fmt(hours[0])}–${fmt(hours[hours.length - 1])}`;
  return tsnI18n('proPatternEstimate', [range]);
}

function isoWeekMondayMs(weekKey) {
  const m = /^(\d{4})-W(\d{2})$/.exec(String(weekKey || ''));
  if (!m) return null;
  const jan4 = Date.UTC(Number(m[1]), 0, 4);
  const day = new Date(jan4).getUTCDay() || 7;
  const firstMonday = jan4 - (day - 1) * 86400000;
  return firstMonday + (Number(m[2]) - 1) * 7 * 86400000;
}


async function deleteInsightsChannelData(id) {
  const obj = await tracker.read([STORAGE.viewerHistory, STORAGE.streamSessions, STORAGE.vodSessions, STORAGE.watchStats, STORAGE.followerHistory, STORAGE.scheduleCache, STORAGE.scheduleSegments]);
  const history = obj[STORAGE.viewerHistory] || {};
  const sessions = obj[STORAGE.streamSessions] || {};
  const vodSessions = obj[STORAGE.vodSessions] || {};
  const watchStats = obj[STORAGE.watchStats] || {};
  const followerHistory = obj[STORAGE.followerHistory] || {};
  const scheduleCache = obj[STORAGE.scheduleCache] || {};
  const scheduleSegments = obj[STORAGE.scheduleSegments] || {};
  delete history[id]; delete sessions[id]; delete vodSessions[id];
  delete followerHistory[id];
  delete scheduleCache[id]; delete scheduleSegments[id];
  Object.values(watchStats).forEach((week) => { if (week && typeof week === 'object') delete week[id]; });
  await tracker.write({
    [STORAGE.viewerHistory]: history, [STORAGE.streamSessions]: sessions,
    [STORAGE.vodSessions]: vodSessions, [STORAGE.watchStats]: watchStats,
    [STORAGE.followerHistory]: followerHistory, [STORAGE.scheduleCache]: scheduleCache,
    [STORAGE.scheduleSegments]: scheduleSegments
  });
  const weekKeys = [];
  for (let offset = 0; offset <= CLIPS_CACHE_MAX_OFFSET_WEEKS; offset++) weekKeys.push(clipsWeekRange(offset).key);
  const clipsWeeks = await readClipsWeeks(weekKeys);
  for (const key of weekKeys) {
    const week = clipsWeeks[key];
    if (week?.byLogin && week.byLogin[id]) {
      delete week.byLogin[id];
      await writeClipsWeek(key, week);
    }
  }
}


let lastInsightsFollowSyncAt = 0;
let insightsFollowSyncInFlight = null;
async function syncFollowedForInsights() {
  if (insightsFollowSyncInFlight) return insightsFollowSyncInFlight;
  if (Date.now() - lastInsightsFollowSyncAt < 10000) return false;
  insightsFollowSyncInFlight = (async () => {
    try {
      const settingsObj = await tracker.read([STORAGE.settings]);
      if (!settingsObj[STORAGE.settings]?.autoFollow) return false;
      const accessToken = await tracker.getAccessToken().catch(() => null);
      if (!accessToken) return false;
      if (await isRateLimited()) { lastInsightsFollowSyncAt = Date.now(); return false; }
      const followedChannels = await tracker.getFollowedChannels(accessToken, { force: true, fallbackOnNetworkError: false, priority: 'channels' });
      lastInsightsFollowSyncAt = Date.now();
      const followedUsernames = followedChannels.map((c) => String(c.username || '').toLowerCase()).filter(Boolean);
      const existingData = await tracker.getChannelsWithData();
      const existing = existingData.map((c) => String(c?.username || c || '').toLowerCase()).filter(Boolean);
      const newChannels = followedUsernames.filter((c) => !existing.includes(c));
      const removedChannels = existing.filter((c) => !followedUsernames.includes(c));
      if (!newChannels.length && !removedChannels.length) return false;
      const notificationData = await tracker.read([STORAGE.notificationSettings]);
      const updatedNotificationSettings = { ...(notificationData[STORAGE.notificationSettings] || {}) };
      newChannels.forEach((c) => { if (updatedNotificationSettings[c] === undefined) updatedNotificationSettings[c] = false; });
      removedChannels.forEach((c) => { delete updatedNotificationSettings[c]; });
      await tracker.setChannelsWithData(followedChannels);
      await tracker.write({ [STORAGE.notificationSettings]: updatedNotificationSettings });
      chrome.runtime.sendMessage({ type: 'insights:update' }).catch(() => {});
      performPollAndBroadcast().catch(() => {});
      return true;
    } catch (_) { return false; }
    finally { insightsFollowSyncInFlight = null; }
  })();
  return insightsFollowSyncInFlight;
}

async function buildInsights(rangeDays = 7, offsetWeeks = 0, weeklyOffsetWeeks = 0, clipsOffsetWeeks = 0, clipsSortMode = 'hot', clipsLatestRangeInput = '30d', wantClips = true) {
  const range = [7, 14, 30, 90].includes(rangeDays) ? rangeDays : 7;
  const maxOffset = Math.max(0, Math.floor((90 - range) / 7));
  const offset = Math.max(0, Math.min(maxOffset, Math.floor(Number(offsetWeeks) || 0)));
  const weeklyOffset = Math.max(0, Math.min(13, Math.floor(Number(weeklyOffsetWeeks) || 0)));
  const rangeMs = range * 24 * 60 * 60 * 1000;
  const clipsRange = clipsWeekRange(Math.max(0, Math.min(CLIPS_MAX_OFFSET_WEEKS, Math.floor(Number(clipsOffsetWeeks) || 0))));
  const normalizedClipsLatestRange = normalizeClipsLatestRange(clipsLatestRangeInput);
  const clipsLatest = clipsLatestRange(clipsRange, normalizedClipsLatestRange);
  const clipsLatestOffsets = clipsLatestWeekOffsets(clipsRange, normalizedClipsLatestRange);
  const readKeys = [STORAGE.watchStats, STORAGE.cachedStreams, STORAGE.channels, STORAGE.kickChannels, STORAGE.settings];
  if (!wantClips) readKeys.push(STORAGE.viewerHistory, STORAGE.streamSessions, STORAGE.followerHistory);
  const obj = await tracker.read(readKeys);
  const followerHistory = obj[STORAGE.followerHistory] || {};
  const clipsWeekCache = wantClips
    ? await readClipsWeeks((clipsSortMode === 'new' ? clipsLatestOffsets : [clipsRange.offset]).map((offset) => clipsWeekRange(offset).key))
    : {};
  const history = obj[STORAGE.viewerHistory] || {};
  const sessions = obj[STORAGE.streamSessions] || {};
  const watchStats = obj[STORAGE.watchStats] || {};
  const channelEntries = (Array.isArray(obj[STORAGE.channels]) ? obj[STORAGE.channels] : [])
    .map((c) => ({
      login: String(c?.username || c?.login || c || '').toLowerCase(),
      displayName: String(c?.displayName || c?.display_name || '')
    }))
    .filter((c) => /^[a-z0-9_]{1,30}$/.test(c.login));
  const channelLogins = channelEntries.map((c) => c.login);
  const kickSlugs = (Array.isArray(obj[STORAGE.kickChannels]) ? obj[STORAGE.kickChannels] : [])
    .map((s) => String(s || '').toLowerCase())
    .filter((slug) => /^[a-z0-9_]{1,30}$/.test(slug));
  const vodLogins = [...new Set([
    ...channelLogins,
    ...Object.keys(history).filter((id) => !id.startsWith('kick:')),
    ...Object.keys(sessions).filter((id) => !id.startsWith('kick:'))
  ])];
  const vodCache = wantClips ? { map: {}, hasStale: false } : await readVodSessionsCache(vodLogins);
  const vodMap = vodCache.map;
  if (vodCache.hasStale) refreshVodSessionsInBackground(vodLogins);
  refreshInsightsExtrasInBackground(channelLogins, false);
  if (wantClips) {
    if (clipsSortMode === 'new') refreshClipsLatestInBackground(channelLogins, clipsRange.offset, false, normalizedClipsLatestRange);
    else refreshClipsWeekInBackground(channelLogins, clipsRange.offset);
  }
  const scheduleMap = {};
  const cached = Array.isArray(obj[STORAGE.cachedStreams]) ? obj[STORAGE.cachedStreams] : [];
  const nameById = {};
  const avatarById = {};
  const liveById = {};
  cached.forEach((item) => {
    const login = String(item?.username || '').toLowerCase();
    if (!login) return;
    const id = item.platform === 'kick' ? `kick:${login}` : login;
    nameById[id] = item.channel?.display_name || item.displayName || login;
    if (item.channel?.profile_image_url) avatarById[id] = item.channel.profile_image_url;
    if (item.channel) liveById[id] = Number(item.viewers || 0);
  });
  channelEntries.forEach((c) => {
    if (c.displayName && !nameById[c.login]) nameById[c.login] = c.displayName;
  });
  const infoCacheObj = await chrome.storage.local.get([STORAGE.userInfoCache, STORAGE.userIdCache]);
  const infoCache = infoCacheObj[STORAGE.userInfoCache] || {};
  Object.entries(infoCache).forEach(([login, info]) => {
    const data = info?.data || info;
    if (data?.profile_image_url && !avatarById[login]) avatarById[login] = data.profile_image_url;
    if (data?.display_name && !nameById[login]) nameById[login] = data.display_name;
  });
  Object.entries(infoCacheObj[STORAGE.userIdCache] || {}).forEach(([login, info]) => {
    if (info?.profile_image_url && !avatarById[login]) avatarById[login] = info.profile_image_url;
    if (info?.display_name && !nameById[login]) nameById[login] = info.display_name;
  });
  let userInfos = {};
  try {
    const weekIdsForAvatar = Object.keys(watchStats[insightsWeekKey(new Date(Date.now() - weeklyOffset * 7 * 24 * 60 * 60 * 1000))] || {}).filter((id) => !id.startsWith('_') && !id.startsWith('kick:') && /^[a-z0-9_]{1,30}$/.test(id));
    const nowMs = Date.now();
    const fetchLogins = [...new Set([...weekIdsForAvatar, ...channelLogins])]
      .filter((login) => !avatarById[login] && nowMs - Number(insightsAvatarAttempted.get(login) || 0) > 10 * 60 * 1000);
    const accessToken = fetchLogins.length ? await tracker.ensureAccessToken({ interactive: false }).catch(() => null) : null;
    if (accessToken && fetchLogins.length) {
      fetchLogins.forEach((login) => insightsAvatarAttempted.set(login, nowMs));
      tracker.getUserIds(fetchLogins, accessToken, 'normal').then((late) => {
        if (late && Object.keys(late).length) chrome.runtime.sendMessage({ type: 'insights:update' }).catch(() => {});
      }).catch(() => {});
    }
  } catch (_) {}
  Object.entries(userInfos).forEach(([login, info]) => {
    if (info?.profile_image_url && !avatarById[login]) avatarById[login] = info.profile_image_url;
    if (info?.display_name && !nameById[login]) nameById[login] = info.display_name;
  });

  const weekKey = insightsWeekKey(new Date(Date.now() - weeklyOffset * 7 * 24 * 60 * 60 * 1000));
  const week = watchStats[weekKey] || {};
  const watchMinOf = (v) => Math.round((Number(v?.watchMs || 0) + Number(v?.audioMs || 0)) / 60000);

  const now = Date.now();
  const nowHour = Math.floor(now / 3600000);
  const winEndDate = new Date(now); winEndDate.setHours(0,0,0,0);
  let winStartDate;
  if (range === 7) {
    const dow = winEndDate.getDay() || 7;
    winStartDate = new Date(winEndDate); winStartDate.setDate(winStartDate.getDate() - (dow - 1) - offset * 7);
    winEndDate.setTime(winStartDate.getTime()); winEndDate.setDate(winEndDate.getDate() + 6);
  } else {
    winEndDate.setDate(winEndDate.getDate() - offset * 7);
    winStartDate = new Date(winEndDate); winStartDate.setDate(winStartDate.getDate() - (range - 1));
  }
  const winStartMs = winStartDate.getTime();
  const winEndMs = Math.min(now + 1, winEndDate.getTime() + 86400000);
  const seriesStartHour = Math.floor(winStartMs / 3600000);
  const seriesEndHour = Math.min(nowHour, Math.floor((winEndDate.getTime() + 86400000 - 1) / 3600000));
  const ids = new Set([
    ...channelLogins,
    ...kickSlugs.map((slug) => `kick:${slug}`),
    ...Object.keys(history),
    ...Object.keys(sessions),
    ...vodLogins.filter((login) => (vodMap[login] || []).length > 0)
  ]);
  const channels = [];
  ids.forEach((id) => {
    const buckets = history[id] || {};
    const series = [];
    let peak = 0;
    let sum = 0;
    let count = 0;
    for (let h = wantClips ? seriesEndHour + 1 : seriesStartHour; h <= seriesEndHour; h++) {
      const v = buckets[String(h)];
      if (v === undefined) {
        series.push(null);
      } else {
        series.push(v);
        peak = Math.max(peak, v);
        sum += v;
        count++;
      }
    }
    const list = wantClips ? [] : id.startsWith('kick:')
      ? (sessions[id] || [])
      : mergeSessions(sessions[id] || [], vodMap[id] || []);
    const closed = list.filter((x) => x.end && x.end > x.start && x.start >= winStartMs && x.start < winEndMs);
    const avgSessionMin = closed.length
      ? Math.round(closed.reduce((acc, x) => acc + (x.end - x.start), 0) / closed.length / 60000)
      : null;
    const sessionsWeek = list.filter((x) => x.start >= now - 7 * 24 * 60 * 60 * 1000).length;
    const sessionsRange = list.filter((x) => x.start >= winStartMs && x.start < winEndMs).length;
    channels.push({
      id,
      name: nameById[id] || id.replace(/^kick:/, ''),
      avatar: avatarById[id] || '',
      live: id in liveById,
      viewers: liveById[id] || 0,
      platform: id.startsWith('kick:') ? 'kick' : 'twitch',
      tracked: id.startsWith('kick:') ? kickSlugs.includes(id.slice(5)) : channelLogins.includes(id),
      peak,
      avg: count ? Math.round(sum / count) : 0,
      series,
      seriesStartHour,
      typicalHours: wantClips ? [] : computePatternHours(list),
      weekdayPattern: wantClips ? [] : computeWeekdayPattern(list),
      schedule: [],
      scheduleReliability: null,
      avgSessionMin,
      watchMin: range === 7 ? watchMinOf((watchStats[insightsWeekKey(winStartDate)] || {})[id]) : Object.entries(watchStats).reduce((acc, [wk, wv]) => {
        const monday = isoWeekMondayMs(wk);
        if (monday === null || monday >= winEndMs || monday + 7 * 86400000 <= winStartMs) return acc;
        return acc + watchMinOf(wv?.[id]);
      }, 0),
      sessionsWeek,
      sessionsRange,
      ...(wantClips || id.startsWith('kick:') ? { followerTotal: null, followerDelta: null, followerDays: 0 } : followerSummary(followerHistory[id], range)),
      lastStart: list.length ? Math.max(...list.map((x) => x.start)) : null
    });
  });
  channels.sort((a, b) => (Number(b.live) - Number(a.live)) || (b.peak - a.peak) || a.name.localeCompare(b.name));

  const weeklyTop = Object.entries(week)
    .filter(([id]) => !id.startsWith('_'))
    .map(([id, v]) => ({ id, name: nameById[id] || id.replace(/^kick:/, ''), avatar: avatarById[id] || '', watchMin: watchMinOf(v), tracked: id.startsWith('kick:') ? kickSlugs.includes(id.slice(5)) : channelLogins.includes(id) }))
    .filter((x) => x.watchMin > 0)
    .sort((a, b) => b.watchMin - a.watchMin)
    .slice(0, 30);
  const totalWatchMin = Object.entries(week).filter(([id]) => !id.startsWith('_')).reduce((acc, [, v]) => acc + watchMinOf(v), 0);
  const watchChannelCount = Object.entries(week).filter(([id, v]) => !id.startsWith('_') && watchMinOf(v) > 0).length;

  const prevWeekKey = insightsWeekKey(new Date(now - (weeklyOffset + 1) * 7 * 24 * 60 * 60 * 1000));
  const prevWeek = watchStats[prevWeekKey] || {};
  const prevTotalWatchMin = Object.entries(prevWeek).filter(([id]) => !id.startsWith('_')).reduce((acc, [, v]) => acc + watchMinOf(v), 0);
  const hoursMap = week._hours || {};
  let peakHour = null;
  let peakHourMs = 0;
  Object.entries(hoursMap).forEach(([h, ms]) => {
    if (Number(ms) > peakHourMs) { peakHourMs = Number(ms); peakHour = Number(h); }
  });
  const weekStart = (() => {
    const d = new Date(now - weeklyOffset * 7 * 24 * 60 * 60 * 1000);
    const day = d.getDay() || 7;
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - (day - 1));
    return d.getTime();
  })();

  const clipsChannelLogins = channelLogins;
  const clipsLatestList = wantClips && clipsSortMode === 'new' ? (() => {
    const seen = new Set();
    const list = [];
    clipsLatestOffsets.forEach((offset) => {
      const range = clipsWeekRange(offset);
      clipsChannelLogins.forEach((login) => {
        const cached = clipsWeekCache[range.key]?.byLogin?.[login]?.clips || [];
        cached.forEach((clip) => {
          const ms = clipCreatedMs(clip);
          if (!ms || ms < clipsLatest.startMs || ms >= clipsLatest.endMs) return;
          const dedupeKey = String(clip?.id || '');
          if (dedupeKey && seen.has(dedupeKey)) return;
          if (dedupeKey) seen.add(dedupeKey);
          list.push({ ...expandClip(clip, login), name: nameById[login] || login, avatar: avatarById[login] || '' });
        });
      });
    });
    return list.sort((a, b) => (Date.parse(b.createdAt || '') || 0) - (Date.parse(a.createdAt || '') || 0));
  })() : [];
  return {
    rangeDays: range,
    offsetWeeks: offset,
    windowStart: winStartMs,
    windowEnd: winEndDate.getTime(),
    channels: channels.slice(0, 300),
    weekly: {
      top: weeklyTop,
      totalWatchMin,
      watchChannelCount
    },
    clips: !wantClips ? [] : clipsChannelLogins.flatMap((login) => (clipsWeekCache[clipsRange.key]?.byLogin?.[login]?.clips || []).filter((clip) => {
      const ms = clipCreatedMs(clip);
      return ms >= clipsRange.startMs && ms < clipsRange.endMs;
    }).map((clip) => ({
      ...expandClip(clip, login),
      name: nameById[login] || login,
      avatar: avatarById[login] || ''
    }))).sort((a, b) => b.views - a.views),
    clipsLatest: clipsLatestList,
    clipsWeek: {
      offsetWeeks: clipsRange.offset,
      weekStart: clipsRange.startMs,
      weekEnd: clipsRange.endMs - 1,
      latestStart: clipsLatest.startMs,
      latestEnd: clipsLatest.endMs - 1,
      latestRange: normalizedClipsLatestRange,
      loading: wantClips && clipsChannelLogins.some((login) => !clipsWeekCache[clipsRange.key]?.byLogin?.[login]),
      latestLoading: wantClips && clipsLatestOffsets.some((offset) => {
        const range = clipsWeekRange(offset);
        return clipsChannelLogins.some((login) => !clipsWeekCache[range.key]?.byLogin?.[login]);
      })
    },
    report: {
      offsetWeeks: weeklyOffset,
      weekStart,
      weekEnd: weekStart + 7 * 24 * 60 * 60 * 1000 - 1,
      totalWatchMin,
      prevTotalWatchMin,
      watchChannelCount,
      peakHour,
      top: weeklyTop.slice(0, 5)
    }
  };
}

const SYNC_FILE_NAME = 'twitch-live-sync.json';
const SYNC_STATE_KEY = 'tsn_sync_state';
let syncInFlight = null;
let syncApplyingRemote = false;
let syncDebounceTimer = null;

function syncOptionsFromSettings(settings) {
  return {
    enabled: settings?.proSyncEnabled !== false,
    favorites: settings?.proSyncFavorites !== false,
    settings: settings?.proSyncSettings !== false,
    stats: settings?.proSyncStats !== false
  };
}

async function getSyncState() {
  const obj = await chrome.storage.local.get([SYNC_STATE_KEY]);
  const state = obj[SYNC_STATE_KEY] || {};
  return {
    sections: state.sections || {},
    lastSyncAt: Number(state.lastSyncAt || 0),
    lastDeviceId: String(state.lastDeviceId || ''),
    lastError: String(state.lastError || ''),
    lastHash: String(state.lastHash || ''),
    lastRemoteModified: String(state.lastRemoteModified || '')
  };
}

async function setSyncState(patch) {
  const state = await getSyncState();
  await storageLocalSet({ [SYNC_STATE_KEY]: { ...state, ...patch } });
}

async function findSyncFileId() {
  const q = `name='${SYNC_FILE_NAME}' and trashed=false`;
  const params = new URLSearchParams({
    q,
    fields: 'files(id,name,modifiedTime)',
    orderBy: 'modifiedTime desc',
    pageSize: '5',
    spaces: DRIVE_APPDATA_PARENT
  });
  const res = await driveApiFetch(`/files?${params}`, { interactive: false });
  const data = await res.json();
  return data?.files?.[0]?.id || '';
}

const SYNC_MIN_INTERVAL_MS = 5 * 60 * 1000;

async function findSyncFileMeta() {
  const q = `name='${SYNC_FILE_NAME}' and trashed=false`;
  const params = new URLSearchParams({
    q,
    fields: 'files(id,name,modifiedTime)',
    orderBy: 'modifiedTime desc',
    pageSize: '5',
    spaces: DRIVE_APPDATA_PARENT
  });
  const res = await driveApiFetch(`/files?${params}`, { interactive: false });
  const data = await res.json();
  const file = data?.files?.[0];
  return file ? { id: file.id || '', modifiedTime: String(file.modifiedTime || '') } : { id: '', modifiedTime: '' };
}

async function hashSyncPayload(text) {
  try {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch (_) {
    let h = 0;
    for (let i = 0; i < text.length; i++) h = ((h << 5) - h + text.charCodeAt(i)) | 0;
    return `fallback-${h}`;
  }
}

async function downloadSyncFile() {
  const id = await findSyncFileId();
  if (!id) return null;
  const res = await driveApiFetch(`/files/${encodeURIComponent(id)}?alt=media`, { interactive: false });
  const text = await res.text();
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (_) {
    return null;
  }
}

async function uploadSyncFile(payload) {
  const bodyText = JSON.stringify(payload);
  const id = await findSyncFileId();
  if (id) {
    await driveApiFetch(`https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(id)}?uploadType=media`, {
      interactive: false,
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: bodyText
    });
    return;
  }
  const boundary = `tsnsync${crypto.randomUUID().replace(/-/g, '')}`;
  const meta = JSON.stringify({ name: SYNC_FILE_NAME, mimeType: 'application/json', parents: [DRIVE_APPDATA_PARENT] });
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
    interactive: false,
    method: 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body: multipart
  });
}

function mergeWatchStats(localStats, remoteStats) {
  const merged = JSON.parse(JSON.stringify(localStats || {}));
  let changed = false;
  Object.entries(remoteStats || {}).forEach(([weekKey, weekData]) => {
    if (!weekData || typeof weekData !== 'object') return;
    if (!merged[weekKey]) { merged[weekKey] = {}; changed = true; }
    Object.entries(weekData).forEach(([id, v]) => {
      if (id === '_hours') {
        if (!merged[weekKey]._hours) merged[weekKey]._hours = {};
        Object.entries(v || {}).forEach(([h, ms]) => {
          const next = Math.max(Number(merged[weekKey]._hours[h] || 0), Number(ms || 0));
          if (next !== Number(merged[weekKey]._hours[h] || 0)) { merged[weekKey]._hours[h] = next; changed = true; }
        });
        return;
      }
      if (!merged[weekKey][id]) { merged[weekKey][id] = { audioMs: 0, opens: 0, watchMs: 0 }; changed = true; }
      ['watchMs', 'audioMs', 'opens'].forEach((field) => {
        const next = Math.max(Number(merged[weekKey][id][field] || 0), Number(v?.[field] || 0));
        if (next !== Number(merged[weekKey][id][field] || 0)) { merged[weekKey][id][field] = next; changed = true; }
      });
    });
  });
  return { merged, changed };
}

function mergeViewerHistory(localHist, remoteHist) {
  const merged = JSON.parse(JSON.stringify(localHist || {}));
  let changed = false;
  Object.entries(remoteHist || {}).forEach(([id, hours]) => {
    if (!hours || typeof hours !== 'object') return;
    if (!merged[id]) { merged[id] = {}; changed = true; }
    Object.entries(hours).forEach(([h, v]) => {
      const next = Math.max(Number(merged[id][h] || 0), Number(v || 0));
      if (next !== Number(merged[id][h] || 0)) { merged[id][h] = next; changed = true; }
    });
  });
  return { merged, changed };
}

function mergeSessionMaps(localSessions, remoteSessions) {
  const merged = JSON.parse(JSON.stringify(localSessions || {}));
  let changed = false;
  Object.entries(remoteSessions || {}).forEach(([id, list]) => {
    if (!Array.isArray(list)) return;
    if (!Array.isArray(merged[id])) { merged[id] = []; changed = true; }
    const byStart = new Map(merged[id].filter((x) => x && x.start).map((x) => [x.start, x]));
    list.forEach((item) => {
      if (!item || !item.start) return;
      const existing = byStart.get(item.start);
      if (!existing) {
        merged[id].push({ start: item.start, end: item.end || null });
        byStart.set(item.start, merged[id][merged[id].length - 1]);
        changed = true;
      } else if (!existing.end && item.end) {
        existing.end = item.end;
        changed = true;
      }
    });
    merged[id].sort((a, b) => a.start - b.start);
  });
  return { merged, changed };
}

async function runDriveSync(force = false) {
  if (syncInFlight) return syncInFlight;
  syncInFlight = (async () => {
    try {
      const license = await getProLicense();
      if (!isProUnlocked(license)) return { ok: false, error: 'pro_locked' };
      const settingsObj = await tracker.read([STORAGE.settings]);
      const settings = settingsObj[STORAGE.settings] || {};
      const opts = syncOptionsFromSettings(settings);
      if (!opts.enabled) return { ok: false, error: 'sync_disabled' };
      const authStatus = await getCloudDriveAuthStatus();
      if (!authStatus?.signedIn) return { ok: false, error: 'not_signed_in' };

      const deviceId = await getDeviceId();
      const state = await getSyncState();
      const nowMs = Date.now();
      if (!force && state.lastSyncAt && nowMs - state.lastSyncAt < SYNC_MIN_INTERVAL_MS) {
        scheduleDriveSyncSoon();
        return { ok: true, skipped: 'throttled', lastSyncAt: state.lastSyncAt };
      }
      const localObjEarly = await tracker.read([STORAGE.channels, STORAGE.kickChannels, STORAGE.watchStats, STORAGE.followDates, STORAGE.notificationSettings]);
      const localExtraEarly = await chrome.storage.local.get(['tsn_favorites', 'chatTranslationSettings', 'tsn_clips_excluded']);
      const { proSyncEnabled: _e, proSyncFavorites: _f, proSyncSettings: _s, proSyncStats: _t, ...syncableEarly } = settings;
      const localHash = await hashSyncPayload(JSON.stringify({
        favorites: opts.favorites ? { channels: localObjEarly[STORAGE.channels] || [], kickChannels: localObjEarly[STORAGE.kickChannels] || [], favorites: localExtraEarly.tsn_favorites || {}, followDates: localObjEarly[STORAGE.followDates] || {} } : null,
        settings: opts.settings ? { settings: syncableEarly, notificationSettings: localObjEarly[STORAGE.notificationSettings] || {}, chatTranslationSettings: localExtraEarly.chatTranslationSettings || {}, clipsExcluded: localExtraEarly.tsn_clips_excluded || {} } : null,
        stats: opts.stats ? (localObjEarly[STORAGE.watchStats] || {}) : null
      }));
      const meta = await findSyncFileMeta();
      if (!force && state.lastHash && localHash === state.lastHash && meta.modifiedTime && meta.modifiedTime === state.lastRemoteModified) {
        await setSyncState({ lastSyncAt: nowMs, lastError: '' });
        return { ok: true, skipped: 'unchanged', lastSyncAt: nowMs };
      }
      const remote = await downloadSyncFile();
      const remoteSections = remote?.sections || {};
      const localObj = await tracker.read([STORAGE.channels, STORAGE.kickChannels, STORAGE.watchStats, STORAGE.followDates, STORAGE.notificationSettings]);
      const localExtra = await chrome.storage.local.get(['tsn_favorites', 'chatTranslationSettings', 'tsn_clips_excluded']);
      const now = Date.now();
      const nextSections = { ...(remoteSections || {}) };
      let uploadNeeded = false;
      const applied = {};

      const localSection = (name, data) => ({
        updatedAt: Number(state.sections?.[name]?.updatedAt || 0),
        deviceId,
        data
      });

      if (opts.favorites) {
        const local = localSection('favorites', {
          channels: Array.isArray(localObj[STORAGE.channels]) ? localObj[STORAGE.channels] : [],
          kickChannels: Array.isArray(localObj[STORAGE.kickChannels]) ? localObj[STORAGE.kickChannels] : [],
          favorites: localExtra.tsn_favorites && typeof localExtra.tsn_favorites === 'object' ? localExtra.tsn_favorites : {},
          followDates: localObj[STORAGE.followDates] && typeof localObj[STORAGE.followDates] === 'object' ? localObj[STORAGE.followDates] : {}
        });
        const remoteSec = remoteSections.favorites;
        const localFavEmpty = !local.data.channels.length && !local.data.kickChannels.length && !Object.keys(local.data.favorites).length;
        const remoteFavHasData = !!(remoteSec?.data && ((remoteSec.data.channels || []).length || (remoteSec.data.kickChannels || []).length || Object.keys(remoteSec.data.favorites || {}).length));
        if (remoteSec && remoteSec.data && (Number(remoteSec.updatedAt || 0) > local.updatedAt || (localFavEmpty && remoteFavHasData) || (!state.lastSyncAt && remoteFavHasData))) {
          applied[STORAGE.channels] = Array.isArray(remoteSec.data.channels) ? remoteSec.data.channels : [];
          applied[STORAGE.kickChannels] = Array.isArray(remoteSec.data.kickChannels) ? remoteSec.data.kickChannels : [];
          if (remoteSec.data.favorites && typeof remoteSec.data.favorites === 'object') applied.tsn_favorites = remoteSec.data.favorites;
          if (remoteSec.data.followDates && typeof remoteSec.data.followDates === 'object') applied[STORAGE.followDates] = remoteSec.data.followDates;
          state.sections.favorites = { updatedAt: Number(remoteSec.updatedAt) };
        } else if (!remoteSec || local.updatedAt > Number(remoteSec.updatedAt || 0)) {
          nextSections.favorites = { ...local, updatedAt: Math.max(local.updatedAt, now) };
          state.sections.favorites = { updatedAt: nextSections.favorites.updatedAt };
          uploadNeeded = true;
        }
      }

      if (opts.settings) {
        const { proSyncEnabled, proSyncFavorites, proSyncSettings, proSyncStats, ...syncableSettings } = settings;
        const local = localSection('settings', {
          settings: syncableSettings,
          notificationSettings: localObj[STORAGE.notificationSettings] && typeof localObj[STORAGE.notificationSettings] === 'object' ? localObj[STORAGE.notificationSettings] : {},
          chatTranslationSettings: localExtra.chatTranslationSettings && typeof localExtra.chatTranslationSettings === 'object' ? localExtra.chatTranslationSettings : {}
        });
        const remoteSec = remoteSections.settings;
        const localSettingsEmpty = !Object.keys(syncableSettings).length && !Object.keys(local.data.notificationSettings).length;
        const remoteSettingsHasData = !!(remoteSec?.data && Object.keys(remoteSec.data.settings || remoteSec.data).length);
        if (remoteSec && remoteSec.data && (Number(remoteSec.updatedAt || 0) > local.updatedAt || (localSettingsEmpty && remoteSettingsHasData) || (!state.lastSyncAt && remoteSettingsHasData))) {
          const remoteSettings = remoteSec.data.settings && typeof remoteSec.data.settings === 'object' ? remoteSec.data.settings : remoteSec.data;
          applied[STORAGE.settings] = { ...remoteSettings, proSyncEnabled, proSyncFavorites, proSyncSettings, proSyncStats };
          if (remoteSec.data.notificationSettings && typeof remoteSec.data.notificationSettings === 'object') applied[STORAGE.notificationSettings] = remoteSec.data.notificationSettings;
          if (remoteSec.data.chatTranslationSettings && typeof remoteSec.data.chatTranslationSettings === 'object') applied.chatTranslationSettings = remoteSec.data.chatTranslationSettings;
          state.sections.settings = { updatedAt: Number(remoteSec.updatedAt) };
        } else if (!remoteSec || local.updatedAt > Number(remoteSec.updatedAt || 0)) {
          nextSections.settings = { ...local, updatedAt: Math.max(local.updatedAt, now) };
          state.sections.settings = { updatedAt: nextSections.settings.updatedAt };
          uploadNeeded = true;
        }
      }

      if (opts.settings) {
        const localExcluded = normalizeClipsExcluded(localExtra.tsn_clips_excluded);
        const remoteSec = remoteSections.clipsExcluded;
        const remoteExcluded = remoteSec?.data ? normalizeClipsExcluded(remoteSec.data.clipsExcluded ?? remoteSec.data) : null;
        const localUpdatedAt = Number(state.sections?.clipsExcluded?.updatedAt || 0);
        const remoteUpdatedAt = Number(remoteSec?.updatedAt || 0);
        const neverSynced = !state.sections?.clipsExcluded;
        if (remoteExcluded && neverSynced && Object.keys(localExcluded).length && JSON.stringify(localExcluded) !== JSON.stringify(remoteExcluded)) {
          const mergedExcluded = { ...remoteExcluded, ...localExcluded };
          applied.tsn_clips_excluded = mergedExcluded;
          nextSections.clipsExcluded = { updatedAt: now, deviceId, data: { clipsExcluded: mergedExcluded } };
          state.sections.clipsExcluded = { updatedAt: now };
          uploadNeeded = true;
        } else if (remoteExcluded && remoteUpdatedAt > localUpdatedAt) {
          applied.tsn_clips_excluded = remoteExcluded;
          state.sections.clipsExcluded = { updatedAt: remoteUpdatedAt };
        } else if (!remoteSec || localUpdatedAt > remoteUpdatedAt) {
          nextSections.clipsExcluded = { updatedAt: Math.max(localUpdatedAt, now), deviceId, data: { clipsExcluded: localExcluded } };
          state.sections.clipsExcluded = { updatedAt: nextSections.clipsExcluded.updatedAt };
          uploadNeeded = true;
        }
      }

      if (opts.stats) {
        const localStats = localObj[STORAGE.watchStats] || {};
        const remoteSec = remoteSections.stats;
        const remoteData = remoteSec?.data || {};
        const remoteWatchStats = remoteData.watchStats && typeof remoteData.watchStats === 'object' ? remoteData.watchStats : remoteData;
        const { merged, changed } = mergeWatchStats(localStats, remoteWatchStats || {});
        if (changed) applied[STORAGE.watchStats] = merged;
        const histObj = await tracker.read([STORAGE.viewerHistory, STORAGE.streamSessions, STORAGE.vodSessions]);
        const histMerged = mergeViewerHistory(histObj[STORAGE.viewerHistory] || {}, remoteData.viewerHistory || {});
        if (histMerged.changed) applied[STORAGE.viewerHistory] = histMerged.merged;
        const sessMerged = mergeSessionMaps(histObj[STORAGE.streamSessions] || {}, remoteData.streamSessions || {});
        if (sessMerged.changed) applied[STORAGE.streamSessions] = sessMerged.merged;
        const vodMerged = mergeSessionMaps(histObj[STORAGE.vodSessions] || {}, remoteData.vodSessions || {});
        if (vodMerged.changed) applied[STORAGE.vodSessions] = vodMerged.merged;
        const statsData = {
          watchStats: merged,
          viewerHistory: histMerged.merged,
          streamSessions: sessMerged.merged,
          vodSessions: vodMerged.merged
        };
        const mergedChangedRemote = JSON.stringify(statsData) !== JSON.stringify(remoteData);
        if (!remoteSec || mergedChangedRemote) {
          nextSections.stats = { updatedAt: now, deviceId, data: statsData };
          state.sections.stats = { updatedAt: now };
          uploadNeeded = true;
        }
      }

      if (Object.keys(applied).length) {
        syncApplyingRemote = true;
        try {
          await tracker.write(applied);
        } finally {
          syncApplyingRemote = false;
        }
      }
      if (uploadNeeded) {
        await uploadSyncFile({ v: 1, updatedAt: now, deviceId, sections: nextSections });
      }
      const finalObj = await tracker.read([STORAGE.channels, STORAGE.kickChannels, STORAGE.watchStats, STORAGE.followDates, STORAGE.notificationSettings]);
      const finalExtra = await chrome.storage.local.get(['tsn_favorites', 'chatTranslationSettings', 'tsn_clips_excluded']);
      const finalSettingsObj = await tracker.read([STORAGE.settings]);
      const { proSyncEnabled: _e2, proSyncFavorites: _f2, proSyncSettings: _s2, proSyncStats: _t2, ...syncableFinal } = finalSettingsObj[STORAGE.settings] || {};
      const finalHash = await hashSyncPayload(JSON.stringify({
        favorites: opts.favorites ? { channels: finalObj[STORAGE.channels] || [], kickChannels: finalObj[STORAGE.kickChannels] || [], favorites: finalExtra.tsn_favorites || {}, followDates: finalObj[STORAGE.followDates] || {} } : null,
        settings: opts.settings ? { settings: syncableFinal, notificationSettings: finalObj[STORAGE.notificationSettings] || {}, chatTranslationSettings: finalExtra.chatTranslationSettings || {}, clipsExcluded: finalExtra.tsn_clips_excluded || {} } : null,
        stats: opts.stats ? (finalObj[STORAGE.watchStats] || {}) : null
      }));
      const finalMeta = await findSyncFileMeta().catch(() => ({ modifiedTime: '' }));
      await setSyncState({ sections: state.sections, lastSyncAt: now, lastDeviceId: deviceId, lastError: '', lastHash: finalHash, lastRemoteModified: finalMeta.modifiedTime || '' });
      return { ok: true, lastSyncAt: now };
    } catch (e) {
      const message = String(e?.message || e);
      await setSyncState({ lastError: message }).catch(() => {});
      return { ok: false, error: message };
    }
  })().finally(() => { syncInFlight = null; });
  return syncInFlight;
}

async function scheduleDriveSyncSoon() {
  if (syncDebounceTimer) clearTimeout(syncDebounceTimer);
  let delay = 15000;
  try {
    const state = await getSyncState();
    const elapsed = Date.now() - Number(state.lastSyncAt || 0);
    if (state.lastSyncAt && elapsed < SYNC_MIN_INTERVAL_MS) {
      delay = Math.max(delay, SYNC_MIN_INTERVAL_MS - elapsed);
    }
  } catch (_) {}
  syncDebounceTimer = setTimeout(() => { runDriveSync().catch(() => {}); }, delay);
}

let proRevalidateInFlight = null;

async function maybeRevalidateProLicense(force = false) {
  if (proRevalidateInFlight) return proRevalidateInFlight;
  proRevalidateInFlight = (async () => {
  const license = await getProLicense();
  if (!license?.key) return;
  if (license.accountHash) {
    const currentHash = await getAccountHash();
    if (currentHash && currentHash !== license.accountHash) {
      await clearProLicense();
      return;
    }
  }
  if (!force && Date.now() - Number(license.lastValidatedAt || 0) < PRO_REVALIDATE_MS) return;
  const binding = await readProBinding(true);
  if (binding?.keyHash && binding.deviceId
    && binding.keyHash === await proKeyHash(license.key)
    && binding.deviceId !== await getDeviceId()) {
    await clearProLicense();
    await setProTakenOverMarker();
    return;
  }
  const result = await payhipVerifyLicense(license.key);
  if (result.state === 'valid' && Number(result.data?.uses || 0) <= 0) {
    await clearProLicense();
  } else if (result.state === 'valid') {
    await saveProLicense({ ...license, enabled: true, lastValidatedAt: Date.now() });
    await ensureProBinding();
  } else if (result.state === 'disabled' || result.state === 'invalid') {
    await saveProLicense({ ...license, enabled: false, lastValidatedAt: Date.now() });
  }
  })().finally(() => { proRevalidateInFlight = null; });
  return proRevalidateInFlight;
}

function parseProKeywords(raw) {
  return String(raw || '')
    .split(/[,，、\n]/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
    .slice(0, 50);
}

function parseHHMM(value, fallback) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(value || '').trim());
  if (!m) return fallback;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return fallback;
  return h * 60 + min;
}

function isInQuietHours(settings, date = new Date()) {
  if (!settings?.proQuietEnabled) return false;
  const start = parseHHMM(settings.proQuietStart, 23 * 60);
  const end = parseHHMM(settings.proQuietEnd, 8 * 60);
  if (start === end) return false;
  const now = date.getHours() * 60 + date.getMinutes();
  let inRange = false;
  let startDay = date.getDay();
  if (start < end) {
    inRange = now >= start && now < end;
  } else if (now >= start) {
    inRange = true;
  } else if (now < end) {
    inRange = true;
    startDay = (date.getDay() + 6) % 7;
  }
  if (!inRange) return false;
  const days = Array.isArray(settings.proQuietDays) ? settings.proQuietDays : [0, 1, 2, 3, 4, 5, 6];
  return days.includes(startDay);
}

function proDecisionFor(stream, settings, id, lastNotifiedAt = 0) {
  const always = Array.isArray(settings?.proAlwaysNotify) ? settings.proAlwaysNotify : [];
  const never = Array.isArray(settings?.proNeverNotify) ? settings.proNeverNotify : [];
  if (id && never.includes(id)) return { decision: 'suppress', reason: 'never' };
  if (id && always.includes(id)) return { decision: 'allow', reason: 'always' };
  if (settings?.proNotifyMode === 'whitelist') return { decision: 'suppress', reason: 'whitelist' };
  const haystack = `${stream?.channel?.status || ''} ${stream?.game || ''}`.toLowerCase();
  const excludeKeywords = parseProKeywords(settings?.proExcludeKeywords);
  if (settings?.proExcludeEnabled === true && excludeKeywords.length) {
    if (excludeKeywords.some((k) => haystack.includes(k))) return { decision: 'defer', reason: 'excluded' };
  }
  const keywords = parseProKeywords(settings?.proKeywords);
  const keywordsEnabled = settings?.proKeywordsEnabled !== undefined
    ? settings.proKeywordsEnabled === true
    : keywords.length > 0;
  if (keywordsEnabled && keywords.length) {
    if (!keywords.some((k) => haystack.includes(k))) return { decision: 'defer', reason: 'keywords' };
  }
  if (isInQuietHours(settings)) return { decision: 'defer', reason: 'quiet' };
  const threshold = Math.max(0, Math.floor(Number(settings?.proViewerThreshold) || 0));
  const thresholdEnabled = settings?.proThresholdEnabled !== undefined
    ? settings.proThresholdEnabled === true
    : threshold > 0;
  if (thresholdEnabled && threshold > 0 && Number(stream?.viewers || 0) < threshold) {
    return { decision: 'defer', reason: 'threshold' };
  }
  if (settings?.proCooldownEnabled === true && lastNotifiedAt > 0) {
    const startedAt = stream?.created_at ? new Date(stream.created_at).getTime() : 0;
    const cooldownMs = Math.max(1, Math.floor(Number(settings.proCooldownMin) || 30)) * 60000;
    if (startedAt > lastNotifiedAt && Date.now() - lastNotifiedAt < cooldownMs) {
      return { decision: 'suppress', reason: 'cooldown' };
    }
  }
  return { decision: 'allow', reason: 'ok' };
}

async function appendProLog(entry) {
  try {
    const obj = await chrome.storage.local.get([STORAGE.proDecisionLog]);
    const log = Array.isArray(obj[STORAGE.proDecisionLog]) ? obj[STORAGE.proDecisionLog] : [];
    log.unshift({ ts: Date.now(), ...entry });
    await storageLocalSet({ [STORAGE.proDecisionLog]: log.slice(0, 30) });
  } catch (_) {}
}

async function getTwitchUserIdCached(login, accessToken, priority = 'background') {
  const key = String(login || '').toLowerCase();
  if (!key) return null;
  const obj = await chrome.storage.local.get([STORAGE.userIdCache, STORAGE.userInfoCache]);
  const cache = obj[STORAGE.userIdCache] || {};
  const infoCache = obj[STORAGE.userInfoCache] || {};
  const entry = cache[key];
  const cachedId = typeof entry === 'string' ? entry : entry?.id;
  const entryTs = typeof entry === 'string' ? 0 : Number(entry?.ts || 0);
  const infoEntry = infoCache[key];
  const infoId = infoEntry?.data?.id || infoEntry?.id || null;
  const infoTs = Number(infoEntry?.ts || infoEntry?.data?.ts || 0);
  const now = Date.now();
  if (cachedId && now - entryTs < 30 * 24 * 60 * 60 * 1000) return cachedId;
  if (!cachedId && infoId && now - infoTs < 30 * 24 * 60 * 60 * 1000) return infoId;
  if (!cachedId && !infoId && entry?.notFound && now - entryTs < 24 * 60 * 60 * 1000) return null;
  if (await isRateLimited()) return cachedId || infoId || null;
  const res = await fetchWithRetry(`${TWITCH_API_BASE}/users?login=${encodeURIComponent(key)}`, {
    headers: { 'Authorization': `Bearer ${accessToken}`, 'Client-Id': TWITCH_CLIENT_ID }
  }, 'user lookup (pro)', { maxAttempts: 2, priority }).catch(() => null);
  if (!res) return cachedId || infoId || null;
  if (res.status === 429) {
    await noteRateLimit(res);
    return cachedId || infoId || null;
  }
  if (!res.ok) return cachedId || infoId || null;
  const data = await res.json().catch(() => null);
  const user = data?.data?.[0];
  const id = user?.id || null;
  if (id) {
    cache[key] = { id, profile_image_url: user.profile_image_url || '', display_name: user.display_name || '', ts: Date.now() };
    infoCache[key] = { id, login: user.login || key, display_name: user.display_name || '', description: user.description || '', profile_image_url: user.profile_image_url || '', ts: Date.now() };
    await storageLocalSet({ [STORAGE.userIdCache]: cache, [STORAGE.userInfoCache]: infoCache });
    return id;
  }
  if (!cachedId && !infoId) {
    cache[key] = { id: null, notFound: true, ts: Date.now() };
    await storageLocalSet({ [STORAGE.userIdCache]: cache });
  }
  return cachedId || infoId || null;
}

async function getNextStreamSchedule(login) {
  const key = String(login || '').toLowerCase();
  if (!key) return { nextStart: null };
  const obj = await chrome.storage.local.get([STORAGE.scheduleCache]);
  const cache = obj[STORAGE.scheduleCache] || {};
  const hit = cache[key];
  if (hit && Date.now() - Number(hit.ts || 0) < SCHEDULE_CACHE_MS) {
    return { nextStart: hit.nextStart || null, title: hit.title || '' };
  }
  if (await isRateLimited()) return { nextStart: hit?.nextStart || null, title: hit?.title || '' };
  const accessToken = await tracker.ensureAccessToken({ interactive: false });
  if (!accessToken) return { nextStart: hit?.nextStart || null, title: hit?.title || '' };
  const userId = await getTwitchUserIdCached(key, accessToken, 'user');
  let nextStart = null;
  let title = '';
  let fetchOk = false;
  if (userId) {
    const res = await fetchWithTimeout(`${TWITCH_API_BASE}/schedule?broadcaster_id=${userId}&first=5`, {
      headers: { 'Authorization': `Bearer ${accessToken}`, 'Client-Id': TWITCH_CLIENT_ID }
    }, 12000, 'user').catch(() => null);
    if (res?.status === 429) await noteRateLimit(res);
    if (res?.ok) {
      fetchOk = true;
      const data = await res.json().catch(() => null);
      const segments = data?.data?.segments || [];
      const now = Date.now();
      const upcoming = segments
        .filter((seg) => seg && !seg.canceled_until && new Date(seg.end_time).getTime() > now)
        .sort((a, b) => new Date(a.start_time) - new Date(b.start_time))[0];
      if (upcoming) {
        nextStart = upcoming.start_time;
        title = upcoming.title || '';
      }
    }
  }
  if (!fetchOk) return { nextStart: hit?.nextStart || null, title: hit?.title || '' };
  cache[key] = { nextStart, title, ts: Date.now() };
  await storageLocalSet({ [STORAGE.scheduleCache]: cache });
  return { nextStart, title };
}

const SCHEDULE_SEGMENTS_CACHE_MS = 60 * 60 * 1000;

async function fetchScheduleSegments(login, accessToken, priority) {
  const key = String(login || '').toLowerCase();
  if (!key || !accessToken) return null;
  const userId = await getTwitchUserIdCached(key, accessToken, priority);
  if (!userId) return null;
  const fetchPage = async (params) => {
    if (await isRateLimited()) return null;
    const res = await fetchWithTimeout(`${TWITCH_API_BASE}/schedule?broadcaster_id=${userId}&first=25${params}`, {
      headers: { 'Authorization': `Bearer ${accessToken}`, 'Client-Id': TWITCH_CLIENT_ID }
    }, 12000, priority).catch(() => null);
    if (!res) return null;
    if (res.status === 429) { await noteRateLimit(res); return null; }
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    if (!data) return null;
    return { segments: data?.data?.segments || [], cursor: data?.pagination?.cursor || '' };
  };
  const now = Date.now();
  const from = new Date(now - 30 * 24 * 60 * 60 * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const pastSegs = [];
  let cursor = '';
  for (let page = 0; page < 4; page++) {
    const r = await fetchPage(`&start_time=${encodeURIComponent(from)}${cursor ? `&after=${encodeURIComponent(cursor)}` : ''}`);
    if (r === null) return null;
    pastSegs.push(...r.segments);
    cursor = r.cursor;
    if (!cursor || !r.segments.length) break;
    const lastStart = new Date(r.segments[r.segments.length - 1].start_time).getTime();
    if (Number.isFinite(lastStart) && lastStart > now) break;
  }
  const upcomingPage = await fetchPage('');
  if (upcomingPage === null) return null;
  const upcomingSegs = upcomingPage.segments;
  const seen = new Set();
  const segments = [...(pastSegs || []), ...(upcomingSegs || [])].filter((seg) => {
    if (!seg) return false;
    const id = seg.id || `${seg.start_time}|${seg.end_time}`;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
  const sortedSegs = segments
    .filter((seg) => !seg.canceled_until && new Date(seg.end_time).getTime() > now - 30 * 24 * 60 * 60 * 1000)
    .sort((a, b) => new Date(a.start_time) - new Date(b.start_time));
  return [...sortedSegs.filter((seg) => new Date(seg.end_time).getTime() <= now).slice(-60),
    ...sortedSegs.filter((seg) => new Date(seg.end_time).getTime() > now).slice(0, 30)]
    .map((seg) => ({
      start: seg.start_time,
      end: seg.end_time,
      title: seg.title || '',
      category: seg.category?.name || ''
    }));
}

function computeScheduleReliability(segments, ownSessions, vodSessions) {
  const now = Date.now();
  const windowStart = now - 30 * 24 * 60 * 60 * 1000;
  const normalize = (list) => (list || [])
    .filter((x) => x && Number.isFinite(x.start) && x.start <= now && (Number.isFinite(x.end) ? x.end : now) >= windowStart)
    .map((x) => ({ start: x.start, end: Number.isFinite(x.end) && x.end > x.start ? x.end : now }))
    .sort((a, b) => a.start - b.start);
  const own = normalize(ownSessions);
  const vod = normalize(vodSessions);
  if (!own.length || !vod.length) return null;
  const ownMerged = mergeSessions(own, vod);
  const trackingSince = ownMerged[0].start;
  const seenSeg = new Set();
  const past = (segments || []).filter((seg) => {
    const start = new Date(seg.start).getTime();
    const end = new Date(seg.end).getTime();
    if (!(end <= now && end > windowStart && start >= trackingSince - 60 * 60 * 1000)) return false;
    const k = `${seg.start}|${seg.end}`;
    if (seenSeg.has(k)) return false;
    seenSeg.add(k);
    return true;
  });
  if (past.length < 5) return null;
  const dayKey = (ts) => { const d = new Date(ts); return d.getFullYear() * 372 + d.getMonth() * 31 + d.getDate(); };
  const segmentDays = new Set(past.map((seg) => dayKey(new Date(seg.start).getTime())));
  if (segmentDays.size < 3) return null;
  const tolerance = 60 * 60 * 1000;
  let adhered = 0;
  const delays = [];
  past.forEach((seg) => {
    const start = new Date(seg.start).getTime();
    const end = new Date(seg.end).getTime();
    const hits = ownMerged.filter((x) => x.start <= end + tolerance && x.end >= start - tolerance);
    if (hits.length) {
      adhered++;
      const nearest = hits.reduce((a, b) => (Math.abs(b.start - start) < Math.abs(a.start - start) ? b : a));
      delays.push((nearest.start - start) / 60000);
    }
  });
  let medianDelayMin = null;
  if (delays.length >= 5) {
    const sorted = delays.slice().sort((a, b) => a - b);
    medianDelayMin = Math.round(sorted[Math.floor(sorted.length / 2)]);
  }
  return { rate: adhered / past.length, total: past.length, adhered, medianDelayMin };
}

function scheduleHiddenReason(ownSessions, vodSessions) {
  const now = Date.now();
  const windowStart = now - 30 * 24 * 60 * 60 * 1000;
  const hasRecent = (list) => (list || []).some((x) => x && Number.isFinite(x.start) && x.start <= now && (Number.isFinite(x.end) ? x.end : now) >= windowStart);
  const hasOwn = hasRecent(ownSessions);
  const hasVod = hasRecent(vodSessions);
  if (!hasVod && !hasOwn) return 'noVodNoRecord';
  if (!hasVod) return 'noVod';
  if (!hasOwn) return 'noRecord';
  return 'insufficient';
}

let scheduleRefreshInFlight = null;
let scheduleRefreshState = 'idle';
let scheduleRefreshBlockedUntil = 0;
let scheduleRefreshPendingLogins = new Set();
let scheduleRefreshPendingForce = false;
const insightsAvatarAttempted = new Map();

function scheduleCacheEntryStale(hit, now = Date.now()) {
  if (!hit || !Array.isArray(hit.segments)) return true;
  if ('futureTs' in hit || 'pastTs' in hit || 'futureRetryAt' in hit || 'pastRetryAt' in hit) return true;
  return now - Number(hit.ts || 0) >= SCHEDULE_SEGMENTS_CACHE_MS;
}

async function refreshScheduleSegmentsInBackground(logins, force = false) {
  if (scheduleRefreshInFlight) {
    (logins || []).forEach((login) => scheduleRefreshPendingLogins.add(String(login || '').toLowerCase()));
    scheduleRefreshPendingLogins.delete('');
    scheduleRefreshPendingForce = scheduleRefreshPendingForce || force;
    const current = scheduleRefreshInFlight;
    return force ? current.catch(() => {}).then(() => scheduleRefreshInFlight).then(() => {}) : current;
  }
  if (!force && Date.now() < scheduleRefreshBlockedUntil) return Promise.resolve();
  scheduleRefreshState = 'pending';
  scheduleRefreshInFlight = (async () => {
    try {
      const accessToken = await tracker.ensureAccessToken({ interactive: false });
      if (!accessToken) {
        scheduleRefreshState = 'blocked';
        scheduleRefreshBlockedUntil = Date.now() + 60000;
        return;
      }
      const obj = await chrome.storage.local.get([STORAGE.scheduleSegments]);
      const cache = obj[STORAGE.scheduleSegments] || {};
      const now = Date.now();
      const unique = [...new Set((logins || []).map((l) => String(l || '').toLowerCase()).filter(Boolean))];
      const stale = unique.filter((login) => force || scheduleCacheEntryStale(cache[login], now));
      if (!stale.length) {
        scheduleRefreshState = 'idle';
        scheduleRefreshBlockedUntil = 0;
        return;
      }
      if (await isRateLimited()) {
        scheduleRefreshState = 'blocked';
        scheduleRefreshBlockedUntil = Math.max(rateLimitedUntilCache, Date.now() + 5000);
        return;
      }
      const repairingSplitCache = stale.some((login) => {
        const hit = cache[login];
        return hit && ('futureTs' in hit || 'pastTs' in hit || 'futureRetryAt' in hit || 'pastRetryAt' in hit);
      });
      if (!force && !repairingSplitCache) {
        const attemptObj = await chrome.storage.local.get(['tsn_schedule_attempt']);
        const attemptAt = Number(attemptObj.tsn_schedule_attempt || 0);
        if (Date.now() - attemptAt < 30 * 60 * 1000) {
          scheduleRefreshState = 'blocked';
          scheduleRefreshBlockedUntil = attemptAt + 30 * 60 * 1000;
          return;
        }
      }
      await chrome.storage.local.set({ tsn_schedule_attempt: Date.now() });
      scheduleRefreshState = 'fetching';
      scheduleRefreshBlockedUntil = 0;
      for (const login of stale) {
        if (await isRateLimited()) break;
        const segments = await fetchScheduleSegments(login, accessToken, force ? 'user' : 'normal');
        if (segments !== null) {
          cache[login] = { segments, ts: Date.now() };
          await storageLocalSet({ [STORAGE.scheduleSegments]: cache });
          chrome.runtime.sendMessage({ type: 'insights:update' }).catch(() => {});
        }
      }
      chrome.runtime.sendMessage({ type: 'insights:update' }).catch(() => {});
    } catch (e) {
      scheduleRefreshState = 'idle';
      debugLog('schedule segments refresh failed', e);
    } finally {
      if (scheduleRefreshState === 'fetching') scheduleRefreshState = 'idle';
      scheduleRefreshInFlight = null;
      if (scheduleRefreshPendingLogins.size) {
        const pending = [...scheduleRefreshPendingLogins];
        const pendingForce = scheduleRefreshPendingForce;
        scheduleRefreshPendingLogins = new Set();
        scheduleRefreshPendingForce = false;
        refreshScheduleSegmentsInBackground(pending, pendingForce).catch(() => {});
      }
    }
  })();
  return scheduleRefreshInFlight;
}

async function readScheduleSegmentsCache(logins) {
  const obj = await chrome.storage.local.get([STORAGE.scheduleSegments]);
  const cache = obj[STORAGE.scheduleSegments] || {};
  const now = Date.now();
  const result = {};
  let hasStale = false;
  logins.forEach((login) => {
    const hit = cache[login];
    if (hit && Array.isArray(hit.segments)) {
      result[login] = hit.segments;
      if (scheduleCacheEntryStale(hit, now)) hasStale = true;
    } else {
      hasStale = true;
    }
  });
  if (hasStale) refreshScheduleSegmentsInBackground(logins);
  return { map: result, hasStale };
}

async function buildScheduleUpcoming() {
  const obj = await tracker.read([STORAGE.channels, STORAGE.streamSessions, STORAGE.cachedStreams, STORAGE.userInfoCache]);
  const logins = [...new Set((Array.isArray(obj[STORAGE.channels]) ? obj[STORAGE.channels] : [])
    .map((c) => String(typeof c === 'string' ? c : (c?.login || c?.username || '')).toLowerCase())
    .filter((s) => /^[a-z0-9_]{1,30}$/.test(s)))];
  const scheduleMap = (await readScheduleSegmentsCache(logins)).map;
  const vodCache = await readVodSessionsCache(logins);
  if (vodCache.hasStale) refreshVodSessionsInBackground(logins, 'low');
  const sessions = obj[STORAGE.streamSessions] || {};
  const infoCache = obj[STORAGE.userInfoCache] || {};
  const liveSet = new Set();
  const liveStartMap = {};
  (Array.isArray(obj[STORAGE.cachedStreams]) ? obj[STORAGE.cachedStreams] : []).forEach((item) => {
    const login = String(item?.username || '').toLowerCase();
    if (login && item.channel && item.platform !== 'kick') {
      liveSet.add(login);
      const startedAt = item.created_at || item.started_at || item.channel?.started_at || '';
      if (startedAt && !Number.isNaN(Date.parse(startedAt))) liveStartMap[login] = startedAt;
    }
  });
  const nameById = {};
  const avatarById = {};
  (Array.isArray(obj[STORAGE.cachedStreams]) ? obj[STORAGE.cachedStreams] : []).forEach((item) => {
    const login = String(item?.username || '').toLowerCase();
    if (!login || item.platform === 'kick') return;
    if (item.channel?.display_name) nameById[login] = item.channel.display_name;
    if (item.channel?.profile_image_url) avatarById[login] = item.channel.profile_image_url;
  });
  Object.entries(infoCache).forEach(([login, info]) => {
    const data = info?.data || info;
    if (data?.profile_image_url && !avatarById[login]) avatarById[login] = data.profile_image_url;
    if (data?.display_name && !nameById[login]) nameById[login] = data.display_name;
  });
  let userInfos = {};
  try {
    const shownLogins = logins.filter((login) => (scheduleMap[login] || []).length || (vodCache.map[login] || []).length >= 3);
    const missingLogins = shownLogins.filter((login) => !avatarById[login] || !nameById[login]);
    const accessToken = missingLogins.length ? await tracker.ensureAccessToken({ interactive: false }).catch(() => null) : null;
    if (accessToken && missingLogins.length) {
      userInfos = await Promise.race([
        tracker.getUserIds(missingLogins, accessToken, 'normal').catch(() => ({})),
        new Promise((resolve) => setTimeout(() => resolve({}), 1500))
      ]);
    }
  } catch (_) {}
  Object.entries(userInfos).forEach(([login, info]) => {
    if (info?.profile_image_url && !avatarById[login]) avatarById[login] = info.profile_image_url;
    if (info?.display_name && !nameById[login]) nameById[login] = info.display_name;
  });
  Object.entries(infoCache).forEach(([login, info]) => {
    const data = info?.data || info;
    if (data?.profile_image_url && !avatarById[login]) avatarById[login] = data.profile_image_url;
    if (data?.display_name && !nameById[login]) nameById[login] = data.display_name;
  });
  const now = Date.now();
  const items = [];
  const hiddenItems = [];
  const shownOfficialIds = new Set();
  logins.forEach((login) => {
    const segments = scheduleMap[login] || [];
    if (!segments.length) return;
    const reliability = computeScheduleReliability(segments, sessions[login] || [], vodCache.map[login] || []);
    if (reliability && reliability.rate < 0.5) { shownOfficialIds.add(login); return; }
    const hiddenReason = reliability ? '' : scheduleHiddenReason(sessions[login] || [], vodCache.map[login] || []);
    const seenItem = new Set();
    segments.forEach((seg) => {
      const start = new Date(seg.start).getTime();
      const end = new Date(seg.end).getTime();
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= now || start > now + 14 * 24 * 60 * 60 * 1000) return;
      const itemKey = `${login}|${start}`;
      if (seenItem.has(itemKey)) return;
      seenItem.add(itemKey);
      const isLiveNow = liveSet.has(login) && start <= now && end > now;
      if (reliability) shownOfficialIds.add(login);
      (reliability ? items : hiddenItems).push({
        id: login,
        name: nameById[login] || login,
        avatar: avatarById[login] || '',
        live: isLiveNow,
        lateMin: !liveSet.has(login) && start < now && end > now ? Math.round((now - start) / 60000) : 0,
        actualStart: liveSet.has(login) ? (liveStartMap[login] || '') : '',
        reliability,
        hiddenReason,
        start: seg.start,
        end: seg.end,
        title: seg.title || '',
        category: seg.category || ''
      });
    });
  });
  items.sort((a, b) => new Date(a.start) - new Date(b.start));
  hiddenItems.sort((a, b) => new Date(a.start) - new Date(b.start));
  const typical = [];
  const patternNext = (pattern) => {
    for (let add = 0; add < 8; add++) {
      const d = new Date(now + add * 86400000);
      const weekend = d.getDay() === 0 || d.getDay() === 6;
      if (pattern.kind !== 'all' && (pattern.kind === 'weekend') !== weekend) continue;
      const startTs = new Date(d.getFullYear(), d.getMonth(), d.getDate(), Math.floor(pattern.rangeStartMin / 60), pattern.rangeStartMin % 60).getTime();
      const endTs = new Date(d.getFullYear(), d.getMonth(), d.getDate(), Math.floor(pattern.rangeEndMin / 60), pattern.rangeEndMin % 60).getTime()
        + (pattern.rangeEndMin < pattern.rangeStartMin ? 86400000 : 0);
      if (endTs > now) return { startTs, endTs, isToday: add === 0 };
    }
    return null;
  };
  logins.forEach((login) => {
    if (shownOfficialIds.has(login)) return;
    const vodList = vodCache.map[login] || [];
    if (vodList.length < 3) return;
    const list = vodList;
    const weekday = computePatternRange(list, 'weekday');
    const weekend = computePatternRange(list, 'weekend');
    let patterns = [];
    if (weekday && weekend) {
      const startDiff = Math.abs(weekday.rangeStartMin - weekend.rangeStartMin);
      patterns = startDiff <= 30
        ? [computePatternRange(list, 'all') || weekday]
        : [weekday, weekend];
    } else if (weekday || weekend) {
      patterns = [weekday || weekend];
    } else {
      const all = computePatternRange(list, 'all');
      if (all) patterns = [all];
    }
    if (!patterns.length) return;
    const durations = list.filter((x) => x?.start && x?.end && x.end > x.start).map((x) => x.end - x.start);
    const avgMin = durations.length ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length / 60000) : 0;
    const weekAgo = now - 7 * 24 * 60 * 60 * 1000;
    const sessionsWeek = list.filter((x) => x?.start && x.start >= weekAgo).length;
    if (!sessionsWeek) return;
    if (liveSet.has(login)) return;
    const todayKey = new Date(now).toDateString();
    const streamedToday = mergeSessions(sessions[login] || [], vodList)
      .some((x) => x?.start && new Date(x.start).toDateString() === todayKey);
    let next = null;
    patterns.forEach((pattern) => {
      const occ = patternNext(pattern);
      if (occ && (!next || occ.startTs < next.occ.startTs)) next = { pattern, occ };
    });
    if (!next) return;
    let state = 'upcoming';
    if (next.occ.isToday && now >= next.occ.startTs && now <= next.occ.endTs) state = 'window';
    const todayWeekend = [0, 6].includes(new Date(now).getDay());
    const todayPattern = patterns.find((p) => p.kind === 'all' || (p.kind === 'weekend') === todayWeekend);
    if (state === 'upcoming' && todayPattern && todayPattern.count >= 4 && !streamedToday) {
      const d = new Date(now);
      const todayEnd = new Date(d.getFullYear(), d.getMonth(), d.getDate(), Math.floor(todayPattern.rangeEndMin / 60), todayPattern.rangeEndMin % 60).getTime()
        + (todayPattern.rangeEndMin < todayPattern.rangeStartMin ? 86400000 : 0);
      if (now > todayEnd + 3600000) state = 'maybeOff';
    }
    typical.push({
      id: login,
      name: nameById[login] || login,
      avatar: avatarById[login] || '',
      live: false,
      hours: next.pattern.hours,
      patterns,
      nextKind: next.pattern.kind,
      nextStartTs: next.occ.startTs,
      state,
      avgMin,
      sessionsWeek,
      sessionCount: list.length
    });
  });
  typical.sort((a, b) => a.nextStartTs - b.nextStartTs);
  const calculating = scheduleRefreshState === 'pending' || scheduleRefreshState === 'fetching'
    || vodRefreshState === 'pending' || vodRefreshState === 'fetching';
  return { items, hiddenItems, typical, calculating };
}

async function maybeCheckNewVods() {
  const license = await getProLicense();
  if (!isProUnlocked(license)) return;
  const settingsObj = await tracker.read([STORAGE.settings, STORAGE.proVodLastCheck, STORAGE.proVodSeen, STORAGE.notificationSettings, STORAGE.lastStreamTimes]);
  const settings = settingsObj[STORAGE.settings] || {};
  if (!settings.proVodNotify || settings.muteNotifications) return;
  const lastCheck = Number(settingsObj[STORAGE.proVodLastCheck] || 0);
  if (Date.now() - lastCheck < PRO_VOD_CHECK_MS) return;
  await tracker.write({ [STORAGE.proVodLastCheck]: Date.now() });

  const accessToken = await tracker.ensureAccessToken({ interactive: false });
  if (!accessToken) return;
  const channels = await tracker.getChannels();
  const notificationSettings = settingsObj[STORAGE.notificationSettings] || {};
  const seen = settingsObj[STORAGE.proVodSeen] || {};
  const lastStreamTimes = settingsObj[STORAGE.lastStreamTimes] || {};
  const vodCheckObj = await chrome.storage.local.get(['tsn_pro_vod_check_by_login']).catch(() => ({}));
  const vodCheckByLogin = vodCheckObj.tsn_pro_vod_check_by_login || {};
  const nowMs = Date.now();
  const targets = (channels || [])
    .map((c) => String(typeof c === 'string' ? c : c?.username || '').toLowerCase())
    .filter((login) => login && notificationSettings[login] === true)
    .sort((a, b) => Number(lastStreamTimes[b] || 0) - Number(lastStreamTimes[a] || 0))
    .filter((login) => {
      const lastStream = Number(lastStreamTimes[login] || 0);
      const interval = lastStream >= nowMs - 24 * 60 * 60 * 1000 ? PRO_VOD_CHECK_MS
        : lastStream >= nowMs - 7 * 24 * 60 * 60 * 1000 ? 2 * 60 * 60 * 1000
        : 6 * 60 * 60 * 1000;
      return nowMs - Number(vodCheckByLogin[login] || 0) >= interval;
    })
    .slice(0, 100);
  if (!targets.length) return;

  const notifUrlsObj = await chrome.storage.local.get([STORAGE.proVodNotifUrls]);
  const notifUrls = notifUrlsObj[STORAGE.proVodNotifUrls] || {};
  let seenChanged = false;

  for (const login of targets) {
    if (await isRateLimited()) break;
    vodCheckByLogin[login] = Date.now();
    try {
      const userId = await getTwitchUserIdCached(login, accessToken, 'background');
      if (!userId) continue;
      const res = await fetchWithTimeout(`${TWITCH_API_BASE}/videos?user_id=${userId}&type=archive&first=1`, {
        headers: { 'Authorization': `Bearer ${accessToken}`, 'Client-Id': TWITCH_CLIENT_ID }
      }, 12000, 'background');
      if (!res.ok) continue;
      const data = await res.json().catch(() => null);
      const vod = data?.data?.[0];
      if (!vod?.id) continue;
      if (seen[login] !== vod.id) {
        try {
          const sRes = await fetchWithTimeout(`${TWITCH_API_BASE}/streams?user_login=${encodeURIComponent(login)}`, {
            headers: { 'Authorization': `Bearer ${accessToken}`, 'Client-Id': TWITCH_CLIENT_ID }
          }, 12000, 'low');
          if (sRes.ok) {
            const sData = await sRes.json().catch(() => null);
            const live = sData?.data?.[0];
            if (live?.id) {
              const sameStream = vod.stream_id && String(vod.stream_id) === String(live.id);
              const vodStart = Date.parse(vod.created_at || '');
              const liveStart = Date.parse(live.started_at || '');
              const closeStart = !Number.isNaN(vodStart) && !Number.isNaN(liveStart) && Math.abs(vodStart - liveStart) < 10 * 60 * 1000;
              if (sameStream || closeStart) continue;
            }
          }
        } catch (_) {}
      }
      if (!(login in seen)) {
        seen[login] = vod.id;
        seenChanged = true;
        continue;
      }
      if (seen[login] === vod.id) continue;
      seen[login] = vod.id;
      seenChanged = true;
      const alwaysList = Array.isArray(settings.proAlwaysNotify) ? settings.proAlwaysNotify : [];
      const neverList = Array.isArray(settings.proNeverNotify) ? settings.proNeverNotify : [];
      if (neverList.includes(login)) {
        await appendProLog({ id: login, name: vod.user_name || login, kind: 'vod', result: 'suppressed', reason: 'never' });
        continue;
      }
      if (settings.proNotifyMode === 'whitelist' && !alwaysList.includes(login)) {
        await appendProLog({ id: login, name: vod.user_name || login, kind: 'vod', result: 'suppressed', reason: 'whitelist' });
        continue;
      }
      if (settings.proVodKeywordFilter === true && !alwaysList.includes(login)) {
        const vodTitle = String(vod.title || '').toLowerCase();
        const excludeKws = parseProKeywords(settings.proExcludeKeywords);
        if (settings.proExcludeEnabled === true && excludeKws.some((k) => vodTitle.includes(k))) {
          await appendProLog({ id: login, name: vod.user_name || login, kind: 'vod', result: 'suppressed', reason: 'excluded' });
          continue;
        }
        const includeKws = parseProKeywords(settings.proKeywords);
        const includeOn = settings.proKeywordsEnabled !== undefined ? settings.proKeywordsEnabled === true : includeKws.length > 0;
        if (includeOn && includeKws.length && !includeKws.some((k) => vodTitle.includes(k))) {
          await appendProLog({ id: login, name: vod.user_name || login, kind: 'vod', result: 'suppressed', reason: 'keywords' });
          continue;
        }
      }
      if (isInQuietHours(settings) && !alwaysList.includes(login)) {
        await appendProLog({ id: login, name: vod.user_name || login, kind: 'vod', result: 'deferred', reason: 'quiet' });
        continue;
      }
      const notifId = `vod_${vod.id}_${Date.now()}`;
      notifUrls[notifId] = vod.url || `https://www.twitch.tv/videos/${vod.id}`;
      chrome.notifications.create(notifId, {
        type: 'basic',
        iconUrl: 'icons/icon128.png',
        title: tsnI18n('vodNewNotification', [vod.user_name || login]),
        message: vod.title || ''
      });
      await appendProLog({ id: login, name: vod.user_name || login, kind: 'vod', result: 'notified', reason: alwaysList.includes(login) ? 'always' : 'ok' });
    } catch (_) {}
  }
  const urlKeys = Object.keys(notifUrls);
  if (urlKeys.length > 20) {
    urlKeys.slice(0, urlKeys.length - 20).forEach((k) => delete notifUrls[k]);
  }
  await storageLocalSet({ [STORAGE.proVodNotifUrls]: notifUrls, tsn_pro_vod_check_by_login: vodCheckByLogin });
  if (seenChanged) await tracker.write({ [STORAGE.proVodSeen]: seen });
}

async function fetchWithRetry(url, init = {}, label = 'request', options = {}) {
  if (label && typeof label === 'object') { options = label; label = 'request'; }
  const maxAttempts = options.maxAttempts || 5;
  const baseDelayMs = options.baseDelayMs || 500;
  const timeoutMs = options.timeoutMs || 15000;
  let lastError = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = isTwitchRequestUrl(url)
        ? await queuedTwitchFetch(url, init, timeoutMs, options.priority)
        : await fetch(url, { ...init, signal: controller.signal });
      clearTimeout(timeoutId);
      if (response.status === 429) {
        return response;
      }
      if (response.status >= 500 && attempt < maxAttempts) {
        const retryAfter = Number(response.headers.get('Retry-After'));
        const waitMs = Number.isFinite(retryAfter) && retryAfter > 0
          ? Math.min(retryAfter * 1000, 5000)
          : baseDelayMs * Math.pow(2, attempt - 1) + Math.random() * 250;
        console.warn(`[Twitch API] ${label} HTTP ${response.status}, retry in ${Math.round(waitMs)}ms`);
        await new Promise((resolve) => setTimeout(resolve, waitMs));
        continue;
      }
      return response;
    } catch (err) {
      clearTimeout(timeoutId);
      lastError = err;
      const retriable = err instanceof TypeError || err?.name === 'AbortError';
      if (!retriable || attempt === maxAttempts) break;
      const waitMs = baseDelayMs * Math.pow(2, attempt - 1) + Math.random() * 250;
      console.warn(`[Twitch API] ${label} failed (attempt ${attempt}/${maxAttempts}), retry in ${waitMs}ms:`, err?.message || err);
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }

  const error = new Error(`${label} network request failed: ${String(lastError?.message || lastError)}`);
  error.cause = lastError;
  error.retriable = true;
  throw error;
}

async function fetchWithTimeout(url, init = {}, timeoutMs = 12000, priority) {
  if (isTwitchRequestUrl(url)) return queuedTwitchFetch(url, init, timeoutMs, priority);
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally { clearTimeout(timeoutId); }
}
function clampPollMinutes(value, fallback = 1) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(5, Math.max(0.5, Math.round(n * 2) / 2)) : fallback;
}
function normalizeChannelName(value) {
  const raw = typeof value === 'string' ? value : (value?.username || value?.login || '');
  return String(raw).trim().toLowerCase().replace(/^@/, '');
}
function normalizeClipsExcluded(value) {
  const out = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  Object.entries(value).slice(0, 5000).forEach(([key, info]) => {
    const login = normalizeChannelName(key);
    if (!login) return;
    out[login] = {
      label: String(info?.label || login).slice(0, 100),
      avatar: String(info?.avatar || '').slice(0, 500)
    };
  });
  return out;
}

function normalizeFavorites(value) {
  const out = {};
  if (Array.isArray(value)) {
    value.forEach((item) => {
      const login = normalizeChannelName(item);
      if (login) out[login] = true;
    });
  } else if (value && typeof value === 'object') {
    Object.entries(value).forEach(([key, enabled]) => {
      const login = normalizeChannelName(key);
      if (login && enabled) out[login] = true;
    });
  }
  return out;
}

function normalizeFollowedChannelEntry(entry) {
  if (!entry) return null;
  if (typeof entry === 'string') {
    const username = entry.toLowerCase();
    return username ? { username, followedAt: null, displayName: entry } : null;
  }
  const username = String(entry.username || entry.login || '').toLowerCase();
  if (!username) return null;
  return {
    username,
    followedAt: entry.followedAt || entry.followed_at || null,
    displayName: entry.displayName || entry.display_name || username
  };
}

class StreamStateManager {
  async read(keys) {
    return new Promise((resolve, reject) => chrome.storage.local.get(keys, (result) => {
      const err = chrome.runtime.lastError;
      if (err) reject(new Error(err.message)); else resolve(result || {});
    }));
  }

  async write(values) {
    await storageLocalSet(values);
  }

  async getChannels() {
    const data = await this.read([STORAGE.channels]);
    const raw = Array.isArray(data[STORAGE.channels]) ? data[STORAGE.channels] : [];
    return Array.from(new Set(raw.map(normalizeChannelName).filter(Boolean)));
  }

  async setChannels(channels) {
    const list = Array.from(new Set((channels || []).map(normalizeChannelName).filter(Boolean)));
    await this.write({ [STORAGE.channels]: list });
    return list;
  }

  async getKickChannels() {
    const data = await this.read([STORAGE.kickChannels]);
    const raw = Array.isArray(data[STORAGE.kickChannels]) ? data[STORAGE.kickChannels] : [];
    return Array.from(new Set(raw.map(normalizeChannelName).filter(Boolean)));
  }

  async setKickChannels(channels) {
    const list = Array.from(new Set((channels || []).map(normalizeChannelName).filter(Boolean)));
    await this.write({ [STORAGE.kickChannels]: list });
    return list;
  }

  async setChannelsWithData(channelsData) {
    await this.write({ [STORAGE.channels]: channelsData });
    return channelsData;
  }

  async getChannelsWithData() {
    const data = await this.read([STORAGE.channels]);
    return Array.isArray(data[STORAGE.channels]) ? data[STORAGE.channels] : [];
  }

  async getFollowDates() {
    const data = await this.read([STORAGE.followDates]);
    return data[STORAGE.followDates] || {};
  }

  async setFollowDates(followDates) {
    await this.write({ [STORAGE.followDates]: followDates });
  }

  async updateFollowDate(username, date) {
    const followDates = await this.getFollowDates();
    if (!followDates[username]) {
      followDates[username] = date;
      await this.setFollowDates(followDates);
    }
  }

  async getLastStreamTimes() {
    const data = await this.read([STORAGE.lastStreamTimes]);
    return data[STORAGE.lastStreamTimes] || {};
  }

  async setLastStreamTimes(lastStreamTimes) {
    await this.write({ [STORAGE.lastStreamTimes]: lastStreamTimes });
  }

  async updateLastStreamTime(username, streamTime) {
    const lastStreamTimes = await this.getLastStreamTimes();
    lastStreamTimes[username] = streamTime;
    await this.setLastStreamTimes(lastStreamTimes);
  }

  async getAccessToken() {
    const data = await this.read([STORAGE.accessToken, STORAGE.tokenExpiry]);
    const token = data[STORAGE.accessToken];
    const expiry = data[STORAGE.tokenExpiry];

    if (token && expiry && Date.now() < expiry) {
      return token;
    }
    return null;
  }

  async setAutoAuthBlocked(reason = 'unknown', blockMs = AUTO_AUTH_BLOCK_MS) {
    const blockedUntil = Date.now() + blockMs;
    await this.write({
      [STORAGE.authAutoBlockedUntil]: blockedUntil,
      [STORAGE.authBlockReason]: reason
    });
  }

  async clearAutoAuthBlocked() {
    await this.write({
      [STORAGE.authAutoBlockedUntil]: null,
      [STORAGE.authBlockReason]: null
    });
  }

  async handleUnauthorizedToken(reason = 'token_invalid') {
    await chrome.storage.local.remove(['tsn_twitch_user_info', 'tsn_twitch_user_id', 'tsn_token_validated', 'tsn_followed_cache']);
    await this.write({
      [STORAGE.accessToken]: null,
      [STORAGE.tokenExpiry]: null
    });
    await this.setAutoAuthBlocked(reason);
  }

  async validateAccessToken(accessToken) {
    if (!accessToken) return { valid: false, reason: 'missing_token' };
    const fp = tokenFingerprint(accessToken);
    const validatedObj = await chrome.storage.local.get(['tsn_token_validated']);
    const validated = validatedObj.tsn_token_validated || null;
    if (validated && validated.fp === fp && Date.now() - Number(validated.ts || 0) < 6 * 60 * 60 * 1000) {
      return { valid: true, cached: true };
    }
    if (await isRateLimited()) return { valid: true, cached: true, rateLimited: true };
    try {
      const response = await fetchWithTimeout(`${TWITCH_API_BASE}/users`, {
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Client-Id': TWITCH_CLIENT_ID
        }
      });
      if (response.ok) {
        await storageLocalSet({ tsn_token_validated: { fp, ts: Date.now() } });
        return { valid: true };
      }
      if (response.status === 401 || response.status === 403) {
        return { valid: false, reason: 'token_invalid' };
      }
      return { valid: false, reason: `http_${response.status}`, retriable: true };
    } catch (error) {
      debugLog('validateAccessToken network error:', error?.message || error);
      return { valid: false, reason: 'network_error', retriable: true };
    }
  }

  async ensureAccessToken(options = {}) {
    const { interactive = false, source = 'auto' } = options;
    const existing = await this.getAccessToken();
    if (existing) return existing;

    if (!interactive) return null;

    if (source !== 'manual') {
      const authState = await this.read([STORAGE.authAutoBlockedUntil, STORAGE.authBlockReason]);
      const blockedUntil = Number(authState[STORAGE.authAutoBlockedUntil] || 0);
      if (blockedUntil > Date.now()) {
        const reason = authState[STORAGE.authBlockReason] || 'unknown';
        debugLog(`Auto auth blocked until ${new Date(blockedUntil).toISOString()} (reason: ${reason})`);
        return null;
      }
    }

    try {
      const fresh = await this.authorizeUser({ source });
      return fresh;
    } catch (error) {
      if (source !== 'manual') {
        await this.setAutoAuthBlocked('authorize_failed');
        return null;
      }
      throw error;
    }
  }

  async authorizeUser(options = {}) {
    const { source = 'manual' } = options;
    debugLog('Starting OAuth authorization...');

    if (TWITCH_CLIENT_ID === 'YOUR_CLIENT_ID_HERE') {
      throw new Error('Please configure your Twitch Client ID in background.js');
    }

    const oauthState = crypto.randomUUID();
    const authUrl = `${TWITCH_OAUTH_BASE}?` + new URLSearchParams({
      client_id: TWITCH_CLIENT_ID,
      redirect_uri: 'https://twitch.tv',
      response_type: 'token',
      scope: 'user:read:email user:read:follows',
      state: oauthState
    });

    try {
      const win = await chrome.windows.create({ url: authUrl, type: 'popup', width: 600, height: 800, focused: true });
      const windowId = win.id;
      let tabs = await chrome.tabs.query({ windowId });
      const tabId = tabs && tabs[0] ? tabs[0].id : null;
      if (!tabId) throw new Error('Authorization popup tab not found');

      return new Promise((resolve, reject) => {
        let settled = false;
        const finish = (fn, value) => {
          if (settled) return;
          settled = true;
          clearTimeout(deadline);
          chrome.windows.onRemoved.removeListener(onWindowRemoved);
          fn(value);
        };
        const onWindowRemoved = (removedId) => {
          if (removedId === windowId) finish(reject, new Error('Authorization window was closed'));
        };
        const deadline = setTimeout(() => {
          chrome.windows.remove(windowId).catch(() => {});
          finish(reject, new Error('Authorization timed out'));
        }, 5 * 60 * 1000);
        chrome.windows.onRemoved.addListener(onWindowRemoved);
        const checkTab = async () => {
          if (settled) return;
          try {
            const currentTab = await chrome.tabs.get(tabId);
            if (!currentTab || !currentTab.url) {
              setTimeout(checkTab, 1000);
              return;
            }
            if (currentTab.url.includes('access_token=')) {
              const url = new URL(currentTab.url);
              const fragment = url.hash.substring(1);
              const params = new URLSearchParams(fragment);
              const accessToken = params.get('access_token');
              if (params.get('state') !== oauthState) {
                await chrome.windows.remove(windowId).catch(() => {});
                finish(reject, new Error('Authorization state mismatch'));
                return;
              }
              if (accessToken) {
                await chrome.storage.local.remove(['tsn_twitch_user_info', 'tsn_twitch_user_id', 'tsn_token_validated', 'tsn_followed_cache']);
                await this.write({
                  [STORAGE.accessToken]: accessToken,
                  [STORAGE.tokenExpiry]: Date.now() + (Math.max(60, Number(params.get('expires_in')) || 60 * 60 * 24 * 30) * 1000),
                  [STORAGE.authAutoBlockedUntil]: null,
                  [STORAGE.authBlockReason]: null
                });
                await chrome.tabs.update(tabId, { url: chrome.runtime.getURL('authorization-success.html') });
                debugLog('User authorized successfully');
                finish(resolve, accessToken);
                return;
              } else {
                await chrome.windows.remove(windowId);
                finish(reject, new Error('No access token received'));
                return;
              }
            } else if (currentTab.url.includes('error=')) {
              await chrome.windows.remove(windowId);
              finish(reject, new Error('Authorization was denied or failed'));
              return;
            } else {
              setTimeout(checkTab, 1000);
            }
          } catch (e) {
            finish(reject, new Error('Authorization window was closed or not accessible'));
          }
        };
        setTimeout(checkTab, 2000);
      });
    } catch (error) {
      console.error('Authorization failed:', error);
      if (source !== 'manual') {
        await this.setAutoAuthBlocked('authorize_failed');
      }
      throw error;
    }
  }

  async fetchStatuses(usernames) {
    if (!usernames || usernames.length === 0) return {};

    if (TWITCH_CLIENT_ID === 'YOUR_CLIENT_ID_HERE') {
      console.error('Twitch Client ID not configured! Please set your Client ID in background.js');
      throw new Error('Twitch Client ID not configured');
    }

    try {
      const accessToken = await this.ensureAccessToken({ interactive: true, source: 'auto' });
      if (!accessToken) {
        const err = new Error('No Twitch access token');
        err.code = 'TSN_NO_TOKEN';
        throw err;
      }
      const lower = Array.from(new Set(usernames.map((u) => u.toLowerCase())));

      const userIds = await this.getUserIds(lower, accessToken, 'live');
      if (Object.keys(userIds).length === 0) {
        console.warn('No valid user IDs found for the requested usernames');
        const result = {};
        for (const login of lower) {
          result[login] = undefined;
        }
        return result;
      }

      const userIdArray = Object.values(userIds).map(user => user.id);
      const batchSize = 100;
      const result = {};

      for (const login of lower) {
        result[login] = undefined;
      }

      for (let i = 0; i < userIdArray.length; i += batchSize) {
        const batch = userIdArray.slice(i, i + batchSize);
        debugLog(`Fetching streams for batch ${Math.floor(i / batchSize) + 1}, user IDs: ${batch.join(', ')}`);

        const url = new URL(`${TWITCH_API_BASE}/streams`);
        batch.forEach(userId => {
          url.searchParams.append('user_id', userId);
        });

        const response = await fetchWithRetry(url.toString(), {
          headers: {
            'Authorization': `Bearer ${accessToken}`,
            'Client-Id': TWITCH_CLIENT_ID
          }
        }, 'streams batch', { maxAttempts: 3, priority: 'live' });

        if (!response.ok) {
          const errorText = await response.text();
          if (response.status === 401) {
            await this.handleUnauthorizedToken('token_invalid');
          }
          if (response.status === 429) {
            await noteRateLimit(response);
            const rateErr = new Error('Twitch API rate limited (429)');
            rateErr.code = 'rate_limited';
            throw rateErr;
          }
          console.error(`Twitch API failed for batch ${Math.floor(i / batchSize) + 1}: ${response.status} ${response.statusText}`, errorText);
          throw new Error(`Twitch API failed for batch ${Math.floor(i / batchSize) + 1}: ${response.status} - ${errorText}`);
        }

        const data = await response.json();
        const streams = data.data || [];

        for (const stream of streams) {
          const login = stream.user_login.toLowerCase();
          if (lower.includes(login)) {
            const userInfo = userIds[login];
            result[login] = {
              username: login,
              channel: {
                display_name: stream.user_name,
                status: stream.title,
                profile_image_url: userInfo ? userInfo.profile_image_url : null
              },
              game: stream.game_name,
              viewers: stream.viewer_count,
              created_at: stream.started_at
            };

            await this.updateLastStreamTime(login, stream.started_at);
          }
        }

        if (i + batchSize < userIdArray.length) {
          await new Promise(resolve => setTimeout(resolve, 100));
        }
      }

      debugLog('Twitch API success:', result);
      return result;

    } catch (error) {
      console.error('Twitch API error:', error);
      throw error;
    }
  }

  async getUserIds(usernames, accessToken, priority = 'channels') {
    const batchSize = 100;
    const result = {};
    const ID_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
    const NEGATIVE_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

    const cacheObj = await chrome.storage.local.get([STORAGE.userIdCache, STORAGE.userInfoCache]);
    const cache = cacheObj[STORAGE.userIdCache] || {};
    const infoCache = cacheObj[STORAGE.userInfoCache] || {};
    const now = Date.now();
    const rateLimited = await isRateLimited();
    const missing = [];
    let cacheDirty = false;
    for (const name of usernames) {
      const login = String(name || '').toLowerCase();
      if (!login) continue;
      const entry = cache[login];
      const normalized = typeof entry === 'string' ? { id: entry, profile_image_url: '', ts: 0 } : entry;
      const infoEntry = infoCache[login];
      const infoData = infoEntry?.data || infoEntry || {};
      const infoTs = Number(infoEntry?.ts || infoData.ts || 0);
      if (normalized?.id && now - Number(normalized.ts || 0) < ID_CACHE_TTL_MS) {
        result[login] = { id: normalized.id, profile_image_url: normalized.profile_image_url || infoData.profile_image_url || '', display_name: normalized.display_name || infoData.display_name || '' };
      } else if (infoData.id && now - infoTs < ID_CACHE_TTL_MS) {
        result[login] = { id: infoData.id, profile_image_url: infoData.profile_image_url || '', display_name: infoData.display_name || '' };
        cache[login] = { id: infoData.id, profile_image_url: infoData.profile_image_url || '', display_name: infoData.display_name || '', ts: infoTs || now };
        cacheDirty = true;
      } else if (normalized?.notFound && now - Number(normalized.ts || 0) < NEGATIVE_CACHE_TTL_MS) {
      } else if (rateLimited && (normalized?.id || infoData.id)) {
        result[login] = { id: normalized?.id || infoData.id, profile_image_url: normalized?.profile_image_url || infoData.profile_image_url || '', display_name: normalized?.display_name || infoData.display_name || '' };
      } else {
        missing.push(login);
      }
    }

    for (let i = 0; i < missing.length; i += batchSize) {
      const batch = missing.slice(i, i + batchSize);
      const url = new URL(`${TWITCH_API_BASE}/users`);
      batch.forEach(login => {
        url.searchParams.append('login', login);
      });

      debugLog(`Fetching user IDs for batch: ${batch.join(', ')}`);

      let response;
      try {
        response = await fetchWithRetry(url.toString(), {
          headers: {
            'Authorization': `Bearer ${accessToken}`,
            'Client-Id': TWITCH_CLIENT_ID
          }
        }, 'user lookup', { maxAttempts: 3, priority });
      } catch (e) {
        console.warn('User lookup network error, using cached IDs only:', e?.message || e);
        break;
      }

      if (!response.ok) {
        if (response.status === 401) {
          await this.handleUnauthorizedToken('token_invalid');
          throw new Error('User lookup failed: 401');
        }
        if (response.status === 429) {
          await noteRateLimit(response);
          break;
        }
        console.warn(`User lookup failed for batch: ${response.status} ${response.statusText}, using cached IDs only`);
        break;
      }

      const data = await response.json();
      const users = data.data || [];

      const found = new Set();
      for (const user of users) {
        const login = user.login.toLowerCase();
        found.add(login);
        result[login] = {
          id: user.id,
          profile_image_url: user.profile_image_url,
          display_name: user.display_name || ''
        };
        cache[login] = { id: user.id, profile_image_url: user.profile_image_url || '', display_name: user.display_name || '', ts: now };
        infoCache[login] = { id: user.id, login: user.login, display_name: user.display_name || '', description: user.description || '', profile_image_url: user.profile_image_url || '', ts: now };
        cacheDirty = true;
      }
      batch.forEach((login) => {
        if (!found.has(login)) {
          cache[login] = { id: null, notFound: true, ts: now };
          cacheDirty = true;
        }
      });
    }

    if (cacheDirty) {
      await storageLocalSet({ [STORAGE.userIdCache]: cache, [STORAGE.userInfoCache]: infoCache });
    }

    debugLog(`Found user IDs for: ${Object.keys(result).join(', ')}`);
    return result;
  }

  async getFollowedChannels(accessToken, options = {}) {
    const { fallbackOnNetworkError = true, force = false, priority = 'channels' } = options;
    if (!force) {
      try {
        const cachedObj = await chrome.storage.local.get(['tsn_followed_cache']);
        const cachedFollowed = cachedObj.tsn_followed_cache;
        if (cachedFollowed && Array.isArray(cachedFollowed.channels)
          && Date.now() - Number(cachedFollowed.ts || 0) < 45 * 60 * 1000) {
          return cachedFollowed.channels.map((c) => ({ ...c }));
        }
      } catch (_) {}
    }
    try {
      if (!accessToken) {
        throw new Error('Missing Twitch access token');
      }
      if (fallbackOnNetworkError && await isRateLimited()) {
        const cached = await this.getChannelsWithData();
        const normalized = cached.map(normalizeFollowedChannelEntry).filter(Boolean);
        if (normalized.length > 0) {
          debugLog(`Rate limited, using ${normalized.length} cached followed channels`);
          return normalized;
        }
      }

      debugLog('Getting followed channels with token:', accessToken ? 'present' : 'missing');

      let userId = null;
      try {
        const cachedId = await chrome.storage.local.get(['tsn_twitch_user_id']);
        userId = cachedId.tsn_twitch_user_id || null;
      } catch (_) {}
      if (!userId) {
        const ownInfo = await getOwnTwitchUserInfo(accessToken);
        userId = ownInfo?.id || null;
      }
      if (!userId) {
        const err = new Error(await isRateLimited() ? 'Twitch API rate limited (429)' : 'Failed to get user info');
        if (await isRateLimited()) err.code = 'rate_limited';
        throw err;
      }
      debugLog('Current user ID:', userId);

      let allFollowedChannels = [];
      let cursor = null;
      let page = 1;
      const maxPages = 20;

      do {
        const followUrl = `${TWITCH_API_BASE}/channels/followed?user_id=${userId}&first=100${cursor ? `&after=${cursor}` : ''}`;
        debugLog(`Fetching followed channels page ${page} from:`, followUrl);

        const followResponse = await fetchWithRetry(followUrl, {
          headers: {
            'Authorization': `Bearer ${accessToken}`,
            'Client-Id': TWITCH_CLIENT_ID
          }
        }, `get followed channels page ${page}`, { maxAttempts: 2, timeoutMs: 8000, priority });

        debugLog(`Followed channels page ${page} response status:`, followResponse.status);

        if (!followResponse.ok) {
          if (followResponse.status === 429) {
            await noteRateLimit(followResponse);
            const err = new Error(`Failed to get followed channels page ${page}: 429`);
            err.code = 'rate_limited';
            throw err;
          }
          const errorText = await followResponse.text();
          console.error(`Failed to get followed channels page ${page}: ${followResponse.status} ${followResponse.statusText}`, errorText);
          throw new Error(`Failed to get followed channels page ${page}: ${followResponse.status} - ${errorText}`);
        }

        const followData = await followResponse.json();
        debugLog(`Follow data page ${page} response:`, followData);

        const pageChannels = followData.data || [];
        allFollowedChannels = allFollowedChannels.concat(pageChannels);

        debugLog(`Page ${page}: Found ${pageChannels.length} channels, total so far: ${allFollowedChannels.length}`);

        cursor = followData.pagination?.cursor;
        page++;

        if (cursor && page <= maxPages) {
          await new Promise(resolve => setTimeout(resolve, 100));
        }

      } while (cursor && page <= maxPages);

      debugLog(`Found total ${allFollowedChannels.length} followed channels across ${page - 1} pages`);
      debugLog('All followed channels data:', allFollowedChannels);

      const result = allFollowedChannels.map(channel => {
        const login = channel.broadcaster_login || channel.login;
        const followedAt = channel.followed_at;
        const displayName = channel.broadcaster_name || channel.display_name || login;

        debugLog('Processing channel:', {
          login: login,
          followedAt: followedAt,
          displayName: displayName,
          fullChannel: channel
        });

        if (!login) {
          console.warn('Channel missing login:', channel);
        }
        return login ? {
          username: login.toLowerCase(),
          followedAt: followedAt,
          displayName: displayName
        } : null;
      }).filter(Boolean);

      debugLog('Processed followed channels with dates:', result);
      try {
        await storageLocalSet({ tsn_followed_cache: { ts: Date.now(), channels: result } });
      } catch (_) {}
      return result;

    } catch (error) {
      const isNetworkError = error?.retriable || error?.code === 'rate_limited' || /network request failed/i.test(String(error?.message || ''));
      if (fallbackOnNetworkError && isNetworkError) {
        const cached = await this.getChannelsWithData();
        const normalized = cached.map(normalizeFollowedChannelEntry).filter(Boolean);
        if (normalized.length > 0) {
          console.warn(`[Twitch API] getFollowedChannels failed (${error.message}), using ${normalized.length} cached channels`);
          return normalized;
        }
      }
      console.error('Error getting followed channels:', error.message || error);
      throw error;
    }
  }

  async getChannelVods(username, accessToken, limit = 20, after = null) {
    try {
      debugLog(`Getting VODs for channel: ${username}`);

      const userId = await getTwitchUserIdCached(username, accessToken, 'user');
      if (!userId) {
        const err = new Error(await isRateLimited() ? 'Twitch API rate limited (429)' : 'User not found');
        if (await isRateLimited()) err.code = 'rate_limited';
        throw err;
      }
      debugLog(`User ID for ${username}: ${userId}`);

      const vodsUrl = `${TWITCH_API_BASE}/videos?user_id=${userId}&type=archive&first=${limit}${after ? `&after=${after}` : ''}`;
      debugLog(`Fetching VODs from: ${vodsUrl}`);

      const vodsResponse = await fetchWithTimeout(vodsUrl, {
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Client-Id': TWITCH_CLIENT_ID
        }
      }, 12000, 'user');

      if (!vodsResponse.ok) {
        const errorText = await vodsResponse.text();
        console.error(`Failed to get VODs: ${vodsResponse.status} ${vodsResponse.statusText}`, errorText);
        throw new Error(`Failed to get VODs: ${vodsResponse.status} - ${errorText}`);
      }

      const vodsData = await vodsResponse.json();
      debugLog(`Found ${vodsData.data?.length || 0} VODs for ${username}`);
      const items = vodsData.data || [];
      const parseTokenRestricted = (val) => {
        try {
          const tok = JSON.parse(val || '{}');
          const chansub = tok?.chansub || {};
          const list = Array.isArray(chansub?.restricted_bitrates) ? chansub.restricted_bitrates : [];
          const hasHi = list.some(q => ['chunked','1080p60','1080p','900p60','720p60','720p'].includes(String(q).toLowerCase()));
          const untilZero = typeof chansub?.view_until === 'number' && chansub.view_until === 0;
          return !!(hasHi || untilZero);
        } catch (_) { return false; }
      };
      const batchedFetch = async (vodIds) => {
        const makePersistedEntry = (id) => ({
          operationName: 'PlaybackAccessToken',
          variables: { vodID: String(id), playerType: 'site' },
          extensions: { persistedQuery: { version: 1, sha256Hash: '0828119ded1c146d1b26445102f0d6c2e94c32ad9d19d9a16c76b0ae6d2a5c6d' } }
        });
        const makeQueryEntry = (id) => ({
          operationName: 'PlaybackAccessToken',
          variables: { vodID: String(id), playerType: 'site' },
          query: 'query PlaybackAccessToken($vodID: ID!, $playerType: String!) {\n  videoPlaybackAccessToken(id: $vodID, params: {platform: "web", playerBackend: "mediaplayback", playerType: $playerType}) {\n    value\n    signature\n    __typename\n  }\n}'
        });
        const headers = { 'Client-ID': 'kimne78kx3ncx6brgo4mv6wki5h1ko', 'Content-Type': 'application/json' };
        const persistedBody = JSON.stringify(vodIds.map(makePersistedEntry));
        const r1 = await fetchWithTimeout('https://gql.twitch.tv/gql', { method: 'POST', headers, body: persistedBody });
        let results = [];
        let needFallback = [];
        if (r1.ok) {
          const arr = await r1.json();
          results = Array.isArray(arr) ? arr : [];
          results.forEach((res, idx) => {
            if (Array.isArray(res?.errors) && res.errors.some(e => String(e?.message).includes('PersistedQueryNotFound'))) {
              needFallback.push(vodIds[idx]);
            }
          });
        } else {
          needFallback = vodIds.slice();
        }
        if (needFallback.length > 0) {
          const fallbackBody = JSON.stringify(needFallback.map(makeQueryEntry));
          const r2 = await fetchWithTimeout('https://gql.twitch.tv/gql', { method: 'POST', headers, body: fallbackBody });
          if (r2.ok) {
            const arr2 = await r2.json();
            const mapIndex = new Map(needFallback.map((id, i) => [id, i]));
            vodIds.forEach((id, idx) => {
              if (needFallback.includes(id)) {
                const i2 = mapIndex.get(id);
                results[idx] = Array.isArray(arr2) ? arr2[i2] : undefined;
              }
            });
          }
        }
        const idToFlag = new Map();
        vodIds.forEach((id, idx) => {
          const res = results[idx];
          if (!res || Array.isArray(res?.errors)) {
            idToFlag.set(id, false);
          } else {
            const val = res?.data?.videoPlaybackAccessToken?.value;
            idToFlag.set(id, parseTokenRestricted(val));
          }
        });
        return idToFlag;
      };
      const batchSize = 30;
      const vodIds = items.map(v => v.id);
      const flagsMap = new Map();
      for (let i = 0; i < vodIds.length; i += batchSize) {
        const slice = vodIds.slice(i, i + batchSize);
        try {
          const part = await Promise.race([
            batchedFetch(slice),
            new Promise((resolve) => setTimeout(() => resolve(new Map(slice.map(id => [id, false]))), 2000))
          ]);
          part.forEach((val, key) => flagsMap.set(key, !!val));
        } catch (_) {
          slice.forEach(id => flagsMap.set(id, false));
        }
      }
      const enriched = items.map(v => ({
        ...v,
        isSubscriberOnly: !!flagsMap.get(v.id),
        user_login: v.user_login || username
      }));
      return { items: enriched, cursor: vodsData.pagination?.cursor || null };

    } catch (error) {
      console.error(`Error getting VODs for ${username}:`, error);
      throw error;
    }
  }


  async updateBadge(onlineCount) {
    try {
      debugLog('Updating badge with count:', onlineCount);
      chrome.action.setBadgeText({ text: onlineCount > 0 ? String(onlineCount) : '' });
      chrome.action.setBadgeBackgroundColor({ color: '#5cb85c' });
      debugLog('Badge updated successfully');
    } catch (error) {
      console.error('Error updating badge:', error);
    }
  }

  async startCountdown(pollIntervalMinutes) {
    const pollIntervalSeconds = pollIntervalMinutes * 60;
    const startTime = Date.now();

    await this.write({
      [STORAGE.countdownStartTime]: startTime,
      [STORAGE.pollInterval]: pollIntervalSeconds
    });

    debugLog(`Countdown started: ${pollIntervalSeconds} seconds from now`);
  }

  async scheduleNextPoll(pollIntervalMinutes) {
    const period = clampPollMinutes(pollIntervalMinutes);
    await chrome.alarms.clear('tsn_poll_v1');
    chrome.alarms.create('tsn_poll_v1', { delayInMinutes: period, periodInMinutes: period });
    await this.startCountdown(period);
  }

  async getCountdownRemaining() {
    try {
      const alarm = await chrome.alarms.get('tsn_poll_v1');
      if (alarm?.scheduledTime) {
        return Math.max(0, Math.ceil((alarm.scheduledTime - Date.now()) / 1000));
      }
    } catch (_) {}
    const data = await this.read([STORAGE.countdownStartTime, STORAGE.pollInterval]);
    const startTime = data[STORAGE.countdownStartTime];
    const pollInterval = data[STORAGE.pollInterval];
    if (!startTime || !pollInterval) return 0;
    return Math.max(0, Math.ceil((startTime + pollInterval * 1000 - Date.now()) / 1000));
  }

  async notifyNewLives(liveMap) {
    const settingsObj = await this.read([STORAGE.settings, STORAGE.notificationSettings, STORAGE.channels]);
    const settings = settingsObj[STORAGE.settings] || {};
    const notificationSettings = settingsObj[STORAGE.notificationSettings] || {};
    const channels = settingsObj[STORAGE.channels] || [];

    if (settings.muteNotifications) {
      const currentlyLiveIds = Object.keys(liveMap).filter((id) => liveMap[id] && liveMap[id].channel);
      const newIndex = {};
      currentlyLiveIds.forEach((l) => (newIndex[l] = true));
      const { [STORAGE.lastNotifiedAt]: lastNotifiedAt } = await this.read([STORAGE.lastNotifiedAt]);
      await this.write({ [STORAGE.onlineIndex]: newIndex, [STORAGE.lastNotifiedAt]: lastNotifiedAt || {} });
      return;
    }

    const { [STORAGE.onlineIndex]: prevIndex, [STORAGE.lastNotifiedAt]: lastNotifiedAt } = await this.read([
      STORAGE.onlineIndex,
      STORAGE.lastNotifiedAt
    ]);
    const previous = prevIndex || {};
    const lastTimes = lastNotifiedAt || {};

    const currentlyLive = Object.keys(liveMap).filter(login => liveMap[login] && liveMap[login].channel);
    debugLog('Currently live users:', currentlyLive);
    debugLog('Previous live users:', Object.keys(previous));
    debugLog('Auto-follow enabled:', settings.autoFollow);
    debugLog('Notification settings:', notificationSettings);

    const trackedChannels = new Set([
      ...(channels || []),
      ...Object.keys(notificationSettings)
    ]);
    debugLog('Tracked channels:', Array.from(trackedChannels));

    for (const login of currentlyLive) {
      if (!trackedChannels.has(login)) {
        debugLog(`Skipping ${login} - not in tracked channels`);
        continue;
      }
      if (!previous[login]) {
        const s = liveMap[login];
        const last = lastTimes[login] || 0;

        let shouldNotify = false;

        debugLog(`Checking notification for ${login}:`, {
          notificationSettings: notificationSettings[login],
          allNotificationSettings: notificationSettings
        });

        if (notificationSettings[login] === true) {
          shouldNotify = true;
          debugLog(`Notification enabled for ${login} (explicitly enabled)`);
        } else if (notificationSettings[login] === false) {
          shouldNotify = false;
          debugLog(`Notification disabled for ${login} (explicitly disabled)`);
        } else {
          shouldNotify = false;
          debugLog(`Notification disabled for ${login} (default - no setting)`);
        }

        if (Date.now() - last > 15 * 60 * 1000) {
          if (shouldNotify) {
            debugLog(`Sending notification for ${login}: ${s.channel.display_name}`);
            chrome.notifications.create(`live_${login}_${Date.now()}`, {
              type: 'basic',
              iconUrl: 'icons/icon128.png',
              requireInteraction: true,
              title: tsnI18n('streamStartedNotification', [s.channel.display_name]),
              message: `${s.channel.status} — ${s.game}`
            });
            lastTimes[login] = Date.now();
          } else {
            debugLog(`Skipping notification for ${login} (notification disabled)`);
          }
        } else {
          debugLog(`Rate limited for ${login}, last notification: ${new Date(last).toLocaleString()}`);
        }
      }
    }

    const newIndex = {};
    currentlyLive.forEach((l) => (newIndex[l] = true));
    await this.write({ [STORAGE.onlineIndex]: newIndex, [STORAGE.lastNotifiedAt]: lastTimes });
  }

  async notifyNewLivesCombined(liveMap) {
    const settingsObj = await this.read([STORAGE.settings, STORAGE.notificationSettings]);
    const settings = settingsObj[STORAGE.settings] || {};
    const notificationSettings = settingsObj[STORAGE.notificationSettings] || {};

    if (settings.muteNotifications) {
      debugLog('Notifications are muted');
      return;
    }

    const { [STORAGE.onlineIndex]: prevIndex, [STORAGE.lastNotifiedAt]: lastNotifiedAt } = await this.read([
      STORAGE.onlineIndex,
      STORAGE.lastNotifiedAt
    ]);
    const previous = prevIndex || {};
    const lastTimes = lastNotifiedAt || {};

    const currentlyLiveIds = Object.keys(liveMap).filter((id) => liveMap[id] && liveMap[id].channel);
    const twitchLiveBySlugLower = new Set();
    currentlyLiveIds.forEach((id) => {
      if (!id || id.startsWith('kick:')) return;
      if (liveMap[id]?.channel) twitchLiveBySlugLower.add(String(id).toLowerCase());
    });

    const proLicense = await getProLicense();
    const proUnlocked = isProUnlocked(proLicense);
    const deferredIds = new Set();
    const proReasons = {};
    let proDeferState = {};
    if (proUnlocked) {
      const deferObj = await this.read([STORAGE.proDeferState]);
      proDeferState = deferObj[STORAGE.proDeferState] || {};
    }

    for (const id of currentlyLiveIds) {
      if (previous[id]) continue;

      const s = liveMap[id];
      if (!s?.channel) continue;

      if (proUnlocked) {
        const { decision, reason } = proDecisionFor(s, settings, id, Number(lastTimes[id] || 0));
        proReasons[id] = reason;
        if (decision === 'defer' || decision === 'suppress') {
          const stateKey = `${reason}|${s.created_at || ''}`;
          if (proDeferState[id] !== stateKey) {
            proDeferState[id] = stateKey;
            await appendProLog({
              id,
              name: s.channel.display_name || id,
              kind: 'live',
              result: decision === 'suppress' ? 'suppressed' : 'deferred',
              reason,
              viewers: Number(s.viewers || 0)
            });
          }
          if (decision === 'defer') {
            deferredIds.add(id);
            continue;
          }
          continue;
        }
      }

      const isKick = id.startsWith('kick:');

      if (isKick) {
        const slugLower = id.slice('kick:'.length).toLowerCase();
        const kickKey = `kick:${slugLower}`;
        if (twitchLiveBySlugLower.has(slugLower)) continue;

        if (notificationSettings[kickKey] !== true) continue;

        const last = lastTimes[id] || 0;
        if (Date.now() - last <= 15 * 60 * 1000) {
          debugLog(`Rate limited for ${id}, last notification: ${new Date(last).toLocaleString()}`);
          continue;
        }

        const gamePart = s.game ? ` — ${s.game}` : '';
        const message = `${s.channel.status}${gamePart}`;
        chrome.notifications.create(`kick_live_${slugLower}_${Date.now()}`, {
          type: 'basic',
          iconUrl: 'icons/icon128.png',
              requireInteraction: true,
          title: tsnI18n('streamStartedNotification', [s.channel.display_name]),
          message
        });
        lastTimes[id] = Date.now();
        if (proUnlocked) {
          delete proDeferState[id];
          await appendProLog({ id, name: s.channel.display_name || id, kind: 'live', result: 'notified', reason: proReasons[id] || 'ok', viewers: Number(s.viewers || 0) });
        }
        continue;
      }

      const login = id;
      const shouldNotify = notificationSettings[login] === true;
      if (!shouldNotify) continue;

      const last = lastTimes[id] || 0;
      if (Date.now() - last <= 15 * 60 * 1000) {
        debugLog(`Rate limited for ${id}, last notification: ${new Date(last).toLocaleString()}`);
        continue;
      }

      const gamePart = s.game ? ` — ${s.game}` : '';
      const message = `${s.channel.status}${gamePart}`;
      chrome.notifications.create(`live_${id}_${Date.now()}`, {
        type: 'basic',
        iconUrl: 'icons/icon128.png',
              requireInteraction: true,
        title: tsnI18n('streamStartedNotification', [s.channel.display_name]),
        message
      });
      lastTimes[id] = Date.now();
      if (proUnlocked) {
        delete proDeferState[id];
        await appendProLog({ id, name: s.channel.display_name || id, kind: 'live', result: 'notified', reason: proReasons[id] || 'ok', viewers: Number(s.viewers || 0) });
      }
    }

    const newIndex = {};
    currentlyLiveIds.forEach((l) => {
      if (!deferredIds.has(l)) newIndex[l] = true;
    });
    const writes = { [STORAGE.onlineIndex]: newIndex, [STORAGE.lastNotifiedAt]: lastTimes };
    if (proUnlocked) {
      Object.keys(proDeferState).forEach((key) => {
        if (!currentlyLiveIds.includes(key)) delete proDeferState[key];
      });
      writes[STORAGE.proDeferState] = proDeferState;
    }
    await this.write(writes);
  }
}

const tracker = new StreamStateManager();

const VOD_LIST_CACHE_KEY = 'tsn_vod_list_cache';
async function handleVodRequest(msg, sendResponse) {
  debugLog('VOD request received:', msg);
  const login = String(msg.username || '').toLowerCase();
  const isFirstPage = !msg.after;
  try {
    const accessToken = await tracker.ensureAccessToken({ interactive: false });
    if (!accessToken) {
      throw new Error('Not authorized');
    }
    if (isFirstPage && login) {
      const obj = await chrome.storage.local.get([VOD_LIST_CACHE_KEY]).catch(() => ({}));
      const hit = obj?.[VOD_LIST_CACHE_KEY]?.[login];
      if (hit && Array.isArray(hit.items) && hit.items.length && Date.now() - Number(hit.ts || 0) < 6 * 60 * 60 * 1000) {
        sendResponse({ ok: true, items: hit.items, cursor: hit.cursor || null, cached: true });
        tracker.getChannelVods(msg.username, accessToken, msg.limit || 20, null)
          .then(async ({ items, cursor }) => {
            const cur = await chrome.storage.local.get([VOD_LIST_CACHE_KEY]).catch(() => ({}));
            const map = cur?.[VOD_LIST_CACHE_KEY] || {};
            map[login] = { items, cursor, ts: Date.now() };
            await storageLocalSet({ [VOD_LIST_CACHE_KEY]: map });
          }).catch(() => {});
        return;
      }
    }
    debugLog('Getting VODs for username:', msg.username);
    const { items, cursor } = await tracker.getChannelVods(msg.username, accessToken, msg.limit || 20, msg.after || null);
    if (isFirstPage && login && items.length) {
      const cur = await chrome.storage.local.get([VOD_LIST_CACHE_KEY]).catch(() => ({}));
      const map = cur?.[VOD_LIST_CACHE_KEY] || {};
      map[login] = { items, cursor, ts: Date.now() };
      await storageLocalSet({ [VOD_LIST_CACHE_KEY]: map }).catch(() => {});
    }
    debugLog('VODs retrieved successfully:', items.length, 'cursor:', cursor);
    sendResponse({ ok: true, items, cursor });
  } catch (e) {
    if (isFirstPage && login) {
      const obj = await chrome.storage.local.get([VOD_LIST_CACHE_KEY]).catch(() => ({}));
      const hit = obj?.[VOD_LIST_CACHE_KEY]?.[login];
      if (hit && Array.isArray(hit.items) && hit.items.length) {
        sendResponse({ ok: true, items: hit.items, cursor: hit.cursor || null, cached: true });
        return;
      }
    }
    console.error('Error getting VODs:', e);
    sendResponse({ error: String(e?.message || e) });
  }
}

let kickTokenCache = { token: '', expiresAt: 0 };
let kickTokenPending = null;
const kickInfoCache = new Map();

async function getKickAccessToken(force = false) {
  if (!force && kickTokenPending) return kickTokenPending;
  const task = fetchKickAccessToken(force);
  if (!force) {
    kickTokenPending = task;
    task.finally(() => { if (kickTokenPending === task) kickTokenPending = null; }).catch(() => {});
  }
  return task;
}

async function fetchKickAccessToken(force = false) {
  const now = Date.now();
  if (!force && kickTokenCache.token && now < kickTokenCache.expiresAt - 60000) return kickTokenCache.token;
  if (!force) {
    try {
      const stored = await chrome.storage.local.get('tsn_kick_token');
      const parsed = stored?.tsn_kick_token;
      if (parsed?.token && now < Number(parsed.expiresAt || 0) - 60000) {
        kickTokenCache = { token: parsed.token, expiresAt: Number(parsed.expiresAt) };
        return parsed.token;
      }
    } catch (_) {}
  }
  const res = await fetchWithTimeout('https://id.kick.com/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: KICK_CLIENT_ID,
      client_secret: KICK_CLIENT_SECRET
    }).toString()
  });
  if (!res.ok) throw new Error('kick token ' + res.status);
  const json = await res.json();
  const expiresAt = now + Math.max(300, Number(json.expires_in) || 3600) * 1000;
  kickTokenCache = { token: json.access_token, expiresAt };
  try { await storageLocalSet({ tsn_kick_token: kickTokenCache }); } catch (_) {}
  return json.access_token;
}

async function fetchKickChannelInfo(slug) {
  const now = Date.now();
  const cached = kickInfoCache.get(slug);
  if (cached && now - cached.ts < 30000) return cached.info;
  let token = await getKickAccessToken();
  let res = await fetchWithTimeout('https://api.kick.com/public/v1/channels?slug=' + encodeURIComponent(slug), {
    headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' }
  });
  if (res.status === 401) {
    token = await getKickAccessToken(true);
    res = await fetchWithTimeout('https://api.kick.com/public/v1/channels?slug=' + encodeURIComponent(slug), {
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' }
    });
  }
  if (!res.ok) return null;
  const data = await res.json().catch(() => null);
  const info = data?.data?.[0] || null;
  kickInfoCache.set(slug, { info, ts: now });
  return info;
}

async function fetchKickChannelInfos(slugs) {
  const infos = {};
  if (!slugs.length) return infos;
  await Promise.all(slugs.map(async (slug) => {
    try { infos[slug] = await fetchKickChannelInfo(slug); } catch (_) { infos[slug] = null; }
  }));
  return infos;
}

function getKickStartedAt(channelInfo) {
  const stream = channelInfo?.stream || {};
  const val =
    stream.started_at ||
    stream.startedAt ||
    stream.created_at ||
    stream.started_time ||
    channelInfo?.started_at ||
    channelInfo?.startedAt ||
    null;

  if (typeof val === 'number' && Number.isFinite(val)) {
    const ms = val < 1e12 ? val * 1000 : val;
    return new Date(ms).toISOString();
  }

  return val;
}

function countDedupedLiveOnline(twitchLiveMap, kickLiveMap) {
  const twitchLiveLogins = new Set();
  let n = 0;
  for (const login of Object.keys(twitchLiveMap || {})) {
    if (twitchLiveMap[login]?.channel) {
      twitchLiveLogins.add(String(login).toLowerCase());
      n += 1;
    }
  }
  for (const key of Object.keys(kickLiveMap || {})) {
    if (!key.startsWith('kick:')) continue;
    if (!kickLiveMap[key]?.channel) continue;
    const slug = key.slice('kick:'.length).toLowerCase();
    if (twitchLiveLogins.has(slug)) continue;
    n += 1;
  }
  return n;
}

async function fetchKickStatuses(slugs, { concurrency = 8 } = {}) {
  const unique = Array.from(new Set((slugs || []).map((s) => String(s).toLowerCase().trim()).filter(Boolean)));
  const result = {};
  unique.forEach((slug) => {
    result[`kick:${slug}`] = undefined;
  });

  const infoMap = await fetchKickChannelInfos(unique);
  const infos = unique.map((slug) => ({ slug, info: infoMap[slug] || null }));

  {
    infos.forEach(({ slug, info }) => {
      const isLive = info?.stream?.is_live === true || info?.stream?.isLive === true;
      if (!info || !isLive) return;

      const stream = info.stream || {};
      const channel = {
        display_name: info.slug || slug,
        status: info.stream_title || stream.title || info.title || '',
        profile_image_url:
          info.profile_image_url ||
          stream.profile_image_url ||
          info?.user?.profile_image_url ||
          stream?.user?.profile_image_url ||
          null,
        thumbnail_url:
          info.thumbnail_url ||
          info.thumbnailUrl ||
          stream.thumbnail_url ||
          stream.thumbnailUrl ||
          stream.thumbnail ||
          stream.cover_url ||
          stream.coverUrl ||
          stream.preview_url ||
          stream.previewUrl ||
          stream.image_url ||
          stream.imageUrl ||
          null
      };

      result[`kick:${slug}`] = {
        platform: 'kick',
        username: slug,
        channel,
        game: info.category?.name || info.category_name || '',
        viewers: stream.viewer_count || stream.viewers || 0,
        created_at: getKickStartedAt(info) || new Date().toISOString()
      };
    });
  }

  return result;
}

let pollInFlight = null;
let pollPending = false;
function performPollAndBroadcast() {
  if (pollInFlight) { pollPending = true; return pollInFlight; }
  pollInFlight = (async () => {
    try { await performPollOnce(); }
    finally {
      pollInFlight = null;
      if (pollPending) { pollPending = false; performPollAndBroadcast(); }
    }
  })();
  return pollInFlight;
}
async function performPollOnce() {
  const settingsObj = await tracker.read([STORAGE.settings]);
  const settings = settingsObj[STORAGE.settings] || {};

  const pollInterval = clampPollMinutes(settings.pollMinutes);
  await tracker.scheduleNextPoll(pollInterval);

  let channelsData = await tracker.getChannelsWithData();
  let channels = channelsData.map(c => typeof c === 'string' ? c : c.username);
  debugLog('Background poll: checking channels:', channels);

  if (settings.autoFollow) {
    try {
      debugLog('Starting auto-follow process...');
      debugLog('Current settings:', settings);

      const accessToken = await tracker.getAccessToken();
      if (!accessToken) {
        debugLog('No access token available, skipping auto-follow. User needs to authorize manually.');
      } else {
        debugLog('Access token obtained, fetching followed channels...');

        const followedChannels = await tracker.getFollowedChannels(accessToken);
        debugLog('Followed channels:', followedChannels);

        const followedUsernames = followedChannels.map(channel => channel.username);

        const allChannels = [...new Set([...channels, ...followedUsernames])];
        debugLog(`Auto-follow: Found ${followedChannels.length} followed channels, total: ${allChannels.length}`);
        debugLog('All channels after merge:', allChannels);

        const newChannels = followedUsernames.filter(channel => !channels.includes(channel));
        const removedChannels = channels.filter(channel => !followedUsernames.includes(channel));
        debugLog('New channels to add:', newChannels);
        debugLog('Channels to remove (unfollowed):', removedChannels);

        if (newChannels.length > 0 || removedChannels.length > 0) {
          const existingChannelsData = await tracker.getChannelsWithData();
          const existingChannels = existingChannelsData.map(c => typeof c === 'string' ? c : c.username);

          const notificationData = await tracker.read([STORAGE.notificationSettings]);
          const existingNotificationSettings = notificationData[STORAGE.notificationSettings] || {};

          const updatedNotificationSettings = { ...existingNotificationSettings };
          newChannels.forEach(channel => {
            if (updatedNotificationSettings[channel] === undefined) {
              updatedNotificationSettings[channel] = false;
              debugLog(`Setting default notification disabled for new channel: ${channel}`);
            }
          });

          removedChannels.forEach(channel => {
            if (updatedNotificationSettings[channel] !== undefined) {
              delete updatedNotificationSettings[channel];
              debugLog(`Removed notification settings for unfollowed channel: ${channel}`);
            }
          });

          await tracker.setChannelsWithData(followedChannels);

          await tracker.write({ [STORAGE.notificationSettings]: updatedNotificationSettings });

          channelsData = followedChannels;
          channels = followedUsernames;
          debugLog(`Updated channels list: added ${newChannels.length} channels, removed ${removedChannels.length} channels`);
        } else {
          debugLog('No changes in followed channels');
        }
      }
    } catch (error) {
      console.error('Auto-follow error:', error);
      console.error('Error details:', error.message, error.stack);
    }
  } else {
    debugLog('Auto-follow is disabled');
  }

  const kickStored = await chrome.storage.local.get([STORAGE.kickChannels]);
  const kickChannelsAll = Array.isArray(kickStored[STORAGE.kickChannels]) ? kickStored[STORAGE.kickChannels] : [];

  try {
    const notificationData = await tracker.read([STORAGE.notificationSettings]);
    const existingNotificationSettings = notificationData[STORAGE.notificationSettings] || {};
    let updated = false;
    const nextNotificationSettings = { ...existingNotificationSettings };
    (kickChannelsAll || []).forEach((slug) => {
      const s = String(slug).toLowerCase();
      if (!s) return;
      const key = `kick:${s}`;
      if (nextNotificationSettings[key] === undefined) {
        nextNotificationSettings[key] = true;
        updated = true;
      }
    });
    if (updated) {
      await tracker.write({ [STORAGE.notificationSettings]: nextNotificationSettings });
    }
  } catch (_) {}
  const kickChannelsForUI = kickChannelsAll;
  const kickChannelsForNotifications = kickChannelsAll;

  const twitchGated = channels.length > 0 && (await isRateLimited());
  const [twitchResult, kickResult] = await Promise.allSettled([
    twitchGated
      ? Promise.reject(Object.assign(new Error('Twitch API rate limited (429), using cached data'), { code: 'rate_limited' }))
      : tracker.fetchStatuses(channels),
    kickChannelsForUI.length > 0 ? fetchKickStatuses(kickChannelsForUI) : Promise.resolve({})
  ]);
  let twitchLiveMap = {};
  if (twitchResult.status === 'fulfilled') {
    twitchLiveMap = twitchResult.value;
  } else {
    if (twitchResult.reason?.code === 'rate_limited') {
      console.warn('poll_rate_limited', twitchResult.reason?.message || twitchResult.reason);
    } else {
      console.error('poll_error', twitchResult.reason?.message || twitchResult.reason);
    }
    twitchLiveMap = null;
  }
  let kickLiveMapForUI = {};
  if (kickResult.status === 'fulfilled') {
    kickLiveMapForUI = kickResult.value;
  } else {
    console.error('kick_poll_error', kickResult.reason?.message || kickResult.reason);
  }

  const kickLiveMapForNotifications = kickLiveMapForUI;

  const liveMapCombinedForUI = { ...(twitchLiveMap || {}), ...kickLiveMapForUI };
  const liveMapCombinedForNotifications = { ...(twitchLiveMap || {}), ...kickLiveMapForNotifications };

  const onlineCount = countDedupedLiveOnline(twitchLiveMap || {}, kickLiveMapForUI);
  debugLog('Background poll: combined online count:', onlineCount);
  debugLog('Total channels being checked (twitch + kick(UI)):', (channels || []).length + (kickChannelsForUI || []).length);

  if (twitchLiveMap !== null || channels.length === 0) {
    await recordInsights(liveMapCombinedForNotifications, {
      twitchOk: twitchLiveMap !== null,
      kickOk: kickResult.status === 'fulfilled'
    });
    await tracker.updateBadge(onlineCount);
    await tracker.notifyNewLivesCombined(liveMapCombinedForNotifications);
  }
  maybeRevalidateProLicense().catch(() => {});
  maybeCheckNewVods().catch((e) => console.error('pro vod check error:', e));

  const lastStreamTimes = await tracker.getLastStreamTimes();
  const twitchPayloadBase = (channelsData.length ? channelsData : channels.map((u) => ({ username: u })));
  let twitchPayload;
  let keepCachedAt = null;
  if (twitchLiveMap === null && channels.length > 0) {
    const cachedObj = await tracker.read([STORAGE.cachedStreams, STORAGE.cachedAt]);
    const cachedPayload = Array.isArray(cachedObj[STORAGE.cachedStreams]) ? cachedObj[STORAGE.cachedStreams] : [];
    const cachedByLogin = {};
    cachedPayload
      .filter((item) => item && (!item.platform || item.platform === 'twitch'))
      .forEach((item) => { cachedByLogin[String(item.username || '').toLowerCase()] = item; });
    keepCachedAt = cachedObj[STORAGE.cachedAt] || null;
    twitchPayload = twitchPayloadBase.map((channelData) => {
      const username = typeof channelData === 'string' ? channelData : channelData.username;
      const cachedItem = cachedByLogin[String(username || '').toLowerCase()];
      return cachedItem || {
        username,
        platform: 'twitch',
        followedAt: typeof channelData === 'object' ? channelData.followedAt : null,
        displayName: typeof channelData === 'object' ? channelData.displayName : username,
        lastStreamTime: lastStreamTimes[username] || null
      };
    });
  } else {
    twitchPayload = twitchPayloadBase.map((channelData) => {
      const username = typeof channelData === 'string' ? channelData : channelData.username;
      const liveData = (twitchLiveMap && twitchLiveMap[username]) || { username };
      return {
        ...liveData,
        platform: 'twitch',
        followedAt: typeof channelData === 'object' ? channelData.followedAt : null,
        displayName: typeof channelData === 'object' ? channelData.displayName : username,
        lastStreamTime: lastStreamTimes[username] || null
      };
    });
  }

  const kickPayload = kickChannelsForUI.map((slug) => {
    const key = `kick:${slug}`;
    const liveData = kickLiveMapForUI[key] || { username: slug };
    return {
      ...liveData,
      platform: 'kick',
      followedAt: null,
      displayName: slug,
      lastStreamTime: null
    };
  });

  const payload = [...twitchPayload, ...kickPayload];

  await tracker.write({
    [STORAGE.cachedStreams]: payload,
    [STORAGE.cachedAt]: keepCachedAt || Date.now()
  });

  try {
    chrome.runtime.sendMessage({ type: 'streams:update', payload }).catch((error) => {
      debugLog('No popup open to receive message:', error.message);
    });
  } catch (error) {
    debugLog('Error sending message:', error.message);
  }

  try {
    if (twitchLiveMap) await checkBackgroundAudioOffline(twitchLiveMap);
  } catch (e) {
    console.error('Background audio offline check failed:', e?.message || e);
  }
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'tsn_poll_v1') performPollAndBroadcast();
  if (alarm.name === 'tsn_drive_renew_v1') {
    renewDriveTokenIfNeeded();
    runDriveSync().catch(() => {});
  }
});

chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== 'local' || syncApplyingRemote) return;
  const sectionByKey = {
    [STORAGE.channels]: 'favorites',
    [STORAGE.kickChannels]: 'favorites',
    tsn_favorites: 'favorites',
    [STORAGE.followDates]: 'favorites',
    [STORAGE.settings]: 'settings',
    [STORAGE.notificationSettings]: 'settings',
    chatTranslationSettings: 'settings',
    tsn_clips_excluded: 'clipsExcluded',
    [STORAGE.watchStats]: 'stats',
    [STORAGE.viewerHistory]: 'stats',
    [STORAGE.streamSessions]: 'stats',
    [STORAGE.vodSessions]: 'stats'
  };
  const touched = Object.keys(changes).map((k) => sectionByKey[k]).filter(Boolean);
  if (!touched.length) return;
  try {
    const settingsObj = await tracker.read([STORAGE.settings]);
    if (!syncOptionsFromSettings(settingsObj[STORAGE.settings] || {}).enabled) return;
    const state = await getSyncState();
    const now = Date.now();
    touched.forEach((name) => { state.sections[name] = { updatedAt: now }; });
    await setSyncState({ sections: state.sections });
    scheduleDriveSyncSoon();
  } catch (_) {}
});

async function ensureDriveRenewAlarm() {
  try {
    const existing = await chrome.alarms.get('tsn_drive_renew_v1');
    if (!existing) chrome.alarms.create('tsn_drive_renew_v1', { periodInMinutes: 15 });
  } catch (_) {}
}
ensureDriveRenewAlarm();

async function refreshLocaleOverride() {
  try {
    const obj = await tracker.read([STORAGE.settings]);
    await tsnLoadLocaleOverride(obj[STORAGE.settings]?.language);
  } catch (_) {   }
}
refreshLocaleOverride();
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes[STORAGE.settings]) refreshLocaleOverride();
});

chrome.runtime.onInstalled.addListener(async () => {
  await chrome.storage.local.remove(['tsn_unfollow_pending', 'tsn_unfollow_kept']).catch(() => {});
  await cleanupStorageIfNeeded();
  await syncProUnlockedFlag(await getProLicense());
  debugLog('Extension installed, setting up background polling...');
  const settingsObj = await tracker.read([STORAGE.settings]);
  const settings = settingsObj[STORAGE.settings] || {};
  const period = clampPollMinutes(settings.pollMinutes);
  debugLog('Poll period set to:', period, 'minutes');

  await tracker.scheduleNextPoll(period);
  debugLog('Created polling alarm with period:', period, 'minutes');

  const twitchChannels = await tracker.getChannels();
  const kickData = await chrome.storage.local.get([STORAGE.kickChannels]);
  const kickChannels = Array.isArray(kickData[STORAGE.kickChannels]) ? kickData[STORAGE.kickChannels] : [];

  if ((twitchChannels && twitchChannels.length > 0) || (kickChannels && kickChannels.length > 0)) {
    debugLog('Performing immediate poll with channels:', { twitch: twitchChannels, kick: kickChannels });
    setTimeout(() => {
      performPollAndBroadcast();
    }, 1000);
  } else {
    debugLog('No channels configured, clearing badge');
    await tracker.updateBadge(0);
  }
});

chrome.runtime.onStartup.addListener(async () => {
  await cleanupStorageIfNeeded();
  await syncProUnlockedFlag(await getProLicense());
  runDriveSync().catch(() => {});
  debugLog('Extension startup, setting up background polling...');
  const settingsObj = await tracker.read([STORAGE.settings]);
  const settings = settingsObj[STORAGE.settings] || {};
  const period = clampPollMinutes(settings.pollMinutes);
  debugLog('Startup poll period set to:', period, 'minutes');

  await tracker.scheduleNextPoll(period);
  debugLog('Created startup polling alarm with period:', period, 'minutes');

  const twitchChannels = await tracker.getChannels();
  const kickData = await chrome.storage.local.get([STORAGE.kickChannels]);
  const kickChannels = Array.isArray(kickData[STORAGE.kickChannels]) ? kickData[STORAGE.kickChannels] : [];
  debugLog('Startup: channels found:', { twitch: twitchChannels, kick: kickChannels });

  setTimeout(() => {
    debugLog('Performing immediate startup poll...');
    performPollAndBroadcast();
  }, 1000);
});

chrome.notifications.onClicked.addListener((notificationId) => {
  debugLog('Notification clicked:', notificationId);

  let url = null;

  const stripTs = (v) => v.replace(/_\d+$/, '');
  if (notificationId.startsWith('vod_')) {
    chrome.storage.local.get([STORAGE.proVodNotifUrls], (obj) => {
      const vodUrl = obj?.[STORAGE.proVodNotifUrls]?.[notificationId];
      if (vodUrl) chrome.tabs.create({ url: vodUrl });
    });
    return;
  }
  if (notificationId.startsWith('kick_live_') || notificationId.startsWith('kick_immediate_')) {
    const slug = stripTs(notificationId.replace(/^kick_(live|immediate)_/, ''));
    if (slug) {
      url = `https://kick.com/${encodeURIComponent(slug)}`;
      recordStreamOpen(`kick:${slug.toLowerCase()}`);
    }
  } else if (notificationId.startsWith('live_') || notificationId.startsWith('immediate_')) {
    const channelName = stripTs(notificationId.replace(/^(live|immediate)_/, ''));
    if (channelName) {
      url = `https://www.twitch.tv/${encodeURIComponent(channelName)}`;
      recordStreamOpen(channelName.toLowerCase());
    }
  }

  if (url) {
    debugLog('Opening notification URL:', url);
    chrome.tabs.create({ url });
  }
});

async function applySettingsImport(importData) {
  if (!importData || typeof importData !== 'object') {
    throw new Error(tsnI18n('driveImportInvalidFormat'));
  }
  if (!importData.version) {
    throw new Error(tsnI18n('driveImportMissingVersion'));
  }

  const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const cleanChannels = (v) => Array.isArray(v)
    ? v.map((c) => {
        const username = normalizeChannelName(c);
        if (!username) return null;
        return (c && typeof c === 'object')
          ? { username, followedAt: c.followedAt || null, displayName: String(c.displayName || username).slice(0, 100) }
          : username;
      }).filter(Boolean).slice(0, 5000)
    : null;
  const writes = {};
  if (isPlainObject(importData.settings)) {
    const importedTheme = ['auto', 'light', 'dark'].includes(importData.settings.themeMode) ? importData.settings.themeMode : 'auto';
    const importedLanguage = ['auto', 'zh_TW', 'zh_CN', 'en', 'ja', 'ko'].includes(importData.settings.language) ? importData.settings.language : 'auto';
    writes[STORAGE.settings] = { ...importData.settings, pollMinutes: clampPollMinutes(importData.settings.pollMinutes), themeMode: importedTheme, language: importedLanguage };
  }
  const cleanTwitch = cleanChannels(importData.channels);
  if (cleanTwitch) writes[STORAGE.channels] = cleanTwitch;
  const cleanKick = cleanChannels(importData.kickChannels);
  if (cleanKick) writes[STORAGE.kickChannels] = cleanKick.map(normalizeChannelName).filter(Boolean);
  if (isPlainObject(importData.notificationSettings)) writes[STORAGE.notificationSettings] = importData.notificationSettings;
  if (isPlainObject(importData.followDates)) writes[STORAGE.followDates] = importData.followDates;
  if (importData.tsn_favorites && typeof importData.tsn_favorites === 'object') writes.tsn_favorites = normalizeFavorites(importData.tsn_favorites);
  if (isPlainObject(importData.chatTranslationSettings)) writes.chatTranslationSettings = importData.chatTranslationSettings;
  if (isPlainObject(importData.tsn_clips_excluded)) writes.tsn_clips_excluded = normalizeClipsExcluded(importData.tsn_clips_excluded);
  if (isPlainObject(importData.insights)) {
    if (isPlainObject(importData.insights.viewerHistory)) writes[STORAGE.viewerHistory] = importData.insights.viewerHistory;
    if (isPlainObject(importData.insights.streamSessions)) writes[STORAGE.streamSessions] = importData.insights.streamSessions;
    if (isPlainObject(importData.insights.vodSessions)) writes[STORAGE.vodSessions] = importData.insights.vodSessions;
    if (isPlainObject(importData.insights.watchStats)) writes[STORAGE.watchStats] = importData.insights.watchStats;
  }
  if (Object.keys(writes).length === 0) throw new Error(tsnI18n('driveImportInvalidFormat'));
  await tracker.write(writes);

  const settings = importData.settings || {};
  const period = clampPollMinutes(settings.pollMinutes);
  await tracker.scheduleNextPoll(period);

  setTimeout(() => {
    try {
      performPollAndBroadcast();
    } catch (e) {
      console.error('Error performing poll after import:', e);
    }
  }, 0);
}

async function fetchChannelChattersCount(channel) {
  const login = String(channel || '').trim().toLowerCase();
  if (!login) {
    throw new Error('Invalid channel');
  }

  const query =
    'query GetChannelChattersCount($name: String!) {\n' +
    '  channel(name: $name) {\n' +
    '    chatters {\n' +
    '      count\n' +
    '    }\n' +
    '  }\n' +
    '}';

  const headers = {
    'Client-ID': TWITCH_GQL_CLIENT_ID,
    'Content-Type': 'application/json'
  };


  const response = await fetchWithTimeout('https://gql.twitch.tv/gql', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      operationName: 'GetChannelChattersCount',
      variables: { name: login },
      query
    })
  });

  if (!response.ok) {
    throw new Error(`GQL HTTP ${response.status}`);
  }

  const json = await response.json();
  if (Array.isArray(json?.errors) && json.errors.length > 0) {
    throw new Error(json.errors[0]?.message || 'GQL error');
  }

  const count = json?.data?.channel?.chatters?.count;
  if (count == null || Number.isNaN(Number(count))) {
    return null;
  }

  return Number(count);
}

async function buildSettingsExportPayload() {
  const allData = await tracker.read([
    STORAGE.settings,
    STORAGE.channels,
    STORAGE.kickChannels,
    STORAGE.notificationSettings,
    STORAGE.followDates
  ]);

  const localData = await chrome.storage.local.get([
    'tsn_favorites',
    'chatTranslationSettings',
    'tsn_clips_excluded',
    STORAGE.viewerHistory,
    STORAGE.streamSessions,
    STORAGE.vodSessions,
    STORAGE.watchStats
  ]);

  const localTimestamp = (() => {
    try {
      const lang = typeof navigator !== 'undefined' && navigator.language ? navigator.language : undefined;
      return new Date().toLocaleString(lang);
    } catch (_) {
      return new Date().toLocaleString();
    }
  })();

  return {
    version: '1.1',
    format: 'twitch-live-notifier-backup',
    timestamp: localTimestamp,
    exportedAt: new Date().toISOString(),
    settings: allData[STORAGE.settings] || {},
    channels: allData[STORAGE.channels] || [],
    kickChannels: allData[STORAGE.kickChannels] || [],
    notificationSettings: allData[STORAGE.notificationSettings] || {},
    followDates: allData[STORAGE.followDates] || {},
    tsn_favorites: normalizeFavorites(localData.tsn_favorites),
    chatTranslationSettings: localData.chatTranslationSettings || {},
    tsn_clips_excluded: normalizeClipsExcluded(localData.tsn_clips_excluded),
    insights: {
      viewerHistory: localData[STORAGE.viewerHistory] || {},
      streamSessions: localData[STORAGE.streamSessions] || {},
      vodSessions: localData[STORAGE.vodSessions] || {},
      watchStats: localData[STORAGE.watchStats] || {}
    }
  };
}

const OFFSCREEN_AUDIO_PATH = 'offscreen.html';
const OFFSCREEN_TARGET = 'offscreen-audio';
const STREAM_PLAYBACK_PQ_HASH = 'ed230aa1e33e07eebb8928504583da78a5173989fadfb1ac94be06a04f3cdbe9';
const STREAM_PLAYBACK_PQ_HASH_LEGACY = '0828119ded1c13477966434e15800ff57ddacf13ba1911c129dc2200705b0712';
const STREAM_PLAYBACK_QUERY =
  'query PlaybackAccessToken_Template($login: String!, $isLive: Boolean!, $vodID: ID!, $isVod: Boolean!, $playerType: String!, $platform: String!) {\n' +
  '  streamPlaybackAccessToken(channelName: $login, params: {platform: $platform, playerBackend: "mediaplayer", playerType: $playerType}) @include(if: $isLive) {\n' +
  '    value\n' +
  '    signature\n' +
  '    __typename\n' +
  '  }\n' +
  '  videoPlaybackAccessToken(id: $vodID, params: {platform: $platform, playerBackend: "mediaplayer", playerType: $playerType}) @include(if: $isVod) {\n' +
  '    value\n' +
  '    signature\n' +
  '    __typename\n' +
  '  }\n' +
  '}';

async function ensureOffscreenAudioDocument() {
  if (!chrome.offscreen) {
    throw new Error('offscreen_not_supported');
  }
  const offscreenUrl = chrome.runtime.getURL(OFFSCREEN_AUDIO_PATH);
  try {
    if (chrome.runtime.getContexts) {
      const existingContexts = await chrome.runtime.getContexts({
        contextTypes: ['OFFSCREEN_DOCUMENT'],
        documentUrls: [offscreenUrl]
      });
      if (existingContexts.length > 0) return;
    }
  } catch (_) {}
  try {
    await chrome.offscreen.createDocument({
      url: OFFSCREEN_AUDIO_PATH,
      reasons: ['AUDIO_PLAYBACK'],
      justification: 'Play Twitch live stream audio in the background using the logged-in account'
    });
  } catch (err) {
    if (!String(err?.message || err).includes('already exists')) {
      throw err;
    }
  }
}

async function closeOffscreenAudioDocument() {
  if (!chrome.offscreen) return;
  try {
    const offscreenUrl = chrome.runtime.getURL(OFFSCREEN_AUDIO_PATH);
    const existingContexts = await chrome.runtime.getContexts({
      contextTypes: ['OFFSCREEN_DOCUMENT'],
      documentUrls: [offscreenUrl]
    });
    if (existingContexts.length > 0) {
      await chrome.offscreen.closeDocument();
    }
  } catch (_) {}
}

async function sendToOffscreenAudio(message, attempt = 0) {
  await ensureOffscreenAudioDocument();
  await new Promise((resolve) => setTimeout(resolve, attempt === 0 ? 250 : 500));
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage({ ...message, target: OFFSCREEN_TARGET }, (response) => {
      if (chrome.runtime.lastError) {
        const errMsg = chrome.runtime.lastError.message || 'offscreen_message_failed';
        if (attempt < 2 && /channel closed|response.*received/i.test(errMsg)) {
          sendToOffscreenAudio(message, attempt + 1).then(resolve).catch(reject);
          return;
        }
        reject(new Error(errMsg));
        return;
      }
      resolve(response);
    });
  });
}

async function getAudioPlaybackState() {
  const data = await tracker.read([STORAGE.audioPlayback]);
  return data[STORAGE.audioPlayback] || null;
}

async function setAudioPlaybackState(state) {
  if (!state) {
    await tracker.write({ [STORAGE.audioPlayback]: null });
  } else {
    await tracker.write({ [STORAGE.audioPlayback]: state });
  }
  broadcastAudioStatus(state);
}

function broadcastAudioStatus(state) {
  try {
    chrome.runtime.sendMessage({
      type: 'audio:status',
      state: state || null
    }).catch(() => {});
  } catch (_) {}
}

function broadcastAudioFailed(error) {
  try {
    chrome.runtime.sendMessage({
      type: 'audio:failed',
      error: String(error || '')
    }).catch(() => {});
  } catch (_) {}
}

function broadcastAudioLoading(loading) {
  try {
    chrome.runtime.sendMessage({
      type: 'audio:loading',
      loading: loading || null
    }).catch(() => {});
  } catch (_) {}
}

async function getSavedAudioVolume() {
  const data = await tracker.read([STORAGE.audioVolume]);
  const vol = Number(data[STORAGE.audioVolume]);
  if (Number.isFinite(vol) && vol >= 0 && vol <= 1) return vol;
  return 1;
}

async function saveAudioVolume(volume) {
  const vol = Math.max(0, Math.min(1, Number(volume) || 0));
  await tracker.write({ [STORAGE.audioVolume]: vol });
  return vol;
}

async function getStreamPlaybackAccessToken(login, accessToken) {
  const channel = String(login || '').toLowerCase();
  if (!channel) throw new Error('invalid_channel');

  const headers = {
    'Client-ID': TWITCH_GQL_CLIENT_ID,
    'Content-Type': 'application/json',
    'Referer': 'https://www.twitch.tv/',
    'Origin': 'https://www.twitch.tv'
  };
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }

  const variables = {
    isLive: true,
    login: channel,
    isVod: false,
    vodID: '',
    playerType: 'embed',
    platform: 'site'
  };

  const persistedBody = {
    operationName: 'PlaybackAccessToken',
    variables,
    extensions: {
      persistedQuery: { version: 1, sha256Hash: STREAM_PLAYBACK_PQ_HASH }
    }
  };

  let response = await fetchWithTimeout('https://gql.twitch.tv/gql', {
    method: 'POST',
    headers,
    body: JSON.stringify(persistedBody)
  });

  if (!response.ok) {
    throw new Error(`playback_token_http_${response.status}`);
  }

  let json = await response.json();
  let needsFallback = Array.isArray(json?.errors) &&
    json.errors.some((e) => String(e?.message || '').includes('PersistedQueryNotFound'));

  if (needsFallback) {
    response = await fetchWithTimeout('https://gql.twitch.tv/gql', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        operationName: 'PlaybackAccessToken',
        variables,
        extensions: {
          persistedQuery: { version: 1, sha256Hash: STREAM_PLAYBACK_PQ_HASH_LEGACY }
        }
      })
    });
    if (!response.ok) {
      throw new Error(`playback_token_http_${response.status}`);
    }
    json = await response.json();
    needsFallback = Array.isArray(json?.errors) &&
      json.errors.some((e) => String(e?.message || '').includes('PersistedQueryNotFound'));
  }

  if (needsFallback) {
    response = await fetchWithTimeout('https://gql.twitch.tv/gql', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        operationName: 'PlaybackAccessToken_Template',
        variables,
        query: STREAM_PLAYBACK_QUERY
      })
    });
    if (!response.ok) {
      throw new Error(`playback_token_http_${response.status}`);
    }
    json = await response.json();
  }

  if (Array.isArray(json?.errors) && json.errors.length > 0) {
    throw new Error(json.errors[0]?.message || 'playback_token_gql_error');
  }

  const tokenData = json?.data?.streamPlaybackAccessToken;
  if (!tokenData?.value || !tokenData?.signature) {
    throw new Error('playback_token_missing');
  }

  return {
    value: tokenData.value,
    signature: tokenData.signature
  };
}

function buildStreamHlsUrl(login, tokenValue, signature, useLegacy = false) {
  const channel = String(login || '').toLowerCase();
  const params = new URLSearchParams({
    platform: 'web',
    p: String(Math.floor(Math.random() * 999999)),
    allow_source: 'true',
    allow_audio_only: 'true',
    playlist_include_framerate: 'true',
    supported_codecs: 'h264',
    sig: signature,
    token: tokenValue,
    fast_bread: 'true'
  });
  if (useLegacy) {
    params.set('client_id', TWITCH_GQL_CLIENT_ID);
    return `https://usher.ttvnw.net/api/channel/hls/${channel}.m3u8?${params.toString()}`;
  }
  return `https://usher.ttvnw.net/api/v2/channel/hls/${channel}.m3u8?${params.toString()}`;
}

function parseAudioOnlyUrlFromMaster(masterText, masterUrl) {
  const lines = masterText.split(/\r?\n/);
  for (let i = 0; i < lines.length - 1; i++) {
    const info = lines[i] || '';
    const next = (lines[i + 1] || '').trim();
    if (!info.includes('#EXT-X-STREAM-INF') || !next || next.startsWith('#')) continue;
    if (info.includes('VIDEO="none"') || next.includes('audio_only')) {
      return new URL(next, masterUrl).href;
    }
  }
  return null;
}

async function resolveAudioOnlyPlaylistUrl(masterUrl, login, tokenValue, signature) {
  const fetchMaster = async (url) => {
    const response = await fetchWithTimeout(url, {
      headers: {
        'Referer': 'https://player.twitch.tv/',
        'Origin': 'https://player.twitch.tv'
      }
    });
    if (!response.ok) {
      throw new Error(`m3u8_fetch_${response.status}`);
    }
    return response.text();
  };

  try {
    const text = await fetchMaster(masterUrl);
    return parseAudioOnlyUrlFromMaster(text, masterUrl) || masterUrl;
  } catch (primaryErr) {
    const legacyMaster = buildStreamHlsUrl(login, tokenValue, signature, true);
    if (legacyMaster === masterUrl) throw primaryErr;
    const text = await fetchMaster(legacyMaster);
    return parseAudioOnlyUrlFromMaster(text, legacyMaster) || legacyMaster;
  }
}

async function startBackgroundAudio(username, meta = {}) {
  const login = String(username || '').toLowerCase();
  if (!login) throw new Error('invalid_channel');

  const displayName = meta.displayName || login;
  const streamTitle = meta.streamTitle || '';
  const artwork = meta.artwork || '';

  broadcastAudioLoading({ username: login, displayName });

  try {
    const accessToken = await tracker.ensureAccessToken({ interactive: false });
    if (!accessToken) {
      throw new Error('not_authorized');
    }

    const playbackToken = await getStreamPlaybackAccessToken(login, accessToken);
    const masterUrl = buildStreamHlsUrl(login, playbackToken.value, playbackToken.signature);
    const hlsUrl = await resolveAudioOnlyPlaylistUrl(
      masterUrl,
      login,
      playbackToken.value,
      playbackToken.signature
    );
    const volume = await getSavedAudioVolume();

    const playResult = await sendToOffscreenAudio({
      type: 'offscreen:play',
      url: hlsUrl,
      volume,
      metadata: {
        username: login,
        displayName,
        streamTitle,
        artwork,
        extensionName: tsnI18n('extensionName') || ''
      }
    });
    if (!playResult?.ok) {
      throw new Error(playResult?.error || 'playback_failed');
    }

    const state = {
      username: login,
      displayName,
      streamTitle,
      artwork,
      playing: true,
      volume,
      startedAt: Date.now()
    };
    await setAudioPlaybackState(state);
    broadcastAudioLoading(null);
    return state;
  } catch (err) {
    broadcastAudioLoading(null);
    throw err;
  }
}

async function stopBackgroundAudio() {
  try {
    await sendToOffscreenAudio({ type: 'offscreen:stop' });
  } catch (_) {}
  await setAudioPlaybackState(null);
  await closeOffscreenAudioDocument();
}

async function setBackgroundAudioVolume(volume) {
  const vol = await saveAudioVolume(volume);
  const currentState = await getAudioPlaybackState();
  if (!currentState?.playing) {
    return { volume: vol };
  }
  await sendToOffscreenAudio({ type: 'offscreen:volume', volume: vol });
  const nextState = { ...currentState, volume: vol };
  await tracker.write({ [STORAGE.audioPlayback]: nextState });
  return nextState;
}

async function getBackgroundAudioStatus() {
  const savedVolume = await getSavedAudioVolume();
  const state = await getAudioPlaybackState();
  if (!state?.playing) {
    return { playing: false, state: null, volume: savedVolume };
  }
  try {
    const offscreenStatus = await sendToOffscreenAudio({ type: 'offscreen:status' });
    if (!offscreenStatus?.playing) {
      await setAudioPlaybackState(null);
      return { playing: false, state: null, volume: savedVolume };
    }
  } catch (_) {}
  return { playing: true, state, volume: state.volume ?? savedVolume };
}

async function checkBackgroundAudioOffline(twitchLiveMap) {
  const state = await getAudioPlaybackState();
  if (!state?.playing || !state.username) return;
  const liveData = twitchLiveMap?.[state.username];
  if (!liveData?.channel) {
    await stopBackgroundAudio();
  }
}


const channelLanguageCache = new Map();
async function fetchChannelLanguage(login) {
  const key = String(login || '').toLowerCase();
  if (!/^[a-z0-9_]{1,25}$/.test(key)) return '';
  const hit = channelLanguageCache.get(key);
  if (hit && Date.now() - hit.ts < 60 * 60 * 1000) return hit.language;
  if (await isRateLimited()) return hit?.language || '';
  const accessToken = await tracker.ensureAccessToken({ interactive: false }).catch(() => null);
  if (!accessToken) return hit?.language || '';
  const userId = await getTwitchUserIdCached(key, accessToken, 'user');
  if (!userId) return hit?.language || '';
  const res = await fetchWithTimeout(`${TWITCH_API_BASE}/channels?broadcaster_id=${userId}`, {
    headers: { 'Authorization': `Bearer ${accessToken}`, 'Client-Id': TWITCH_CLIENT_ID }
  }, 12000, 'user').catch(() => null);
  if (res?.status === 429) await noteRateLimit(res);
  if (!res?.ok) return hit?.language || '';
  const data = await res.json().catch(() => null);
  const language = String(data?.data?.[0]?.broadcaster_language || '').toLowerCase();
  if (language) channelLanguageCache.set(key, { language, ts: Date.now() });
  return language || hit?.language || '';
}

const CONTENT_SCRIPT_ALLOWED = new Set(['chatters:count', 'streams:list', 'audio:status', 'watch:tick', 'channel:language']);
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.target === OFFSCREEN_TARGET) return;
  const fromExtensionPage = typeof sender?.url === 'string' && sender.url.startsWith(`chrome-extension://${chrome.runtime.id}/`);
  if (!fromExtensionPage && !CONTENT_SCRIPT_ALLOWED.has(msg?.type)) {
    sendResponse({ error: 'Forbidden' });
    return false;
  }

  if (msg?.type === 'audio:start') {
    const login = String(msg.username || '').toLowerCase();
    const meta = {
      displayName: msg.displayName || login,
      streamTitle: msg.streamTitle || '',
      artwork: msg.artwork || ''
    };
    sendResponse({ ok: true, pending: true });
    startBackgroundAudio(login, meta).catch((e) => {
      console.error('audio:start error:', e);
      broadcastAudioFailed(String(e?.message || e));
    });
    return false;
  }

  let responded = false;
  const rawSendResponse = sendResponse;
  sendResponse = (value) => {
    if (!responded) {
      responded = true;
      rawSendResponse(value);
    }
  };

  (async () => {
    if (msg?.type === 'insights:deleteChannel') {
      try {
        const id = String(msg.id || '').toLowerCase();
        if (!id) { sendResponse({ ok: false }); return; }
        await deleteInsightsChannelData(id);
        sendResponse({ ok: true });
      } catch (e) {
        sendResponse({ ok: false, error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'streams:list') {
      try {
        const cached = await tracker.read([STORAGE.cachedStreams, STORAGE.cachedAt, STORAGE.settings, STORAGE.accessToken, STORAGE.tokenExpiry]);
        let payload = cached[STORAGE.cachedStreams] || [];
        const cachedAt = cached[STORAGE.cachedAt] || 0;
        const settings = cached[STORAGE.settings] || {};
        const maxAgeMs = settings.autoFollow ? 20000 : clampPollMinutes(settings.pollMinutes) * 60 * 1000;
        const isStale = Date.now() - cachedAt > maxAgeMs;

        let storedChannels = await tracker.getChannels();
        const kickData = await chrome.storage.local.get([STORAGE.kickChannels]);
        const storedKickChannels = Array.isArray(kickData[STORAGE.kickChannels]) ? kickData[STORAGE.kickChannels] : [];
        const hasTwitchChannels = Array.isArray(storedChannels) && storedChannels.length > 0;
        const hasKickChannels = Array.isArray(storedKickChannels) && storedKickChannels.length > 0;
        if (!hasTwitchChannels && !hasKickChannels) {
          if (payload.length > 0) {
            payload = [];
            await tracker.write({ [STORAGE.cachedStreams]: [], [STORAGE.cachedAt]: Date.now() });
          }
          sendResponse({ payload, cachedAt: Date.now() });
          return;
        }

        if (payload.length === 0 && hasKickChannels && !hasTwitchChannels) {
          payload = storedKickChannels.map((slug) => ({
            username: slug,
            platform: 'kick',
            channel: undefined,
            displayName: slug,
            followedAt: null,
            lastStreamTime: null
          }));
          await tracker.write({ [STORAGE.cachedStreams]: payload, [STORAGE.cachedAt]: Date.now() });
        }

        const token = cached[STORAGE.accessToken];
        const expiry = cached[STORAGE.tokenExpiry];
        const hasValidToken = token && expiry && Date.now() < expiry;
        const isTwitchItem = (item) => !item?.platform || item.platform === 'twitch';
        const needsEnrich = payload.some(item => isTwitchItem(item) && (!item?.displayName || !item?.followedAt));

        if (hasValidToken && hasTwitchChannels && (payload.length === 0 || needsEnrich)) {
          try {
            const followed = await tracker.getFollowedChannels(token);
            const map = new Map(followed.map(c => [String(c.username).toLowerCase(), c]));
            if (payload.length === 0) {
              payload = followed.map(c => ({ username: c.username, channel: undefined, displayName: c.displayName, followedAt: c.followedAt, lastStreamTime: null }));
              if (hasKickChannels) {
                payload = payload.concat(storedKickChannels.map((slug) => ({
                  username: slug,
                  platform: 'kick',
                  channel: undefined,
                  displayName: slug,
                  followedAt: null,
                  lastStreamTime: null
                })));
              }
            } else {
              payload = payload.map(item => {
                if (!isTwitchItem(item)) return item;
                const login = String(item?.username || '').toLowerCase();
                const info = map.get(login);
                if (!info) return item;
                return {
                  ...item,
                  displayName: item.displayName || info.displayName || login,
                  followedAt: item.followedAt || info.followedAt || null
                };
              });
            }
            const missingNameLogins = payload
              .filter(p => isTwitchItem(p) && (!p.displayName || p.displayName.toLowerCase() === String(p.username || '').toLowerCase()))
              .map(p => String(p.username || '').toLowerCase());
            if (missingNameLogins.length > 0) {
              const batchSize = 100;
              for (let i = 0; i < missingNameLogins.length; i += batchSize) {
                const batch = missingNameLogins.slice(i, i + batchSize);
                const url = new URL(`${TWITCH_API_BASE}/users`);
                batch.forEach(login => url.searchParams.append('login', login));
                const resp = await fetchWithTimeout(url.toString(), {
                  headers: { 'Authorization': `Bearer ${token}`, 'Client-Id': TWITCH_CLIENT_ID }
                });
                if (resp.ok) {
                  const data = await resp.json();
                  const users = data?.data || [];
                  const loginToDisplay = new Map(users.map(u => [String(u.login).toLowerCase(), u.display_name]));
                  payload = payload.map(p => {
                    const l = String(p.username || '').toLowerCase();
                    const dn = loginToDisplay.get(l);
                    return dn && (!p.displayName || p.displayName.toLowerCase() === l) ? { ...p, displayName: dn } : p;
                  });
                }
              }
            }
            await tracker.write({ [STORAGE.cachedStreams]: payload, [STORAGE.cachedAt]: Date.now() });
          } catch (e) {
            debugLog('Enrich followed data failed:', e?.message || e);
          }
        }

        sendResponse({ payload, cachedAt });

        if (settings.autoFollow) syncFollowedForInsights().catch(() => {});
        if (isStale) {
          setTimeout(() => {
            performPollAndBroadcast();
          }, 0);
        }
      } catch (e) {
        console.error('Error in streams:list:', e);
        sendResponse({ error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'test:notification') {
      try {
        chrome.notifications.create('test_notification', {
          type: 'basic',
          iconUrl: 'icons/icon128.png',
              requireInteraction: true,
            title: tsnI18n('testNotificationTitle'),
            message: tsnI18n('testNotificationMessage')
        });
        sendResponse({ ok: true });
      } catch (e) {
        sendResponse({ error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'auth:start') {
      try {
        await tracker.authorizeUser({ source: 'manual' });
        setTimeout(() => {
          performPollAndBroadcast().catch((e) => {
            console.error('Immediate refresh after auth failed:', e);
          });
        }, 0);
        sendResponse({ ok: true });
      } catch (e) {
        sendResponse({ error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'auth:check') {
      try {
        const data = await tracker.read([
          STORAGE.accessToken,
          STORAGE.tokenExpiry,
          STORAGE.authAutoBlockedUntil,
          STORAGE.authBlockReason
        ]);
        const token = data[STORAGE.accessToken];
        const expiry = data[STORAGE.tokenExpiry];
        let authorized = token && expiry && Date.now() < expiry;
        let blockedUntil = Number(data[STORAGE.authAutoBlockedUntil] || 0);
        let blockReason = data[STORAGE.authBlockReason] || '';

        if (authorized) {
          const validation = await tracker.validateAccessToken(token);
          if (!validation.valid && !validation.retriable) {
            await tracker.handleUnauthorizedToken(validation.reason || 'token_invalid');
            authorized = false;
            blockedUntil = Date.now() + AUTO_AUTH_BLOCK_MS;
            blockReason = validation.reason || 'token_invalid';
          }
        }

        if (token && expiry && (expiry - Date.now()) < (7 * 24 * 60 * 60 * 1000)) {
          debugLog('Token will expire soon, but still valid for now');
        }

        sendResponse({
          authorized,
          blockedUntil,
          blockReason,
          needsManualLogin: !authorized && blockedUntil > Date.now()
        });
      } catch (e) {
        debugLog('Auth check error:', e);
        sendResponse({ authorized: false });
      }
      return;
    }
    if (msg?.type === 'auth:revoke') {
      try {
        await chrome.storage.local.remove(['tsn_twitch_user_info', 'tsn_twitch_user_id', 'tsn_token_validated', 'tsn_followed_cache']);
        await tracker.write({
          [STORAGE.accessToken]: null,
          [STORAGE.tokenExpiry]: null,
          [STORAGE.authAutoBlockedUntil]: null,
          [STORAGE.authBlockReason]: null
        });
        sendResponse({ ok: true });
      } catch (e) {
        sendResponse({ error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'notification:get') {
      try {
        debugLog('Getting notification settings...');
        const data = await tracker.read([STORAGE.notificationSettings]);
        const notificationSettings = data[STORAGE.notificationSettings] || {};
        debugLog('Current notification settings:', notificationSettings);
        sendResponse({ settings: notificationSettings });
      } catch (e) {
        console.error('Error getting notification settings:', e);
        sendResponse({ error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'notification:save') {
      try {
        debugLog('Saving notification setting:', msg);

        if (msg.settings) {
          debugLog('Saving full notification settings:', msg.settings);
          await tracker.write({ [STORAGE.notificationSettings]: msg.settings });
        } else if (msg.channelId !== undefined) {
          const data = await tracker.read([STORAGE.notificationSettings]);
          const notificationSettings = data[STORAGE.notificationSettings] || {};
          notificationSettings[msg.channelId] = msg.enabled;
          debugLog('Updated notification settings:', notificationSettings);
          await tracker.write({ [STORAGE.notificationSettings]: notificationSettings });
        }
        sendResponse({ ok: true });
      } catch (e) {
        console.error('Error saving notification settings:', e);
        sendResponse({ error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'notification:checkChannel') {
      try {
        debugLog('Checking channel status for immediate notification:', msg.channelId);

        const settingsObj = await tracker.read([STORAGE.settings]);
        const settings = settingsObj[STORAGE.settings] || {};

        if (settings.muteNotifications) {
          debugLog('Notifications are globally muted, skipping immediate notification');
          sendResponse({ isLive: false, muted: true });
          return;
        }

        const channelId = String(msg.channelId || '');

        if (channelId.startsWith('kick:')) {
          const slugLower = channelId.slice('kick:'.length).toLowerCase();
          const kickId = `kick:${slugLower}`;

          const liveKickMap = await fetchKickStatuses([slugLower]);
          const isKickLive = liveKickMap[kickId] && liveKickMap[kickId].channel;

          if (isKickLive) {
            let isTwitchLive = false;
            try {
              const liveTwitchMap = await tracker.fetchStatuses([slugLower]);
              isTwitchLive = !!(liveTwitchMap[slugLower] && liveTwitchMap[slugLower].channel);
            } catch (_) {}

            const kickProLicense = await getProLicense();
            const kickProDeferred = isProUnlocked(kickProLicense) && proDecisionFor(liveKickMap[kickId], settings, kickId).decision !== 'allow';
            if (!isTwitchLive && !kickProDeferred) {
              const kickStream = liveKickMap[kickId];
              const kickGamePart = kickStream?.game ? ` — ${kickStream.game}` : '';
              const kickMessage = `${kickStream.channel.status}${kickGamePart}`;

              chrome.notifications.create(`kick_immediate_${slugLower}_${Date.now()}`, {
                type: 'basic',
                iconUrl: 'icons/icon128.png',
              requireInteraction: true,
                title: tsnI18n('streamLiveNotification', [kickStream.channel.display_name || slugLower]),
                message: kickMessage
              });

              const lastTimes = await tracker.read([STORAGE.lastNotifiedAt]);
              const updatedLastTimes = lastTimes[STORAGE.lastNotifiedAt] || {};
              updatedLastTimes[kickId] = Date.now();
              await tracker.write({ [STORAGE.lastNotifiedAt]: updatedLastTimes });
            }
          }

          sendResponse({ isLive: isKickLive });
          return;
        }

        const liveMap = await tracker.fetchStatuses([channelId]);
        const isLive = liveMap[channelId] && liveMap[channelId].channel;

        const twitchProLicense = await getProLicense();
        const twitchProDeferred = isLive && isProUnlocked(twitchProLicense) && proDecisionFor(liveMap[channelId], settings, channelId).decision !== 'allow';
        if (isLive && !twitchProDeferred) {
          const stream = liveMap[channelId];
          debugLog(`Sending immediate notification for ${channelId}: ${stream.channel.display_name}`);

          chrome.notifications.create(`immediate_${channelId}_${Date.now()}`, {
            type: 'basic',
            iconUrl: 'icons/icon128.png',
              requireInteraction: true,
            title: tsnI18n('streamLiveNotification', [stream.channel.display_name]),
            message: `${stream.channel.status} — ${stream.game}`
          });

          const lastTimes = await tracker.read([STORAGE.lastNotifiedAt]);
          const updatedLastTimes = lastTimes[STORAGE.lastNotifiedAt] || {};
          updatedLastTimes[channelId] = Date.now();
          await tracker.write({ [STORAGE.lastNotifiedAt]: updatedLastTimes });
        }

        sendResponse({ isLive });
      } catch (e) {
        console.error('Error checking channel status:', e);
        sendResponse({ error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'settings:get') {
      const obj = await tracker.read([STORAGE.settings]);
      const settings = obj[STORAGE.settings] || {};
      if (settings.autoBonusEnabled === undefined) settings.autoBonusEnabled = true;
      if (settings.chattersCountEnabled === undefined) settings.chattersCountEnabled = true;
      if (settings.sharedChatSourceEnabled === undefined) settings.sharedChatSourceEnabled = true;
      sendResponse({ settings });
      return;
    }
    if (msg?.type === 'settings:save') {
      try {
        const existingData = await tracker.read([STORAGE.settings]);
        const existingSettings = existingData[STORAGE.settings] || {};

        const next = Object.assign({}, existingSettings, msg.settings || {});

        next.pollMinutes = clampPollMinutes(next.pollMinutes);
        if (!['auto', 'light', 'dark'].includes(next.themeMode)) {
          next.themeMode = 'auto';
        }
        if (!['auto', 'zh_TW', 'zh_CN', 'en', 'ja', 'ko'].includes(next.language)) {
          next.language = 'auto';
        }
        if (next.autoBonusEnabled === undefined) {
          next.autoBonusEnabled = true;
        }
        if (next.chattersCountEnabled === undefined) {
          next.chattersCountEnabled = true;
        }
        if (next.sharedChatSourceEnabled === undefined) {
          next.sharedChatSourceEnabled = true;
        }
        next.proKeywords = String(next.proKeywords || '').slice(0, 500);
        next.proKeywordsEnabled = next.proKeywordsEnabled !== undefined
          ? next.proKeywordsEnabled === true
          : next.proKeywords.trim().length > 0;
        next.proQuietEnabled = next.proQuietEnabled === true;
        if (!/^\d{1,2}:\d{2}$/.test(String(next.proQuietStart || ''))) next.proQuietStart = '23:00';
        if (!/^\d{1,2}:\d{2}$/.test(String(next.proQuietEnd || ''))) next.proQuietEnd = '08:00';
        next.proViewerThreshold = Math.min(1000000, Math.max(0, Math.floor(Number(next.proViewerThreshold) || 0)));
        next.proThresholdEnabled = next.proThresholdEnabled !== undefined
          ? next.proThresholdEnabled === true
          : next.proViewerThreshold > 0;
        const cleanProIdList = (v) => Array.from(new Set(
          (Array.isArray(v) ? v : [])
            .map((x) => String(x || '').toLowerCase().trim())
            .filter((x) => /^(kick:)?[a-z0-9_]{1,30}$/.test(x))
        )).slice(0, 200);
        next.proAlwaysNotify = cleanProIdList(next.proAlwaysNotify);
        next.proNeverNotify = cleanProIdList(next.proNeverNotify).filter((x) => !next.proAlwaysNotify.includes(x));
        next.proVodNotify = next.proVodNotify === true;
        next.proExcludeKeywords = String(next.proExcludeKeywords || '').slice(0, 500);
        next.proExcludeEnabled = next.proExcludeEnabled === true;
        next.proNotifyMode = next.proNotifyMode === 'whitelist' ? 'whitelist' : 'all';
        next.proCooldownEnabled = next.proCooldownEnabled === true;
        next.proCooldownMin = Math.min(720, Math.max(1, Math.floor(Number(next.proCooldownMin) || 30)));
        next.proQuietDays = Array.from(new Set(
          (Array.isArray(next.proQuietDays) ? next.proQuietDays : [0, 1, 2, 3, 4, 5, 6])
            .map((d) => Math.floor(Number(d)))
            .filter((d) => d >= 0 && d <= 6)
        ));
        next.proVodKeywordFilter = next.proVodKeywordFilter === true;
        next.proInsightsRecord = next.proInsightsRecord !== false;


        if (next.translationEnabled === undefined) {
          next.translationEnabled = false;
        }
        if (!next.translationProvider) {
          next.translationProvider = 'microsoft';
        }
        if (!next.targetLanguage) {
          next.targetLanguage = 'auto';
        }
        if (!next.customPrefix) {
          next.customPrefix = '';
        }
        if (!['replace', 'inline'].includes(next.translationDisplayStyle)) {
          next.translationDisplayStyle = 'replace';
        }
        next.translationTranslateBots = next.translationTranslateBots === true;
        next.translationInputPreviewManualOff = next.translationInputPreviewManualOff === true;
        next.translationInputPreview = !next.translationInputPreviewManualOff;

        await tracker.write({ [STORAGE.settings]: next });
        const proFieldsChanged = ['proKeywords', 'proKeywordsEnabled', 'proQuietEnabled', 'proQuietStart', 'proQuietEnd', 'proViewerThreshold', 'proThresholdEnabled', 'proAlwaysNotify', 'proNeverNotify', 'proVodNotify', 'proExcludeKeywords', 'proExcludeEnabled', 'proNotifyMode', 'proCooldownEnabled', 'proCooldownMin', 'proQuietDays', 'proVodKeywordFilter']
          .some((k) => JSON.stringify(existingSettings[k]) !== JSON.stringify(next[k]));
        if (proFieldsChanged) await pruneProOnlineIndex();
        await tracker.scheduleNextPoll(next.pollMinutes);

        sendResponse({ ok: true, settings: next });
      } catch (e) {
        console.error('Error saving settings:', e);
        sendResponse({ error: String(e?.message || e) });
      }
      return;
    }

    if (msg?.type === 'kick:channels:list') {
      try {
        const channels = await tracker.getKickChannels();
        sendResponse({ channels });
      } catch (e) {
        sendResponse({ error: String(e?.message || e) });
      }
      return;
    }

    if (msg?.type === 'kick:channels:add') {
      try {
        const raw = Array.isArray(msg.slugs) ? msg.slugs : [];
        const normalized = Array.from(
          new Set(
            raw
              .map((s) => String(s).toLowerCase().trim())
              .filter(Boolean)
          )
        );
        const current = await tracker.getKickChannels();
        const actuallyNew = normalized.filter((s) => !current.includes(s));
        const next = await tracker.setKickChannels([...current, ...normalized]);

        if (actuallyNew.length > 0) {
          const notificationData = await tracker.read([STORAGE.notificationSettings]);
          const existingNotificationSettings = notificationData[STORAGE.notificationSettings] || {};
          const updatedNotificationSettings = { ...existingNotificationSettings };
          actuallyNew.forEach((slug) => {
            const key = `kick:${slug}`;
            if (updatedNotificationSettings[key] === undefined) {
              updatedNotificationSettings[key] = true;
            }
          });
          await tracker.write({ [STORAGE.notificationSettings]: updatedNotificationSettings });
        }

        sendResponse({ ok: true, channels: next });
        await tracker.write({ [STORAGE.cachedAt]: 0 });
        setTimeout(() => {
          performPollAndBroadcast();
        }, 500);
      } catch (e) {
        sendResponse({ error: String(e?.message || e) });
      }
      return;
    }

    if (msg?.type === 'kick:channels:remove') {
      try {
        const slug = String(msg.slug || '').toLowerCase().trim();
        if (!slug) {
          sendResponse({ error: 'Missing kick channel slug' });
          return;
        }

        const current = await tracker.getKickChannels();
        const next = current.filter((c) => c !== slug);
        await tracker.setKickChannels(next);

        const notificationData = await tracker.read([STORAGE.notificationSettings]);
        const existingNotificationSettings = notificationData[STORAGE.notificationSettings] || {};
        const key = `kick:${slug}`;
        if (existingNotificationSettings[key] !== undefined) {
          delete existingNotificationSettings[key];
          await tracker.write({ [STORAGE.notificationSettings]: existingNotificationSettings });
        }

        const cache = await tracker.read([STORAGE.cachedStreams]);
        const cachedPayload = Array.isArray(cache[STORAGE.cachedStreams]) ? cache[STORAGE.cachedStreams] : [];
        const filtered = cachedPayload.filter(
          (item) => !((item?.platform === 'kick') && String(item?.username || '').toLowerCase() === slug)
        );
        await tracker.write({ [STORAGE.cachedStreams]: filtered, [STORAGE.cachedAt]: Date.now() });
        try { chrome.runtime.sendMessage({ type: 'streams:update', payload: filtered }); } catch (_) {}

        sendResponse({ ok: true, channels: next });
        await tracker.write({ [STORAGE.cachedAt]: 0 });
        setTimeout(() => {
          performPollAndBroadcast();
        }, 500);
      } catch (e) {
        sendResponse({ error: String(e?.message || e) });
      }
      return;
    }

    if (msg?.type === 'kick:channels:deleteAll') {
      try {
        await tracker.setKickChannels([]);

        const notificationData = await tracker.read([STORAGE.notificationSettings]);
        const existingNotificationSettings = notificationData[STORAGE.notificationSettings] || {};
        const updatedNotificationSettings = { ...existingNotificationSettings };
        Object.keys(updatedNotificationSettings).forEach((k) => {
          if (String(k).startsWith('kick:')) delete updatedNotificationSettings[k];
        });
        await tracker.write({ [STORAGE.notificationSettings]: updatedNotificationSettings });

        const cache = await tracker.read([STORAGE.cachedStreams]);
        const cachedPayload = Array.isArray(cache[STORAGE.cachedStreams]) ? cache[STORAGE.cachedStreams] : [];
        const filtered = cachedPayload.filter((item) => item?.platform !== 'kick');
        await tracker.write({ [STORAGE.cachedStreams]: filtered, [STORAGE.cachedAt]: Date.now() });

        try { chrome.runtime.sendMessage({ type: 'streams:update', payload: filtered }); } catch (_) {}

        sendResponse({ ok: true, channels: [] });
        await tracker.write({ [STORAGE.cachedAt]: 0 });
        setTimeout(() => {
          performPollAndBroadcast();
        }, 500);
      } catch (e) {
        sendResponse({ error: String(e?.message || e) });
      }
      return;
    }

    if (msg?.type === 'streams:add') {
      const settingsObj = await tracker.read([STORAGE.settings]);
      const settings = settingsObj[STORAGE.settings] || {};

      if (settings.autoFollow) {
        sendResponse({ error: '自動抓取已啟用，無法手動添加頻道' });
        return;
      }

      const currentChannels = await tracker.getChannels();
      const newUsernames = msg.usernames || [];

      const actuallyNewChannels = newUsernames.filter(username => !currentChannels.includes(username.toLowerCase()));

      const next = await tracker.setChannels([...newUsernames].concat(currentChannels));

      if (actuallyNewChannels.length > 0) {
        const notificationData = await tracker.read([STORAGE.notificationSettings]);
        const existingNotificationSettings = notificationData[STORAGE.notificationSettings] || {};

        const updatedNotificationSettings = { ...existingNotificationSettings };
        actuallyNewChannels.forEach(channel => {
          if (updatedNotificationSettings[channel.toLowerCase()] === undefined) {
            updatedNotificationSettings[channel.toLowerCase()] = true;
            debugLog(`Setting default notification enabled for manually added channel: ${channel}`);
          }
        });

        await tracker.write({ [STORAGE.notificationSettings]: updatedNotificationSettings });
      }

      sendResponse({ ok: true, channels: next });
      setTimeout(() => {
        performPollAndBroadcast();
      }, 500);
      await tracker.write({ [STORAGE.cachedAt]: 0 });
      return;
    }
    if (msg?.type === 'streams:save') {
      const settingsObj = await tracker.read([STORAGE.settings]);
      const settings = settingsObj[STORAGE.settings] || {};

      if (settings.autoFollow) {
        sendResponse({ error: '自動抓取已啟用，無法手動管理頻道' });
        return;
      }

      const currentChannels = await tracker.getChannels();
      const newUsernames = msg.usernames || [];

      const actuallyNewChannels = newUsernames.filter(username => !currentChannels.includes(username.toLowerCase()));

      const next = await tracker.setChannels(newUsernames);

      if (actuallyNewChannels.length > 0) {
        const notificationData = await tracker.read([STORAGE.notificationSettings]);
        const existingNotificationSettings = notificationData[STORAGE.notificationSettings] || {};

        const updatedNotificationSettings = { ...existingNotificationSettings };
        actuallyNewChannels.forEach(channel => {
          if (updatedNotificationSettings[channel.toLowerCase()] === undefined) {
            updatedNotificationSettings[channel.toLowerCase()] = true;
            debugLog(`Setting default notification enabled for saved channel: ${channel}`);
          }
        });

        await tracker.write({ [STORAGE.notificationSettings]: updatedNotificationSettings });
      }

      sendResponse({ ok: true, channels: next });
      setTimeout(() => {
        performPollAndBroadcast();
      }, 500);
      await tracker.write({ [STORAGE.cachedAt]: 0 });
      return;
    }
    if (msg?.type === 'save_channels') {
      const { channels } = msg.payload || {};
      const currentChannels = await tracker.getChannels();
      const newChannels = Array.isArray(channels) ? channels : [];

      const actuallyNewChannels = newChannels.filter(channel => !currentChannels.includes(channel.toLowerCase()));

      const next = await tracker.setChannels(newChannels);

      if (actuallyNewChannels.length > 0) {
        const notificationData = await tracker.read([STORAGE.notificationSettings]);
        const existingNotificationSettings = notificationData[STORAGE.notificationSettings] || {};

        const updatedNotificationSettings = { ...existingNotificationSettings };
        actuallyNewChannels.forEach(channel => {
          if (updatedNotificationSettings[channel.toLowerCase()] === undefined) {
            updatedNotificationSettings[channel.toLowerCase()] = true;
            debugLog(`Setting default notification enabled for saved channel: ${channel}`);
          }
        });

        await tracker.write({ [STORAGE.notificationSettings]: updatedNotificationSettings });
      }

      sendResponse({ ok: true, channels: next });
      performPollAndBroadcast();
      return;
    }
    if (msg?.type === 'streams:remove') {
      const settingsObj = await tracker.read([STORAGE.settings]);
      const settings = settingsObj[STORAGE.settings] || {};

      if (settings.autoFollow) {
        sendResponse({ error: '自動抓取已啟用，無法手動移除頻道' });
        return;
      }

      const existing = await tracker.getChannels();
      const next = existing.filter((c) => c !== msg.username?.toLowerCase());
      await tracker.setChannels(next);

      const notificationData = await tracker.read([STORAGE.notificationSettings]);
      const notificationSettings = notificationData[STORAGE.notificationSettings] || {};
      if (notificationSettings[msg.username]) {
        delete notificationSettings[msg.username];
        await tracker.write({ [STORAGE.notificationSettings]: notificationSettings });
      }

      sendResponse({ ok: true, channels: next });
      setTimeout(() => {
        performPollAndBroadcast();
      }, 500);
      try {
        const cache = await tracker.read([STORAGE.cachedStreams]);
        const cachedPayload = Array.isArray(cache[STORAGE.cachedStreams]) ? cache[STORAGE.cachedStreams] : [];
        const filtered = cachedPayload.filter((item) => (item?.username || '').toLowerCase() !== (msg.username || '').toLowerCase());
        await tracker.write({ [STORAGE.cachedStreams]: filtered, [STORAGE.cachedAt]: Date.now() });
        try { chrome.runtime.sendMessage({ type: 'streams:update', payload: filtered }); } catch (_) {}
      } catch (e) {
        debugLog('Cache update after remove failed:', e?.message || e);
      }
      return;
    }
    if (msg?.type === 'streams:deleteAll') {
      const settingsObj = await tracker.read([STORAGE.settings]);
      const settings = settingsObj[STORAGE.settings] || {};

      if (settings.autoFollow) {
        sendResponse({ error: '自動抓取已啟用，無法手動刪除頻道' });
        return;
      }

      const kickData = await chrome.storage.local.get([STORAGE.kickChannels]);
      const kickSlugs = Array.isArray(kickData[STORAGE.kickChannels]) ? kickData[STORAGE.kickChannels] : [];
      const prevNotifData = await tracker.read([STORAGE.notificationSettings]);
      const prevNotif = prevNotifData[STORAGE.notificationSettings] || {};
      const kickNotificationSettings = {};
      kickSlugs.forEach((slug) => {
        const s = String(slug).toLowerCase();
        const key = `kick:${s}`;
        kickNotificationSettings[key] = prevNotif[key] !== undefined ? prevNotif[key] : true;
      });

      const kickOnlyPayload =
        kickSlugs.length > 0
          ? kickSlugs.map((slug) => ({
              username: slug,
              platform: 'kick',
              channel: undefined,
              displayName: slug,
              followedAt: null,
              lastStreamTime: null
            }))
          : [];

      await tracker.setChannels([]);
      await tracker.write({
        [STORAGE.notificationSettings]: kickNotificationSettings,
        [STORAGE.followDates]: {},
        [STORAGE.lastStreamTimes]: {},
        [STORAGE.cachedStreams]: kickOnlyPayload,
        [STORAGE.cachedAt]: Date.now()
      });
      try { await storageLocalSet({ tsn_user_desc_cache: {} }); } catch (_) {}
      sendResponse({ ok: true, channels: [] });
      await tracker.updateBadge(0);
      try {
        chrome.runtime.sendMessage({ type: 'streams:update', payload: kickOnlyPayload });
      } catch (_) {}
      if (kickSlugs.length > 0) {
        setTimeout(() => {
          performPollAndBroadcast();
        }, 0);
      }
      return;
    }
    if (msg?.type === 'test:autoFollow') {
      try {
        debugLog('Testing auto-follow functionality...');
        const accessToken = await tracker.ensureAccessToken({ interactive: true, source: 'manual' });
        if (!accessToken) {
          throw new Error('No access token available. Please authorize first.');
        }
        debugLog('Access token obtained for test, fetching followed channels...');

        const followedChannels = await tracker.getFollowedChannels(accessToken, { fallbackOnNetworkError: false, force: true, priority: 'channels' });
        debugLog('Test - Followed channels:', followedChannels);

        const followedUsernames = followedChannels.map(channel => channel.username);

        const currentChannels = await tracker.getChannels();
        debugLog('Test - Current channels:', currentChannels);

        const newChannels = followedUsernames.filter(channel => !currentChannels.includes(channel));
        const removedChannels = currentChannels.filter(channel => !followedUsernames.includes(channel));

        debugLog('Test - Followed channels:', followedChannels);
        debugLog('Test - New channels to add:', newChannels);
        debugLog('Test - Channels to remove (unfollowed):', removedChannels);

        if (newChannels.length > 0 || removedChannels.length > 0) {
          const notificationData = await tracker.read([STORAGE.notificationSettings]);
          const existingNotificationSettings = notificationData[STORAGE.notificationSettings] || {};

          const updatedNotificationSettings = { ...existingNotificationSettings };
          newChannels.forEach(channel => {
            if (updatedNotificationSettings[channel] === undefined) {
              updatedNotificationSettings[channel] = false;
              debugLog(`Test - Setting default notification disabled for new channel: ${channel}`);
            }
          });

          removedChannels.forEach(channel => {
            if (updatedNotificationSettings[channel] !== undefined) {
              delete updatedNotificationSettings[channel];
              debugLog(`Test - Removed notification settings for unfollowed channel: ${channel}`);
            }
          });

          await tracker.setChannels(followedUsernames);

          await tracker.write({ [STORAGE.notificationSettings]: updatedNotificationSettings });

          setTimeout(() => {
            performPollAndBroadcast();
          }, 500);
        }

        sendResponse({ ok: true, count: followedChannels.length, newCount: newChannels.length, removedCount: removedChannels.length });
      } catch (e) {
        console.error('Test auto-follow error:', e);
        sendResponse({ error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'auth:getUserInfo') {
      try {
        const accessToken = await tracker.ensureAccessToken({ interactive: false });
        if (!accessToken) {
          sendResponse({ ok: false, error: 'not_authorized', userInfo: null });
          return;
        }
        const userInfo = await getOwnTwitchUserInfo(accessToken);
        if (!userInfo) {
          sendResponse({ ok: false, error: await isRateLimited() ? 'rate_limited' : 'no_user_info', userInfo: null });
          return;
        }
        sendResponse({ ok: true, userInfo });
      } catch (e) {
        sendResponse({ ok: false, error: String(e?.message || e), userInfo: null });
      }
      return;
    }
    if (msg?.type === 'users:getInfoBatch') {
      try {
        const logins = Array.isArray(msg.logins) ? msg.logins.filter(Boolean).map((l) => String(l).toLowerCase()) : [];
        if (logins.length === 0) {
          sendResponse({ ok: true, users: {} });
          return;
        }
        const INFO_TTL_MS = 7 * 24 * 60 * 60 * 1000;
        const cacheData = await tracker.read([STORAGE.userInfoCache, STORAGE.userIdCache]);
        const infoCache = (cacheData[STORAGE.userInfoCache] && typeof cacheData[STORAGE.userInfoCache] === 'object')
          ? cacheData[STORAGE.userInfoCache] : {};
        const idCache = (cacheData[STORAGE.userIdCache] && typeof cacheData[STORAGE.userIdCache] === 'object')
          ? cacheData[STORAGE.userIdCache] : {};
        const resultMap = {};
        const stale = [];
        const now = Date.now();
        logins.forEach((login) => {
          const entry = infoCache[login];
          const idEntry = idCache[login];
          if (entry && entry.id && entry.ts && now - entry.ts < INFO_TTL_MS) {
            resultMap[login] = { id: entry.id, login: entry.login, display_name: entry.display_name, description: entry.description || '', profile_image_url: entry.profile_image_url || '' };
          } else if (idEntry?.id && idEntry.ts && now - idEntry.ts < INFO_TTL_MS && idEntry.display_name) {
            resultMap[login] = { id: idEntry.id, login, display_name: idEntry.display_name, description: entry?.description || '', profile_image_url: idEntry.profile_image_url || '' };
          } else if (idEntry?.notFound && idEntry.ts && now - idEntry.ts < 24 * 60 * 60 * 1000) {
          } else {
            stale.push(login);
          }
        });
        if (stale.length) {
          const accessToken = await tracker.ensureAccessToken({ interactive: false });
          if (accessToken && !(await isRateLimited())) {
            const batchSize = 100;
            for (let i = 0; i < stale.length; i += batchSize) {
              const batch = stale.slice(i, i + batchSize);
              const url = new URL(`${TWITCH_API_BASE}/users`);
              batch.forEach((login) => url.searchParams.append('login', login));
              const resp = await fetchWithTimeout(url.toString(), {
                headers: {
                  'Authorization': `Bearer ${accessToken}`,
                  'Client-Id': TWITCH_CLIENT_ID
                }
              }, 12000, 'channels');
              if (!resp.ok) {
                if (resp.status === 429) {
                  await noteRateLimit(resp);
                  debugLog('users:getInfoBatch rate limited, using cached info');
                  break;
                }
                if (resp.status === 401) {
                  await tracker.handleUnauthorizedToken('token_invalid');
                  break;
                }
                debugLog('users:getInfoBatch lookup failed:', resp.status);
                break;
              }
              const data = await resp.json();
              const users = data?.data || [];
              const found = new Set(users.map((u) => String(u.login).toLowerCase()));
              batch.forEach((login) => {
                if (!found.has(login)) idCache[login] = { id: null, notFound: true, ts: now };
              });
              users.forEach((u) => {
                const key = String(u.login).toLowerCase();
                const entry = {
                  id: u.id,
                  login: u.login,
                  display_name: u.display_name,
                  description: u.description || '',
                  profile_image_url: u.profile_image_url || '',
                  ts: now
                };
                infoCache[key] = entry;
                idCache[key] = { id: entry.id, profile_image_url: entry.profile_image_url, display_name: entry.display_name, ts: now };
                resultMap[key] = { id: entry.id, login: entry.login, display_name: entry.display_name, description: entry.description, profile_image_url: entry.profile_image_url };
              });
              if (i + batchSize < stale.length) {
                await new Promise((r) => setTimeout(r, 60));
              }
            }
            await tracker.write({ [STORAGE.userInfoCache]: infoCache, [STORAGE.userIdCache]: idCache });
          }
          stale.forEach((login) => {
            if (resultMap[login]) return;
            const entry = infoCache[login];
            if (entry?.id) resultMap[login] = { id: entry.id, login: entry.login, display_name: entry.display_name, description: entry.description || '', profile_image_url: entry.profile_image_url || '' };
          });
        }
        sendResponse({ ok: true, users: resultMap });
      } catch (e) {
        console.error('users:getInfoBatch error:', e);
        sendResponse({ error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'settings:export') {
      try {
        const exportData = await buildSettingsExportPayload();
        sendResponse({ ok: true, data: exportData });
      } catch (e) {
        console.error('Error exporting settings:', e);
        sendResponse({ error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'settings:import') {
      try {
        await applySettingsImport(msg.data);
        sendResponse({ ok: true });
      } catch (e) {
        console.error('Error importing settings:', e);
        sendResponse({ error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'countdown:get') {
      try {
        const remaining = await tracker.getCountdownRemaining();
        sendResponse({ ok: true, remaining });
      } catch (e) {
        console.error('Error getting countdown:', e);
        sendResponse({ error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'updateTranslationSettings') {
      try {
        await tracker.write({
          chatTranslationSettings: msg.settings
        });
        sendResponse({ ok: true });
      } catch (e) {
        console.error('Error updating translation settings:', e);
        sendResponse({ error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'channel:language') {
      try {
        const language = await fetchChannelLanguage(msg.login);
        sendResponse({ ok: !!language, language });
      } catch (e) {
        sendResponse({ ok: false, language: '', error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'chatters:count') {
      try {
        const count = await fetchChannelChattersCount(msg.channel);
        sendResponse({ ok: true, count });
      } catch (e) {
        sendResponse({ ok: false, error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'cloudDrive:authStatus') {
      try {
        const status = await getCloudDriveAuthStatus();
        const meta = await chrome.storage.local.get(['tsn_drive_last_backup']);
        sendResponse({ ok: true, status, lastBackup: meta.tsn_drive_last_backup || null });
      } catch (e) {
        sendResponse({ ok: false, error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'cloudDrive:signIn') {
      try {
        const status = await signInGoogleDrive();
        proRestorePending = true;
        try {
          await clearProTakenOverMarker();
          await clearProRestoreAttempt();
        } catch (_) {}
        sendResponse({ ok: true, status });
        (async () => {
          try {
            const restoreResult = await restoreProFromBinding({ interactiveRetry: true });
            if (!restoreResult?.ok) await ensureProBinding();
          } catch (_) {}
          try { await runDriveSync(true); } catch (_) {}
          proRestorePending = false;
          try {
            await chrome.runtime.sendMessage({ type: 'pro:stateChanged' });
          } catch (_) {}
        })();
      } catch (e) {
        sendResponse({ ok: false, error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'cloudDrive:revoke') {
      try {
        const licenseBeforeRevoke = await getProLicense();
        if (licenseBeforeRevoke?.key) {
          const bindingBeforeRevoke = await readProBinding(true, { interactiveRetry: false });
          if (bindingBeforeRevoke?.keyHash === await proKeyHash(licenseBeforeRevoke.key)) {
            await deactivateProLicense();
            try { chrome.runtime.sendMessage({ type: 'pro:stateChanged' }); } catch (_) {}
          }
        }
        await revokeGoogleDriveAccess();
        await chrome.storage.local.remove(['tsn_drive_last_backup']);
        sendResponse({ ok: true });
      } catch (e) {
        sendResponse({ ok: false, error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'cloudDrive:list') {
      try {
        const files = await listTsnDriveBackups();
        sendResponse({ ok: true, files });
      } catch (e) {
        sendResponse({ ok: false, error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'cloudDrive:upload') {
      try {
        const exportData = await buildSettingsExportPayload();
        const json = JSON.stringify(exportData, null, 2);
        const file = await uploadTsnDriveBackup(json, msg.fileName);
        const lastBackup = {
          time: exportData.exportedAt,
          fileId: file.id,
          name: file.name,
          modifiedTime: file.modifiedTime
        };
        await storageLocalSet({ tsn_drive_last_backup: lastBackup });
        sendResponse({ ok: true, file, lastBackup });
      } catch (e) {
        sendResponse({ ok: false, error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'cloudDrive:download') {
      try {
        const text = await downloadTsnDriveBackup(msg.fileId);
        sendResponse({ ok: true, text });
      } catch (e) {
        sendResponse({ ok: false, error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'cloudDrive:delete') {
      try {
        await deleteTsnDriveBackup(msg.fileId);
        sendResponse({ ok: true });
      } catch (e) {
        sendResponse({ ok: false, error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'cloudDrive:restore') {
      try {
        const fileId = msg.fileId;
        if (!fileId) throw new Error(tsnI18n('driveMissingBackupId'));
        const text = await downloadTsnDriveBackup(fileId);
        const importData = JSON.parse(text);
        await applySettingsImport(importData);
        sendResponse({ ok: true });
      } catch (e) {
        sendResponse({ ok: false, error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'vods:get') {
      await handleVodRequest(msg, sendResponse);
      return;
    }
    if (msg?.type === 'pro:status') {
      try {
        sendResponse({ ok: true, ...(await getProStatus()) });
      } catch (e) {
        sendResponse({ ok: false, error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'pro:activate') {
      try {
        sendResponse(await activateProLicense(msg.key));
      } catch (e) {
        sendResponse({ ok: false, error: 'network' });
      }
      return;
    }
    if (msg?.type === 'pro:getKeyForDeactivate') {
      try {
        const license = await getProLicense();
        sendResponse({ ok: true, key: license?.key || '' });
      } catch (e) {
        sendResponse({ ok: false, error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'pro:deactivate') {
      try {
        sendResponse(await deactivateProLicense());
      } catch (e) {
        sendResponse({ ok: false, error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'sync:status') {
      try {
        const settingsObj = await tracker.read([STORAGE.settings]);
        const settings = settingsObj[STORAGE.settings] || {};
        const opts = syncOptionsFromSettings(settings);
        const state = await getSyncState();
        const license = await getProLicense();
        const unlocked = isProUnlocked(license);
        await Promise.race([syncFollowedForInsights(), new Promise((r) => setTimeout(r, 600))]);
        if (opts.enabled && unlocked && Date.now() - state.lastSyncAt > 5 * 60 * 1000) {
          runDriveSync().catch(() => {});
        }
        const localObj = await tracker.read([STORAGE.channels, STORAGE.watchStats]);
        sendResponse({
          ok: true,
          unlocked,
          options: opts,
          lastSyncAt: state.lastSyncAt,
          lastError: state.lastError,
          favoritesCount: Array.isArray(localObj[STORAGE.channels]) ? localObj[STORAGE.channels].length : 0,
          statsWeeks: Object.keys(localObj[STORAGE.watchStats] || {}).length
        });
      } catch (e) {
        sendResponse({ ok: false, error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'sync:now') {
      const result = await runDriveSync(true);
      sendResponse(result);
      return;
    }
    if (msg?.type === 'pro:bindNow') {
      try {
        const result = await ensureProBinding({ interactiveRetry: true, manual: true });
        const status = await getProStatus();
        const driveBound = status.driveBound === true;
        sendResponse({
          ok: driveBound,
          driveBound,
          bindError: driveBound
            ? null
            : (result?.error || status.bindError || lastProBindError || getLastProBindingError() || null)
        });
      } catch (e) {
        sendResponse({ ok: false, driveBound: false, bindError: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'schedule:upcoming') {
      try {
        const license = await getProLicense();
        const unlocked = isProUnlocked(license);
        sendResponse({ ok: true, unlocked, ...(await buildScheduleUpcoming()) });
      } catch (e) {
        sendResponse({ ok: false, error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'schedule:refresh') {
      const obj = await chrome.storage.local.get([STORAGE.channels]);
      const logins = (Array.isArray(obj[STORAGE.channels]) ? obj[STORAGE.channels] : [])
        .map((s) => String(typeof s === 'string' ? s : (s?.login || s?.username || '')).toLowerCase())
        .filter((s) => /^[a-z0-9_]{1,30}$/.test(s));
      await refreshScheduleSegmentsInBackground(logins, true);
      sendResponse({ ok: true });
      return;
    }
    if (msg?.type === 'schedule:get') {
      try {
        const license = await getProLicense();
        if (!isProUnlocked(license)) {
          sendResponse({ ok: false, error: 'locked' });
          return;
        }
        const schedule = await getNextStreamSchedule(msg.username);
        let patternText = '';
        if (!schedule.nextStart) {
          const login = String(msg.username || '').toLowerCase();
          const vodMap = await getVodSessionsMap([login], 'normal').catch(() => ({}));
          const sessObj = await tracker.read([STORAGE.streamSessions]);
          const merged = mergeSessions(
            sessObj[STORAGE.streamSessions]?.[login] || [],
            vodMap[login] || []
          );
          patternText = formatPatternText(computePatternHours(merged));
        }
        sendResponse({ ok: true, ...schedule, patternText });
      } catch (e) {
        sendResponse({ ok: false, error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'followers:get') {
      try {
        const logins = [...new Set((Array.isArray(msg.logins) ? msg.logins : [])
          .map((login) => String(login || '').toLowerCase())
          .filter((login) => /^[a-z0-9_]{1,30}$/.test(login)))].slice(0, 200);
        refreshInsightsExtrasInBackground(logins, false);
        const obj = await tracker.read([STORAGE.followerHistory]);
        const followerHistory = obj[STORAGE.followerHistory] || {};
        const followers = {};
        logins.forEach((login) => {
          const summary = followerSummary(followerHistory[login], 7);
          followers[login] = { total: summary.followerTotal, delta: summary.followerDelta };
        });
        sendResponse({ ok: true, followers });
      } catch (e) {
        sendResponse({ ok: false, error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'clips:refresh') {
      try {
        const obj = await tracker.read([STORAGE.channels]);
        const logins = (Array.isArray(obj[STORAGE.channels]) ? obj[STORAGE.channels] : [])
          .map((c) => String(c?.username || c?.login || c || '').toLowerCase())
          .filter((login) => /^[a-z0-9_]{1,30}$/.test(login));
        if (!logins.length) notifyClipsRefreshDone();
        else refreshClipsLimitedInBackground(logins, msg.clipsOffsetWeeks, msg.clipsSortMode === 'new' ? 'new' : 'hot');
        sendResponse({ ok: true });
      } catch (e) {
        notifyClipsRefreshDone();
        sendResponse({ ok: false, error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'insights:get') {
      try {
        if (msg.backgroundRefresh) syncFollowedForInsights().catch(() => {});
        else await Promise.race([syncFollowedForInsights(), new Promise((r) => setTimeout(r, 600))]);
        const license = await getProLicense();
        const unlocked = isProUnlocked(license);
        sendResponse({ ok: true, unlocked, ...(await buildInsights(msg.rangeDays, msg.offsetWeeks, msg.weeklyOffsetWeeks, msg.clipsOffsetWeeks, msg.clipsSortMode, msg.clipsLatestRange, msg.wantClips !== false)) });
      } catch (e) {
        sendResponse({ ok: false, error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'insights:clear') {
      try {
        const clipsWeekKeys = [STORAGE.clipsCache, STORAGE.clipsWeekCache];
        for (let offset = 0; offset <= CLIPS_CACHE_MAX_OFFSET_WEEKS + 14; offset++) clipsWeekKeys.push(clipsWeekStorageKey(clipsWeekRange(offset).key));
        await chrome.storage.local.remove([STORAGE.viewerHistory, STORAGE.streamSessions, STORAGE.vodSessions, STORAGE.watchStats, STORAGE.audioTick, STORAGE.followerHistory, STORAGE.clipsSync, ...clipsWeekKeys]);
        watchTickByTab.clear();
        sendResponse({ ok: true });
      } catch (e) {
        sendResponse({ ok: false, error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'watch:tick') {
      await recordWatchTick(msg, sender);
      sendResponse({ ok: true });
      return;
    }
    if (msg?.type === 'stats:open') {
      await recordStreamOpen(msg.id);
      sendResponse({ ok: true });
      return;
    }
    if (msg?.type === 'audio:stop') {
      try {
        await stopBackgroundAudio();
        sendResponse({ ok: true });
      } catch (e) {
        sendResponse({ ok: false, error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'audio:status') {
      try {
        const status = await getBackgroundAudioStatus();
        sendResponse({ ok: true, ...status });
      } catch (e) {
        sendResponse({ ok: false, error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'audio:volume') {
      try {
        const state = await setBackgroundAudioVolume(msg.volume);
        sendResponse({ ok: true, state });
      } catch (e) {
        sendResponse({ ok: false, error: String(e?.message || e) });
      }
      return;
    }
    if (msg?.type === 'audio:error') {
      try {
        broadcastAudioLoading(null);
        await stopBackgroundAudio();
        broadcastAudioStatus(null);
      } catch (_) {}
      return;
    }
    if (msg?.action === 'openSettings') {
      try {
        chrome.tabs.create({
          url: chrome.runtime.getURL('popup.html#settings')
        });
        sendResponse({ success: true });
      } catch (e) {
        console.error('Error opening settings:', e);
        sendResponse({ success: false, error: String(e?.message || e) });
      }
      return;
    }
  })().catch(() => {}).finally(() => {
    if (!responded) {
      responded = true;
      rawSendResponse({ ok: true });
    }
  });
  return true;
});


