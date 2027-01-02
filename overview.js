const tsnNativeGetMessage = chrome.i18n.getMessage.bind(chrome.i18n);
let localeOverride = null;
let currentLanguage = 'auto';
let proUnlockedState = (() => { try { return localStorage.getItem('tsn_pro_unlocked') === '1'; } catch (_) { return false; } })();
const TSN_DEBUG = false;
const debugLog = (...args) => { if (TSN_DEBUG) console.log(...args); };
let trendFadeKey = '';
let trendPrevBars = [];
let trendStatsKey = '';
let trendStatsPrev = [];
function refreshProSection() {
  chrome.runtime.sendMessage({ type: 'pro:status' }, (res) => {
    if (chrome.runtime.lastError || !res) return;
    proUnlockedState = res.unlocked === true;
    applyOverviewLock(proUnlockedState, true);
    document.querySelectorAll('.opt-nav .opt-lock').forEach((el) => { el.hidden = proUnlockedState; });
    proBindingExistsState = res.bindingExists === true || res.driveBound === true;
    if (!res.restorePending) proStatusResolved = true;
    insightsCheckoutUrl = res.checkoutUrl || insightsCheckoutUrl;
    refreshAllBindGates();
  });
}
function updateBelowSearchLayout() {}

const BIND_GATE_IDS = {
  insights: { gate: 'insightsBindGate', signin: 'insightsBindSignInBtn', skip: 'insightsBindSkip', keyRow: 'insightsKeyRow', note: 'insightsBindNote', cta: 'insightsUnlockCta' },
  schedule: { gate: 'scheduleBindGate', signin: 'scheduleBindSignInBtn', skip: 'scheduleBindSkip', keyRow: 'scheduleKeyRow', note: 'scheduleBindNote', cta: 'scheduleUnlockCta' },
  clips: { gate: 'clipsBindGate', signin: 'clipsBindSignInBtn', skip: 'clipsBindSkip', keyRow: 'clipsKeyRow', note: 'clipsBindNote', cta: 'clipsUnlockCta' },
  pro: { gate: 'proBindGate', signin: 'proBindSignInBtn', skip: 'proBindSkip', keyRow: 'proLicenseRow', note: 'proBindNote', cta: null }
};
const bindGateSkipped = {};
let proStatusResolved = false;
let proBindingExistsState = false;
const bindGateAuth = {};
let proCheckFallbackTimer = null;
let proCheckFallbackCount = 0;
let proCheckFallbackExhausted = false;
function armProCheckFallback() {
  if (proCheckFallbackTimer) clearTimeout(proCheckFallbackTimer);
  proCheckFallbackTimer = setTimeout(() => {
    if (proStatusResolved) return;
    proCheckFallbackCount += 1;
    if (proCheckFallbackCount < 3) {
      refreshProSection();
      return;
    }
    proCheckFallbackExhausted = true;
    refreshAllBindGates();
  }, 15000);
}
armProCheckFallback();
function applyBindGate(prefix) {
  const ids = BIND_GATE_IDS[prefix];
  if (!ids) return;
  const gate = document.getElementById(ids.gate);
  const keyRow = document.getElementById(ids.keyRow);
  const note = document.getElementById(ids.note);
  const cta = ids.cta ? document.getElementById(ids.cta) : null;
  if (!gate || !keyRow) return;
  const auth = bindGateAuth[prefix];
  const signedIn = auth?.signedIn === true;
  const skipped = bindGateSkipped[prefix] === true;
  const checking = !skipped && (!auth || (signedIn && !proStatusResolved));
  const showInput = !checking && (signedIn || skipped) && !proUnlockedState;
  gate.hidden = showInput || (proStatusResolved && proUnlockedState);
  keyRow.hidden = !showInput;
  if (cta) cta.hidden = !showInput;
  const signinBtn = document.getElementById(ids.signin);
  const skipLink = document.getElementById(ids.skip);
  if (signinBtn) {
    signinBtn.disabled = checking;
    const label = signinBtn.querySelector('span');
    if (label) {
      if (checking) label.removeAttribute('data-i18n');
      else label.setAttribute('data-i18n', 'proBindSignInBtn');
      label.textContent = checking ? t('proCheckingBinding') : t('proBindSignInBtn');
    }
  }
  if (skipLink) skipLink.hidden = checking && !proCheckFallbackExhausted;
  if (note) {
    note.hidden = !showInput;
    note.textContent = signedIn ? (proBindingExistsState ? t('proBindNeedsKey') : t('proBindHintReady')) : t('proBindSkippedNote');
    note.classList.toggle('bind-note-ok', !!signedIn);
    note.classList.toggle('bind-note-warn', !signedIn);
  }
}
const bindGateAuthAt = {};
function refreshBindGate(prefix, force = false) {
  if (!force && bindGateAuth[prefix] && Date.now() - Number(bindGateAuthAt[prefix] || 0) < 30000) {
    applyBindGate(prefix);
    return;
  }
  chrome.runtime.sendMessage({ type: 'cloudDrive:authStatus' }, (res) => {
    const signedIn = !chrome.runtime.lastError && res?.status?.signedIn === true;
    bindGateAuth[prefix] = { signedIn };
    bindGateAuthAt[prefix] = Date.now();
    applyBindGate(prefix);
  });
}
function refreshAllBindGates() {
  Object.keys(BIND_GATE_IDS).forEach((prefix) => refreshBindGate(prefix, true));
}
window.onDriveAuthChanged = function onDriveAuthChanged() {
  proStatusResolved = false;
  proCheckFallbackCount = 0;
  proCheckFallbackExhausted = false;
  armProCheckFallback();
  refreshAllBindGates();
  refreshProSection();
};
function bindBindGate(prefix) {
  const ids = BIND_GATE_IDS[prefix];
  const signinBtn = document.getElementById(ids.signin);
  const skipLink = document.getElementById(ids.skip);
  if (signinBtn) {
    signinBtn.addEventListener('click', () => {
      const label = signinBtn.querySelector('span');
      const originalLabel = label ? label.textContent : '';
      signinBtn.disabled = true;
      if (label) label.textContent = t('googleSigningIn');
      const stuckTimer = setTimeout(() => {
        if (!signinBtn.disabled) return;
        signinBtn.disabled = false;
        if (label) label.textContent = originalLabel || t('proBindSignInBtn');
        refreshAllBindGates();
        refreshProSection();
      }, 30000);
      chrome.runtime.sendMessage({ type: 'cloudDrive:signIn' }, (res) => {
        clearTimeout(stuckTimer);
        signinBtn.disabled = false;
        if (label) label.textContent = originalLabel || t('proBindSignInBtn');
        const failed = !!chrome.runtime.lastError || res?.ok === false;
        if (failed) {
          const detail = chrome.runtime.lastError?.message || res?.error || 'network';
          const note = document.getElementById(ids.note);
          if (note) {
            note.hidden = false;
            note.textContent = t('googleSignInFailed', [detail]);
            note.classList.add('bind-note-warn');
            note.classList.remove('bind-note-ok');
          }
          return;
        }
        proStatusResolved = false;
        armProCheckFallback();
        refreshAllBindGates();
        refreshProSection();
        if (typeof window.refreshDriveAuthUI === 'function') window.refreshDriveAuthUI();
      });
    });
  }
  if (skipLink) {
    skipLink.addEventListener('click', () => {
      bindGateSkipped[prefix] = true;
      applyBindGate(prefix);
    });
  }
  applyBindGate(prefix);
}

let popupInsightsData = null;

function formatSessionLength(totalMin) {
  const min = Math.max(0, Math.round(totalMin || 0));
  const h = String(Math.floor(min / 60)).padStart(2, '0');
  const m = String(min % 60).padStart(2, '0');
  return `${h} ${t('proHourShort')} ${m} ${t('proMinuteShort')}`;
}

function formatInsightsMinutes(totalMin) {
  const min = Math.max(0, Math.round(totalMin || 0));
  if (min < 60) return `${min} ${t('proMinutesUnit')}`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} ${t('proHoursUnit')} ${m} ${t('proMinutesUnit')}` : `${h} ${t('proHoursUnit')}`;
}

let scheduleTabLoaded = false;
let scheduleSubTab = 'stats';
function applyOverviewLock(unlocked, definitive) {
  if (definitive) {
    try { if (unlocked) localStorage.setItem('tsn_pro_unlocked', '1'); else localStorage.removeItem('tsn_pro_unlocked'); } catch (_) {}
    document.documentElement.classList.toggle('pro-known-unlocked', !!unlocked);
  }
  document.getElementById('insightsMain')?.classList.toggle('insights-grayed', !unlocked);
  document.getElementById('clipsMain')?.classList.toggle('insights-grayed', !unlocked);
  document.getElementById('scheduleMain')?.classList.toggle('schedule-grayed', !unlocked);
  const io = document.getElementById('insightsOverlay'); if (io) io.hidden = unlocked || scheduleSubTab !== 'stats';
  const co = document.getElementById('clipsOverlay'); if (co) co.hidden = unlocked || scheduleSubTab !== 'clips';
  const so = document.getElementById('scheduleOverlay'); if (so) so.hidden = unlocked || (scheduleSubTab !== 'official' && scheduleSubTab !== 'typical');
  const container = document.getElementById('scheduleContainer');
  if (container) { container.classList.toggle('schedule-noscroll', !unlocked); if (!unlocked) container.scrollTop = 0; }
}
let scheduleLastRes = null;
let scheduleHiddenExpanded = false;
let insightsSelectedId = '';
let insightsWeeklyExpanded = false;
let insightsRangeDays = 7;
let insightsOffsetWeeks = 0;
let weeklyOffsetWeeks = 0;
let clipsOffsetWeeks = 0;
let clipsSortMode = 'hot';
const CLIPS_ORDER_KEYS = ['views', 'newest', 'favorites', 'shortest', 'longest'];
let clipsOrderByMode = { hot: 'views', new: 'newest' };
let clipsFavorites = {};
try {
  chrome.storage.local.get(['tsn_clips_order', 'tsn_favorites'], (obj) => {
    const saved = obj?.tsn_clips_order;
    if (saved && typeof saved === 'object') {
      if (CLIPS_ORDER_KEYS.includes(saved.hot)) clipsOrderByMode.hot = saved.hot;
      if (CLIPS_ORDER_KEYS.includes(saved.new)) clipsOrderByMode.new = saved.new;
    }
    if (obj?.tsn_favorites && typeof obj.tsn_favorites === 'object') clipsFavorites = obj.tsn_favorites;
    syncClipsOrderButton();
    if (popupInsightsData) renderClipsWeekly();
  });
} catch (_) {}
const clipsLatestRange = '30d';
try {
  chrome.storage.local.get(['tsn_insights_range'], (obj) => {
    const saved = Number(obj?.tsn_insights_range);
    if ([7, 14, 30, 90].includes(saved) && saved !== insightsRangeDays) {
      insightsRangeDays = saved;
      syncInsightsRangeSeg();
      if (popupInsightsData) loadInsights();
    }
  });
} catch (_) {}
function syncInsightsRangeSeg() {
  document.querySelectorAll('#insightsRangeSeg .schedule-subtab').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.range) === insightsRangeDays);
  });
}
function weekOffsetLabel(offset) {
  if (offset === 0) return t('proTrendThisWeek');
  if (offset === 1) return t('proTrendLastWeek');
  return t('proTrendWeeksAgo', [String(offset)]);
}
function trendWeekLabel() { return weekOffsetLabel(insightsOffsetWeeks); }
function weekDateRangeText(offsetWeeks, rangeDays) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  let start; let end;
  if (rangeDays === 7) {
    const dow = today.getDay() || 7;
    start = new Date(today); start.setDate(start.getDate() - (dow - 1) - offsetWeeks * 7);
    end = new Date(start); end.setDate(end.getDate() + 6);
  } else {
    end = new Date(today); end.setDate(end.getDate() - offsetWeeks * 7);
    start = new Date(end); start.setDate(start.getDate() - (rangeDays - 1));
  }
  const fmt = (d) => t('proWeeklyDateFmt', [String(d.getMonth() + 1), String(d.getDate())]);
  return `${fmt(start)} – ${fmt(end)}`;
}
function syncWeeklyWeekNav() {
  const prev = document.getElementById('weeklyWeekPrev');
  const next = document.getElementById('weeklyWeekNext');
  const label = document.getElementById('weeklyWeekLabel');
  const date = document.getElementById('weeklyWeekDate');
  if (prev) prev.disabled = weeklyOffsetWeeks >= 13;
  if (next) next.disabled = weeklyOffsetWeeks <= 0;
  if (label) label.textContent = weekOffsetLabel(weeklyOffsetWeeks);
  if (date) date.textContent = weekDateRangeText(weeklyOffsetWeeks, 7);
}
document.getElementById('weeklyWeekPrev')?.addEventListener('click', () => {
  if (weeklyOffsetWeeks >= 13) return;
  weeklyOffsetWeeks++; insightsWeeklyExpanded = false; syncWeeklyWeekNav(); loadInsights();
});
document.getElementById('weeklyWeekNext')?.addEventListener('click', () => {
  if (weeklyOffsetWeeks <= 0) return;
  weeklyOffsetWeeks--; insightsWeeklyExpanded = false; syncWeeklyWeekNav(); loadInsights();
});
syncWeeklyWeekNav();
function syncClipsWeekNav() {
  const prev = document.getElementById('clipsWeekPrev');
  const next = document.getElementById('clipsWeekNext');
  const label = document.getElementById('clipsWeekLabel');
  const date = document.getElementById('clipsWeekDate');
  if (prev) prev.disabled = clipsOffsetWeeks >= 12;
  if (next) next.disabled = clipsOffsetWeeks <= 0;
  if (label) label.textContent = weekOffsetLabel(clipsOffsetWeeks);
  if (date) date.textContent = clipsSortMode === 'new' ? clipsLatestDateRangeText(clipsOffsetWeeks) : weekDateRangeText(clipsOffsetWeeks, 7);
}
function clipsLatestDateRangeText(offsetWeeks) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  let end;
  if (!offsetWeeks) end = today;
  else { const dow = today.getDay() || 7; end = new Date(today); end.setDate(end.getDate() - (dow - 1) - offsetWeeks * 7 + 6); }
  const start = new Date(end); start.setDate(start.getDate() - 29);
  const fmt = (d) => t('proWeeklyDateFmt', [String(d.getMonth() + 1), String(d.getDate())]);
  return `${fmt(start)} – ${fmt(end)}`;
}
document.getElementById('clipsWeekPrev')?.addEventListener('click', () => {
  if (clipsOffsetWeeks >= 12) return;
  clipsOffsetWeeks++; syncClipsWeekNav(); loadInsights();
});
document.getElementById('clipsWeekNext')?.addEventListener('click', () => {
  if (clipsOffsetWeeks <= 0) return;
  clipsOffsetWeeks--; syncClipsWeekNav(); loadInsights();
});
syncClipsWeekNav();
let clipsRefreshing = false;
let clipsRefreshTimer = null;
function stopClipsRefreshing() {
  clipsRefreshing = false;
  if (clipsRefreshTimer) { clearTimeout(clipsRefreshTimer); clipsRefreshTimer = null; }
  const btn = document.getElementById('clipsRefreshBtn');
  if (btn) { btn.disabled = false; btn.classList.remove('spinning'); }
}
document.getElementById('clipsRefreshBtn')?.addEventListener('click', () => {
  if (clipsRefreshing) return;
  clipsRefreshing = true;
  const btn = document.getElementById('clipsRefreshBtn');
  if (btn) { btn.disabled = true; btn.classList.add('spinning'); }
  clipsRefreshTimer = setTimeout(stopClipsRefreshing, 180000);
  try {
    chrome.runtime.sendMessage({ type: 'clips:refresh', clipsOffsetWeeks, clipsSortMode, clipsLatestRange }, () => {
      if (chrome.runtime.lastError) stopClipsRefreshing();
    });
  } catch (_) { stopClipsRefreshing(); }
});

let clipsStreamerFilter = '';
let clipsStreamerLabel = '';
let clipsStreamerAvatar = '';
let clipsStreamerItems = [];
let clipsStreamerTotal = 0;
let clipsExcluded = {};
function clipsExcludedCount() { return Object.keys(clipsExcluded).length; }
function clipsExcludedText() { return clipsExcludedCount() ? (t('clipsExcludedCount', [String(clipsExcludedCount())]) || '') : ''; }
function saveClipsExcluded() { try { chrome.storage.local.set({ tsn_clips_excluded: clipsExcluded }).catch(() => {}); } catch (_) {} }
function syncClipsExcludedInfo() {
  const el = document.getElementById('clipsExcludedInfo');
  if (el) el.textContent = clipsExcludedText();
}
function toggleClipsExcluded(item) {
  if (!item?.key) return;
  if (clipsExcluded[item.key]) delete clipsExcluded[item.key];
  else {
    clipsExcluded[item.key] = { label: item.label || item.key, avatar: item.avatar || '' };
    if (clipsStreamerFilter === item.key) { clipsStreamerFilter = ''; clipsStreamerLabel = ''; clipsStreamerAvatar = ''; }
  }
  saveClipsExcluded();
  syncClipsExcludedInfo();
  renderClipsPicker(document.getElementById('clipsPickerSearch')?.value || '');
  renderClipsWeekly();
}
try {
  chrome.storage.local.get(['tsn_clips_excluded'], (obj) => {
    const saved = obj?.tsn_clips_excluded;
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) clipsExcluded = saved;
    syncClipsExcludedInfo();
    if (popupInsightsData) renderClipsWeekly();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes.tsn_clips_excluded) return;
    const next = changes.tsn_clips_excluded.newValue;
    const normalized = (next && typeof next === 'object' && !Array.isArray(next)) ? next : {};
    if (JSON.stringify(normalized) === JSON.stringify(clipsExcluded)) return;
    clipsExcluded = normalized;
    if (clipsStreamerFilter && clipsExcluded[clipsStreamerFilter]) { clipsStreamerFilter = ''; clipsStreamerLabel = ''; clipsStreamerAvatar = ''; }
    syncClipsExcludedInfo();
    if (!document.getElementById('clipsPicker')?.hasAttribute('hidden')) renderClipsPicker(document.getElementById('clipsPickerSearch')?.value || '');
    if (popupInsightsData) renderClipsWeekly();
  });
} catch (_) {}
function clipsStreamerKey(clip) {
  return String(clip?.login || clip?.name || '').trim().toLowerCase();
}
function clipsCountText(count) {
  return t('clipsCount', [Number(count || 0).toLocaleString(uiLocaleTag())]) || String(count || 0);
}
function clipsAllAvatarEl() {
  const span = document.createElement('span');
  span.className = 'picker-avatar-fallback';
  span.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>';
  return span;
}
function updateClipsStreamerButton() {
  const avatarSlot = document.getElementById('clipsStreamerAvatar');
  const nameEl = document.getElementById('clipsStreamerName');
  const countEl = document.getElementById('clipsStreamerCount');
  const item = clipsStreamerItems.find((x) => x.key === clipsStreamerFilter);
  if (avatarSlot) {
    avatarSlot.textContent = '';
    avatarSlot.style.display = '';
    if (clipsStreamerFilter) avatarSlot.appendChild(insightsAvatarEl({ name: item?.label || clipsStreamerLabel || clipsStreamerFilter, avatar: item?.avatar || clipsStreamerAvatar }));
    else avatarSlot.appendChild(clipsAllAvatarEl());
  }
  if (nameEl) nameEl.textContent = clipsStreamerFilter ? (item?.label || clipsStreamerLabel || clipsStreamerFilter) : (t('clipsAllStreamers') || 'All');
  if (countEl) countEl.textContent = `(${Number(clipsStreamerFilter ? (item?.count || 0) : clipsStreamerTotal).toLocaleString(uiLocaleTag())})`;
}
function syncClipsStreamerOptions(clips) {
  const byKey = new Map();
  (Array.isArray(clips) ? clips : []).forEach((clip) => {
    const key = clipsStreamerKey(clip);
    if (!key) return;
    const label = String(clip?.name || clip?.login || '').trim();
    const item = byKey.get(key) || { key, label, avatar: '', count: 0 };
    if (label && !item.label) item.label = label;
    if (clip?.avatar && !item.avatar) item.avatar = String(clip.avatar);
    item.count++;
    byKey.set(key, item);
  });
  Object.entries(clipsExcluded).forEach(([key, info]) => {
    if (!byKey.has(key)) byKey.set(key, { key, label: info?.label || key, avatar: info?.avatar || '', count: 0 });
  });
  if (clipsStreamerFilter && !byKey.has(clipsStreamerFilter)) {
    byKey.set(clipsStreamerFilter, { key: clipsStreamerFilter, label: clipsStreamerLabel || clipsStreamerFilter, avatar: clipsStreamerAvatar, count: 0 });
  }
  clipsStreamerItems = [...byKey.values()].sort((a, b) => (b.count - a.count) || a.label.localeCompare(b.label));
  clipsStreamerTotal = (Array.isArray(clips) ? clips.filter((clip) => !clipsExcluded[clipsStreamerKey(clip)]).length : 0);
  const current = clipsStreamerItems.find((x) => x.key === clipsStreamerFilter);
  if (current) { clipsStreamerLabel = current.label; clipsStreamerAvatar = current.avatar; }
  updateClipsStreamerButton();
}
function closeClipsPicker() {
  document.getElementById('clipsPicker')?.setAttribute('hidden', '');
  document.getElementById('scheduleContainer')?.classList.remove('schedule-noscroll');
}
function renderClipsPicker(filterText) {
  const list = document.getElementById('clipsPickerList');
  if (!list) return;
  list.textContent = '';
  if (clipsExcludedCount()) {
    const bar = document.createElement('div');
    bar.className = 'clips-picker-excluded-bar';
    const barText = document.createElement('span');
    barText.textContent = clipsExcludedText();
    const restoreAll = document.createElement('button');
    restoreAll.type = 'button';
    restoreAll.className = 'clips-picker-restore-all';
    restoreAll.textContent = t('clipsRestoreAllExcluded') || '';
    restoreAll.addEventListener('click', () => {
      clipsExcluded = {};
      saveClipsExcluded();
      syncClipsExcludedInfo();
      renderClipsPicker(document.getElementById('clipsPickerSearch')?.value || '');
      renderClipsWeekly();
    });
    bar.appendChild(barText);
    bar.appendChild(restoreAll);
    list.appendChild(bar);
  }
  const query = String(filterText || '').trim().toLowerCase();
  const rows = [{ key: '', label: t('clipsAllStreamers') || 'All', avatar: '', count: clipsStreamerTotal }, ...clipsStreamerItems]
    .filter((item) => !query || item.label.toLowerCase().includes(query) || item.key.includes(query));
  if (!rows.length) {
    const empty = document.createElement('div');
    empty.className = 'picker-empty';
    empty.textContent = t('noChannels');
    list.appendChild(empty);
    return;
  }
  rows.forEach((item) => {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'picker-row' + (item.key === clipsStreamerFilter ? ' selected' : '') + (item.key && clipsExcluded[item.key] ? ' excluded' : '');
    if (item.key) row.appendChild(insightsAvatarEl({ name: item.label, avatar: item.avatar }));
    else row.appendChild(clipsAllAvatarEl());
    const name = document.createElement('span');
    name.className = 'picker-row-name';
    name.textContent = item.label || item.key;
    row.appendChild(name);
    const meta = document.createElement('span');
    meta.className = 'picker-row-meta';
    meta.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m22 8-6 4 6 4V8Z"/><rect width="14" height="12" x="2" y="6" rx="2" ry="2"/></svg>';
    meta.appendChild(document.createTextNode(clipsCountText(item.count)));
    row.appendChild(meta);
    if (item.key === clipsStreamerFilter) {
      const check = document.createElement('span');
      check.className = 'picker-row-meta';
      check.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
      row.appendChild(check);
    }
    if (item.key) {
      const excluded = !!clipsExcluded[item.key];
      const eye = document.createElement('span');
      eye.className = 'picker-row-eye' + (excluded ? ' excluded' : '');
      eye.setAttribute('role', 'button');
      eye.setAttribute('tabindex', '0');
      eye.title = t(excluded ? 'clipsRestoreStreamer' : 'clipsExcludeStreamer') || '';
      eye.setAttribute('aria-label', eye.title);
      eye.innerHTML = excluded ? '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-1.444 2.49"/><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/><path d="m2 2 20 20"/></svg>' : '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/></svg>';
      const onEye = (e) => { e.preventDefault(); e.stopPropagation(); toggleClipsExcluded(item); };
      eye.addEventListener('click', onEye);
      eye.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') onEye(e); });
      row.appendChild(eye);
    }
    row.addEventListener('click', () => {
      if (item.key && clipsExcluded[item.key]) { delete clipsExcluded[item.key]; saveClipsExcluded(); syncClipsExcludedInfo(); }
      clipsStreamerFilter = item.key;
      clipsStreamerLabel = item.key ? item.label : '';
      clipsStreamerAvatar = item.key ? item.avatar : '';
      closeClipsPicker();
      updateClipsStreamerButton();
      renderClipsWeekly();
    });
    list.appendChild(row);
  });
}
document.getElementById('clipsStreamerBtn')?.addEventListener('click', () => {
  document.getElementById('scheduleContainer')?.classList.add('schedule-noscroll');
  renderClipsPicker('');
  const search = document.getElementById('clipsPickerSearch');
  if (search) search.value = '';
  document.getElementById('clipsPicker')?.removeAttribute('hidden');
  search?.focus();
});
document.getElementById('clipsPickerClose')?.addEventListener('click', closeClipsPicker);
document.getElementById('clipsPicker')?.addEventListener('click', (e) => {
  if (e.target.id === 'clipsPicker') closeClipsPicker();
});
document.getElementById('clipsPickerSearch')?.addEventListener('input', (e) => {
  renderClipsPicker(e.target.value);
});
updateClipsStreamerButton();
function syncClipsSortSeg() {
  document.querySelectorAll('[data-clips-sort]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.clipsSort === clipsSortMode);
  });
}
document.querySelectorAll('[data-clips-sort]').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (clipsSortMode === btn.dataset.clipsSort) return;
    clipsSortMode = btn.dataset.clipsSort;
    syncClipsSortSeg();
    syncClipsOrderButton();
    try { chrome.storage.local.set({ tsn_clips_sort: clipsSortMode }).catch(() => {}); } catch (_) {}
    syncClipsWeekNav();
    if (popupInsightsData) renderClipsWeekly();
    loadInsights();
  });
});
try {
  chrome.storage.local.get(['tsn_clips_sort'], (obj) => {
    const saved = obj?.tsn_clips_sort;
    let changed = false;
    if ((saved === 'hot' || saved === 'new') && saved !== clipsSortMode) { clipsSortMode = saved; changed = true; }
    if (changed) {
      syncClipsSortSeg();
      syncClipsOrderButton();
      syncClipsWeekNav();
      loadInsights();
    }
  });
} catch (_) {}
function clipsOrderLabelKey(order) {
  return { views: 'clipsOrderViews', newest: 'clipsOrderNewest', favorites: 'clipsOrderFavorites', shortest: 'clipsOrderShortest', longest: 'clipsOrderLongest' }[order] || 'clipsOrderViews';
}
function clipsOrderDescKey(order) {
  return { views: 'clipsOrderViewsDesc', newest: 'clipsOrderNewestDesc', favorites: 'clipsOrderFavoritesDesc', shortest: 'clipsOrderShortestDesc', longest: 'clipsOrderLongestDesc' }[order] || 'clipsOrderViewsDesc';
}
const CLIPS_ORDER_ICONS = {
  views: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>',
  newest: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  favorites: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3.4 1-4.5 2.5C10.9 4 9.3 3 7.5 3A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7Z"/></svg>',
  shortest: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h10M4 12h7M4 18h4"/></svg>',
  longest: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h4M4 12h7M4 18h10"/></svg>'
};
function syncClipsOrderButton() {
  const nameEl = document.getElementById('clipsOrderName');
  if (nameEl) nameEl.textContent = t(clipsOrderLabelKey(clipsOrderByMode[clipsSortMode])) || '';
  document.querySelectorAll('#clipsOrderMenu .clips-order-item').forEach((item) => {
    const selected = item.dataset.clipsOrder === clipsOrderByMode[clipsSortMode];
    item.classList.toggle('selected', selected);
    item.setAttribute('aria-checked', selected ? 'true' : 'false');
  });
}
function closeClipsOrderMenu() {
  const menu = document.getElementById('clipsOrderMenu');
  if (menu) menu.hidden = true;
  document.getElementById('clipsOrderBtn')?.setAttribute('aria-expanded', 'false');
}
function renderClipsOrderMenu() {
  const menu = document.getElementById('clipsOrderMenu');
  if (!menu) return;
  menu.textContent = '';
  CLIPS_ORDER_KEYS.forEach((order) => {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'clips-order-item';
    item.dataset.clipsOrder = order;
    item.setAttribute('role', 'menuitemradio');
    const icon = document.createElement('span');
    icon.className = 'clips-order-icon';
    icon.innerHTML = CLIPS_ORDER_ICONS[order] || '';
    item.appendChild(icon);
    const text = document.createElement('span');
    text.className = 'clips-order-text';
    const label = document.createElement('b');
    label.textContent = t(clipsOrderLabelKey(order)) || order;
    const desc = document.createElement('span');
    desc.textContent = t(clipsOrderDescKey(order)) || '';
    text.append(label, desc);
    item.appendChild(text);
    const check = document.createElement('span');
    check.innerHTML = '<svg class="clips-order-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
    item.appendChild(check.firstChild);
    item.addEventListener('click', () => {
      closeClipsOrderMenu();
      if (clipsOrderByMode[clipsSortMode] === order) return;
      clipsOrderByMode[clipsSortMode] = order;
      try { chrome.storage.local.set({ tsn_clips_order: clipsOrderByMode }).catch(() => {}); } catch (_) {}
      syncClipsOrderButton();
      renderClipsWeekly();
    });
    menu.appendChild(item);
  });
  syncClipsOrderButton();
}
document.getElementById('clipsOrderBtn')?.addEventListener('click', (e) => {
  e.stopPropagation();
  const menu = document.getElementById('clipsOrderMenu');
  if (!menu) return;
  if (menu.hidden) {
    renderClipsOrderMenu();
    menu.hidden = false;
    e.currentTarget.setAttribute('aria-expanded', 'true');
  } else closeClipsOrderMenu();
});
document.addEventListener('click', (e) => {
  if (!e.target.closest?.('.clips-sort-wrap')) closeClipsOrderMenu();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeClipsOrderMenu();
});
syncClipsOrderButton();
function sortVisibleClips(list) {
  const created = (clip) => Date.parse(clip?.createdAt || clip?.created_at || '') || 0;
  const views = (clip) => Number(clip?.views || 0);
  const duration = (clip) => Number(clip?.duration || 0);
  const byViews = (a, b) => (views(b) - views(a)) || (created(b) - created(a));
  const byNewest = (a, b) => (created(b) - created(a)) || (views(b) - views(a));
  const order = clipsOrderByMode[clipsSortMode] || 'views';
  const isFavorite = (clip) => !!clipsFavorites[String(clip?.login || '').trim().toLowerCase()];
  const comparators = {
    views: byViews,
    newest: byNewest,
    favorites: (a, b) => (Number(isFavorite(b)) - Number(isFavorite(a))) || byViews(a, b),
    shortest: (a, b) => ((duration(a) || Infinity) - (duration(b) || Infinity)) || byViews(a, b),
    longest: (a, b) => (duration(b) - duration(a)) || byViews(a, b)
  };
  return list.sort(comparators[order] || byViews);
}
let clipsSearchQuery = '';
document.getElementById('clipsSearch')?.addEventListener('input', (e) => {
  clipsSearchQuery = String(e.target.value || '').trim().toLowerCase();
  renderClipsWeekly();
});
document.getElementById('clipsSearch')?.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  e.target.value = '';
  clipsSearchQuery = '';
  renderClipsWeekly();
});
function syncTrendWeekNav() {
  const maxOffset = Math.max(0, Math.floor((90 - insightsRangeDays) / 7));
  const prev = document.getElementById('trendWeekPrev');
  const next = document.getElementById('trendWeekNext');
  const label = document.getElementById('trendWeekLabel');
  const date = document.getElementById('trendWeekDate');
  if (prev) prev.disabled = insightsOffsetWeeks >= maxOffset;
  if (next) next.disabled = insightsOffsetWeeks <= 0;
  if (label) label.textContent = trendWeekLabel();
  if (date) date.textContent = weekDateRangeText(insightsOffsetWeeks, insightsRangeDays);
}
document.getElementById('trendWeekPrev')?.addEventListener('click', () => {
  const maxOffset = Math.max(0, Math.floor((90 - insightsRangeDays) / 7));
  if (insightsOffsetWeeks >= maxOffset) return;
  insightsOffsetWeeks++; syncTrendWeekNav(); loadInsights();
});
document.getElementById('trendWeekNext')?.addEventListener('click', () => {
  if (insightsOffsetWeeks <= 0) return;
  insightsOffsetWeeks--; syncTrendWeekNav(); loadInsights();
});
document.querySelectorAll('#insightsRangeSeg .schedule-subtab').forEach((btn) => {
  btn.addEventListener('click', () => {
    const days = Number(btn.dataset.range);
    if (![7, 14, 30, 90].includes(days) || days === insightsRangeDays) return;
    insightsRangeDays = days;
    insightsOffsetWeeks = Math.min(insightsOffsetWeeks, Math.max(0, Math.floor((90 - days) / 7)));
    syncInsightsRangeSeg(); syncTrendWeekNav();
    try { chrome.storage.local.set({ tsn_insights_range: days }).catch(() => {}); } catch (_) {}
    loadInsights();
  });
});
let insightsCheckoutUrl = '';
const PRO_RESET_URL = 'https://twitnot.qzz.io/reset';

let loadScheduleInFlight = false;
let loadScheduleQueued = false;
async function loadScheduleTab() {
  if (loadScheduleInFlight) { loadScheduleQueued = true; return; }
  const body = document.getElementById('scheduleBody');
  if (!body) return;
  loadScheduleInFlight = true;
  try {
    await loadScheduleTabInner(body);
  } finally {
    loadScheduleInFlight = false;
    if (loadScheduleQueued) { loadScheduleQueued = false; loadScheduleTab(); }
  }
}
let scheduleCalculatingTimer = null;
function appendScheduleCalculating(body) {
  const el = document.createElement('div');
  el.className = 'insights-empty schedule-calculating';
  el.setAttribute('role', 'status');
  el.setAttribute('aria-busy', 'true');
  el.textContent = t('proScheduleCalculating');
  body.appendChild(el);
}
async function loadScheduleTabInner(body) {
  if (!scheduleTabLoaded) {
    body.textContent = '';
    appendScheduleCalculating(body);
    for (let i = 0; i < 3; i++) {
      const row = document.createElement('div');
      row.className = 'skeleton-row';
      row.style.setProperty('--d', `${i * 0.12}s`);
      row.innerHTML = '<span class="skeleton-avatar"></span><span class="skeleton-bar" style="width:45%"></span><span class="skeleton-bar" style="width:22%;margin-left:auto"></span>';
      body.appendChild(row);
    }
  }
  let res = null;
  try {
    res = await new Promise((resolve) => {
      chrome.runtime.sendMessage({ type: 'schedule:upcoming' }, (r) => resolve(r || null));
    });
  } catch (_) {}
  scheduleTabLoaded = true;
  const unlocked = res?.ok === false ? proUnlockedState : res?.unlocked === true;
  const main = document.getElementById('scheduleMain');
  const overlay = document.getElementById('scheduleOverlay');
  const container = document.getElementById('scheduleContainer');
  applyOverviewLock(unlocked, res?.ok !== false);
  scheduleLastRes = res;
  renderScheduleBody();
  if (scheduleCalculatingTimer) { clearTimeout(scheduleCalculatingTimer); scheduleCalculatingTimer = null; }
  if (res?.calculating && (scheduleSubTab === 'official' || scheduleSubTab === 'typical')) {
    scheduleCalculatingTimer = setTimeout(() => {
      scheduleCalculatingTimer = null;
      if (scheduleSubTab === 'official' || scheduleSubTab === 'typical') loadScheduleTab();
    }, 2500);
  }
}

function renderScheduleBody() {
  const body = document.getElementById('scheduleBody');
  if (!body) return;
  const res = scheduleLastRes;
  const note = document.getElementById('scheduleTypicalNote');
  const officialNote = document.getElementById('scheduleOfficialNote');
  if (officialNote) officialNote.hidden = scheduleSubTab !== 'official';
  if (note) note.hidden = scheduleSubTab !== 'typical';
  const refreshBtn = document.getElementById('scheduleRefresh');
  if (refreshBtn) refreshBtn.hidden = scheduleSubTab !== 'official';
  const hiddenToggleBtn = document.getElementById('scheduleHiddenToggle');
  if (hiddenToggleBtn && scheduleSubTab !== 'official') hiddenToggleBtn.hidden = true;
  body.textContent = '';
  const calculating = res?.calculating === true;
  if (scheduleSubTab === 'typical') {
    const typical = res?.typical || [];
    if (calculating && !typical.length) appendScheduleCalculating(body);
    renderScheduleTypical(body, typical, calculating);
    return;
  }
  const items = res?.items || [];
  const hiddenItems = res?.hiddenItems || [];
  const toggle = document.getElementById('scheduleHiddenToggle');
  if (toggle) {
    toggle.hidden = !hiddenItems.length;
    if (hiddenItems.length) {
      const channelCount = new Set(hiddenItems.map((item) => item.id)).size;
      toggle.setAttribute('aria-expanded', String(scheduleHiddenExpanded));
      toggle.textContent = scheduleHiddenExpanded
        ? t('proScheduleHiddenHide', [String(hiddenItems.length), String(channelCount)])
        : t('proScheduleHiddenShow', [String(hiddenItems.length), String(channelCount)]);
      toggle.onclick = () => {
        scheduleHiddenExpanded = !scheduleHiddenExpanded;
        renderScheduleBody();
      };
    }
  }
  const displayItems = scheduleHiddenExpanded ? items.concat(hiddenItems) : items;
  const hasVisible = appendScheduleGroups(body, displayItems, false);
  if (!hasVisible && calculating) {
    appendScheduleCalculating(body);
  } else if (!hasVisible) {
    const empty = document.createElement('div');
    empty.className = 'insights-empty';
    empty.textContent = t('proScheduleEmpty');
    body.appendChild(empty);
  }
}

function appendScheduleGroups(body, items, hiddenMode) {
  const now = Date.now();
  const fmtTime = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const groups = new Map();
  items.forEach((item) => {
    const start = new Date(item.start);
    const end = new Date(item.end);
    if (Number.isNaN(start.getTime())) return;
    if (end.getTime() <= now && !(item.live && start.getTime() <= now)) return;
    const todayStart = new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate()).getTime();
    const dayStart = Math.max(new Date(start.getFullYear(), start.getMonth(), start.getDate()).getTime(), todayStart);
    const offset = Math.round((dayStart - todayStart) / 86400000);
    if (!groups.has(offset)) groups.set(offset, []);
    groups.get(offset).push({ item, start, end });
  });
  if (!groups.size) return false;
  const isLowReliability = (item) => !item.live && item.reliability && item.reliability.total >= 3 && item.reliability.rate < 0.5;
  [...groups.keys()].sort((a, b) => a - b).forEach((offset) => {
    const rows = groups.get(offset).sort((a, b) => (Number(isLowReliability(a.item)) - Number(isLowReliability(b.item))) || (a.start - b.start) || ((b.item.reliability?.rate ?? -1) - (a.item.reliability?.rate ?? -1)) || a.item.name.localeCompare(b.item.name));
    const date = new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate() + offset);
    const head = document.createElement('div');
    head.className = 'schedule-day';
    const dateText = document.createElement('span');
    dateText.className = 'schedule-date';
    dateText.textContent = date.toLocaleDateString(uiLocaleTag(), { month: 'numeric', day: 'numeric' });
    head.appendChild(dateText);
    const weekday = document.createElement('span');
    weekday.className = 'schedule-weekday';
    weekday.textContent = date.toLocaleDateString(uiLocaleTag(), { weekday: 'short' });
    head.appendChild(weekday);
    if (offset === 0 || offset === 1) {
      const rel = document.createElement('span');
      rel.className = 'schedule-rel';
      rel.textContent = offset === 0 ? t('proScheduleToday') : t('proScheduleTomorrow');
      head.appendChild(rel);
    }
    body.appendChild(head);
    rows.forEach(({ item, start, end }) => {
      const row = document.createElement('div');
      row.className = 'schedule-row' + ((item.hiddenReason || isLowReliability(item)) ? ' schedule-row-low' : '');
      row.appendChild(insightsAvatarEl({ name: item.name, avatar: item.avatar }));
      const main = document.createElement('div');
      main.className = 'schedule-main';
      const nameRow = document.createElement('div');
      nameRow.className = 'schedule-name-row';
      const name = document.createElement('span');
      name.className = 'schedule-name';
      name.textContent = item.name;
      nameRow.appendChild(name);
      const rel = item.reliability;
      if (item.hiddenReason) {
        const reason = document.createElement('span');
        reason.className = 'schedule-hidden-reason';
        reason.textContent = t({
          noVod: 'proScheduleHiddenNoVod',
          noRecord: 'proScheduleHiddenNoRecord',
          noVodNoRecord: 'proScheduleHiddenNoVodNoRecord',
          insufficient: 'proScheduleHiddenInsufficient'
        }[item.hiddenReason] || 'proScheduleHiddenInsufficient');
        nameRow.appendChild(reason);
      }
      if (rel && rel.total >= 3) {
        const relText = document.createElement('span');
        relText.className = 'schedule-rel-text' + (rel.rate < 0.5 ? ' rel-low' : '');
        relText.textContent = rel.adhered !== undefined
          ? t('proScheduleReliabilitySample', [String(Math.round(rel.rate * 100)), String(rel.adhered), String(rel.total)])
          : t('proScheduleReliability', [String(Math.round(rel.rate * 100))]);
        nameRow.appendChild(relText);
      }
      main.appendChild(nameRow);
      const sub = document.createElement('div');
      sub.className = 'schedule-sub';
      const actualStartMs = item.live && item.actualStart ? Date.parse(item.actualStart) : NaN;
      let delayText = '';
      if (!Number.isNaN(actualStartMs)) {
        const todayDelay = Math.round((actualStartMs - start.getTime()) / 60000);
        delayText = Math.abs(todayDelay) <= 5
          ? t('proScheduleDelayTodayOnTime')
          : todayDelay > 5
            ? t('proScheduleDelayTodayLate', [String(todayDelay)])
            : t('proScheduleDelayTodayEarly', [String(Math.abs(todayDelay))]);
      } else if (rel && rel.medianDelayMin !== null && rel.medianDelayMin !== undefined) {
        delayText = Math.abs(rel.medianDelayMin) <= 5
          ? t('proScheduleDelayOnTime')
          : rel.medianDelayMin > 5
            ? t('proScheduleDelayLate', [String(rel.medianDelayMin)])
            : t('proScheduleDelayEarly', [String(Math.abs(rel.medianDelayMin))]);
      }
      sub.textContent = [item.title || item.category || '', delayText].filter(Boolean).join(' · ');
      if (sub.textContent) main.appendChild(sub);
      row.appendChild(main);
      if (item.live) row.classList.add('is-live');
      const side = document.createElement('div');
      side.className = 'schedule-side';
      const time = document.createElement('span');
      time.className = 'schedule-time';
      const actualStart = item.live && item.actualStart ? new Date(item.actualStart) : null;
      time.textContent = actualStart && !Number.isNaN(actualStart.getTime())
        ? t('proScheduleActualStart', [fmtTime(actualStart)])
        : `${fmtTime(start)}–${fmtTime(end)}`;
      side.appendChild(time);
      if (actualStart && !Number.isNaN(actualStart.getTime())) {
        const elapsed = document.createElement('span');
        elapsed.className = 'schedule-elapsed';
        elapsed.dataset.startedAt = String(actualStart.getTime());
        elapsed.textContent = formatElapsedLive(actualStart.getTime());
        side.appendChild(elapsed);
        ensureElapsedTicker();
      } else if (item.lateMin > 0) {
        const late = document.createElement('span');
        late.className = 'schedule-late';
        late.textContent = t('proScheduleLateNow', [String(item.lateMin)]);
        side.appendChild(late);
      }
      row.appendChild(side);
      row.addEventListener('click', () => {
        chrome.tabs.create({ url: `https://www.twitch.tv/${item.id}` });
      });
      body.appendChild(row);
    });
  });
  return true;
}
function formatElapsedLive(startedAtMs) {
  const totalSec = Math.max(0, Math.floor((Date.now() - startedAtMs) / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h >= 1) return t('proScheduleElapsedHourSec', [String(h), String(m).padStart(2, '0'), String(s).padStart(2, '0')]);
  if (m >= 1) return t('proScheduleElapsedMinSec', [String(m), String(s).padStart(2, '0')]);
  return t('proScheduleElapsedSec', [String(s)]);
}
let elapsedTickerId = null;
function ensureElapsedTicker() {
  if (elapsedTickerId) return;
  elapsedTickerId = setInterval(() => {
    const nodes = document.querySelectorAll('.schedule-elapsed[data-started-at]');
    if (!nodes.length) { clearInterval(elapsedTickerId); elapsedTickerId = null; return; }
    nodes.forEach((el) => { el.textContent = formatElapsedLive(Number(el.dataset.startedAt)); });
  }, 1000);
}
function renderScheduleTypical(body, typical, calculating = false) {
  if (!typical.length) {
    if (calculating) return;
    const empty = document.createElement('div');
    empty.className = 'insights-empty';
    empty.textContent = t('proScheduleTypicalEmpty');
    body.appendChild(empty);
    return;
  }
  typical.forEach((item) => {
    const row = document.createElement('div');
    row.className = 'schedule-row';
    row.appendChild(insightsAvatarEl({ name: item.name, avatar: item.avatar }));
    const main = document.createElement('div');
    main.className = 'schedule-main';
    const nameRow = document.createElement('div');
    nameRow.className = 'schedule-name-row';
    const name = document.createElement('span');
    name.className = 'schedule-name';
    name.textContent = item.name;
    nameRow.appendChild(name);
    main.appendChild(nameRow);
    const fmtMin = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    const patterns = Array.isArray(item.patterns) && item.patterns.length ? item.patterns : null;
    const sub = document.createElement('div');
    sub.className = 'schedule-sub';
    sub.textContent = t('proScheduleTypicalMeta', [formatSessionLength(item.avgMin), String(item.sessionsWeek)]);
    sub.title = sub.textContent;
    main.appendChild(sub);
    row.appendChild(main);
    const side = document.createElement('div');
    side.className = 'schedule-side';
    if (item.live) row.classList.add('is-live');
    const time = document.createElement('span');
    time.className = 'schedule-time';
    const nextPattern = patterns ? (patterns.find((p) => p.kind === item.nextKind) || patterns[0]) : null;
    if (nextPattern) {
      time.textContent = `${fmtMin(nextPattern.rangeStartMin)}–${fmtMin(nextPattern.rangeEndMin)}`;
    } else {
      const h1 = item.hours[0];
      const h2 = item.hours[1] ?? h1;
      time.textContent = h1 === h2
        ? `${String(h1).padStart(2, '0')}:00`
        : `${String(h1).padStart(2, '0')}:00–${String(h2).padStart(2, '0')}:00`;
    }
    side.appendChild(time);
    const stateEl = document.createElement('span');
    stateEl.className = 'schedule-elapsed';
    if (item.state === 'window') {
      stateEl.textContent = t('proTypicalWindow');
    } else if (item.state === 'maybeOff') {
      stateEl.textContent = t('proTypicalMaybeOff');
      stateEl.classList.add('schedule-maybe-off');
    } else if (item.nextStartTs) {
      const nextDate = new Date(item.nextStartTs);
      const dayStart = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
      const dayDiff = Math.round((dayStart(nextDate) - dayStart(new Date())) / 86400000);
      if (dayDiff >= 2) {
        const dateText = nextDate.toLocaleDateString(uiLocaleTag(), { month: 'numeric', day: 'numeric' });
        stateEl.textContent = `${dateText} · ${t('proTypicalInDays', [String(dayDiff)])}`;
      } else if (dayDiff === 1) {
        stateEl.textContent = t('proScheduleTomorrow');
      } else {
        const diffMin = Math.round((item.nextStartTs - Date.now()) / 60000);
        stateEl.textContent = diffMin >= 60
          ? t('proTypicalInHours', [String(Math.round(diffMin / 60))])
          : t('proTypicalInMins', [String(Math.max(1, diffMin))]);
      }
    }
    if (stateEl.textContent) side.appendChild(stateEl);
    row.appendChild(side);
    row.addEventListener('click', () => {
      chrome.tabs.create({ url: `https://www.twitch.tv/${item.id}` });
    });
    body.appendChild(row);
  });
}

document.getElementById('scheduleSubOfficial')?.addEventListener('click', () => showOverviewSubTab('official'));

document.getElementById('scheduleSubTypical')?.addEventListener('click', () => showOverviewSubTab('typical'));

document.getElementById('scheduleSubClips')?.addEventListener('click', () => showOverviewSubTab('clips'));

function smoothTrendPath(pts) {
  if (pts.length < 3) {
    return pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
  }
  let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += ` C${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
  }
  return d;
}

let trendExportData = null;

function insightsBuckets(channel) {
  const rangeDays = insightsRangeDays;
  const bucketDays = rangeDays <= 14 ? 1 : 7;
  const bucketCount = Math.ceil(rangeDays / bucketDays);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  let startDate; let endCap;
  if (rangeDays === 7) {
    const dow = today.getDay() || 7;
    startDate = new Date(today); startDate.setDate(startDate.getDate() - (dow - 1) - insightsOffsetWeeks * 7);
    endCap = new Date(startDate); endCap.setDate(endCap.getDate() + 6);
  } else {
    endCap = new Date(today); endCap.setDate(endCap.getDate() - insightsOffsetWeeks * 7);
    startDate = new Date(endCap); startDate.setDate(startDate.getDate() - (rangeDays - 1));
  }
  const buckets = [];
  for (let i = 0; i < bucketCount; i++) {
    const date = new Date(startDate);
    date.setDate(date.getDate() + i * bucketDays);
    const endDate = new Date(date);
    endDate.setDate(endDate.getDate() + bucketDays - 1);
    if (endDate > endCap) endDate.setTime(endCap.getTime());
    buckets.push({ date, endDate, values: [], peak: 0, avg: 0, hours: 0 });
  }
  const series = Array.isArray(channel?.series) ? channel.series : [];
  const seriesStartHour = Number.isFinite(channel?.seriesStartHour) ? channel.seriesStartHour : Math.floor(Date.now() / 3600000) - (series.length - 1);
  series.forEach((v, i) => {
    if (v === null || v === undefined) return;
    const bucketDate = new Date((seriesStartHour + i) * 3600000);
    bucketDate.setHours(0, 0, 0, 0);
    const dayOffset = Math.round((bucketDate - startDate) / 86400000);
    const idx = Math.floor(dayOffset / bucketDays);
    if (idx >= 0 && idx < bucketCount) buckets[idx].values.push(v);
  });
  buckets.forEach((b) => {
    b.peak = b.values.length ? Math.max(...b.values) : 0;
    b.avg = b.values.length ? Math.round(b.values.reduce((a, x) => a + x, 0) / b.values.length) : 0;
    b.hours = b.values.length;
  });
  return { buckets, bucketDays, rangeDays, startDate, endDate: endCap };
}

function insightsBucketLabel(bucket, idx, bucketCount) {
  const rangeDays = insightsRangeDays;
  if (rangeDays === 7) {
    return (insightsOffsetWeeks === 0 && bucket.date.toDateString() === new Date().toDateString()) ? t('proInsightsNow') : bucket.date.toLocaleDateString(uiLocaleTag(), { weekday: 'short' });
  }
  if (rangeDays === 14) {
    if (insightsOffsetWeeks === 0 && idx === bucketCount - 1) return t('proInsightsNow');
    if (idx % 2 !== 0) return '';
    return idx === 0
      ? bucket.date.toLocaleDateString(uiLocaleTag(), { month: 'numeric', day: 'numeric' })
      : String(bucket.date.getDate());
  }
  if (rangeDays === 90 && idx % 2 !== 0) return '';
  return `W${idx + 1}`;
}


function insightsAvgPeak(channel, startDate, endDate) {
  const series = Array.isArray(channel?.series) ? channel.series : [];
  const seriesStartHour = Number.isFinite(channel?.seriesStartHour) ? channel.seriesStartHour : Math.floor(Date.now() / 3600000) - (series.length - 1);
  const byDay = new Map();
  let peak = 0;
  series.forEach((v, i) => {
    if (v === null || v === undefined) return;
    const d = new Date((seriesStartHour + i) * 3600000);
    d.setHours(0, 0, 0, 0);
    if (startDate && d < startDate) return;
    if (endDate && d > endDate) return;
    peak = Math.max(peak, v);
    const k = d.getTime();
    const e = byDay.get(k) || { sum: 0, count: 0 };
    e.sum += v; e.count++;
    byDay.set(k, e);
  });
  const dailyAvgs = [...byDay.values()].map((e) => e.sum / e.count);
  return {
    avg: dailyAvgs.length ? Math.round(dailyAvgs.reduce((a, x) => a + x, 0) / dailyAvgs.length) : 0,
    peak,
    days: dailyAvgs.length
  };
}

function renderInsightsChart(channel) {
  const wrap = document.getElementById('insightsChart');
  const statsEl = document.getElementById('insightsStats');
  if (!wrap || !statsEl) return;
  const { buckets: days, bucketDays, rangeDays, startDate, endDate } = insightsBuckets(channel || {});
  const rangeEl = document.getElementById('trendRange');
  if (rangeEl) {
    const fmtDate = (d) => t('proWeeklyDateFmt', [String(d.getMonth() + 1), String(d.getDate())]);
    rangeEl.textContent = `${trendWeekLabel()} · ${fmtDate(startDate)} – ${fmtDate(endDate)}`;
    syncTrendWeekNav();
  }
  wrap.textContent = '';
  statsEl.textContent = '';
  if (!channel) return;
  const hasRangeData = days.some((d) => d.values.length > 0);
  {
    const W = 960;
    const H = 300;
    const PAD_L = 52;
    const PAD_R = 16;
    const PAD_T = 24;
    const PAD_B = 12;
    const iw = W - PAD_L - PAD_R;
    const ih = H - PAD_T - PAD_B;
    trendExportData = { channel, days, cells: null, rangeDays };
    const max = Math.max(...days.map((d) => d.peak || 0), 1);
    const magnitude = Math.pow(10, Math.floor(Math.log10(max)));
    const steps = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
    const yMax = (steps.find((st) => st * magnitude >= max * 1.08) || 10) * magnitude;
    const y = (v) => PAD_T + ih - (v / yMax) * ih;
    const fmtK = (v) => {
      if (v < 10000) return v.toLocaleString();
      const lang = uiLocaleTag().toLowerCase();
      const wan = (v / 10000).toFixed(1).replace(/\.0$/, '');
      if (lang.startsWith('ko')) return `${wan}만`;
      if (lang.startsWith('ja')) return `${wan}万`;
      if (lang.startsWith('zh')) return `${wan}萬`;
      return `${(v / 1000).toFixed(1).replace(/\.0$/, '')}k`;
    };
    const slot = iw / days.length;
    const barW = rangeDays <= 14 ? Math.min(64, slot * 0.52) : Math.min(96, slot * 0.55);
    const cxOf = (dI) => PAD_L + slot * dI + slot / 2;
    const trendBarPath = (x, y, w, h, r) => {
      const rr = Math.max(0, Math.min(r, w / 2, h));
      return `M ${x} ${y + h} L ${x} ${y + rr} Q ${x} ${y} ${x + rr} ${y} L ${x + w - rr} ${y} Q ${x + w} ${y} ${x + w} ${y + rr} L ${x + w} ${y + h} Z`;
    };

    let svgInner = '';
    [0.25, 0.5, 0.75, 1].forEach((f) => {
      const gy = y(yMax * f);
      svgInner += `<line x1="${PAD_L}" y1="${gy}" x2="${W - PAD_R}" y2="${gy}" class="trend-grid"/>`
        + (hasRangeData ? `<text x="${PAD_L - 5}" y="${gy + 4}" text-anchor="end" class="trend-axis">${fmtK(Math.round(yMax * f))}</text>` : '');
    });
    svgInner += `<line x1="${PAD_L}" y1="${PAD_T + ih}" x2="${W - PAD_R}" y2="${PAD_T + ih}" class="trend-baseline"/>`;
    if (!hasRangeData) {
      svgInner += `<text x="${PAD_L + iw / 2}" y="${PAD_T + ih / 2}" text-anchor="middle" dominant-baseline="middle" class="trend-no-data">${t('proInsightsNoDataDay')}</text>`;
    }
    days.forEach((d, dI) => {
      const cx = cxOf(dI);
      if (d.peak > 0) {
        const by = y(d.peak);
        svgInner += `<path class="trend-bar" data-day="${dI}" d="${trendBarPath(cx - barW / 2, by, barW, PAD_T + ih - by, Math.min(14, barW / 2))}"/>`;
      } else {
        svgInner += `<path class="trend-bar-empty" data-day="${dI}" d="${trendBarPath(cx - barW / 2, PAD_T + ih - 8, barW, 8, 4)}"/>`;
      }
    });
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const fadeKey = `${channel.login || channel.name || ''}|${rangeDays}|${insightsOffsetWeeks}`;
    if (fadeKey !== trendFadeKey) { trendFadeKey = fadeKey; svg.classList.add('trend-fade'); }
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('role', 'img');
    svg.innerHTML = svgInner;
    wrap.appendChild(svg);
    const targetBars = days.map((d, dI) => ({
      x: cxOf(dI) - barW / 2,
      width: barW,
      frac: d.peak > 0 ? d.peak / yMax : 8 / ih
    }));
    const shouldAnimate = svg.classList.contains('trend-fade')
      && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (shouldAnimate) {
      const rects = Array.from(svg.querySelectorAll('path[data-day]'));
      const prev = trendPrevBars;
      const baseY = PAD_T + ih;
      const duration = 380;
      const stagger = 18;
      const startAt = performance.now();
      const easeOut = (t) => 1 - Math.pow(1 - t, 3);
      const frame = (now) => {
        if (!svg.isConnected) return;
        let done = true;
        rects.forEach((rect, i) => {
          const target = targetBars[i];
          if (!target) return;
          const from = prev.length
            ? prev[Math.min(prev.length - 1, Math.round(i * (prev.length - 1) / Math.max(1, targetBars.length - 1)))]
            : { x: target.x, width: target.width, frac: 0 };
          const t = Math.max(0, Math.min(1, (now - startAt - i * stagger) / duration));
          if (t < 1) done = false;
          const e = easeOut(t);
          const frac = from.frac + (target.frac - from.frac) * e;
          const h = Math.max(2, frac * ih);
          const ax = from.x + (target.x - from.x) * e;
          const aw = from.width + (target.width - from.width) * e;
          rect.setAttribute('d', trendBarPath(ax, baseY - h, aw, h, Math.min(10, aw / 2)));
        });
        if (!done) requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    }
    trendPrevBars = targetBars;

    const tooltip = document.createElement('div');
    tooltip.className = 'trend-tooltip';
    tooltip.hidden = true;
    wrap.appendChild(tooltip);
    const bars = Array.from(svg.querySelectorAll('.trend-bar'));
    svg.addEventListener('mousemove', (e) => {
      const rect = svg.getBoundingClientRect();
      const px = ((e.clientX - rect.left) / rect.width) * W;
      const dI = Math.max(0, Math.min(days.length - 1, Math.floor((px - PAD_L) / slot)));
      const d = days[dI];
      const fmtD = (dt) => dt.toLocaleDateString(uiLocaleTag(), { month: 'numeric', day: 'numeric' });
      const dateLabel = bucketDays > 1 ? `${fmtD(d.date)} – ${fmtD(d.endDate)}` : fmtD(d.date);
      tooltip.textContent = '';
      const tipLbl = document.createElement('div');
      tipLbl.className = 'trend-tip-lbl';
      tipLbl.textContent = dateLabel;
      tooltip.appendChild(tipLbl);
      const tipNum = document.createElement('div');
      tipNum.className = 'trend-tip-num';
      tipNum.textContent = d.peak > 0 ? d.peak.toLocaleString(uiLocaleTag()) : t('proInsightsNoDataDay');
      tooltip.appendChild(tipNum);
      if (d.peak > 0) {
        const tipSub = document.createElement('div');
        tipSub.className = 'trend-tip-sub';
        tipSub.textContent = `${t('proInsightsAvg')} ${d.avg.toLocaleString(uiLocaleTag())} · ${d.hours}h`;
        tooltip.appendChild(tipSub);
      }
      tooltip.hidden = false;
      const wrapRect = wrap.getBoundingClientRect();
      const tipW = tooltip.offsetWidth;
      const centerX = e.clientX - wrapRect.left;
      const clampedX = Math.max(tipW / 2 + 2, Math.min(wrapRect.width - tipW / 2 - 2, centerX));
      tooltip.style.left = `${clampedX}px`;
      tooltip.style.top = `${Math.max(tooltip.offsetHeight + 4, (d.peak > 0 ? y(d.peak) : PAD_T + ih) / H * rect.height - 6)}px`;
      bars.forEach((b) => b.classList.toggle('trend-bar-hover', Number(b.dataset.day) === dI));
    });
    svg.addEventListener('mouseleave', () => {
      tooltip.hidden = true;
      bars.forEach((b) => b.classList.remove('trend-bar-hover'));
    });

    const dayRow = document.createElement('div');
    dayRow.className = 'trend-days';
    days.forEach((d, dI) => {
      const span = document.createElement('span');
      span.textContent = insightsBucketLabel(d, dI, days.length);
      dayRow.appendChild(span);
    });
    wrap.appendChild(dayRow);
  }
  const fmtHour = (h) => `${String(h).padStart(2, '0')}:00`;
  const typical = channel.typicalHours?.length
    ? (channel.typicalHours.length === 1 ? fmtHour(channel.typicalHours[0]) : `${fmtHour(channel.typicalHours[0])}–${fmtHour(channel.typicalHours[channel.typicalHours.length - 1])}`)
    : '—';
  const sessionsVal = channel.sessionsRange ?? channel.sessionsWeek;
  const avgPeak = insightsAvgPeak(channel, startDate, endDate);
  const cells = [
    [avgPeak.peak ? avgPeak.peak.toLocaleString(uiLocaleTag()) : '—', t('proInsightsPeak')],
    [avgPeak.avg ? avgPeak.avg.toLocaleString(uiLocaleTag()) : '—', t('proInsightsAvg')],
    [typical, t('proInsightsTypical')],
    [channel.avgSessionMin ? formatSessionLength(channel.avgSessionMin) : '—', t('proInsightsAvgSession')],
    [channel.watchMin ? formatSessionLength(channel.watchMin) : '—', t(rangeDays === 7 ? 'proInsightsWatchTotal' : 'proInsightsWatchRange')],
    [sessionsVal ? String(sessionsVal) : '—', t(rangeDays === 7 ? 'proInsightsSessionsWeek' : 'proInsightsSessionsRange')]
  ];
  if (trendExportData && trendExportData.channel === channel) trendExportData.cells = cells;
  const statsKey = `${channel.login || channel.name || ''}|${rangeDays}|${insightsOffsetWeeks}`;
  const statsSwitched = statsKey !== trendStatsKey;
  trendStatsKey = statsKey;
  const fmtInt = (v) => Math.round(v).toLocaleString(uiLocaleTag());
  const rawStats = [
    avgPeak.peak ? { value: avgPeak.peak, format: fmtInt } : null,
    avgPeak.avg ? { value: avgPeak.avg, format: fmtInt } : null,
    null,
    channel.avgSessionMin ? { value: channel.avgSessionMin, format: formatSessionLength } : null,
    channel.watchMin ? { value: channel.watchMin, format: formatSessionLength } : null,
    sessionsVal ? { value: sessionsVal, format: fmtInt } : null
  ];
  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  cells.forEach(([num, lbl], cellI) => {
    const cell = document.createElement('div');
    cell.className = 'stat-cell';
    const numEl = document.createElement('div');
    numEl.className = 'num';
    numEl.textContent = num;
    const lblEl = document.createElement('div');
    lblEl.className = 'lbl';
    lblEl.textContent = lbl;
    lblEl.title = lbl;
    cell.appendChild(numEl);
    cell.appendChild(lblEl);
    statsEl.appendChild(cell);
    const raw = rawStats[cellI];
    if (!raw || !statsSwitched || reduceMotion) return;
    const from = Number.isFinite(trendStatsPrev[cellI]) ? trendStatsPrev[cellI] : 0;
    if (from === raw.value) return;
    const duration = 380;
    const delay = cellI * 18;
    const startAt = performance.now();
    numEl.textContent = raw.format(from);
    const frame = (now) => {
      if (!numEl.isConnected) return;
      const t = Math.max(0, Math.min(1, (now - startAt - delay) / duration));
      const e = 1 - Math.pow(1 - t, 3);
      numEl.textContent = t >= 1 ? num : raw.format(from + (raw.value - from) * e);
      if (t < 1) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
  trendStatsPrev = rawStats.map((r) => (r ? r.value : NaN));
}

function renderInsightsPlaceholder() {
  const weeklyBody = document.getElementById('weeklyReportBody');
  if (weeklyBody) {
    weeklyBody.textContent = '';
    [72, 54, 88, 40, 63].forEach((w) => {
      const row = document.createElement('div');
      row.className = 'bar-row';
      const av = document.createElement('span');
      av.className = 'avatar-fallback';
      av.style.background = 'var(--bg-tertiary)';
      av.style.width = '26px';
      av.style.height = '26px';
      av.style.borderRadius = '50%';
      av.style.flex = 'none';
      row.appendChild(av);
      const track = document.createElement('div');
      track.className = 'bar-track';
      const fill = document.createElement('div');
      fill.className = 'bar-fill';
      fill.style.width = `${w}%`;
      fill.style.background = 'var(--bg-tertiary)';
      track.appendChild(fill);
      row.appendChild(track);
      weeklyBody.appendChild(row);
    });
    const statGrid = document.createElement('div');
    statGrid.className = 'stat-grid';
    [t('proInsightsWatchTotal'), t('proInsightsWatchChannels'), t('proWeeklyPeakHour')].forEach((lbl) => {
      const cell = document.createElement('div');
      cell.className = 'stat-cell';
      const numEl = document.createElement('div');
      numEl.className = 'num';
      numEl.textContent = '—';
      const lblEl = document.createElement('div');
      lblEl.className = 'lbl';
      lblEl.textContent = lbl;
      lblEl.title = lbl;
      cell.appendChild(numEl);
      cell.appendChild(lblEl);
      statGrid.appendChild(cell);
    });
    weeklyBody.appendChild(statGrid);
  }
  const wrap = document.getElementById('insightsChart');
  if (wrap) {
    const skelCount = insightsRangeDays <= 14 ? insightsRangeDays : Math.ceil(insightsRangeDays / 7);
    const skelHeights = [120, 92, 158, 186, 106, 134, 148];
    const skelSlot = 892 / skelCount;
    const skelBarW = Math.min(56, skelSlot * 0.52);
    const skelBars = Array.from({ length: skelCount }, (_, i) => {
      const h = skelHeights[i % skelHeights.length];
      const cx = 52 + skelSlot * i + skelSlot / 2;
      return `<rect x="${(cx - skelBarW / 2).toFixed(1)}" y="${288 - h}" width="${skelBarW}" height="${h}" rx="${Math.min(10, skelBarW / 2)}" fill="var(--bg-tertiary)"/>`;
    }).join('');
    wrap.innerHTML = '<svg viewBox="0 0 960 300" xmlns="http://www.w3.org/2000/svg" role="img">'
      + skelBars
      + '<line x1="52" y1="288" x2="944" y2="288" stroke="var(--border-medium)"/>'
      + '</svg>';
    const days = document.createElement('div');
    days.className = 'trend-days';
    const { buckets } = insightsBuckets({});
    buckets.forEach((b, i) => {
      const span = document.createElement('span');
      span.textContent = insightsBucketLabel(b, i, buckets.length);
      days.appendChild(span);
    });
    wrap.appendChild(days);
  }
  const statsEl = document.getElementById('insightsStats');
  if (statsEl) {
    statsEl.textContent = '';
    [t('proInsightsPeak'), t('proInsightsAvg'), t('proInsightsSessions')].forEach((lbl) => {
      const cell = document.createElement('div');
      cell.className = 'stat-cell';
      const numEl = document.createElement('div');
      numEl.className = 'num';
      numEl.textContent = '—';
      const lblEl = document.createElement('div');
      lblEl.className = 'lbl';
      lblEl.textContent = lbl;
      lblEl.title = lbl;
      cell.appendChild(numEl);
      cell.appendChild(lblEl);
      statsEl.appendChild(cell);
    });
  }
}

function renderWeeklyReport() {
  syncWeeklyWeekNav();
  const body = document.getElementById('weeklyReportBody');
  if (!body) return;
  const weekNav = document.getElementById('weeklyWeekNav');
  if (weekNav && weekNav.parentNode === body) body.parentNode.appendChild(weekNav);
  body.textContent = '';
  const report = popupInsightsData?.report;
  const weekly = popupInsightsData?.weekly;
  if (!report) return;
  const fmtDate = (ts) => {
    const d = new Date(ts);
    return t('proWeeklyDateFmt', [String(d.getMonth() + 1), String(d.getDate())]);
  };
  const rangeEl = document.getElementById('weeklyRange');
  if (rangeEl) rangeEl.textContent = `${fmtDate(report.weekStart)} – ${fmtDate(report.weekEnd)}`;
  const deltaPill = document.getElementById('weeklyDelta');
  if (deltaPill) {
    if (report.totalWatchMin && report.prevTotalWatchMin > 0) {
      const diff = Math.round(((report.totalWatchMin - report.prevTotalWatchMin) / report.prevTotalWatchMin) * 100);
      deltaPill.className = `weekly-delta-pill ${diff >= 0 ? 'up' : 'down'}`;
      deltaPill.textContent = diff >= 0 ? t('proWeeklyUp', [String(diff)]) : t('proWeeklyDown', [String(Math.abs(diff))]);
      deltaPill.hidden = false;
    } else {
      deltaPill.hidden = true;
    }
  }

  if (!report.totalWatchMin) {
    const empty = document.createElement('div');
    empty.className = 'insights-empty';
    empty.textContent = t('proInsightsWatchEmpty');
    body.appendChild(empty);
    if (weekNav) body.appendChild(weekNav);
    return;
  }

  const statGrid = document.createElement('div');
  statGrid.className = 'stat-grid';
  const makeStat = (numText, lblText) => {
    const cell = document.createElement('div');
    cell.className = 'stat-cell';
    const numEl = document.createElement('div');
    numEl.className = 'num';
    numEl.textContent = numText;
    const lblEl = document.createElement('div');
    lblEl.className = 'lbl';
    lblEl.textContent = lblText;
    lblEl.title = lblText;
    cell.appendChild(numEl);
    cell.appendChild(lblEl);
    return cell;
  };
  statGrid.appendChild(makeStat(formatSessionLength(report.totalWatchMin), t('proInsightsWatchTotal')));
  statGrid.appendChild(makeStat(String(report.watchChannelCount || 0), t('proInsightsWatchChannels')));
  statGrid.appendChild(makeStat(report.peakHour === null || report.peakHour === undefined ? '—' : `${String(report.peakHour).padStart(2, '0')}:00`, t('proWeeklyPeakHour')));
  body.appendChild(statGrid);
  if (weekNav) body.appendChild(weekNav);

  const top = Array.isArray(weekly?.top) && weekly.top.length ? weekly.top : (Array.isArray(report.top) ? report.top : []);
  if (top.length) {
    const maxWatch = Math.max(...top.map((x) => x.watchMin), 1);
    const visible = insightsWeeklyExpanded ? top : top.slice(0, 5);
    visible.forEach((entry) => {
      const row = document.createElement('div');
      row.className = 'weekly-rank-row';
      const head = document.createElement('div');
      head.className = 'weekly-rank-head';
      head.appendChild(insightsAvatarEl(entry));
      const name = document.createElement('span');
      name.className = 'weekly-rank-name';
      name.textContent = entry.name;
      const val = document.createElement('span');
      val.className = 'weekly-rank-val';
      val.textContent = formatSessionLength(entry.watchMin);
      head.appendChild(name);
      if (entry.tracked === false) {
        const tag = document.createElement('span');
        tag.className = 'unfollowed-tag';
        tag.textContent = t('proUnfollowedTag');
        head.appendChild(tag);
      }
      head.appendChild(val);
      const track = document.createElement('div');
      track.className = 'weekly-rank-track';
      const fill = document.createElement('div');
      fill.className = 'weekly-rank-fill';
      fill.style.width = `${Math.max(2, (entry.watchMin / maxWatch) * 100)}%`;
      track.appendChild(fill);
      row.appendChild(head);
      row.appendChild(track);
      body.appendChild(row);
    });
    if (top.length > 5) {
      const moreBtn = document.createElement('button');
      moreBtn.type = 'button';
      moreBtn.className = 'weekly-more-btn';
      moreBtn.textContent = insightsWeeklyExpanded ? t('proInsightsShowLess') : t('proInsightsShowMore', [String(top.length)]);
      moreBtn.addEventListener('click', () => {
        insightsWeeklyExpanded = !insightsWeeklyExpanded;
        renderWeeklyReport();
      });
      body.appendChild(moreBtn);
    }
  }

}


function hideClipHoverPreviews() {
  document.querySelectorAll('.clip-hover-preview').forEach((el) => el.remove());
}
let clipPreviewCleanupBound = false;
function bindClipPreviewCleanup() {
  if (clipPreviewCleanupBound) return;
  clipPreviewCleanupBound = true;
  document.addEventListener('scroll', hideClipHoverPreviews, { capture: true, passive: true });
  document.addEventListener('wheel', hideClipHoverPreviews, { capture: true, passive: true });
  document.addEventListener('touchstart', hideClipHoverPreviews, { capture: true, passive: true });
  document.addEventListener('mousedown', hideClipHoverPreviews, true);
  document.addEventListener('click', hideClipHoverPreviews, true);
  document.documentElement.addEventListener('mouseleave', hideClipHoverPreviews);
  document.addEventListener('visibilitychange', () => { if (document.hidden) hideClipHoverPreviews(); });
  window.addEventListener('blur', hideClipHoverPreviews);
}

const CLIPS_BATCH_SIZE = 24;
let clipsPendingClips = [];
let clipsRenderedCount = 0;
let clipsRenderKey = '';
let clipsInfiniteObserver = null;
let clipsAppending = false;
let clipsStillLoading = false;
function disconnectClipsInfinite() {
  if (clipsInfiniteObserver) clipsInfiniteObserver.disconnect();
  clipsInfiniteObserver = null;
}
function clipCreatedMs(clip) {
  const ms = Date.parse(clip?.createdAt || clip?.created_at || '');
  return Number.isFinite(ms) ? ms : 0;
}
function formatClipTime(clip) {
  const ms = clipCreatedMs(clip);
  if (!ms) return '';
  const diffMs = Date.now() - ms;
  if (diffMs < 60 * 1000) return t('clipsTimeJustNow');
  if (diffMs < 60 * 60 * 1000) return t('clipsTimeMinutesAgo', [String(Math.floor(diffMs / 60000))]);
  if (diffMs < 24 * 60 * 60 * 1000) return t('clipsTimeHoursAgo', [String(Math.floor(diffMs / 3600000))]);
  const date = new Date(ms);
  return `${date.getMonth() + 1}/${date.getDate()}`;
}
function clipsGridColumns() { return (window.innerWidth > 1180 ? 4 : window.innerWidth > 760 ? 3 : 2); }
function createClipSkeletonCard(index, tail = false) {
  const card = document.createElement('div');
  card.className = tail ? 'clip-skel-card clip-skel-tail' : 'clip-skel-card';
  card.setAttribute('aria-hidden', 'true');
  card.style.setProperty('--d', `${(index % 4) * 0.12}s`);
  card.innerHTML = '<div class="tsn-skel clip-skel-thumb"></div><div class="tsn-skel clip-skel-line"></div><div class="tsn-skel clip-skel-line short"></div>';
  return card;
}
function appendClipsTailSkeleton(body) {
  if (!body || !clipsStillLoading) return;
  body.setAttribute('aria-busy', 'true');
  const cols = clipsGridColumns();
  const count = ((cols - (clipsRenderedCount % cols)) % cols) + cols;
  const fragment = document.createDocumentFragment();
  for (let i = 0; i < count; i++) fragment.appendChild(createClipSkeletonCard(i, true));
  body.appendChild(fragment);
}
function appendNextClipsBatch(body, targetCount = CLIPS_BATCH_SIZE) {
  if (!body || clipsAppending) return;
  if (clipsRenderedCount >= clipsPendingClips.length) { if (!body.querySelector('.clip-skel-tail')) appendClipsTailSkeleton(body); return; }
  clipsAppending = true;
  body.querySelectorAll('.clip-skel-tail').forEach((el) => el.remove());
  disconnectClipsInfinite();
  try {
    const end = Math.min(clipsPendingClips.length, clipsRenderedCount + Math.max(CLIPS_BATCH_SIZE, targetCount));
    const fragment = document.createDocumentFragment();
    clipsPendingClips.slice(clipsRenderedCount, end).forEach((clip, i) => {
      fragment.appendChild(createClipCard(clip, clipsRenderedCount + i));
    });
    clipsRenderedCount = end;
    body.appendChild(fragment);
    appendClipsTailSkeleton(body);
  } finally {
    clipsAppending = false;
  }
  if (clipsRenderedCount >= clipsPendingClips.length) return;
  const sentinel = document.createElement('div');
  sentinel.className = 'clips-infinite-sentinel';
  sentinel.setAttribute('aria-hidden', 'true');
  body.appendChild(sentinel);
  if ('IntersectionObserver' in window) {
    clipsInfiniteObserver = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      sentinel.remove();
      appendNextClipsBatch(body);
    }, { root: null, rootMargin: '600px 0px', threshold: 0 });
    clipsInfiniteObserver.observe(sentinel);
  } else {
    sentinel.remove();
    requestAnimationFrame(() => appendNextClipsBatch(body));
  }
}

function renderClipsLoading(body) {
  body.setAttribute('role', 'status');
  body.setAttribute('aria-busy', 'true');
  body.setAttribute('aria-label', t('loading'));
  for (let i = 0; i < clipsGridColumns() * 4; i++) body.appendChild(createClipSkeletonCard(i));
}

function currentWeekClips() {
  const clipsWeek = popupInsightsData?.clipsWeek || {};
  const startMs = Number((clipsSortMode === 'new' ? clipsWeek.latestStart : clipsWeek.weekStart) || 0);
  const endMs = Number((clipsSortMode === 'new' ? clipsWeek.latestEnd : clipsWeek.weekEnd) || 0);
  const source = clipsSortMode === 'new' ? popupInsightsData?.clipsLatest : popupInsightsData?.clips;
  return (Array.isArray(source) ? source : [])
    .filter((clip) => {
      const createdMs = Date.parse(clip?.createdAt || clip?.created_at || '');
      return Number.isFinite(createdMs) && (!startMs || (createdMs >= startMs && createdMs <= endMs));
    });
}
function renderClipsWeekly() {
  bindClipPreviewCleanup();
  hideClipHoverPreviews();
  const body = document.getElementById('clipsWeeklyBody');
  if (!body) return;
  disconnectClipsInfinite();
  body.removeAttribute('role');
  body.removeAttribute('aria-busy');
  body.removeAttribute('aria-label');
  body.textContent = '';
  if (!popupInsightsData) {
    clipsStillLoading = true;
    renderClipsLoading(body);
    return;
  }
  syncClipsWeekNav();
  syncClipsExcludedInfo();
  const clipsWeek = popupInsightsData?.clipsWeek || {};
  const clips = currentWeekClips();
  clipsStillLoading = !!(clipsSortMode === 'new' ? clipsWeek.latestLoading : clipsWeek.loading);
  if (!clips.length && clipsStillLoading) {
    renderClipsLoading(body);
    return;
  }
  const rangeClips = clips;
  syncClipsStreamerOptions(rangeClips);
  if (!clips.length) {
    const sortCountEl = document.getElementById('clipsSortCount');
    if (sortCountEl) sortCountEl.textContent = clipsCountText(0);
    const empty = document.createElement('div');
    empty.className = 'insights-empty';
    empty.textContent = (clipsStreamerFilter || clipsSearchQuery || clipsExcludedCount()) ? t('clipsSearchNoResults') : t('proClipsEmpty');
    body.appendChild(empty);
    return;
  }
  const sortCountEl = document.getElementById('clipsSortCount');
  const visibleClips = sortVisibleClips(rangeClips.filter((clip) =>
    !clipsExcluded[clipsStreamerKey(clip)] &&
    (!clipsStreamerFilter || clipsStreamerKey(clip) === clipsStreamerFilter) &&
    (!clipsSearchQuery || `${clip.title || ''} ${clip.name || ''} ${clip.login || ''}`.toLowerCase().includes(clipsSearchQuery))));
  if (sortCountEl) sortCountEl.textContent = clipsCountText(visibleClips.length);
  if (!visibleClips.length) {
    if (clipsStillLoading) { renderClipsLoading(body); return; }
    const empty = document.createElement('div');
    empty.className = 'insights-empty';
    empty.textContent = (clipsStreamerFilter || clipsSearchQuery || clipsExcludedCount()) ? t('clipsSearchNoResults') : t('proClipsEmpty');
    body.appendChild(empty);
    return;
  }
  const renderKey = [clipsOffsetWeeks, clipsStreamerFilter, clipsSearchQuery, clipsSortMode, clipsOrderByMode[clipsSortMode], clipsLatestRange, Object.keys(clipsExcluded).sort().join(',')].join('|');
  const preserveCount = renderKey === clipsRenderKey ? clipsRenderedCount : 0;
  clipsRenderKey = renderKey;
  clipsPendingClips = visibleClips;
  clipsRenderedCount = 0;
  appendNextClipsBatch(body, Math.max(CLIPS_BATCH_SIZE, preserveCount));
}
function createClipCard(clip, clipIndex = -1) {
    const row = document.createElement('div');
    row.className = 'vod-item';
    row.title = clip.title || '';
    const thumb = document.createElement('div');
    thumb.className = 'vod-thumbnail';
    if (clip.thumbnail) {
      const img = document.createElement('img');
      img.src = clip.thumbnail;
      img.alt = '';
      img.loading = 'lazy';
      thumb.appendChild(img);
    }
    const clipTime = formatClipTime(clip);
    if (clipTime) {
      const timeBar = document.createElement('div');
      timeBar.className = 'clip-time-bar';
      timeBar.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>';
      const timeText = document.createElement('span');
      timeText.textContent = clipTime;
      timeBar.appendChild(timeText);
      thumb.appendChild(timeBar);
    }
    if (Number(clip.duration) > 0) {
      const badge = document.createElement('div');
      badge.className = 'vod-duration-badge';
      badge.textContent = formatDuration(Math.round(Number(clip.duration)));
      thumb.appendChild(badge);
    }
    row.appendChild(thumb);
    const meta = document.createElement('div');
    meta.className = 'vod-content';
    const title = document.createElement('div');
    title.className = 'vod-title';
    title.textContent = clip.title || clip.name;
    const sub = document.createElement('div');
    sub.className = 'vod-meta';
    const channel = document.createElement('span');
    channel.className = 'vod-date';
    channel.textContent = clip.name || '';
    const views = document.createElement('span');
    views.className = 'vod-views';
    views.textContent = t('proClipsViews', [Number(clip.views || 0).toLocaleString(uiLocaleTag())]);
    sub.appendChild(channel);
    sub.appendChild(views);
    meta.appendChild(title);
    meta.appendChild(sub);
    row.appendChild(meta);
    if (clip.thumbnail) {
      const bigThumb = clip.thumbnail.replace(/-preview-\d+x\d+/, '-preview-640x360');
      let previewEl = null;
      const positionPreview = (e) => {
        if (!previewEl) return;
        if (!thumb.isConnected) { hidePreview(); return; }
        const padding = 12;
        let x = e.clientX + padding;
        let y = e.clientY + padding;
        const rect = previewEl.getBoundingClientRect();
        if (x + rect.width > window.innerWidth - 4) x = Math.max(4, window.innerWidth - rect.width - 4);
        if (y + rect.height > window.innerHeight - 4) y = Math.max(4, window.innerHeight - rect.height - 4);
        previewEl.style.left = `${x}px`;
        previewEl.style.top = `${y}px`;
      };
      const showPreview = (e) => {
        if (previewEl) return;
        hideClipHoverPreviews();
        previewEl = document.createElement('div');
        previewEl.className = 'clip-hover-preview';
        previewEl.style.cssText = 'position:fixed;z-index:10001;pointer-events:none;border-radius:12px;overflow:hidden;box-shadow:0 8px 24px rgba(0,0,0,0.35);background:var(--bg-secondary)';
        const previewImg = document.createElement('img');
        previewImg.style.cssText = 'display:block;width:320px;height:180px;object-fit:cover;';
        showPreviewImage(previewImg, clip.thumbnail, bigThumb !== clip.thumbnail ? [bigThumb] : []);
        previewEl.appendChild(previewImg);
        document.body.appendChild(previewEl);
        positionPreview(e);
      };
      const hidePreview = () => { if (previewEl) { previewEl.remove(); previewEl = null; } };
      thumb.addEventListener('mouseenter', showPreview);
      thumb.addEventListener('mousemove', positionPreview);
      thumb.addEventListener('mouseleave', hidePreview);
      row.addEventListener('mouseleave', hidePreview);
      row.addEventListener('click', hidePreview);
    }
    row.addEventListener('mouseenter', () => warmClipPlayer(clip));
    row.addEventListener('click', () => openClipLightbox(clipIndex));
    return row;
}

let clipLightboxIndex = -1;
function clipSlug(clip) {
  const id = String(clip?.id || '').trim();
  if (/^[A-Za-z0-9_-]+$/.test(id)) return id;
  try {
    const parts = new URL(String(clip?.url || '')).pathname.split('/').filter(Boolean);
    const slug = parts[parts.length - 1] || '';
    if (/^[A-Za-z0-9_-]+$/.test(slug)) return slug;
  } catch (_) {}
  return '';
}
function stopClipLightboxVideo(player) {
  if (player) { player.classList.remove('is-loaded'); player.textContent = ''; }
}
const clipPlayerOrigins = ['https://clips.twitch.tv', 'https://static-cdn.jtvnw.net', 'https://clips-media-assets2.twitch.tv', 'https://production.assets.clips.twitchcdn.net'];
const warmedClipPosters = new Set();
function warmClipPlayer(clip) {
  for (const origin of clipPlayerOrigins) {
    const link = document.createElement('link');
    link.rel = 'preconnect';
    link.href = origin;
    document.head.appendChild(link);
    setTimeout(() => link.remove(), 10000);
  }
  const poster = String(clip?.thumbnail || '').replace(/-preview-\d+x\d+/, '-preview-640x360');
  if (poster && !warmedClipPosters.has(poster)) {
    warmedClipPosters.add(poster);
    const img = new Image();
    img.src = poster;
  }
}
function renderClipLightbox() {
  const clip = clipsPendingClips[clipLightboxIndex];
  const box = document.getElementById('clipLightbox');
  const player = document.getElementById('clipLightboxPlayer');
  if (!clip || !box || !player) return;
  stopClipLightboxVideo(player);
  const slug = clipSlug(clip);
  const showFallback = () => {
    if (clipsPendingClips[clipLightboxIndex] !== clip) return;
    player.textContent = '';
    const wrap = document.createElement('div');
    wrap.className = 'clip-lightbox-fallback';
    if (clip.thumbnail) {
      const img = document.createElement('img');
      img.src = clip.thumbnail.replace(/-preview-\d+x\d+/, '-preview-640x360');
      img.alt = '';
      wrap.appendChild(img);
    }
    const label = document.createElement('div');
    label.className = 'clip-lightbox-fallback-label';
    label.textContent = t('clipsPlaybackFailed');
    const openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.className = 'clip-lightbox-fallback-btn';
    openBtn.textContent = t('clipsOpenOnTwitch');
    openBtn.addEventListener('click', () => { if (clip.url) chrome.tabs.create({ url: clip.url }); });
    wrap.appendChild(label);
    wrap.appendChild(openBtn);
    player.appendChild(wrap);
  };
  if (slug) {
    warmClipPlayer(clip);
    player.classList.remove('is-loaded');
    const iframe = document.createElement('iframe');
    const parent = location.hostname || 'localhost';
    iframe.src = `https://clips.twitch.tv/embed?clip=${encodeURIComponent(slug)}&parent=${encodeURIComponent(parent)}&autoplay=true`;
    iframe.setAttribute('frameborder', '0');
    iframe.setAttribute('allowfullscreen', 'true');
    iframe.setAttribute('scrolling', 'no');
    iframe.setAttribute('height', '378');
    iframe.setAttribute('width', '620');
    iframe.loading = 'eager';
    iframe.fetchPriority = 'high';
    iframe.title = clip.title || '';
    player.appendChild(iframe);
    if (clip.thumbnail) {
      const poster = document.createElement('img');
      poster.className = 'clip-lightbox-poster';
      poster.src = clip.thumbnail.replace(/-preview-\d+x\d+/, '-preview-640x360');
      poster.alt = '';
      player.appendChild(poster);
    }
    const loading = document.createElement('div');
    loading.className = 'clip-lightbox-loading';
    loading.textContent = t('loading');
    player.appendChild(loading);
    let revealed = false;
    const reveal = () => {
      if (revealed || clipsPendingClips[clipLightboxIndex] !== clip) return;
      revealed = true;
      player.classList.add('is-loaded');
      setTimeout(() => { posterCleanup(); }, 300);
    };
    const posterCleanup = () => {
      player.querySelector('.clip-lightbox-poster')?.remove();
      player.querySelector('.clip-lightbox-loading')?.remove();
    };
    iframe.addEventListener('load', () => setTimeout(reveal, 600), { once: true });
    setTimeout(reveal, 12000);
  } else showFallback();
  document.getElementById('clipLightboxTitle').textContent = clip.title || clip.name || '';
  const meta = [clip.name || '', t('proClipsViews', [Number(clip.views || 0).toLocaleString(uiLocaleTag())]), formatClipTime(clip)].filter(Boolean);
  document.getElementById('clipLightboxMeta').textContent = meta.join(' · ');
  document.getElementById('clipLightboxPrev').disabled = clipLightboxIndex <= 0;
  document.getElementById('clipLightboxNext').disabled = clipLightboxIndex >= clipsPendingClips.length - 1;
}
function openClipLightbox(index) {
  if (index < 0 || index >= clipsPendingClips.length) return;
  clipLightboxIndex = index;
  hideClipHoverPreviews();
  renderClipLightbox();
  document.getElementById('clipLightbox').hidden = false;
  document.body.style.overflow = 'hidden';
  document.getElementById('clipLightboxClose')?.focus();
}
function closeClipLightbox() {
  const box = document.getElementById('clipLightbox');
  if (!box || box.hidden) return;
  box.hidden = true;
  const player = document.getElementById('clipLightboxPlayer');
  stopClipLightboxVideo(player);
  player.textContent = '';
  document.body.style.overflow = '';
  clipLightboxIndex = -1;
}
function stepClipLightbox(delta) {
  const next = clipLightboxIndex + delta;
  if (next < 0 || next >= clipsPendingClips.length) return;
  clipLightboxIndex = next;
  renderClipLightbox();
}
document.getElementById('clipLightboxClose')?.addEventListener('click', closeClipLightbox);
document.getElementById('clipLightboxPrev')?.addEventListener('click', () => stepClipLightbox(-1));
document.getElementById('clipLightboxNext')?.addEventListener('click', () => stepClipLightbox(1));
document.getElementById('clipLightboxOpen')?.addEventListener('click', () => {
  const clip = clipsPendingClips[clipLightboxIndex];
  if (clip?.url) chrome.tabs.create({ url: clip.url });
});
document.getElementById('clipLightbox')?.addEventListener('click', (e) => {
  if (e.target.id === 'clipLightbox') closeClipLightbox();
});
document.addEventListener('keydown', (e) => {
  const box = document.getElementById('clipLightbox');
  if (!box || box.hidden) return;
  if (e.key === 'Escape') closeClipLightbox();
  else if (e.key === 'ArrowLeft') stepClipLightbox(-1);
  else if (e.key === 'ArrowRight') stepClipLightbox(1);
});

async function exportWeeklyReportImage() {
  const report = popupInsightsData?.report;
  const weekly = popupInsightsData?.weekly;
  if (!report) return;
  const top = (Array.isArray(weekly?.top) && weekly.top.length ? weekly.top : (Array.isArray(report.top) ? report.top : [])).slice(0, 10);
  const W = 760;
  const H = 300 + Math.max(top.length, 1) * 64 + 80;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const dark = document.body.dataset.theme !== 'light';
  const bg = dark ? '#18181b' : '#ffffff';
  const text = dark ? '#efeff1' : '#0e0e10';
  const muted = dark ? '#adadb8' : '#53535f';
  const cellBg = dark ? '#1f1f23' : '#efeff1';
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  const fmtDate = (ts) => {
    const d = new Date(ts);
    return t('proWeeklyDateFmt', [String(d.getMonth() + 1), String(d.getDate())]);
  };

  ctx.fillStyle = text;
  ctx.font = '700 34px "Segoe UI", "Microsoft JhengHei", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(t('proWeeklyReport'), 36, 64);
  const titleW = ctx.measureText(t('proWeeklyReport')).width;
  ctx.fillStyle = muted;
  ctx.font = '400 22px "Segoe UI", "Microsoft JhengHei", sans-serif';
  ctx.fillText(`${fmtDate(report.weekStart)} – ${fmtDate(report.weekEnd)}`, 36 + titleW + 16, 64);
  if (report.prevTotalWatchMin > 0) {
    const diff = Math.round(((report.totalWatchMin - report.prevTotalWatchMin) / report.prevTotalWatchMin) * 100);
    const pillText = diff >= 0 ? t('proWeeklyUp', [String(diff)]) : t('proWeeklyDown', [String(Math.abs(diff))]);
    ctx.font = '700 20px "Segoe UI", "Microsoft JhengHei", sans-serif';
    const pillW = ctx.measureText(pillText).width + 28;
    ctx.fillStyle = diff >= 0 ? 'rgba(0, 200, 83, 0.16)' : 'rgba(235, 4, 0, 0.16)';
    ctx.beginPath();
    ctx.roundRect(W - 36 - pillW, 34, pillW, 38, 19);
    ctx.fill();
    ctx.fillStyle = diff >= 0 ? '#00c853' : '#ff6b6b';
    ctx.textAlign = 'center';
    ctx.fillText(pillText, W - 36 - pillW / 2, 60);
    ctx.textAlign = 'left';
  }

  const cells = [
    [formatSessionLength(report.totalWatchMin), t('proInsightsWatchTotal')],
    [String(report.watchChannelCount || 0), t('proInsightsWatchChannels')],
    [report.peakHour === null || report.peakHour === undefined ? '—' : `${String(report.peakHour).padStart(2, '0')}:00`, t('proWeeklyPeakHour')]
  ];
  const cellW = (W - 72 - 16) / 3;
  cells.forEach(([num, lab], i) => {
    const x = 36 + i * (cellW + 8);
    ctx.fillStyle = cellBg;
    ctx.beginPath();
    ctx.roundRect(x, 92, cellW, 84, 12);
    ctx.fill();
    ctx.fillStyle = text;
    ctx.font = '700 26px "Segoe UI", "Microsoft JhengHei", sans-serif';
    ctx.fillText(num, x + 16, 130);
    ctx.fillStyle = muted;
    ctx.font = '400 19px "Segoe UI", "Microsoft JhengHei", sans-serif';
    ctx.fillText(lab, x + 16, 158);
  });

  const loadImg = (src) => new Promise((resolve) => {
    if (!src) { resolve(null); return; }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
  const avatars = await Promise.all(top.map((entry) => loadImg(entry.avatar ? smallAvatarUrl(entry.avatar) : '')));
  const maxWatch = Math.max(...top.map((x) => x.watchMin), 1);
  top.forEach((entry, i) => {
    const y = 240 + i * 64;
    const av = avatars[i];
    if (av) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(36 + 15, y - 8, 15, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(av, 36, y - 23, 30, 30);
      ctx.restore();
    } else {
      ctx.fillStyle = dark ? '#26262b' : '#efeff1';
      ctx.beginPath();
      ctx.arc(36 + 15, y - 8, 15, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = text;
    ctx.font = '400 24px "Segoe UI", "Microsoft JhengHei", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(entry.name.slice(0, 20), 78, y);
    ctx.fillStyle = muted;
    ctx.textAlign = 'right';
    ctx.fillText(formatSessionLength(entry.watchMin), W - 36, y);
    ctx.textAlign = 'left';
    ctx.fillStyle = dark ? '#26262b' : '#efeff1';
    ctx.beginPath();
    ctx.roundRect(78, y + 12, W - 114, 10, 5);
    ctx.fill();
    ctx.fillStyle = '#9146ff';
    ctx.beginPath();
    ctx.roundRect(78, y + 12, Math.max(12, (W - 114) * (entry.watchMin / maxWatch)), 10, 5);
    ctx.fill();
  });

  const brandName = t('proReportBrandName');
  const brandUrl = 'twitnot.qzz.io';
  ctx.font = '700 22px "Segoe UI", "Microsoft JhengHei", sans-serif';
  const iconSize = 26;
  const iconImg = await loadImg(chrome.runtime.getURL('icons/icon128.png'));
  if (iconImg) {
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(36, H - 36 - 20, iconSize, iconSize, 6);
    ctx.clip();
    ctx.drawImage(iconImg, 36, H - 36 - 20, iconSize, iconSize);
    ctx.restore();
  }
  ctx.fillStyle = text;
  ctx.textAlign = 'left';
  ctx.fillText(brandName, 36 + iconSize + 8, H - 36);
  ctx.fillStyle = muted;
  ctx.font = '400 19px "Segoe UI", "Microsoft JhengHei", sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(brandUrl, W - 36, H - 36);
  ctx.textAlign = 'left';

  const a = document.createElement('a');
  a.href = canvas.toDataURL('image/png');
  a.download = 'weekly-report.png';
  a.click();
}



async function exportTrendImage() {
  const data = trendExportData;
  if (!data?.channel || !data.days) return;
  const { channel, days, cells, rangeDays } = data;
  const W = 760;
  const H = 940;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const dark = document.body.dataset.theme !== 'light';
  const bg = dark ? '#18181b' : '#ffffff';
  const text = dark ? '#efeff1' : '#0e0e10';
  const muted = dark ? '#adadb8' : '#53535f';
  const cellBg = dark ? '#1f1f23' : '#efeff1';
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  const fmtDate = (d) => t('proWeeklyDateFmt', [String(d.getMonth() + 1), String(d.getDate())]);
  ctx.fillStyle = text;
  ctx.font = '700 34px "Segoe UI", "Microsoft JhengHei", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(t('proInsightsTrend'), 36, 64);
  ctx.fillStyle = muted;
  ctx.font = '400 22px "Segoe UI", "Microsoft JhengHei", sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(`${fmtDate(days[0].date)} – ${fmtDate(days[days.length - 1].endDate || days[days.length - 1].date)}`, W - 36, 64);
  ctx.textAlign = 'left';

  const loadImg = (src) => new Promise((resolve) => {
    if (!src) { resolve(null); return; }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
  const av = await loadImg(channel.avatar ? smallAvatarUrl(channel.avatar) : '');
  if (av) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(36 + 17, 104, 17, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(av, 36, 87, 34, 34);
    ctx.restore();
  } else {
    ctx.fillStyle = cellBg;
    ctx.beginPath();
    ctx.arc(36 + 17, 104, 17, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = text;
  ctx.font = '700 26px "Segoe UI", "Microsoft JhengHei", sans-serif';
  ctx.fillText(channel.name || '', 82, 113);
  const PAD_L = 92;
  const PAD_R = 36;
  const PAD_T = 190;
  const PAD_B = 590;
  const iw = W - PAD_L - PAD_R;
  const ih = PAD_B - PAD_T;
  const max = Math.max(...days.map((d) => d.peak || 0), 1);
  const magnitude = Math.pow(10, Math.floor(Math.log10(max)));
  const steps = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
  const yMax = (steps.find((st) => st * magnitude >= max * 1.08) || 10) * magnitude;
  const y = (v) => PAD_T + ih - (v / yMax) * ih;
  const fmtK = (v) => {
    if (v < 10000) return v.toLocaleString();
    const lang = uiLocaleTag().toLowerCase();
    const wan = (v / 10000).toFixed(1).replace(/\.0$/, '');
    if (lang.startsWith('ko')) return `${wan}만`;
    if (lang.startsWith('ja')) return `${wan}万`;
    if (lang.startsWith('zh')) return `${wan}萬`;
    return `${(v / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  };
  [0.25, 0.5, 0.75, 1].forEach((f) => {
    const gy = y(yMax * f);
    ctx.strokeStyle = dark ? '#26262b' : '#e4e4e7';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(PAD_L, gy);
    ctx.lineTo(W - PAD_R, gy);
    ctx.stroke();
    ctx.fillStyle = muted;
    ctx.font = '400 18px "Segoe UI", "Microsoft JhengHei", sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(fmtK(Math.round(yMax * f)), PAD_L - 10, gy + 6);
    ctx.textAlign = 'left';
  });
  ctx.strokeStyle = dark ? '#3a3a3d' : '#d4d4d8';
  ctx.beginPath();
  ctx.moveTo(PAD_L, PAD_B);
  ctx.lineTo(W - PAD_R, PAD_B);
  ctx.stroke();

  const slot = iw / days.length;
  const barW = rangeDays <= 14 ? Math.min(58, slot * 0.52) : Math.min(110, slot * 0.55);
  const cxOf = (dI) => PAD_L + slot * dI + slot / 2;
  days.forEach((d, dI) => {
    const cx = cxOf(dI);
    if (d.peak > 0) {
      const by = y(d.peak);
      ctx.fillStyle = '#9146ff';
      ctx.beginPath();
      ctx.roundRect(cx - barW / 2, by, barW, PAD_B - by, [Math.min(20, barW / 2), Math.min(20, barW / 2), 0, 0]);
      ctx.fill();
      ctx.fillStyle = text;
      ctx.font = `700 ${slot < 60 ? 16 : 20}px "Segoe UI", "Microsoft JhengHei", sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(fmtK(d.peak), cx, by - 12);
      ctx.textAlign = 'left';
    } else {
      ctx.fillStyle = dark ? '#26262b' : '#efeff1';
      ctx.beginPath();
      ctx.roundRect(cx - barW / 2, PAD_B - 8, barW, 8, [4, 4, 0, 0]);
      ctx.fill();
    }
    ctx.fillStyle = muted;
    ctx.font = '400 19px "Segoe UI", "Microsoft JhengHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(insightsBucketLabel(d, dI, days.length), cx, PAD_B + 30);
    ctx.textAlign = 'left';
  });
  const statCells = Array.isArray(cells) ? cells : [];
  const cellW = (W - 72 - 16) / 3;
  statCells.forEach(([num, lab], i) => {
    const x = 36 + (i % 3) * (cellW + 8);
    const yy = 660 + Math.floor(i / 3) * 100;
    ctx.fillStyle = cellBg;
    ctx.beginPath();
    ctx.roundRect(x, yy, cellW, 84, 12);
    ctx.fill();
    ctx.fillStyle = text;
    ctx.font = '700 24px "Segoe UI", "Microsoft JhengHei", sans-serif';
    ctx.fillText(num, x + 16, yy + 38);
    ctx.fillStyle = muted;
    ctx.font = '400 18px "Segoe UI", "Microsoft JhengHei", sans-serif';
    ctx.fillText(lab, x + 16, yy + 64);
  });

  const brandName = t('proReportBrandName');
  const brandUrl = 'twitnot.qzz.io';
  ctx.font = '700 22px "Segoe UI", "Microsoft JhengHei", sans-serif';
  const iconSize = 26;
  const iconImg = await loadImg(chrome.runtime.getURL('icons/icon128.png'));
  if (iconImg) {
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(36, H - 36 - 20, iconSize, iconSize, 6);
    ctx.clip();
    ctx.drawImage(iconImg, 36, H - 36 - 20, iconSize, iconSize);
    ctx.restore();
  }
  ctx.fillStyle = text;
  ctx.textAlign = 'left';
  ctx.fillText(brandName, 36 + iconSize + 8, H - 36);
  ctx.fillStyle = muted;
  ctx.font = '400 19px "Segoe UI", "Microsoft JhengHei", sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(brandUrl, W - 36, H - 36);
  ctx.textAlign = 'left';

  const a = document.createElement('a');
  a.href = canvas.toDataURL('image/png');
  a.download = 'viewer-trend.png';
  a.click();
}

function bindWeeklyExport() {
  const trendBtn = document.getElementById('trendExportBtn');
  if (trendBtn && !trendBtn.dataset.bound) {
    trendBtn.dataset.bound = '1';
    trendBtn.addEventListener('click', exportTrendImage);
  }
  const exportBtn = document.getElementById('weeklyExportBtn');
  if (exportBtn && !exportBtn.dataset.bound) {
    exportBtn.dataset.bound = '1';
    exportBtn.addEventListener('click', exportWeeklyReportImage);
  }
}
function applyInsightsRecordVisibility(recordOn) {
  const weeklyCard = document.getElementById('weeklyReportCard');
  const trendCard = document.getElementById('insightsTrendCard');
  const offCard = document.getElementById('insightsRecordOffCard');
  if (weeklyCard) weeklyCard.hidden = !recordOn;
  if (trendCard) trendCard.hidden = !recordOn;
  if (offCard) offCard.hidden = recordOn;
}

function closeInsightsPicker() {
  document.getElementById('insightsPicker')?.setAttribute('hidden', '');
  document.getElementById('scheduleContainer')?.classList.remove('schedule-noscroll');
}

function insightsAvatarEl(channel, sizeClass) {
  if (channel?.avatar) {
    const img = document.createElement('img');
    img.className = 'picker-avatar';
    img.src = smallAvatarUrl(channel.avatar);
    img.alt = '';
    img.loading = 'lazy';
    img.addEventListener('error', () => {
      img.replaceWith(insightsAvatarFallback(channel));
    });
    return img;
  }
  return insightsAvatarFallback(channel);
}

function insightsAvatarFallback(channel) {
  const span = document.createElement('span');
  span.className = 'picker-avatar-fallback';
  span.textContent = (channel?.name || '?').trim().charAt(0).toUpperCase() || '?';
  return span;
}

function openProResetPage(key) { try { chrome.tabs.create({ url: PRO_RESET_URL + (key ? '?key=' + encodeURIComponent(key) : '') }); } catch (_) {} }

function renderInsightsPicker(filterText) {
  const list = document.getElementById('insightsPickerList');
  if (!list) return;
  list.textContent = '';
  const query = String(filterText || '').trim().toLowerCase();
  const channels = (popupInsightsData?.channels || []).filter((channel) => {
    if (!query) return true;
    return channel.name.toLowerCase().includes(query) || channel.id.toLowerCase().includes(query);
  });
  if (!channels.length) {
    const empty = document.createElement('div');
    empty.className = 'picker-empty';
    empty.textContent = t('noChannels');
    list.appendChild(empty);
    return;
  }
  channels.forEach((channel) => {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'picker-row' + (channel.id === insightsSelectedId ? ' selected' : '');
    row.appendChild(insightsAvatarEl(channel));
    const name = document.createElement('span');
    name.className = 'picker-row-name';
    name.textContent = channel.platform === 'kick' ? `${channel.name} (Kick)` : channel.name;
    row.appendChild(name);
    const meta = document.createElement('span');
    meta.className = 'picker-row-meta';
    const personIcon = '<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>';
    if (channel.live) {
      meta.classList.add('picker-meta-live');
      meta.innerHTML = personIcon;
      meta.appendChild(document.createTextNode(channel.viewers.toLocaleString()));
    } else if (channel.typicalHours?.length) {
      const fmtH = (h) => `${String(h).padStart(2, '0')}:00`;
      const range = channel.typicalHours.length === 1
        ? fmtH(channel.typicalHours[0])
        : `${fmtH(channel.typicalHours[0])}–${fmtH(channel.typicalHours[channel.typicalHours.length - 1])}`;
      meta.title = t('proInsightsTypical');
      meta.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>';
      meta.appendChild(document.createTextNode(range));
    } else if (channel.peak > 0) {
      meta.title = `${t('proInsightsPeak')} ${channel.peak.toLocaleString()}`;
      meta.innerHTML = personIcon;
      meta.appendChild(document.createTextNode(channel.peak.toLocaleString()));
    }
    row.appendChild(meta);
    const del = document.createElement('span');
    del.className = 'picker-row-delete';
    del.title = t('deleteStats');
    del.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>';
    del.addEventListener('click', async (e) => {
      e.stopPropagation();
      showConfirmDialog(t('deleteStatsConfirm').replace('$1', channel.name), async () => {
      const res = await chrome.runtime.sendMessage({ type: 'insights:deleteChannel', id: channel.id }).catch(() => null);
      if (res?.ok) {
        if (!channel.tracked) {
          if (popupInsightsData?.channels) {
            popupInsightsData.channels = popupInsightsData.channels.filter((c) => c.id !== channel.id);
          }
          renderInsightsPicker(document.getElementById('insightsPickerSearch')?.value || '');
          if (insightsSelectedId === channel.id) {
            const next = popupInsightsData?.channels?.[0];
            insightsSelectedId = next?.id || '';
            if (next) { updateInsightsChannelButton(next); renderInsightsChart(next); }
          }
          return;
        }
        channel.series = (channel.series || []).map((d) => ({ ...d, peak: 0, avg: 0, hours: 0 }));
        channel.peak = 0;
        channel.avg = 0;
        channel.typicalHours = [];
        channel.avgSessionMin = null;
        channel.sessionsWeek = 0;
        channel.sessionsRange = 0;
        channel.watchMin = 0;
        channel.lastStart = null;
        renderInsightsPicker(document.getElementById('insightsPickerSearch')?.value || '');
        if (insightsSelectedId === channel.id) renderInsightsChart(channel);
      }
      });
    });
    row.appendChild(del);
    row.addEventListener('click', () => {
      insightsSelectedId = channel.id;
      closeInsightsPicker();
      updateInsightsChannelButton(channel);
      renderInsightsChart(channel);
    });
    list.appendChild(row);
  });
}

function updateInsightsChannelButton(channel) {
  const avatarSlot = document.getElementById('insightsChannelAvatar');
  const nameEl = document.getElementById('insightsChannelName');
  if (avatarSlot) {
    avatarSlot.textContent = '';
    if (channel) avatarSlot.appendChild(insightsAvatarEl(channel));
  }
  if (nameEl) {
    nameEl.textContent = channel
      ? (channel.platform === 'kick' ? `${channel.name} (Kick)` : channel.name)
      : t('proInsightsPickChannel');
  }
}

let loadInsightsInFlight = false;
let loadInsightsQueued = false;
let loadInsightsQueuedFromUpdate = false;
let loadInsightsLastAt = 0;
let loadInsightsTimer = null;
let insightsRecordSettingsAt = 0;
let insightsDataMode = null;
const insightsCacheByMode = { stats: null, clips: null };
const insightsCacheKeyByMode = { stats: '', clips: '' };
let loadInsightsProStatusAt = 0;
function insightsCacheKey(mode) {
  return mode === 'clips'
    ? [clipsOffsetWeeks, clipsSortMode, clipsLatestRange].join('|')
    : [insightsRangeDays, insightsOffsetWeeks, weeklyOffsetWeeks].join('|');
}
function cachedInsightsFor(mode) {
  return insightsCacheKeyByMode[mode] === insightsCacheKey(mode) ? insightsCacheByMode[mode] : null;
}
function renderInsightsFromData(insRes, mode) {
  popupInsightsData = insRes;
  insightsDataMode = mode;
  if (mode === 'clips') {
    if (scheduleSubTab === 'clips') renderClipsWeekly();
    return;
  }
  if (scheduleSubTab === 'stats') renderWeeklyReport();
  bindWeeklyExport();
  const channels = insRes.channels || [];
  if (!channels.some((c) => c.id === insightsSelectedId)) {
    const topWatchId = insRes.weekly?.top?.[0]?.id || '';
    insightsSelectedId = channels.some((c) => c.id === topWatchId) ? topWatchId : (channels[0]?.id || '');
  }
  const current = channels.find((c) => c.id === insightsSelectedId) || channels[0] || null;
  updateInsightsChannelButton(current);
  if (scheduleSubTab === 'stats') renderInsightsChart(current);
}


function loadInsights(fromUpdate) {
  if (loadInsightsInFlight) {
    if (!loadInsightsQueued || !fromUpdate) loadInsightsQueuedFromUpdate = !!fromUpdate;
    loadInsightsQueued = true;
    return;
  }
  if (fromUpdate && popupInsightsData) {
    const wait = 1000 - (Date.now() - loadInsightsLastAt);
    if (wait > 0) {
      if (!loadInsightsTimer) loadInsightsTimer = setTimeout(() => { loadInsightsTimer = null; loadInsights(true); }, wait);
      return;
    }
  }
  loadInsightsLastAt = Date.now();
  loadInsightsInFlight = true;
  const wantClipsNow = scheduleSubTab === 'clips';
  const requestMode = wantClipsNow ? 'clips' : 'stats';
  const requestKey = insightsCacheKey(requestMode);
  const hasCached = !!cachedInsightsFor(requestMode);
  chrome.runtime.sendMessage({ type: 'insights:get', rangeDays: insightsRangeDays, offsetWeeks: insightsOffsetWeeks, weeklyOffsetWeeks, clipsOffsetWeeks, clipsSortMode, clipsLatestRange, wantClips: wantClipsNow, backgroundRefresh: hasCached }, (insRes) => {
    loadInsightsInFlight = false;
    if (!chrome.runtime.lastError && insRes?.ok) {
      insightsCacheByMode[requestMode] = insRes;
      insightsCacheKeyByMode[requestMode] = requestKey;
    }
    if (loadInsightsQueued) { const q = loadInsightsQueuedFromUpdate; loadInsightsQueued = false; loadInsightsQueuedFromUpdate = false; loadInsights(q); return; }
    if (chrome.runtime.lastError || !insRes?.ok) {
      if (!cachedInsightsFor(requestMode)) renderInsightsPlaceholder();
      return;
    }
    renderInsightsFromData(insRes, requestMode);
  });
  if (Date.now() - loadInsightsProStatusAt < 15000) return;
  loadInsightsProStatusAt = Date.now();
  chrome.runtime.sendMessage({ type: 'pro:status' }, (res) => {
    const overlay = document.getElementById('insightsOverlay');
    const main = document.getElementById('insightsMain');
    if (!overlay || !main) return;
    insightsCheckoutUrl = res?.checkoutUrl || '';
    const buyLine = document.getElementById('insightsBuyLine');
    if (buyLine) buyLine.hidden = !insightsCheckoutUrl;
    const scheduleBuyLine = document.getElementById('scheduleBuyLine');
    if (scheduleBuyLine) scheduleBuyLine.hidden = !insightsCheckoutUrl;
    const clipsBuyLine = document.getElementById('clipsBuyLine');
    if (clipsBuyLine) clipsBuyLine.hidden = !insightsCheckoutUrl;
    const unlocked = chrome.runtime.lastError || !res ? proUnlockedState : res?.unlocked === true;
    main.hidden = false;
    applyOverviewLock(unlocked, !chrome.runtime.lastError && !!res);
    if (Date.now() - insightsRecordSettingsAt > 30000) {
      insightsRecordSettingsAt = Date.now();
      chrome.runtime.sendMessage({ type: 'settings:get' }, (settingsRes) => {
      const toggle = document.getElementById('insightsRecord');
      if (toggle && !chrome.runtime.lastError) {
        toggle.checked = settingsRes?.settings?.proInsightsRecord !== false;
      }
      applyInsightsRecordVisibility(settingsRes?.settings?.proInsightsRecord !== false);
    });
    }
    refreshBindGate(scheduleSubTab === 'clips' ? 'clips' : 'insights');
  });
}

function bindInsightsDelete() {
  const btn = document.getElementById('insightsDeleteBtn');
  const modal = document.getElementById('insightsDeleteConfirm');
  const cancel = document.getElementById('insightsDeleteCancel');
  const ok = document.getElementById('insightsDeleteOk');
  if (!btn || !modal || !cancel || !ok) return;
  btn.addEventListener('click', () => { modal.hidden = false; });
  cancel.addEventListener('click', () => { modal.hidden = true; });
  modal.addEventListener('click', (e) => { if (e.target === modal) modal.hidden = true; });
  ok.addEventListener('click', async () => {
    ok.disabled = true;
    const res = await new Promise((resolve) => {
      try { chrome.runtime.sendMessage({ type: 'insights:clear' }, (r) => resolve(r || {})); } catch (_) { resolve({}); }
    });
    ok.disabled = false;
    modal.hidden = true;
    if (res?.ok) {
      popupInsightsData = null;
      loadInsights();
    }
  });
}
function bindInsightsTab() {
  document.getElementById('insightsBuyBtn')?.addEventListener('click', () => {
    if (insightsCheckoutUrl) chrome.tabs.create({ url: insightsCheckoutUrl });
  });
  const insightsActivate = () => {
    const keyInput = document.getElementById('insightsLicenseKey');
    const messageEl = document.getElementById('insightsMessage');
    const activateBtn = document.getElementById('insightsActivateBtn');
    const showInsightsMessage = (text, isError) => {
      if (!messageEl) return;
      messageEl.textContent = text || '';
      messageEl.hidden = !text;
      messageEl.classList.toggle('is-error', !!isError);
    };
    const key = keyInput?.value?.trim() || '';
    if (!key) {
      showInsightsMessage(t('proInvalidKey'), true);
      return;
    }
    if (activateBtn) activateBtn.disabled = true;
    chrome.runtime.sendMessage({ type: 'pro:activate', key }, (res) => {
      if (activateBtn) activateBtn.disabled = false;
      if (chrome.runtime.lastError || !res?.ok) {
        const keyByError = {
          invalid: 'proInvalidKey',
          disabled: 'proDisabledKey',
          limit: 'proLimitReached',
          network: 'proNetworkError',
          not_configured: 'proNotConfigured',
          empty: 'proInvalidKey'
        };
        showInsightsMessage(t(keyByError[res?.error] || 'proNetworkError'), true);
        if (res?.error === 'limit') openProResetPage(key);
        return;
      }
      showInsightsMessage('');
      if (keyInput) keyInput.value = '';
      loadInsights();
      refreshProSection();
    });
  };
  document.getElementById('insightsActivateBtn')?.addEventListener('click', insightsActivate);
  document.getElementById('insightsLicenseKey')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') insightsActivate();
  });
  document.getElementById('insightsChannelBtn')?.addEventListener('click', () => {
    document.getElementById('scheduleContainer')?.classList.add('schedule-noscroll');
    renderInsightsPicker('');
    const search = document.getElementById('insightsPickerSearch');
    if (search) search.value = '';
    document.getElementById('insightsPicker')?.removeAttribute('hidden');
    search?.focus();
  });
  document.getElementById('insightsPickerClose')?.addEventListener('click', closeInsightsPicker);
  document.getElementById('insightsPicker')?.addEventListener('click', (e) => {
    if (e.target.id === 'insightsPicker') closeInsightsPicker();
  });
  document.getElementById('insightsPickerSearch')?.addEventListener('input', (e) => {
    renderInsightsPicker(e.target.value);
  });
  document.getElementById('insightsRecord')?.addEventListener('change', (e) => {
    applyInsightsRecordVisibility(e.target.checked);
    chrome.runtime.sendMessage({ type: 'settings:save', settings: { proInsightsRecord: e.target.checked } });
    if (e.target.checked) loadInsights();
  });
}

function smallAvatarUrl(url) {
  if (!url) return url;
  return String(url).replace(/-profile_image-\d+x\d+\./, '-profile_image-70x70.').replace(/\/300x300\//, '/70x70/');
}
function showPreviewImage(previewImg, currentSrc, upgradeCandidates) {
  if (currentSrc) {
    previewImg.src = currentSrc;
  }
  const candidates = (upgradeCandidates || []).filter((c) => c && c !== currentSrc);
  if (!candidates.length) {
    if (!currentSrc) previewImg.style.display = 'none';
    return;
  }
  let index = 0;
  const tryNext = () => {
    if (index >= candidates.length) return;
    const url = candidates[index];
    index += 1;
    const preloader = new Image();
    preloader.onload = () => {
      if (previewImg.isConnected) previewImg.src = url;
    };
    preloader.onerror = tryNext;
    preloader.src = url;
  };
  tryNext();
}
function showConfirmDialog(message, onConfirm, onCancel, confirmText = null) {
  const overlay = document.createElement('div');
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.style.cssText = `
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    background: rgba(0, 0, 0, 0.5);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 10200;
  `;
  
  const dialog = document.createElement('div');
  dialog.style.cssText = `
    background: var(--bg-secondary);
    border: 1px solid var(--border-light);
    border-radius: var(--radius-md);
    padding: var(--spacing-lg);
    max-width: 300px;
    width: 90%;
    box-shadow: var(--shadow-strong);
  `;
  
  const contentDiv2 = document.createElement('div');
  contentDiv2.style.cssText = 'margin-bottom: var(--spacing-md);';
  
  const titleDiv2 = document.createElement('div');
  titleDiv2.style.cssText = 'font-size: calc(16px * var(--tsn-font-scale,1)); font-weight: 600; color: var(--text-primary); margin-bottom: var(--spacing-sm);';
  titleDiv2.textContent = confirmText || t('confirmDelete') || 'Confirm';
  
  const messageDiv2 = document.createElement('div');
  messageDiv2.style.cssText = 'font-size: calc(14px * var(--tsn-font-scale,1)); color: var(--text-secondary); line-height: 1.5;';
  if (message && typeof message === 'string' && message.indexOf('<br>') !== -1) {
    const parts = message.split('<br>');
    parts.forEach((part, index) => {
      if (index > 0) {
        messageDiv2.appendChild(document.createElement('br'));
      }
      messageDiv2.appendChild(document.createTextNode(part));
    });
  } else {
    const parts = message.split('\n');
    parts.forEach((part, index) => {
      if (index > 0) {
        messageDiv2.appendChild(document.createElement('br'));
      }
      messageDiv2.appendChild(document.createTextNode(part));
    });
  }
  
  contentDiv2.appendChild(titleDiv2);
  contentDiv2.appendChild(messageDiv2);
  
  const buttonDiv2 = document.createElement('div');
  buttonDiv2.style.cssText = 'display: flex; gap: var(--spacing-sm); justify-content: flex-end;';
  
  const cancelBtn2 = document.createElement('button');
  cancelBtn2.id = 'confirmCancel';
  cancelBtn2.style.cssText = 'padding: 8px 16px; background: var(--bg-tertiary); color: var(--text-secondary); border: 1px solid var(--border-light); border-radius: var(--radius-sm); cursor: pointer; font-size: calc(13px * var(--tsn-font-scale,1)); font-weight: 500;';
  cancelBtn2.textContent = t('cancel') || 'Cancel';
  
  const okBtn2 = document.createElement('button');
  okBtn2.id = 'confirmOk';
  okBtn2.style.cssText = 'padding: 8px 16px; background: #ef4444; color: white; border: 1px solid #ef4444; border-radius: var(--radius-sm); cursor: pointer; font-size: calc(13px * var(--tsn-font-scale,1)); font-weight: 500;';
  okBtn2.textContent = confirmText || t('deleteAllChannels');
  
  buttonDiv2.appendChild(cancelBtn2);
  buttonDiv2.appendChild(okBtn2);
  
  dialog.appendChild(contentDiv2);
  dialog.appendChild(buttonDiv2);
  
  overlay.appendChild(dialog);
  document.body.appendChild(overlay);
  
  const cancelBtn2El = dialog.querySelector('#confirmCancel');
  const okBtn2El = dialog.querySelector('#confirmOk');
  
  const cleanup = () => {
    document.body.removeChild(overlay);
  };
  
  cancelBtn2El.addEventListener('click', () => {
    cleanup();
    if (onCancel) onCancel();
  });
  
  okBtn2El.addEventListener('click', () => {
    cleanup();
    if (onConfirm) onConfirm();
  });
  
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) {
      cleanup();
      if (onCancel) onCancel();
    }
  });
}

function i18n() {
  const browserLang = navigator.language || navigator.languages[0];
  document.documentElement.lang = browserLang;
  
  debugLog('i18n function called, browser language:', browserLang);
  
  const elements = document.querySelectorAll('[data-i18n]');
  debugLog('Found elements with data-i18n:', elements.length);
  
  elements.forEach(element => {
    const key = element.getAttribute('data-i18n');
    const message = t(key);
    debugLog('Key:', key, 'Message:', message, 'Contains <br>:', message && typeof message === 'string' && message.indexOf('<br>') !== -1);
    
    if (message) {
      if (message && typeof message === 'string' && message.indexOf('<br>') !== -1) {
        const parts = message.split('<br>');
        while (element.firstChild) {
          element.removeChild(element.firstChild);
        }
        parts.forEach((part, index) => {
          if (index > 0) {
            element.appendChild(document.createElement('br'));
          }
          element.appendChild(document.createTextNode(part));
        });
      } else {
        element.textContent = message;
      }
    } else {
      console.warn('No message found for key:', key);
    }
  });
  
  const placeholderElements = document.querySelectorAll('[data-i18n-placeholder]');
  placeholderElements.forEach(element => {
    const key = element.getAttribute('data-i18n-placeholder');
    const message = t(key);
    if (message) {
      element.placeholder = message;
    }
  });

  const titleElements = document.querySelectorAll('[data-i18n-title]');
  titleElements.forEach(element => {
    const key = element.getAttribute('data-i18n-title');
    const message = t(key);
    if (message) {
      element.title = message;
    }
  });
  syncClipsOrderButton();
  document.documentElement.classList.remove('tsn-i18n-pending');
}

function uiLocaleTag() {
  const target = currentLanguage === 'auto' ? detectBrowserLocale() : currentLanguage;
  return (target || 'en').replace('_', '-');
}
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
  return tsnNativeGetMessage(key, subs);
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
  currentLanguage = valid;
  const target = valid === 'auto' ? detectBrowserLocale() : valid;
  try { localStorage.setItem('tsn_language', valid); } catch (_) {}
  if (!target) { localeOverride = null; return; }
  const uiExact = String(chrome.i18n.getUILanguage?.() || '').toLowerCase().replace('-', '_');
  if (uiExact === target.toLowerCase() || (target === 'en' && uiExact.startsWith('en_'))) { localeOverride = null; return; }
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
function updateLegalLinks() {
  const uiLang = (chrome.i18n.getUILanguage() || '').toLowerCase();
  const legalLang = ['zh_TW','zh_CN','en','ja','ko'].includes(currentLanguage) ? currentLanguage : uiLang.startsWith('zh-cn')||uiLang.startsWith('zh-sg')||uiLang.includes('hans') ? 'zh_CN' : uiLang.startsWith('zh') ? 'zh_TW' : uiLang.startsWith('ja') ? 'ja' : uiLang.startsWith('ko') ? 'ko' : 'en';
  const legalPrefix = { zh_TW:'', zh_CN:'/zh-cn', en:'/en', ja:'/ja', ko:'/ko' }[legalLang] ?? '';
  const privacyLink = document.getElementById('privacyPolicyLink'); if (privacyLink) privacyLink.href = 'https://twitnot.qzz.io' + legalPrefix + '/privacy-policy';
  const termsLink = document.getElementById('termsOfServiceLink'); if (termsLink) termsLink.href = 'https://twitnot.qzz.io' + legalPrefix + '/terms';
  document.querySelectorAll('.pro-lock-site-btn').forEach((el) => { el.href = 'https://twitnot.qzz.io' + legalPrefix + '/features-detail#f13'; });
}
function formatDuration(duration) {
  if (typeof duration === 'string') {
    const match = duration.match(/(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?/);
    if (match) {
      const hours = parseInt(match[1] || '0');
      const minutes = parseInt(match[2] || '0');
      const seconds = parseInt(match[3] || '0');
      
      if (hours > 0) {
        return `${hours}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
      } else {
        return `${minutes}:${seconds.toString().padStart(2, '0')}`;
      }
    }
    return duration;
  } else {
    const hours = Math.floor(duration / 3600);
    const minutes = Math.floor((duration % 3600) / 60);
    const secs = duration % 60;
    
    if (hours > 0) {
      return `${hours}:${minutes.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    } else {
      return `${minutes}:${secs.toString().padStart(2, '0')}`;
    }
  }
}

let overviewSwitchSeq = 0;
function showOverviewSubTab(name) {
  if (!['stats','clips','official','typical'].includes(name)) name = 'stats';
  const seq = ++overviewSwitchSeq;
  scheduleSubTab = name;
  document.querySelectorAll('#optNav button[data-target]').forEach((b) => b.classList.toggle('on', b.dataset.target === name));
  const stats = document.getElementById('overviewStats');
  const clipsPage = document.getElementById('overviewClips');
  const main = document.getElementById('scheduleMain');
  if (stats) stats.hidden = name !== 'stats';
  if (clipsPage) clipsPage.hidden = name !== 'clips';
  if (main) main.hidden = name !== 'official' && name !== 'typical';
  document.documentElement.dataset.section = name;
  applyOverviewLock(proUnlockedState, false);
  const u = new URL(location.href);
  u.searchParams.set('section', name === 'official' ? 'schedule' : name);
  try { history.replaceState(null, '', u); } catch (_) {}
  const run = () => {
    if (seq !== overviewSwitchSeq) return;
    refreshBindGate(name === 'clips' ? 'clips' : name === 'stats' ? 'insights' : 'schedule');
    if (name === 'clips' || name === 'stats') {
      const cached = cachedInsightsFor(name);
      if (cached) renderInsightsFromData(cached, name);
      else {
        popupInsightsData = null;
        insightsDataMode = null;
        if (name === 'clips') renderClipsWeekly();
        else {
          const insightsMain = document.getElementById('insightsMain');
          if (insightsMain) insightsMain.hidden = false;
          renderInsightsPlaceholder();
        }
      }
      loadInsights();
    } else {
      if (scheduleLastRes) renderScheduleBody();
      loadScheduleTab();
    }
  };
  requestAnimationFrame(() => requestAnimationFrame(run));
}
document.querySelectorAll('#optNav button[data-target]').forEach((b) => {
  b.addEventListener('click', () => showOverviewSubTab(b.dataset.target));
});
document.getElementById('scheduleRefresh')?.addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  btn.disabled = true;
  if (scheduleLastRes) { scheduleLastRes = { ...scheduleLastRes, calculating: true }; renderScheduleBody(); }
  try {
    await new Promise((resolve) => chrome.runtime.sendMessage({ type: 'schedule:refresh' }, () => resolve()));
    await loadScheduleTab();
  } catch (_) {}
  btn.disabled = false;
});
const overviewActivate = (prefix, reload) => () => {
  const keyInput = document.getElementById(prefix + 'LicenseKey');
  const messageEl = document.getElementById(prefix + 'Message');
  const showMessage = (text) => { if (messageEl) { messageEl.textContent = text || ''; messageEl.hidden = !text; } };
  const key = keyInput?.value?.trim() || '';
  if (!key) { showMessage(t('proInvalidKey')); return; }
  chrome.runtime.sendMessage({ type: 'pro:activate', key }, (res) => {
    if (chrome.runtime.lastError || !res?.ok) {
      const keyByError = { invalid:'proInvalidKey', disabled:'proDisabledKey', limit:'proLimitReached', network:'proNetworkError', not_configured:'proNotConfigured', empty:'proInvalidKey' };
      showMessage(t(keyByError[res?.error] || 'proNetworkError'));
      if (res?.error === 'limit') openProResetPage(key);
      return;
    }
    if (keyInput) keyInput.value = '';
    showMessage('');
    refreshProSection();
    reload();
  });
};
document.getElementById('scheduleActivateBtn')?.addEventListener('click', overviewActivate('schedule', loadScheduleTab));
document.getElementById('clipsActivateBtn')?.addEventListener('click', overviewActivate('clips', loadInsights));
document.getElementById('scheduleBuyBtn')?.addEventListener('click', () => { if (insightsCheckoutUrl) chrome.tabs.create({ url: insightsCheckoutUrl }); });
document.getElementById('clipsBuyBtn')?.addEventListener('click', () => { if (insightsCheckoutUrl) chrome.tabs.create({ url: insightsCheckoutUrl }); });
try { chrome.runtime.onMessage.addListener((msg) => { if (msg?.type === 'clips:refreshDone') { stopClipsRefreshing(); loadInsights(); } else if (msg?.type === 'insights:update' && (scheduleSubTab === 'clips' || scheduleSubTab === 'stats')) loadInsights(true); else if (msg?.type === 'insights:update' && (scheduleSubTab === 'official' || scheduleSubTab === 'typical')) loadScheduleTab(); }); } catch (_) {}
setInterval(() => {
  if ((scheduleSubTab === 'clips' || scheduleSubTab === 'stats') && (clipsSortMode === 'new' ? popupInsightsData?.clipsWeek?.latestLoading : popupInsightsData?.clipsWeek?.loading) && !((clipsSortMode === 'new' ? popupInsightsData.clipsLatest : popupInsightsData.clips) || []).length) loadInsights();
}, 3000);
(async () => {
  const settingsPromise = new Promise((r) => { try { chrome.runtime.sendMessage({ type: 'settings:get' }, (x) => r(x || null)); } catch (_) { r(null); } });
  let cachedLang = 'auto';
  try { cachedLang = localStorage.getItem('tsn_language') || 'auto'; } catch (_) {}
  await loadLocaleOverride(cachedLang);
  i18n();
  updateLegalLinks();
  bindBindGate('insights');
  bindBindGate('schedule');
  bindBindGate('clips');
  bindInsightsTab();
  bindInsightsDelete();
  refreshProSection();
  const sec = new URLSearchParams(location.search).get('section') || 'stats';
  showOverviewSubTab(sec === 'schedule' ? 'official' : sec);
  const res = await settingsPromise;
  const s = res?.settings || {};
  document.body.classList.add('theme-' + (['light','dark'].includes(s.themeMode) ? s.themeMode : 'auto'));
  const lang = ['zh_TW','zh_CN','en','ja','ko'].includes(s.language) ? s.language : 'auto';
  if (lang !== cachedLang) {
    await loadLocaleOverride(lang);
    i18n();
    updateLegalLinks();
    if (popupInsightsData) loadInsights();
  }
  if (typeof refreshCustomFontLanguage === 'function') refreshCustomFontLanguage();
})();

(function(){function init(){var b=document.getElementById('backToTop');if(!b)return;var tick=false;function sync(){tick=false;b.classList.toggle('show',window.scrollY>120);if(b.title)b.setAttribute('aria-label',b.title);}window.addEventListener('scroll',function(){if(!tick){tick=true;requestAnimationFrame(sync);}},{passive:true});sync();b.addEventListener('click',function(){var reduce=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;window.scrollTo({top:0,behavior:reduce?'auto':'smooth'});});}if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();})();
