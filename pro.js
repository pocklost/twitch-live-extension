'use strict';

let localeOverride = null;
let proUnlockedState = false;
let proCheckoutUrlState = '';
let saveTimer = null;
const proState = { keywords: [], excludeKeywords: [], always: [], never: [], seg: 'always', preset: 'custom', quietDays: [0, 1, 2, 3, 4, 5, 6], notifyMode: 'all' };

function formatLocaleMessage(entry, subs) {
  let msg = entry?.message || '';
  const list = subs == null ? [] : (Array.isArray(subs) ? subs : [subs]);
  if (entry?.placeholders) {
    for (const [name, ph] of Object.entries(entry.placeholders)) {
      const m = /^\$(\d+)$/.exec(ph?.content || '');
      const val = m ? (list[Number(m[1]) - 1] ?? '') : '';
      msg = msg.replace(new RegExp('\\$' + name + '\\$', 'gi'), () => String(val));
    }
  }
  list.forEach((s, i) => { msg = msg.split('$' + (i + 1)).join(String(s)); });
  return msg.split('$$').join('$');
}

function t(key, subs) {
  const entry = localeOverride?.[key];
  if (entry?.message) return formatLocaleMessage(entry, subs);
  try { return chrome.i18n.getMessage(key, subs) || key; } catch (_) { return key; }
}

function detectBrowserLocale() {
  const ui = String(chrome.i18n.getUILanguage?.() || navigator.language || '').toLowerCase();
  if (ui.startsWith('zh-tw') || ui.startsWith('zh-hk') || ui.startsWith('zh-hant') || ui.startsWith('zh-mo')) return 'zh_TW';
  if (ui.startsWith('zh')) return 'zh_CN';
  if (ui.startsWith('ja')) return 'ja';
  if (ui.startsWith('ko')) return 'ko';
  if (ui.startsWith('en')) return 'en';
  return null;
}

async function loadLocaleOverride(lang) {
  const valid = ['zh_TW', 'zh_CN', 'en', 'ja', 'ko'].includes(lang) ? lang : 'auto';
  const target = valid === 'auto' ? detectBrowserLocale() : valid;
  try { localStorage.setItem('tsn_language', valid); } catch (_) {}
  if (!target) { localeOverride = null; return; }
  try {
    const pre = window.__tsnLocalePrefetch;
    if (pre && pre.target === target) localeOverride = await pre.promise;
    else {
      const res = await fetch(chrome.runtime.getURL(`_locales/${target}/messages.json`));
      localeOverride = await res.json();
    }
  } catch (_) {
    localeOverride = null;
  }
}

function applyI18n() {
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const msg = t(el.getAttribute('data-i18n'));
    if (msg) el.textContent = msg;
  });
  document.title = t('proSectionTitle');
  const keywordInput = document.getElementById('proKeywordInput');
  if (keywordInput) keywordInput.placeholder = t('proKeywordPlaceholder');
  const exceptionInput = document.getElementById('proExceptionInput');
  if (exceptionInput) exceptionInput.placeholder = t('proExceptionPlaceholder');
  const keyInput = document.getElementById('proLicenseKey');
  if (keyInput) keyInput.placeholder = t('proLicenseKeyPlaceholder');
  document.documentElement.classList.remove('tsn-i18n-pending');
}

function sendMessage(msg) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(msg, (res) => {
      if (chrome.runtime.lastError) resolve(null);
      else resolve(res);
    });
  });
}

function showSaved() {
  const el = document.getElementById('savedIndicator');
  if (!el) return;
  el.textContent = t('proSaved');
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), 1600);
}

function proSettingsFromUI() {
  return {
    proKeywords: proState.keywords.join(', '),
    proKeywordsEnabled: document.getElementById('proKeywordsEnabled')?.checked === true,
    proExcludeKeywords: proState.excludeKeywords.join(', '),
    proExcludeEnabled: document.getElementById('proExcludeEnabled')?.checked === true,
    proThresholdEnabled: document.getElementById('proThresholdEnabled')?.checked === true,
    proViewerThreshold: Math.min(1000000, Math.max(0, Math.floor(Number(document.getElementById('proViewerThreshold')?.value) || 0))),
    proCooldownEnabled: document.getElementById('proCooldownEnabled')?.checked === true,
    proCooldownMin: Math.min(720, Math.max(1, Math.floor(Number(document.getElementById('proCooldownSlider')?.value) || 30))),
    proQuietEnabled: document.getElementById('proQuietEnabled')?.checked === true,
    proQuietStart: document.getElementById('proQuietStart')?.value || '23:00',
    proQuietEnd: document.getElementById('proQuietEnd')?.value || '08:00',
    proQuietDays: [...proState.quietDays],
    proVodNotify: document.getElementById('proVodNotify')?.checked === true,
    proVodKeywordFilter: document.getElementById('proVodKeywordFilter')?.checked === true,
    proNotifyMode: proState.notifyMode === 'whitelist' ? 'whitelist' : 'all',
    proAlwaysNotify: [...proState.always],
    proNeverNotify: [...proState.never]
  };
}

function scheduleSave() {
  if (!proUnlockedState) return;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    saveTimer = null;
    const res = await sendMessage({ type: 'settings:save', settings: proSettingsFromUI() });
    if (res?.ok) showSaved();
    else showMessage(t('proSaveFailed'), true);
  }, 400);
}

function parseTimeToMinutes(value) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(value || ''));
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

function isInQuietHours(settings, date = new Date()) {
  if (!settings?.proQuietEnabled) return false;
  const start = parseTimeToMinutes(settings.proQuietStart);
  const end = parseTimeToMinutes(settings.proQuietEnd);
  if (start === null || end === null || start === end) return false;
  const now = date.getHours() * 60 + date.getMinutes();
  let inRange = false;
  let startDay = date.getDay();
  if (start < end) inRange = now >= start && now < end;
  else if (now >= start) inRange = true;
  else if (now < end) { inRange = true; startDay = (date.getDay() + 6) % 7; }
  if (!inRange) return false;
  const days = Array.isArray(settings.proQuietDays) ? settings.proQuietDays : [0, 1, 2, 3, 4, 5, 6];
  return days.includes(startDay);
}

function decisionPreview(stream, settings, id, lastNotifiedAt = 0) {
  if (id && settings.proNeverNotify.includes(id)) return { decision: 'suppress', reason: 'never' };
  if (id && settings.proAlwaysNotify.includes(id)) return { decision: 'allow', reason: 'always' };
  if (settings.proNotifyMode === 'whitelist') return { decision: 'suppress', reason: 'whitelist' };
  const haystack = `${stream?.channel?.status || ''} ${stream?.game || ''}`.toLowerCase();
  const excludeKeywords = settings.proExcludeKeywords.split(/[,，、\n]+/).map((k) => k.trim().toLowerCase()).filter(Boolean);
  if (settings.proExcludeEnabled && excludeKeywords.length && excludeKeywords.some((k) => haystack.includes(k))) {
    return { decision: 'defer', reason: 'excluded' };
  }
  const keywords = settings.proKeywords.split(/[,，、\n]+/).map((k) => k.trim().toLowerCase()).filter(Boolean);
  if (settings.proKeywordsEnabled && keywords.length) {
    if (!keywords.some((k) => haystack.includes(k))) return { decision: 'defer', reason: 'keywords' };
  }
  if (isInQuietHours(settings)) return { decision: 'defer', reason: 'quiet' };
  if (settings.proThresholdEnabled && settings.proViewerThreshold > 0 && Number(stream?.viewers || 0) < settings.proViewerThreshold) {
    return { decision: 'defer', reason: 'threshold' };
  }
  if (settings.proCooldownEnabled && lastNotifiedAt > 0) {
    const startedAt = stream?.created_at ? new Date(stream.created_at).getTime() : 0;
    if (startedAt > lastNotifiedAt && Date.now() - lastNotifiedAt < settings.proCooldownMin * 60000) {
      return { decision: 'suppress', reason: 'cooldown' };
    }
  }
  return { decision: 'allow', reason: 'ok' };
}

function renderChips(containerId, list, onRemove, chipClass = '') {
  const container = document.getElementById(containerId);
  if (!container) return;
  container.textContent = '';
  list.forEach((item) => {
    const chip = document.createElement('span');
    chip.className = 'chip' + (chipClass ? ` ${chipClass}` : '');
    chip.appendChild(document.createTextNode(item));
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chip-remove';
    btn.textContent = '×';
    btn.addEventListener('click', () => onRemove(item));
    chip.appendChild(btn);
    container.appendChild(chip);
  });
}

function renderExcludeChips() {
  renderChips('proExcludeChips', proState.excludeKeywords, (item) => {
    const idx = proState.excludeKeywords.indexOf(item);
    if (idx >= 0) proState.excludeKeywords.splice(idx, 1);
    renderExcludeChips();
    scheduleSave();
    renderPreview();
  }, 'exclude');
}

function renderQuietDays() {
  const container = document.getElementById('proQuietDays');
  if (!container) return;
  container.textContent = '';
  [1, 2, 3, 4, 5, 6, 0].forEach((day) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'day-chip' + (proState.quietDays.includes(day) ? ' active' : '');
    btn.textContent = t(`proDay${day}`);
    btn.addEventListener('click', () => {
      const idx = proState.quietDays.indexOf(day);
      if (idx >= 0) proState.quietDays.splice(idx, 1);
      else proState.quietDays.push(day);
      renderQuietDays();
      scheduleSave();
      renderPreview();
    });
    container.appendChild(btn);
  });
}

function renderKeywordChips() {
  renderChips('proKeywordChips', proState.keywords, (item) => {
    const idx = proState.keywords.indexOf(item);
    if (idx >= 0) proState.keywords.splice(idx, 1);
    renderKeywordChips();
    scheduleSave();
    renderPreview();
  });
}

function renderExceptionChips() {
  const list = proState.seg === 'always' ? proState.always : proState.never;
  renderChips('proExceptionChips', list, (item) => {
    const target = proState.seg === 'always' ? proState.always : proState.never;
    const idx = target.indexOf(item);
    if (idx >= 0) target.splice(idx, 1);
    renderExceptionChips();
    scheduleSave();
    renderPreview();
  });
  document.getElementById('proSegAlways')?.classList.toggle('active', proState.seg === 'always');
  document.getElementById('proSegNever')?.classList.toggle('active', proState.seg === 'never');
}

function renderTimeline() {
  const timeline = document.getElementById('proTimeline');
  if (!timeline) return;
  timeline.textContent = '';
  const start = parseTimeToMinutes(document.getElementById('proQuietStart')?.value);
  const end = parseTimeToMinutes(document.getElementById('proQuietEnd')?.value);
  if (start === null || end === null || start === end) return;
  const segments = start < end ? [[start, end]] : [[0, end], [start, 1440]];
  segments.forEach(([a, b]) => {
    const seg = document.createElement('div');
    seg.className = 'timeline-seg';
    seg.style.left = `${(a / 1440) * 100}%`;
    seg.style.width = `${((b - a) / 1440) * 100}%`;
    timeline.appendChild(seg);
  });
}

function syncCardStates() {
  [['proKeywordsEnabled', 'proKeywordsBody'], ['proThresholdEnabled', 'proThresholdBody'], ['proQuietEnabled', 'proQuietBody'], ['proExcludeEnabled', 'proExcludeBody'], ['proCooldownEnabled', 'proCooldownBody']]
    .forEach(([toggleId, bodyId]) => {
      const toggle = document.getElementById(toggleId);
      const body = document.getElementById(bodyId);
      if (toggle && body) body.classList.toggle('off', !toggle.checked);
    });
}

function detectPreset() {
  const start = document.getElementById('proQuietStart')?.value;
  const end = document.getElementById('proQuietEnd')?.value;
  if (start === '23:00' && end === '08:00') return 'night';
  if (start === '09:00' && end === '18:00') return 'work';
  return 'custom';
}

function syncPresetUI() {
  proState.preset = detectPreset();
  document.querySelectorAll('.preset').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.preset === proState.preset);
  });
  const times = document.getElementById('proQuietTimes');
  if (times) times.hidden = proState.preset !== 'custom';
  renderTimeline();
}

async function renderPreview() {
  const body = document.getElementById('proPreviewBody');
  const hint = document.getElementById('proThresholdHint');
  if (!body) return;
  const settings = proSettingsFromUI();
  let payload = [];
  try {
    const obj = await chrome.storage.local.get(['tsn_cached_streams']);
    payload = Array.isArray(obj.tsn_cached_streams) ? obj.tsn_cached_streams : [];
  } catch (_) {}
  const liveItems = payload.filter((item) => item?.channel);
  const twitchLiveLogins = new Set(liveItems.filter((i) => i.platform !== 'kick').map((i) => String(i.username || '').toLowerCase()));
  const deduped = liveItems.filter((item) => !(item.platform === 'kick' && twitchLiveLogins.has(String(item.username || '').toLowerCase())));
  let lastTimes = {};
  try {
    const ltObj = await chrome.storage.local.get(['tsn_last_notified_at']);
    lastTimes = ltObj.tsn_last_notified_at || {};
  } catch (_) {}
  const rows = deduped.map((item) => {
    const login = String(item.username || '').toLowerCase();
    const id = item.platform === 'kick' ? `kick:${login}` : login;
    const { decision, reason } = decisionPreview(item, settings, id, Number(lastTimes[id] || 0));
    return { item, id, decision, reason, viewers: Number(item.viewers || 0) };
  });
  const rank = { allow: 0, defer: 1, suppress: 2 };
  rows.sort((a, b) => (rank[a.decision] - rank[b.decision]) || (b.viewers - a.viewers));

  if (hint) {
    const below = rows.filter((r) => r.reason === 'threshold').length;
    hint.textContent = settings.proThresholdEnabled ? t('proThresholdHint', [String(rows.length), String(below)]) : '';
  }

  body.textContent = '';
  if (!rows.length) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.textContent = t('proPreviewEmpty');
    body.appendChild(empty);
    return;
  }
  const reasonText = {
    ok: t('proPreviewNotify'),
    always: t('proPreviewAlways'),
    threshold: t('proPreviewThreshold'),
    keywords: t('proPreviewKeywords'),
    quiet: t('proPreviewQuiet'),
    never: t('proPreviewNever'),
    excluded: t('proPreviewExcluded'),
    whitelist: t('proPreviewWhitelist'),
    cooldown: t('proPreviewCooldown')
  };
  rows.slice(0, 12).forEach((row) => {
    const div = document.createElement('div');
    div.className = 'preview-item';
    const displayName = row.item.channel.display_name || row.item.username || row.id;
    const avatarUrl = row.item.channel.profile_image_url || '';
    if (/^https:\/\//.test(avatarUrl)) {
      const img = document.createElement('img');
      img.className = 'avatar';
      img.src = avatarUrl;
      img.alt = '';
      img.loading = 'lazy';
      div.appendChild(img);
    } else {
      const fb = document.createElement('span');
      fb.className = 'avatar-fallback';
      fb.textContent = displayName.trim().charAt(0).toUpperCase() || '?';
      div.appendChild(fb);
    }
    const main = document.createElement('div');
    main.className = 'preview-main';
    const name = document.createElement('div');
    name.className = 'preview-name';
    name.textContent = displayName;
    const sub = document.createElement('div');
    sub.className = 'preview-sub';
    sub.textContent = `${row.viewers.toLocaleString()} ${t('proViewersUnit')}${row.item.game ? ` · ${row.item.game}` : ''}`;
    main.appendChild(name);
    main.appendChild(sub);
    div.appendChild(main);
    const pill = document.createElement('span');
    pill.className = `decision-pill pill-${row.decision === 'allow' ? 'ok' : row.decision}`;
    pill.textContent = reasonText[row.reason] || '';
    div.appendChild(pill);
    body.appendChild(div);
  });
  if (rows.length > 12) {
    const more = document.createElement('div');
    more.className = 'empty';
    more.textContent = t('proPreviewMore', [String(rows.length - 12)]);
    body.appendChild(more);
  }
}

async function renderLog() {
  const body = document.getElementById('proLogBody');
  if (!body) return;
  let log = [];
  try {
    const obj = await chrome.storage.local.get(['tsn_pro_decision_log']);
    log = Array.isArray(obj.tsn_pro_decision_log) ? obj.tsn_pro_decision_log : [];
  } catch (_) {}
  body.textContent = '';
  if (!log.length) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.textContent = t('proLogEmpty');
    body.appendChild(empty);
    return;
  }
  const reasonText = {
    ok: t('proLogNotified'),
    always: t('proPreviewAlways'),
    threshold: t('proLogThreshold'),
    keywords: t('proLogKeywords'),
    quiet: t('proLogQuiet'),
    never: t('proLogNever'),
    excluded: t('proLogExcluded'),
    whitelist: t('proLogWhitelist'),
    cooldown: t('proLogCooldown')
  };
  log.slice(0, 15).forEach((entry) => {
    const div = document.createElement('div');
    div.className = 'log-item';
    const time = document.createElement('span');
    time.className = 'log-time';
    const d = new Date(entry.ts || Date.now());
    time.textContent = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    const label = document.createElement('span');
    label.textContent = `${entry.name || entry.id || ''} ${entry.kind === 'vod' ? t('proLogVod') : t('proLogLive')}`;
    const reason = document.createElement('span');
    reason.className = `decision-pill pill-${entry.result === 'notified' ? 'ok' : entry.result === 'deferred' ? 'defer' : 'suppress'}`;
    const base = entry.result === 'notified' ? t('proLogNotified') : (reasonText[entry.reason] || '');
    reason.textContent = entry.reason === 'threshold' && entry.viewers !== undefined
      ? `${base} (${Number(entry.viewers).toLocaleString()} ${t('proViewersUnit')})`
      : base;
    div.appendChild(time);
    div.appendChild(label);
    div.appendChild(reason);
    body.appendChild(div);
  });
}

function syncCooldownValue() {
  const el = document.getElementById('proCooldownValue');
  const slider = document.getElementById('proCooldownSlider');
  if (el && slider) el.textContent = `${slider.value} ${t('proMinutesUnit')}`;
}

function syncNotifyModeUI() {
  document.getElementById('proModeAll')?.classList.toggle('active', proState.notifyMode !== 'whitelist');
  document.getElementById('proModeWhitelist')?.classList.toggle('active', proState.notifyMode === 'whitelist');
  const help = document.getElementById('proNotifyModeHelp');
  if (help) help.hidden = proState.notifyMode !== 'whitelist';
}

function applySettingsToUI(s) {
  proState.keywords = String(s.proKeywords || '').split(/[,，、\n]+/).map((k) => k.trim()).filter(Boolean).slice(0, 50);
  proState.excludeKeywords = String(s.proExcludeKeywords || '').split(/[,，、\n]+/).map((k) => k.trim()).filter(Boolean).slice(0, 50);
  proState.quietDays = Array.isArray(s.proQuietDays) ? [...s.proQuietDays] : [0, 1, 2, 3, 4, 5, 6];
  proState.notifyMode = s.proNotifyMode === 'whitelist' ? 'whitelist' : 'all';
  proState.always = Array.isArray(s.proAlwaysNotify) ? [...s.proAlwaysNotify] : [];
  proState.never = Array.isArray(s.proNeverNotify) ? [...s.proNeverNotify] : [];
  const setChecked = (id, value) => { const el = document.getElementById(id); if (el) el.checked = value; };
  setChecked('proKeywordsEnabled', s.proKeywordsEnabled !== undefined ? s.proKeywordsEnabled === true : proState.keywords.length > 0);
  setChecked('proThresholdEnabled', s.proThresholdEnabled !== undefined ? s.proThresholdEnabled === true : Number(s.proViewerThreshold) > 0);
  setChecked('proQuietEnabled', s.proQuietEnabled === true);
  setChecked('proVodNotify', s.proVodNotify === true);
  setChecked('proExcludeEnabled', s.proExcludeEnabled === true);
  setChecked('proCooldownEnabled', s.proCooldownEnabled === true);
  setChecked('proVodKeywordFilter', s.proVodKeywordFilter === true);
  const cooldownMin = Math.min(720, Math.max(1, Math.floor(Number(s.proCooldownMin) || 30)));
  const cooldownSlider = document.getElementById('proCooldownSlider');
  if (cooldownSlider) cooldownSlider.value = Math.min(180, cooldownMin);
  syncCooldownValue();
  syncNotifyModeUI();
  const startEl = document.getElementById('proQuietStart');
  const endEl = document.getElementById('proQuietEnd');
  if (startEl) startEl.value = /^\d{1,2}:\d{2}$/.test(String(s.proQuietStart || '')) ? s.proQuietStart : '23:00';
  if (endEl) endEl.value = /^\d{1,2}:\d{2}$/.test(String(s.proQuietEnd || '')) ? s.proQuietEnd : '08:00';
  const threshold = Math.max(0, Math.floor(Number(s.proViewerThreshold) || 0));
  const thresholdEl = document.getElementById('proViewerThreshold');
  const sliderEl = document.getElementById('proThresholdSlider');
  if (thresholdEl) thresholdEl.value = threshold;
  if (sliderEl) sliderEl.value = Math.min(1000, threshold);
  renderKeywordChips();
  renderExcludeChips();
  renderQuietDays();
  renderExceptionChips();
  syncCardStates();
  syncPresetUI();
  renderPreview();
  renderLog();
}

function showMessage(text, isError) {
  const el = document.getElementById('proMessage');
  if (!el) return;
  el.textContent = text || '';
  el.hidden = !text;
  el.classList.toggle('error', !!isError);
}

async function refreshStatus() {
  const res = await sendMessage({ type: 'pro:status' });
  const unlocked = res?.unlocked === true;
  proUnlockedState = unlocked;
  proCheckoutUrlState = res?.checkoutUrl || '';
  const badge = document.getElementById('proBadge');
  if (badge) badge.hidden = unlocked;
  const statusText = document.getElementById('proStatusText');
  if (statusText) statusText.hidden = unlocked;
  const licenseRow = document.getElementById('proLicenseRow');
  if (licenseRow) licenseRow.hidden = unlocked;
  const unlockedRow = document.getElementById('proUnlockedRow');
  if (unlockedRow) unlockedRow.hidden = !unlocked;
  const licenseCard = document.getElementById('licenseCard');
  if (licenseCard) licenseCard.classList.toggle('bare', unlocked);
  const deactivateBtn = document.getElementById('proDeactivateBtn');
  if (deactivateBtn) deactivateBtn.hidden = !unlocked;
  const buyBtn = document.getElementById('proBuyBtn');
  if (buyBtn) buyBtn.hidden = !proCheckoutUrlState;
  const features = document.getElementById('proFeatures');
  if (features) { features.classList.toggle('locked', !unlocked); features.inert = !unlocked; }
  document.body.classList.toggle('pro-locked', !unlocked);
  if (unlocked) {
    renderPreview();
    renderLog();
  }
}

function bindEvents() {
  const onChanged = () => {
    syncCardStates();
    syncPresetUI();
    scheduleSave();
    renderPreview();
  };
  ['proKeywordsEnabled', 'proThresholdEnabled', 'proQuietEnabled', 'proVodNotify', 'proExcludeEnabled', 'proCooldownEnabled', 'proVodKeywordFilter'].forEach((id) => {
    document.getElementById(id)?.addEventListener('change', onChanged);
  });
  ['proQuietStart', 'proQuietEnd'].forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('change', onChanged);
    el.addEventListener('input', onChanged);
  });
  const sliderEl = document.getElementById('proThresholdSlider');
  const thresholdEl = document.getElementById('proViewerThreshold');
  if (sliderEl && thresholdEl) {
    sliderEl.addEventListener('input', () => { thresholdEl.value = sliderEl.value; onChanged(); });
    thresholdEl.addEventListener('input', () => {
      sliderEl.value = Math.min(1000, Math.max(0, Number(thresholdEl.value) || 0));
      onChanged();
    });
    thresholdEl.addEventListener('change', onChanged);
  }
  document.querySelectorAll('.preset').forEach((btn) => {
    btn.addEventListener('click', () => {
      const preset = btn.dataset.preset;
      const startEl = document.getElementById('proQuietStart');
      const endEl = document.getElementById('proQuietEnd');
      if (preset === 'night' && startEl && endEl) { startEl.value = '23:00'; endEl.value = '08:00'; }
      if (preset === 'work' && startEl && endEl) { startEl.value = '09:00'; endEl.value = '18:00'; }
      if (preset === 'custom') {
        proState.preset = 'custom';
        document.querySelectorAll('.preset').forEach((b) => b.classList.toggle('active', b.dataset.preset === 'custom'));
        const times = document.getElementById('proQuietTimes');
        if (times) times.hidden = false;
        renderTimeline();
        return;
      }
      onChanged();
    });
  });
  const keywordInput = document.getElementById('proKeywordInput');
  if (keywordInput) {
    const addKeywords = (raw) => {
      const parts = String(raw || '').split(/[,，、\n]+/).map((k) => k.trim()).filter(Boolean);
      let changed = false;
      parts.forEach((part) => {
        const value = part.slice(0, 40);
        if (value && !proState.keywords.includes(value) && proState.keywords.length < 50) {
          proState.keywords.push(value);
          changed = true;
        }
      });
      if (changed) {
        renderKeywordChips();
        scheduleSave();
        renderPreview();
      }
    };
    keywordInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ',') {
        e.preventDefault();
        addKeywords(keywordInput.value);
        keywordInput.value = '';
      } else if (e.key === 'Backspace' && !keywordInput.value && proState.keywords.length) {
        proState.keywords.pop();
        renderKeywordChips();
        scheduleSave();
        renderPreview();
      }
    });
    keywordInput.addEventListener('blur', () => {
      if (keywordInput.value.trim()) {
        addKeywords(keywordInput.value);
        keywordInput.value = '';
      }
    });
  }
  document.getElementById('proCooldownSlider')?.addEventListener('input', () => { syncCooldownValue(); onChanged(); });
  document.getElementById('proModeAll')?.addEventListener('click', () => { proState.notifyMode = 'all'; syncNotifyModeUI(); scheduleSave(); renderPreview(); });
  document.getElementById('proModeWhitelist')?.addEventListener('click', () => { proState.notifyMode = 'whitelist'; syncNotifyModeUI(); scheduleSave(); renderPreview(); });
  const excludeInput = document.getElementById('proExcludeInput');
  if (excludeInput) {
    const addExcludes = (raw) => {
      const parts = String(raw || '').split(/[,，、\n]+/).map((k) => k.trim()).filter(Boolean);
      let changed = false;
      parts.forEach((part) => {
        const value = part.slice(0, 40);
        if (value && !proState.excludeKeywords.includes(value) && proState.excludeKeywords.length < 50) {
          proState.excludeKeywords.push(value);
          changed = true;
        }
      });
      if (changed) {
        renderExcludeChips();
        scheduleSave();
        renderPreview();
      }
    };
    excludeInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ',') {
        e.preventDefault();
        addExcludes(excludeInput.value);
        excludeInput.value = '';
      } else if (e.key === 'Backspace' && !excludeInput.value && proState.excludeKeywords.length) {
        proState.excludeKeywords.pop();
        renderExcludeChips();
        scheduleSave();
        renderPreview();
      }
    });
    excludeInput.addEventListener('blur', () => {
      if (excludeInput.value.trim()) {
        addExcludes(excludeInput.value);
        excludeInput.value = '';
      }
    });
  }
  document.getElementById('proSegAlways')?.addEventListener('click', () => { proState.seg = 'always'; renderExceptionChips(); });
  document.getElementById('proSegNever')?.addEventListener('click', () => { proState.seg = 'never'; renderExceptionChips(); });
  const exceptionInput = document.getElementById('proExceptionInput');
  if (exceptionInput) {
    const addException = () => {
      const value = exceptionInput.value.toLowerCase().trim();
      if (!/^(kick:)?[a-z0-9_]{1,30}$/.test(value)) return;
      const target = proState.seg === 'always' ? proState.always : proState.never;
      const other = proState.seg === 'always' ? proState.never : proState.always;
      const otherIdx = other.indexOf(value);
      if (otherIdx >= 0) other.splice(otherIdx, 1);
      if (!target.includes(value)) target.push(value);
      exceptionInput.value = '';
      renderExceptionChips();
      scheduleSave();
      renderPreview();
    };
    exceptionInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addException();
      }
    });
    exceptionInput.addEventListener('change', addException);
  }
  document.getElementById('proLogClearBtn')?.addEventListener('click', async () => {
    try { await chrome.storage.local.set({ tsn_pro_decision_log: [] }); } catch (_) {}
    renderLog();
  });
  const activateBtn = document.getElementById('proActivateBtn');
  const keyInput = document.getElementById('proLicenseKey');
  const doActivate = async () => {
    const key = keyInput?.value?.trim() || '';
    if (!key) {
      showMessage(t('proInvalidKey'), true);
      return;
    }
    if (activateBtn) activateBtn.disabled = true;
    const res = await sendMessage({ type: 'pro:activate', key });
    if (activateBtn) activateBtn.disabled = false;
    if (!res?.ok) {
      const keyByError = {
        invalid: 'proInvalidKey',
        disabled: 'proDisabledKey',
        limit: 'proLimitReached',
        network: 'proNetworkError',
        not_configured: 'proNotConfigured',
        empty: 'proInvalidKey'
      };
      showMessage(t(keyByError[res?.error] || 'proNetworkError'), true);
      return;
    }
    showMessage(t('proUnlockedStatus'));
    if (keyInput) keyInput.value = '';
    refreshStatus();
  };
  activateBtn?.addEventListener('click', doActivate);
  keyInput?.addEventListener('keydown', (e) => { if (e.key === 'Enter') doActivate(); });
  document.getElementById('proDeactivateBtn')?.addEventListener('click', async () => {
    await sendMessage({ type: 'pro:deactivate' });
    showMessage('');
    refreshStatus();
  });
  document.getElementById('proBuyBtn')?.addEventListener('click', () => {
    if (proCheckoutUrlState) chrome.tabs.create({ url: proCheckoutUrlState });
  });
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === 'streams:update' && proUnlockedState) {
      renderPreview();
      renderLog();
    }
  });
  chrome.storage.local.get(['tsn_cached_streams']).then((obj) => {
    const datalist = document.getElementById('proChannelSuggestions');
    if (!datalist) return;
    const payload = Array.isArray(obj.tsn_cached_streams) ? obj.tsn_cached_streams : [];
    const seen = new Set();
    payload.forEach((item) => {
      const login = String(item?.username || '').toLowerCase();
      if (!login) return;
      const value = item.platform === 'kick' ? `kick:${login}` : login;
      if (seen.has(value)) return;
      seen.add(value);
      const option = document.createElement('option');
      option.value = value;
      datalist.appendChild(option);
    });
  }).catch(() => {});
}

document.addEventListener('DOMContentLoaded', async () => {
  const res = await sendMessage({ type: 'settings:get' });
  const settings = res?.settings || {};
  await loadLocaleOverride(settings.language);
  applyI18n();
  const theme = settings.themeMode;
  document.body.classList.toggle('theme-light', theme === 'light');
  document.body.classList.toggle('theme-dark', theme === 'dark');
  bindEvents();
  applySettingsToUI(settings);
  refreshStatus();
});
