'use strict';
let currentLanguage = 'auto';
let optChatSettings = { enabled: false, provider: 'microsoft', language: 'auto', customPrefix: '', customPrefixRaw: true, displayStyle: 'replace', translateBots: false, inputPreview: true, inputPreviewManualOff: false };
let optSharedChatState = true;
let optCheckoutUrl = '';
let optBindSkipped = false;
let optBindSignedIn = null;
let optProResolved = false;
let optBindingExists = false;
let optBindNowInFlight = false;
let optCheckFallbackTimer = null;
let optCheckFallbackCount = 0;
let optCheckFallbackExhausted = false;
let optRestorePollTimer = null;
let optCurrentSection = 'appearance';
const $ = (id) => document.getElementById(id);

function optToast(text) {
  const el = $('optToast');
  if (!el || !text) return;
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(optToast._timer);
  optToast._timer = setTimeout(() => el.classList.remove('show'), 2600);
}
function optConfirm(message, onConfirm, confirmText) {
  const overlay = document.createElement('div');
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center;z-index:10200;';
  const dialog = document.createElement('div');
  dialog.style.cssText = 'background:var(--bg-secondary);border:1px solid var(--border-light);border-radius:16px;padding:24px;max-width:360px;width:90%;box-shadow:var(--shadow-strong);';
  const msg = document.createElement('div');
  msg.style.cssText = 'font-size:14px;color:var(--text-secondary);line-height:1.5;margin-bottom:16px;white-space:pre-line;';
  msg.textContent = String(message || '').replace(/<br\s*\/?>/gi, '\n');
  const row = document.createElement('div');
  row.style.cssText = 'display:flex;gap:8px;justify-content:flex-end;';
  const cancel = document.createElement('button');
  cancel.className = 'btn-secondary';
  cancel.textContent = t('cancel') || 'Cancel';
  const ok = document.createElement('button');
  ok.className = 'btn-primary';
  ok.style.background = '#ef4444';
  ok.textContent = confirmText || t('confirmDelete') || 'Confirm';
  const cleanup = () => overlay.remove();
  cancel.addEventListener('click', cleanup);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) cleanup(); });
  ok.addEventListener('click', () => { cleanup(); if (onConfirm) onConfirm(); });
  row.append(cancel, ok);
  dialog.append(msg, row);
  overlay.appendChild(dialog);
  document.body.appendChild(overlay);
}

function optApplyI18n() {
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const msg = t(el.getAttribute('data-i18n'));
    if (!msg) return;
    if (msg.includes('<br>')) {
      el.textContent = '';
      msg.split('<br>').forEach((part, i) => {
        if (i) el.appendChild(document.createElement('br'));
        el.appendChild(document.createTextNode(part));
      });
    } else el.textContent = msg;
  });
  document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
    const msg = t(el.getAttribute('data-i18n-placeholder'));
    if (msg) el.placeholder = msg;
  });
  document.querySelectorAll('[data-i18n-title]').forEach((el) => {
    const msg = t(el.getAttribute('data-i18n-title'));
    if (msg) el.title = msg;
  });
  document.title = t('settingsTab') || 'Settings';
  if (typeof applyI18n === 'function') applyI18n();
  document.title = t('settingsTab') || 'Settings';
  if (typeof refreshCustomFontLanguage === 'function') refreshCustomFontLanguage();
  if (typeof window.refreshDriveBackupI18n === 'function') window.refreshDriveBackupI18n();
  const uiLang = (chrome.i18n.getUILanguage() || '').toLowerCase();
  const legalLang = ['zh_TW','zh_CN','en','ja','ko'].includes(currentLanguage) ? currentLanguage : uiLang.startsWith('zh-cn')||uiLang.startsWith('zh-sg')||uiLang.includes('hans') ? 'zh_CN' : uiLang.startsWith('zh') ? 'zh_TW' : uiLang.startsWith('ja') ? 'ja' : uiLang.startsWith('ko') ? 'ko' : 'en';
  const legalPrefix = { zh_TW:'', zh_CN:'/zh-cn', en:'/en', ja:'/ja', ko:'/ko' }[legalLang] ?? '';
  const privacyLink = $('privacyPolicyLink'); if (privacyLink) privacyLink.href = 'https://twitnot.qzz.io' + legalPrefix + '/privacy-policy';
  const termsLink = $('termsOfServiceLink'); if (termsLink) termsLink.href = 'https://twitnot.qzz.io' + legalPrefix + '/terms';
  optSyncTranslationSegs();
  optUpdatePrefixPreview();
  if (typeof renderQuietDays === 'function') renderQuietDays();
  if (typeof syncCooldownValue === 'function') syncCooldownValue();
}
function optApplyTheme(mode) {
  const valid = ['auto', 'light', 'dark'].includes(mode) ? mode : 'auto';
  document.body.classList.remove('theme-auto', 'theme-light', 'theme-dark');
  document.body.classList.add('theme-' + valid);
}

function optPanelFor(target) {
  return target === 'pro-notify' ? $('pro-notify') : $('panel-' + target);
}
const OPT_SECTIONS = ['appearance', 'auth', 'channels', 'notify', 'translate', 'pro-notify', 'backup', 'license'];
const OPT_SECTION_ALIASES = { pro: 'pro-notify', advanced: 'pro-notify', translation: 'translate', notification: 'notify', channel: 'channels', proLicense: 'license', authorization: 'auth' };
let optSwitchSeq = 0;
function optShowSection(target) {
  target = OPT_SECTION_ALIASES[target] || target;
  if (!OPT_SECTIONS.includes(target)) return;
  const panel = optPanelFor(target);
  if (!panel) return;
  const seq = ++optSwitchSeq;
  optCurrentSection = target;
  try { history.replaceState(null, '', location.pathname + '?section=' + target); } catch (_) {}
  document.querySelectorAll('#optNav button[data-target]').forEach((b) => {
    b.classList.toggle('on', b.dataset.target === target);
  });
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (seq !== optSwitchSeq) return;
    document.querySelectorAll('.opt-panel').forEach((p) => { p.hidden = p !== panel; });
    window.scrollTo({ top: 0 });
  }));
}
function optBindNav() {
  document.querySelectorAll('#optNav button[data-target]').forEach((btn) => {
    btn.addEventListener('click', () => optShowSection(btn.dataset.target));
  });
  const wanted = new URLSearchParams(location.search).get('section');
  if (wanted) optShowSection(wanted);
}

function optMigratePrefix(value, isRaw) {
  const text = String(value || '');
  if (isRaw === true) return text;
  const m = text.trim().match(/^\[([^\[\]]+)\]$/);
  return m ? m[1].trim() : text;
}
function optPopulate(s) {
  const set = (id, v) => { const el = $(id); if (el) el.checked = !!v; };
  const val = (id, v) => { const el = $(id); if (el && v !== undefined) el.value = v; };
  val('themeMode', ['auto', 'light', 'dark'].includes(s.themeMode) ? s.themeMode : 'auto');
  val('extensionLanguage', ['zh_TW', 'zh_CN', 'en', 'ja', 'ko'].includes(s.language) ? s.language : 'auto');
  set('muteNotifications', s.muteNotifications);
  set('hidePreviews', s.hidePreviews);
  val('pollMinutes', Number(s.pollMinutes || 1));
  set('autoFollow', s.autoFollow);
  set('translationEnabled', s.translationEnabled);
  val('translationProvider', s.translationProvider || 'microsoft');
  const tl = $('targetLanguage');
  if (tl) tl.value = [...tl.options].some((o) => o.value === s.targetLanguage) ? s.targetLanguage : 'auto';
  val('customPrefix', optMigratePrefix(s.customPrefix, s.customPrefixRaw));
  val('translationDisplayStyle', ['replace', 'inline'].includes(s.translationDisplayStyle) ? s.translationDisplayStyle : 'replace');
  set('translationTranslateBots', s.translationTranslateBots === true);
  optChatSettings.inputPreviewManualOff = s.translationInputPreviewManualOff === true;
  optChatSettings.inputPreview = !optChatSettings.inputPreviewManualOff;
  set('useKDisplay', s.useKDisplay === true);
  set('autoBonusEnabled', s.autoBonusEnabled !== false);
  set('chattersCountEnabled', s.chattersCountEnabled !== false);
  set('sharedChatSourceEnabled', s.sharedChatSourceEnabled !== false);
  optSharedChatState = s.sharedChatSourceEnabled !== false;
  optSyncTranslationSegs();
  optUpdatePrefixPreview();
  optRenderSummary(s);
}
async function optLoadSettings() {
  const res = await sendMessage({ type: 'settings:get' });
  const s = res?.settings || {};
  currentLanguage = ['zh_TW', 'zh_CN', 'en', 'ja', 'ko'].includes(s.language) ? s.language : 'auto';
  await loadLocaleOverride(s.language);
  optApplyTheme(s.themeMode);
  optApplyI18n();
  optPopulate(s);
  try {
    const obj = await chrome.storage.local.get(['chatTranslationSettings']);
    const ts = obj.chatTranslationSettings || {};
    if (Object.keys(ts).length) {
      optPopulate({
        ...s,
        translationEnabled: ts.enabled !== false,
        translationProvider: ts.provider || 'microsoft',
        targetLanguage: ts.language || 'auto',
        customPrefix: ts.customPrefix,
        customPrefixRaw: ts.customPrefixRaw,
        translationDisplayStyle: ts.displayStyle || 'replace',
        translationTranslateBots: ts.translateBots === true,
        translationInputPreviewManualOff: ts.inputPreviewManualOff === true
      });
    }
  } catch (_) {}
}
function optCollectSettings() {
  const checked = (id, fallback) => { const el = $(id); return el ? el.checked : fallback; };
  const value = (id, fallback) => { const el = $(id); return el ? el.value : fallback; };
  return {
    muteNotifications: checked('muteNotifications', false),
    hidePreviews: checked('hidePreviews', false),
    pollMinutes: Math.min(5, Math.max(0.5, Math.round((Number(value('pollMinutes', 1)) || 1) * 2) / 2)),
    autoFollow: checked('autoFollow', false),
    translationEnabled: checked('translationEnabled', optChatSettings.enabled === true),
    translationProvider: value('translationProvider', optChatSettings.provider || 'microsoft'),
    targetLanguage: value('targetLanguage', optChatSettings.language || 'auto'),
    customPrefix: value('customPrefix', optChatSettings.customPrefix || ''),
    customPrefixRaw: true,
    translationDisplayStyle: value('translationDisplayStyle', optChatSettings.displayStyle || 'replace'),
    translationTranslateBots: checked('translationTranslateBots', optChatSettings.translateBots === true),
    translationInputPreview: proUnlockedState === true && $('translationInputPreview')
      ? $('translationInputPreview').checked : optChatSettings.inputPreviewManualOff !== true,
    translationInputPreviewManualOff: proUnlockedState === true && $('translationInputPreview')
      ? !$('translationInputPreview').checked : optChatSettings.inputPreviewManualOff === true,
    useKDisplay: checked('useKDisplay', false),
    autoBonusEnabled: checked('autoBonusEnabled', true),
    chattersCountEnabled: checked('chattersCountEnabled', true),
    sharedChatSourceEnabled: checked('sharedChatSourceEnabled', optSharedChatState === true),
    themeMode: value('themeMode', 'auto'),
    language: value('extensionLanguage', currentLanguage)
  };
}
async function optSaveSettings() {
  const settings = optCollectSettings();
  optApplyTheme(settings.themeMode);
  const langChanged = settings.language !== currentLanguage;
  currentLanguage = settings.language;
  optChatSettings = {
    enabled: settings.translationEnabled,
    provider: settings.translationProvider,
    language: settings.targetLanguage,
    customPrefix: settings.customPrefix,
    customPrefixRaw: true,
    displayStyle: settings.translationDisplayStyle,
    translateBots: settings.translationTranslateBots === true,
    inputPreview: settings.translationInputPreviewManualOff !== true,
    inputPreviewManualOff: settings.translationInputPreviewManualOff === true
  };
  const res = await sendMessage({ type: 'settings:save', settings });
  if (!res?.ok) { optToast('❌ ' + (res?.error || 'Save failed')); return; }
  optSharedChatState = settings.sharedChatSourceEnabled === true;
  try { await chrome.storage.local.set({ chatTranslationSettings: { ...optChatSettings } }); } catch (_) {}
  sendMessage({ type: 'updateTranslationSettings', settings: optChatSettings });
  sendMessage({ type: 'updateSharedChatSourceSettings', settings: { enabled: settings.sharedChatSourceEnabled === true } });
  if (settings.autoFollow) sendMessage({ type: 'test:autoFollow' }).then(() => optLoadChannels());
  if (langChanged) {
    await loadLocaleOverride(settings.language);
    optApplyI18n();
    optRefreshLicense();
  }
  optSyncTranslationSegs();
  optUpdatePrefixPreview();
}
function optBindSettings() {
  ['muteNotifications', 'hidePreviews', 'pollMinutes', 'autoFollow', 'translationEnabled',
   'translationProvider', 'targetLanguage', 'customPrefix', 'translationDisplayStyle',
   'translationTranslateBots', 'translationInputPreview', 'useKDisplay', 'autoBonusEnabled',
   'chattersCountEnabled', 'sharedChatSourceEnabled', 'themeMode', 'extensionLanguage']
    .forEach((id) => { const el = $(id); if (el) el.addEventListener('change', optSaveSettings); });
}

function optSyncTranslationSegs() {
  const locked = proUnlockedState !== true;
  const bots = $('translationTranslateBots');
  const seg = $('translationScopeSeg');
  if (seg) {
    seg.classList.toggle('pro-locked', locked);
    const effective = locked ? true : (bots ? bots.checked : true);
    seg.querySelectorAll('button[data-translate-bots]').forEach((btn) => {
      const active = (btn.dataset.translateBots === 'true') === effective;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
      if (btn.dataset.translateBots === 'false') {
        btn.disabled = locked;
        btn.setAttribute('aria-disabled', String(locked));
      }
    });
  }
  const badge = $('translationScopeProBadge');
  if (badge) badge.hidden = !locked;
  const preview = $('translationInputPreview');
  if (preview) {
    preview.disabled = locked;
    preview.checked = !locked && optChatSettings.inputPreviewManualOff !== true;
    preview.closest('.translation-flow-card')?.classList.toggle('pro-locked', locked);
  }
  const pBadge = $('translationInputPreviewProBadge');
  if (pBadge) pBadge.hidden = !locked;
  const styleInput = $('translationDisplayStyle');
  const styleSeg = $('translationStyleSeg');
  if (styleInput && styleSeg) {
    styleSeg.querySelectorAll('button[data-display-style]').forEach((btn) => {
      const active = btn.dataset.displayStyle === styleInput.value;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
  }
}
function optUpdatePrefixPreview() {
  const el = $('translationPrefixExampleText');
  if (!el) return;
  const target = $('targetLanguage')?.value || 'auto';
  const prefixes = { 'zh-tw': '譯', 'zh-cn': '译', en: 'Trans', ja: '訳', ko: '번역' };
  const greetings = { 'zh-tw': '你好', 'zh-cn': '你好', en: 'Hello', ja: 'こんにちは', ko: '안녕하세요' };
  const raw = ($('customPrefix')?.value || '').trim();
  const prefix = raw || `[${prefixes[target] || '譯'}]`;
  const greeting = greetings[target] || 'Hello';
  el.textContent = ($('translationDisplayStyle')?.value === 'inline')
    ? `${target === 'en' ? '你好' : 'Hello'} | ${greeting}` : `${prefix} ${greeting}`;
}
function optBindTranslationSegs() {
  const bots = $('translationTranslateBots');
  $('translationScopeSeg')?.querySelectorAll('button[data-translate-bots]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.translateBots === 'true';
      if (!next && proUnlockedState !== true) { optSyncTranslationSegs(); return; }
      if (!bots || bots.checked === next) { optSyncTranslationSegs(); return; }
      bots.checked = next;
      optSyncTranslationSegs();
      bots.dispatchEvent(new Event('change', { bubbles: true }));
    });
  });
  const styleInput = $('translationDisplayStyle');
  $('translationStyleSeg')?.querySelectorAll('button[data-display-style]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!styleInput || styleInput.value === btn.dataset.displayStyle) return;
      styleInput.value = btn.dataset.displayStyle;
      optSyncTranslationSegs();
      styleInput.dispatchEvent(new Event('change', { bubbles: true }));
    });
  });
  ['customPrefix', 'targetLanguage'].forEach((id) => {
    $(id)?.addEventListener('input', optUpdatePrefixPreview);
  });
}

async function optCheckAuth() {
  const res = await sendMessage({ type: 'auth:check' });
  const authorized = res?.authorized === true;
  const pending = $('authPending');
  if (pending) pending.hidden = authorized;
  const authSec = $('authSection');
  if (authSec) authSec.style.display = authorized ? 'none' : '';
  const auto = $('autoTrackingSection');
  if (auto) auto.style.display = authorized ? 'block' : 'none';
  if (!authorized) {
    const help = $('authorizeHelpText');
    if (help) help.textContent = t(res?.needsManualLogin ? 'authNeedsManualReloginHelp' : 'authorizeHelp') || '';
    const info = $('settingsUserInfo');
    if (info) info.style.display = 'none';
    return;
  }
  const userRes = await sendMessage({ type: 'auth:getUserInfo' });
  const u = userRes?.userInfo;
  if (!u) return;
  const wrap = $('settingsUserInfo');
  if (wrap) wrap.style.display = 'block';
  const avatar = $('settingsUserAvatar');
  if (avatar && u.profile_image_url) avatar.src = u.profile_image_url;
  if ($('settingsUserName')) $('settingsUserName').textContent = u.display_name || '';
  if ($('settingsUserLogin')) $('settingsUserLogin').textContent = u.login ? `(@${u.login})` : '';
  if ($('settingsUserDesc')) $('settingsUserDesc').textContent = u.description || '';
  if ($('settingsUserCreatedAt')) {
    $('settingsUserCreatedAt').textContent = u.created_at
      ? t('accountCreatedAt', [new Date(u.created_at).toLocaleString()]) : '';
  }
}
function optParseChannels(input, host) {
  return input.split(',').map((s) => s.trim()).filter(Boolean).map((s) => {
    const m = s.match(new RegExp('https?://(?:www\\.)?' + host + '/([^/\\?#]+)', 'i'));
    return (m ? m[1] : s).toLowerCase();
  });
}
function optRenderChips(containerId, channels, onRemove) {
  const box = $(containerId);
  if (!box) return;
  box.textContent = '';
  (channels || []).forEach((c) => {
    const tag = document.createElement('div');
    tag.className = 'tag';
    tag.appendChild(document.createTextNode(c + ' '));
    const btn = document.createElement('button');
    btn.className = 'tag-remove';
    btn.textContent = '×';
    btn.addEventListener('click', () => {
      optConfirm(t('confirmDeleteChannel', [c]), () => onRemove(c, btn), t('confirmDelete'));
    });
    tag.appendChild(btn);
    box.appendChild(tag);
  });
}
async function optLoadChannels() {
  const res = await sendMessage({ type: 'streams:list' });
  if (res?.payload) {
    const channels = res.payload
      .filter((i) => !i?.platform || i.platform === 'twitch')
      .map((s) => s.username).filter(Boolean);
    optRenderChips('chips', channels, async (name, btn) => {
      btn.disabled = true;
      const r = await sendMessage({ type: 'streams:remove', username: name });
      if (r?.ok) { optLoadChannels(); optToast(t('channelRemoved')); }
      else { btn.disabled = false; optToast('❌ ' + (r?.error || t('deleteFailed'))); }
    });
  }
}
async function optLoadKickChannels() {
  const res = await sendMessage({ type: 'kick:channels:list' });
  const channels = res?.channels || [];
  optRenderChips('kickChips', channels, async (slug, btn) => {
    btn.disabled = true;
    const r = await sendMessage({ type: 'kick:channels:remove', slug });
    if (r?.ok) { optLoadKickChannels(); optToast(t('channelRemoved')); }
    else { btn.disabled = false; optToast('❌ ' + (r?.error || t('deleteFailed'))); }
  });
  const notif = await sendMessage({ type: 'notification:get' });
  const settings = notif?.settings || {};
  const box = $('kickNotificationChannels');
  if (!box) return;
  box.textContent = '';
  channels.forEach((c) => {
    const slug = String(c).toLowerCase();
    if (!slug) return;
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:12px;padding:6px 0;border-bottom:1px solid var(--border-light);';
    const left = document.createElement('div');
    left.textContent = slug;
    const label = document.createElement('label');
    label.className = 'toggle-switch';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = settings[`kick:${slug}`] === true;
    input.addEventListener('change', async () => {
      const cur = await sendMessage({ type: 'notification:get' });
      const next = cur?.settings || {};
      next[`kick:${slug}`] = input.checked;
      const saved = await sendMessage({ type: 'notification:save', settings: next });
      if (saved?.ok && input.checked) sendMessage({ type: 'notification:checkChannel', channelId: `kick:${slug}` });
    });
    const slider = document.createElement('span');
    slider.className = 'toggle-slider';
    label.append(input, slider);
    row.append(left, label);
    box.appendChild(row);
  });
}
function optBindChannels() {
  $('authorizeBtn')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    const res = await sendMessage({ type: 'auth:start' });
    btn.disabled = false;
    if (res?.ok) { optToast('✅ ' + t('authorizationSuccess')); optCheckAuth(); optLoadChannels(); }
    else optToast('❌ ' + t('authorizationFailed', [res?.error || t('unknown')]));
  });
  $('testAutoFollow')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    const res = await sendMessage({ type: 'test:autoFollow' });
    btn.disabled = false;
    if (res?.ok) { optToast('✅ ' + t('fetchComplete', [res.count])); optLoadChannels(); }
    else optToast('❌ ' + t('fetchFailed', [res?.error || t('unknown')]));
  });
  const addTwitch = async () => {
    const input = $('channelInput');
    const value = input?.value.trim() || '';
    if (!value) { optToast(t('pleaseEnterChannelName')); return; }
    const names = optParseChannels(value, 'twitch\\.tv');
    const res = await sendMessage({ type: 'streams:add', usernames: names });
    if (res?.ok) { input.value = ''; optLoadChannels(); optToast(t('addedChannels', [names.length])); }
    else optToast(t('addChannelFailed'));
  };
  $('addChannel')?.addEventListener('click', addTwitch);
  $('channelInput')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addTwitch(); } });
  const addKick = async () => {
    const input = $('kickChannelInput');
    const value = input?.value.trim() || '';
    if (!value) { optToast(t('pleaseEnterChannelName')); return; }
    const slugs = optParseChannels(value, 'kick\\.com');
    const res = await sendMessage({ type: 'kick:channels:add', slugs });
    if (res?.ok) { input.value = ''; optLoadKickChannels(); optToast(t('addedChannels', [slugs.length])); }
    else optToast(t('addChannelFailed'));
  };
  $('addKickChannel')?.addEventListener('click', addKick);
  $('kickChannelInput')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addKick(); } });
  $('deleteAllChannels')?.addEventListener('click', () => {
    optConfirm(t('deleteAllChannelsConfirm'), async () => {
      const res = await sendMessage({ type: 'streams:deleteAll' });
      if (res?.ok) { optLoadChannels(); optToast(t('allChannelsDeleted')); }
      else optToast('❌ ' + (res?.error || t('deleteFailed')));
    }, t('deleteAllChannels'));
  });
  $('deleteAllKickChannels')?.addEventListener('click', () => {
    optConfirm(t('deleteAllKickChannelsConfirm'), async () => {
      const res = await sendMessage({ type: 'kick:channels:deleteAll' });
      if (res?.ok) { optLoadKickChannels(); optToast(t('allKickChannelsDeleted')); }
      else optToast('❌ ' + (res?.error || t('deleteFailed')));
    }, t('deleteAllKickChannels'));
  });
}

function optBindBackup() {
  $('exportSettings')?.addEventListener('click', async () => {
    const res = await sendMessage({ type: 'settings:export' });
    if (!res?.ok) { optToast('❌ ' + (res?.error || 'Export failed')); return; }
    const blob = new Blob([JSON.stringify(res.data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `twitch-live-extension-settings-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    optToast('✅ ' + t('exportSuccess'));
  });
  $('importSettings')?.addEventListener('click', () => $('importFileInput')?.click());
  $('importFileInput')?.addEventListener('change', (event) => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) { optToast('❌ ' + t('noFileSelected')); return; }
    if (file.size > 5 * 1024 * 1024) { optToast('❌ ' + t('importFailed', ['File too large'])); return; }
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = JSON.parse(e.target.result);
        if (!data.version || !data.settings) throw new Error('Invalid settings file format');
        optConfirm(t('importConfirm', [data.timestamp || 'Unknown']), async () => {
          const res = await sendMessage({ type: 'settings:import', data });
          if (res?.ok) {
            optToast('✅ ' + t('importSuccess'));
            await optLoadSettings();
            optLoadChannels();
            optLoadKickChannels();
            if (typeof window.refreshDriveAuthUI === 'function') window.refreshDriveAuthUI();
          } else optToast('❌ ' + t('importFailed', [res?.error || 'Unknown error']));
        }, t('confirmImport'));
      } catch (err) {
        optToast('❌ ' + t('importFailed', [err.message]));
      }
    };
    reader.onerror = () => optToast('❌ ' + t('importFailed', ['Read error']));
    reader.readAsText(file);
  });
}

function optLicMessage(text, isError) {
  const el = $('licMessage');
  if (!el) return;
  el.textContent = text || '';
  el.hidden = !text;
  el.classList.toggle('is-error', !!isError);
}
function optRenderBindError(bindError) {
  const el = $('licBindError');
  if (!el) return;
  const detail = typeof bindError === 'string' ? bindError.trim() : '';
  el.hidden = !detail;
  el.textContent = detail ? t('proBindFailed', [detail]) : '';
}
function optRenderSummary(s) {
  const el = $('licSummaryText');
  if (!el) return;
  if (!proUnlockedState) { el.textContent = ''; return; }
  const settings = s || {};
  const keywords = String(settings.proKeywords || '').split(/[,，、\n]+/).map((k) => k.trim()).filter(Boolean);
  const featuresOn = [
    settings.proKeywordsEnabled !== undefined ? settings.proKeywordsEnabled === true : keywords.length > 0,
    settings.proExcludeEnabled === true,
    settings.proThresholdEnabled !== undefined ? settings.proThresholdEnabled === true : Number(settings.proViewerThreshold) > 0,
    settings.proCooldownEnabled === true,
    settings.proQuietEnabled === true,
    settings.proVodNotify === true,
    settings.proNotifyMode === 'whitelist'
  ].filter(Boolean).length;
  const exceptions = (Array.isArray(settings.proAlwaysNotify) ? settings.proAlwaysNotify.length : 0)
    + (Array.isArray(settings.proNeverNotify) ? settings.proNeverNotify.length : 0);
  const parts = [featuresOn > 0 ? t('proSummaryFeatures', [String(featuresOn)]) : t('proSummaryNone')];
  if (exceptions > 0) parts.push(t('proSummaryExceptions', [String(exceptions)]));
  el.textContent = parts.join(' · ');
}
function optSendWithTimeout(msg, ms) {
  return Promise.race([
    sendMessage(msg),
    new Promise((resolve) => setTimeout(() => resolve(null), ms || 15000))
  ]);
}
function optArmCheckFallback() {
  if (optCheckFallbackTimer) clearTimeout(optCheckFallbackTimer);
  optCheckFallbackTimer = setTimeout(() => {
    if (optProResolved) return;
    optCheckFallbackCount += 1;
    if (optCheckFallbackCount < 3) {
      optRefreshBindGate();
      optRefreshLicense();
      optArmCheckFallback();
      return;
    }
    optCheckFallbackExhausted = true;
    optApplyBindGate();
  }, 15000);
}
function optResetCheckFallback() {
  optCheckFallbackCount = 0;
  optCheckFallbackExhausted = false;
  optArmCheckFallback();
}
function optApplyBindGate() {
  const gate = $('licBindGate');
  const keyRow = $('licLicenseRow');
  const note = $('licBindNote');
  if (!gate || !keyRow) return;
  const signedIn = optBindSignedIn === true;
  const checking = !optBindSkipped && (optBindSignedIn === null || (signedIn && !optProResolved));
  const timedOut = checking && optCheckFallbackExhausted;
  const showInput = !checking && (signedIn || optBindSkipped) && !proUnlockedState;
  gate.hidden = showInput || (optProResolved && proUnlockedState);
  keyRow.hidden = !showInput;
  const signin = $('licBindSignInBtn');
  const skip = $('licBindSkip');
  if (signin) {
    signin.disabled = checking && !timedOut;
    const label = signin.querySelector('span');
    if (label) {
      if (checking && !timedOut) label.removeAttribute('data-i18n');
      else label.setAttribute('data-i18n', 'proBindSignInBtn');
      label.textContent = (checking && !timedOut) ? t('proCheckingBinding') : t('proBindSignInBtn');
    }
  }
  if (skip) skip.hidden = checking && !timedOut;
  if (note) {
    note.hidden = !showInput && !timedOut;
    note.textContent = timedOut
      ? t('proCheckingBindingTimeout')
      : (signedIn
        ? (optBindingExists ? t('proBindNeedsKey') : t('proBindHintReady'))
        : t('proBindSkippedNote'));
    note.classList.toggle('bind-note-ok', !!signedIn && !timedOut);
    note.classList.toggle('bind-note-warn', !signedIn || timedOut);
  }
}
async function optRefreshBindGate() {
  const res = await optSendWithTimeout({ type: 'cloudDrive:authStatus' });
  if (res) optBindSignedIn = res?.status?.signedIn === true;
  optApplyBindGate();
}
async function optRefreshLicense() {
  const res = await optSendWithTimeout({ type: 'pro:status' });
  if (!res) { document.body.classList.add('pro-locked'); const f = $('proFeatures'); if (f) { f.classList.add('locked'); f.inert = true; } optApplyBindGate(); return; }
  if (!res.unlocked && res.restorePending === true) {
    document.body.classList.add('pro-locked'); const f = $('proFeatures'); if (f) { f.classList.add('locked'); f.inert = true; }
    optProResolved = false;
    if (!optRestorePollTimer) {
      optRestorePollTimer = setTimeout(() => { optRestorePollTimer = null; optRefreshLicense(); }, 3000);
    }
    optApplyBindGate();
    return;
  }
  optProResolved = true;
  optCheckFallbackCount = 0;
  optCheckFallbackExhausted = false;
  if (optCheckFallbackTimer) { clearTimeout(optCheckFallbackTimer); optCheckFallbackTimer = null; }
  optBindingExists = res.bindingExists === true;
  proUnlockedState = res.unlocked === true;
  optCheckoutUrl = res.checkoutUrl || '';
  document.body.classList.toggle('pro-locked', !proUnlockedState);
  { const f = $('proFeatures'); if (f) { f.classList.toggle('locked', !proUnlockedState); f.inert = !proUnlockedState; } }
  if (typeof applyCustomFont === 'function') applyCustomFont();
  optSyncTranslationSegs();
  const statusText = $('licStatusText');
  if (statusText) {
    statusText.textContent = t('proLockedNote');
    if (statusText.parentElement) statusText.parentElement.hidden = proUnlockedState;
  }
  const unlockedRow = $('licUnlockedRow');
  if (unlockedRow) unlockedRow.hidden = !proUnlockedState;
  const driveBound = res.driveBound === true;
  const driveSignedIn = res.driveSignedIn === true;
  const wrap = $('licDeactivateWrap');
  if (wrap) wrap.hidden = !(proUnlockedState && !driveBound);
  const bound = $('licBoundText');
  if (bound) {
    bound.textContent = driveBound ? t('proBoundYes') : t('proBoundNo');
    bound.classList.toggle('pro-bound-no', !driveBound);
    bound.hidden = !proUnlockedState;
  }
  const bindNow = $('licBindNowBtn');
  if (bindNow) {
    bindNow.hidden = !(proUnlockedState && !driveBound && driveSignedIn);
    if (!optBindNowInFlight) { bindNow.disabled = false; bindNow.textContent = t('proBindNowBtn'); }
  }
  const note = $('licBindStatusNote');
  if (note) {
    const show = proUnlockedState && !driveBound && !driveSignedIn;
    note.hidden = !show;
    note.textContent = show ? t('proBindSkippedNote') : '';
  }
  optRenderBindError(proUnlockedState && !driveBound ? res.bindError : '');
  if (proUnlockedState && res.restored === true) optLicMessage(t('proAutoRestored'));
  else if (!proUnlockedState) optLicMessage('');
  if (proUnlockedState) {
    const gate = $('licBindGate');
    const bindNote = $('licBindNote');
    if (gate) gate.hidden = true;
    if (bindNote) bindNote.hidden = true;
  }
  const buyRow = $('licBuyRow');
  if (buyRow) buyRow.hidden = proUnlockedState || !optCheckoutUrl;
  if (proUnlockedState) {
    const sres = await sendMessage({ type: 'settings:get' });
    optRenderSummary(sres?.settings || {});
  } else optRenderSummary({});
  optRefreshBindGate();
}
function optBindLicense() {
  const activate = async () => {
    const keyInput = $('licLicenseKey');
    const key = keyInput?.value?.trim() || '';
    if (!key) { optLicMessage(t('proInvalidKey'), true); return; }
    const btn = $('licActivateBtn');
    if (btn) btn.disabled = true;
    const res = await sendMessage({ type: 'pro:activate', key });
    if (btn) btn.disabled = false;
    if (!res?.ok) {
      const map = { invalid: 'proInvalidKey', disabled: 'proDisabledKey', limit: 'proLimitReached', network: 'proNetworkError', not_configured: 'proNotConfigured', empty: 'proInvalidKey' };
      optLicMessage(t(map[res?.error] || 'proNetworkError'), true);
      if (res?.error === 'limit') chrome.tabs.create({ url: 'https://twitnot.qzz.io/reset?key=' + encodeURIComponent(key) });
      return;
    }
    optLicMessage('');
    if (keyInput) keyInput.value = '';
    optRefreshLicense();
    if (typeof refreshStatus === 'function') refreshStatus();
  };
  $('licActivateBtn')?.addEventListener('click', activate);
  $('licLicenseKey')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') activate(); });
  $('licBindSignInBtn')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    const res = await sendMessage({ type: 'cloudDrive:signIn' });
    btn.disabled = false;
    if (!res || res.ok === false) {
      const note = $('licBindNote');
      if (note) {
        note.hidden = false;
        note.textContent = t('googleSignInFailed', [res?.error || 'network']);
        note.classList.add('bind-note-warn');
        note.classList.remove('bind-note-ok');
      }
      return;
    }
    optProResolved = false;
    optResetCheckFallback();
    optRefreshBindGate();
    optRefreshLicense();
    if (typeof window.refreshDriveAuthUI === 'function') window.refreshDriveAuthUI();
  });
  $('licBindSkip')?.addEventListener('click', () => { optBindSkipped = true; optApplyBindGate(); });
  $('licBindNowBtn')?.addEventListener('click', async (e) => {
    if (optBindNowInFlight) return;
    optBindNowInFlight = true;
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = t('proBindingNow');
    const res = await sendMessage({ type: 'pro:bindNow' });
    optBindNowInFlight = false;
    btn.disabled = false;
    btn.textContent = t('proBindNowBtn');
    if (res?.driveBound !== true && res?.bindError) optRenderBindError(res.bindError);
    optRefreshLicense();
    if (typeof window.refreshDriveAuthUI === 'function') window.refreshDriveAuthUI();
  });
  $('licBuyBtn')?.addEventListener('click', () => {
    if (optCheckoutUrl) chrome.tabs.create({ url: optCheckoutUrl });
  });
  $('licDeactivateBtn')?.addEventListener('click', async () => {
    const res = await sendMessage({ type: 'pro:getKeyForDeactivate' });
    const box = $('licDeactivateConfirm');
    const keyText = $('licDeactivateKeyText');
    if (!box || !keyText) return;
    keyText.dataset.key = res?.key || '';
    keyText.textContent = '••••-••••-••••-••••';
    const toggle = $('licDeactivateToggleBtn');
    if (toggle) {
      toggle.dataset.shown = '0';
      const label = toggle.querySelector('span');
      if (label) label.textContent = t('proDeactivateShowKey');
    }
    const check = $('licDeactivateBackupCheck');
    if (check) { check.checked = false; check.disabled = true; }
    const hint = $('licDeactivateBackupHint');
    if (hint) hint.hidden = false;
    const confirmBtn = $('licDeactivateConfirmBtn');
    if (confirmBtn) confirmBtn.disabled = true;
    box.hidden = false;
  });
  const unlockBackupCheck = () => {
    const check = $('licDeactivateBackupCheck');
    if (check) check.disabled = false;
    const hint = $('licDeactivateBackupHint');
    if (hint) hint.hidden = true;
  };
  $('licDeactivateToggleBtn')?.addEventListener('click', (e) => {
    const keyText = $('licDeactivateKeyText');
    const label = e.currentTarget.querySelector('span');
    const shown = e.currentTarget.dataset.shown === '1';
    e.currentTarget.dataset.shown = shown ? '0' : '1';
    if (keyText) keyText.textContent = shown ? '••••-••••-••••-••••' : (keyText.dataset.key || '');
    if (!shown) unlockBackupCheck();
    if (label) label.textContent = t(shown ? 'proDeactivateShowKey' : 'proDeactivateHideKey');
  });
  $('licDeactivateCopyBtn')?.addEventListener('click', async (e) => {
    const keyText = $('licDeactivateKeyText');
    try { await navigator.clipboard.writeText(keyText?.dataset.key || ''); } catch (_) {}
    unlockBackupCheck();
    const label = e.currentTarget.querySelector('span');
    if (label) {
      const original = label.textContent;
      label.textContent = t('proDeactivateCopied');
      setTimeout(() => { label.textContent = original; }, 1500);
    }
  });
  $('licDeactivateBackupCheck')?.addEventListener('change', (e) => {
    const btn = $('licDeactivateConfirmBtn');
    if (btn) btn.disabled = !e.target.checked;
  });
  $('licDeactivateCancelBtn')?.addEventListener('click', () => {
    const box = $('licDeactivateConfirm');
    if (box) box.hidden = true;
  });
  $('licDeactivateConfirmBtn')?.addEventListener('click', async () => {
    const box = $('licDeactivateConfirm');
    if (box) box.hidden = true;
    await sendMessage({ type: 'pro:deactivate' });
    optLicMessage('');
    optRefreshLicense();
    if (typeof refreshStatus === 'function') refreshStatus();
  });
  window.onDriveAuthChanged = function onDriveAuthChanged() {
    optProResolved = false;
    optResetCheckFallback();
    optRefreshBindGate();
    optRefreshLicense();
  };
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === 'pro:stateChanged') {
      optRefreshLicense();
      if (typeof window.refreshDriveAuthUI === 'function') window.refreshDriveAuthUI();
    }
  });
}

document.addEventListener('DOMContentLoaded', async () => {
  optBindNav();
  optBindSettings();
  optBindTranslationSegs();
  optBindChannels();
  optBindBackup();
  optBindLicense();
  optResetCheckFallback();
  optApplyBindGate();
  await optLoadSettings();
  optCheckAuth();
  optLoadChannels();
  optLoadKickChannels();
  optRefreshLicense();
});

(function(){function init(){var b=document.getElementById('backToTop');if(!b)return;var tick=false;function sync(){tick=false;b.classList.toggle('show',window.scrollY>120);if(b.title)b.setAttribute('aria-label',b.title);}window.addEventListener('scroll',function(){if(!tick){tick=true;requestAnimationFrame(sync);}},{passive:true});sync();b.addEventListener('click',function(){var reduce=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;window.scrollTo({top:0,behavior:reduce?'auto':'smooth'});});}if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();})();
