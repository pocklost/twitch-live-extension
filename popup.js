const tsnNativeGetMessage = chrome.i18n.getMessage.bind(chrome.i18n);
let localeOverride = null;
let currentLanguage = 'auto';
const TSN_DEBUG = false;
const debugLog = (...args) => { if (TSN_DEBUG) debugLog(...args); };
function escapeHtml(value) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function safeHttpsUrl(value) {
  try { const u = new URL(String(value || '')); return u.protocol === 'https:' ? u.href : ''; } catch (_) { return ''; }
}
function addListenerOnce(el, type, handler, key) {
  if (!el) return;
  if (!key) {
    const src = handler.toString();
    let hash = 0;
    for (let i = 0; i < src.length; i++) hash = ((hash << 5) - hash + src.charCodeAt(i)) | 0;
    key = `${type}_${hash}`;
  }
  const flag = `tsnBound_${String(key).replace(/[^a-zA-Z0-9_]/g, '_')}`;
  if (el.dataset[flag]) return;
  el.dataset[flag] = '1';
  el.addEventListener(type, handler);
}
let trendFadeKey = '';
let trendPrevBars = [];
let trendStatsKey = '';
let trendStatsPrev = [];
let viewerCountSettings = { useKDisplay: false };
let chatTranslationSettings = { enabled: false, provider: 'microsoft', language: 'auto', customPrefix: '', customPrefixRaw: true, displayStyle: 'replace', translateBots: false, inputPreview: true, inputPreviewManualOff: false };
let proUnlockedState = (() => { try { return localStorage.getItem('tsn_pro_unlocked') === '1'; } catch (_) { return false; } })();
function migrateLegacyCustomPrefix(value, isRaw) {
  const text = String(value || '');
  if (isRaw === true) return text;
  const match = text.trim().match(/^\[([^\[\]]+)\]$/);
  return match ? match[1].trim() : text;
}

function syncTranslationScopeSeg() {
  const checkbox = document.getElementById('translationTranslateBots');
  const seg = document.getElementById('translationScopeSeg');
  if (!checkbox || !seg) return;
  const locked = proUnlockedState !== true;
  const effectiveTranslateBots = locked ? true : checkbox.checked;
  seg.classList.toggle('pro-locked', locked);
  const badge = document.getElementById('translationScopeProBadge');
  if (badge) badge.hidden = !locked;
  const previewToggle = document.getElementById('translationInputPreview');
  if (previewToggle) {
    previewToggle.disabled = locked;
    previewToggle.checked = !locked && chatTranslationSettings.inputPreviewManualOff !== true;
    previewToggle.closest('.translation-flow-card')?.classList.toggle('pro-locked', locked);
  }
  const previewBadge = document.getElementById('translationInputPreviewProBadge');
  if (previewBadge) previewBadge.hidden = !locked;
  seg.querySelectorAll('button[data-translate-bots]').forEach((btn) => {
    const active = (btn.dataset.translateBots === 'true') === effectiveTranslateBots;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
    if (btn.dataset.translateBots === 'false') {
      btn.disabled = locked;
      btn.setAttribute('aria-disabled', String(locked));
    }
  });
}
function syncTranslationStyleSeg() {
  const input = document.getElementById('translationDisplayStyle');
  const seg = document.getElementById('translationStyleSeg');
  if (!input || !seg) return;
  const value = ['replace', 'inline'].includes(input.value) ? input.value : 'replace';
  seg.querySelectorAll('button[data-display-style]').forEach((btn) => {
    const active = btn.dataset.displayStyle === value;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
}
function resolvePreviewTargetLang(value) {
  if (value && value !== 'auto') return value;
  const langs = navigator.languages?.length ? navigator.languages : [navigator.language || 'en'];
  for (const raw of langs) {
    const lang = String(raw || '').toLowerCase();
    if (lang.startsWith('zh-tw') || lang.startsWith('zh-hk') || lang.startsWith('zh-mo') || lang.includes('hant')) return 'zh-tw';
    if (lang.startsWith('zh')) return 'zh-cn';
    if (lang.startsWith('pt-br')) return 'pt-br';
    const code = lang.split('-')[0];
    if (code) return code === 'fil' ? 'tl' : code;
  }
  return 'en';
}
function updateTranslationPrefixPreview() {
  const textEl = document.getElementById('translationPrefixExampleText');
  if (!textEl) return;
  const target = resolvePreviewTargetLang(document.getElementById('targetLanguage')?.value || chatTranslationSettings.language);
  const prefixes = { 'zh-tw': '譯', 'zh-cn': '译', en: 'Trans', ja: '訳', ko: '번역', es: 'Trad', fr: 'Trad', de: 'Übers', ru: 'Перев', pt: 'Trad', it: 'Trad', ar: 'ترجمة', hi: 'अनुवाद', th: 'แปล', vi: 'Dịch', id: 'Terj', ms: 'Terj', tl: 'Trans', tr: 'Çeviri', pl: 'Tłum', nl: 'Vert', sv: 'Övers', da: 'Oversat', no: 'Oversatt', fi: 'Käännös', cs: 'Překl', hu: 'Ford', ro: 'Trad', bg: 'Превод', hr: 'Prijevod', sk: 'Preklad', sl: 'Prevod', et: 'Tõlge', lv: 'Tulkojums', lt: 'Vertimas', el: 'Μετάφρ', he: 'תרגום', fa: 'ترجمه', ur: 'ترجمہ', bn: 'অনুবাদ', ta: 'மொழிபெயர்ப்பு', te: 'అనువాదం', ml: 'തർജ്ജമ', kn: 'ಅನುವಾದ', gu: 'અનુવાદ', pa: 'ਅਨੁਵਾਦ', mr: 'अनुवाद', ne: 'अनुवाद', si: 'පරිවර්තනය', my: 'ဘာသာပြန်ခြင်း', km: 'ការបកន្ឮាយ', lo: 'ການແປ', ka: 'თარგმანი', am: 'ትርጉም', sw: 'Ukalima', zu: 'Ukuguqulela', af: 'Vertaal', sq: 'Përkthim', mk: 'Превод', sr: 'Превод', bs: 'Prijevod', uk: 'Переклад', be: 'Пераклад', kk: 'Аударма', ky: 'Котормо', uz: 'Tarjima', tg: 'Тарҷума', mn: 'Орчуулга', az: 'Tərcümə', ku: 'Wergerand', ps: 'ژباړنه', sd: 'ترجمو', so: 'Tarjumaad', hy: 'Թարգմ', eu: 'Itzulpen', ca: 'Traducció', ceb: 'Hubad', ny: 'Kumasulira', co: 'Traduzzione', eo: 'Traduko', fy: 'Oersetting', gl: 'Tradución', ht: 'Tradiksyon', ha: 'Fassara', haw: 'Unuhi', iw: 'תרגום', hmn: 'Txhais', is: 'Þýðing', ig: 'Ntụgharị', ga: 'Aistriúchán', jw: 'Terjemahan', la: 'Translatio', lb: 'Iwwersetzung', mg: 'Dikanteny', mt: 'Traduzzjoni', mi: 'Whakamāori', 'pt-br': 'Trad', gd: 'Eadar', st: 'Phetolelo', sn: 'Shanduro', su: 'Tarjamahan', cy: 'Cyfieithiad', xh: 'Uguqulelo', yi: 'איבערזעצונג', yo: 'Itumọ', sm: "Fa'aliliuga" };
  const greetings = { 'zh-tw': '你好', 'zh-cn': '你好', en: 'Hello', ja: 'こんにちは', ko: '안녕하세요', es: 'Hola', fr: 'Bonjour', de: 'Hallo', ru: 'Привет', pt: 'Olá', 'pt-br': 'Olá', it: 'Ciao', th: 'สวัสดี', vi: 'Xin chào', id: 'Halo', ms: 'Hai', tl: 'Kumusta', tr: 'Merhaba', pl: 'Cześć', nl: 'Hallo', uk: 'Привіт' };
  const rawPrefix = document.getElementById('customPrefix')?.value || '';
  const prefix = rawPrefix.trim() || `[${prefixes[target] || '譯'}]`;
  const greeting = greetings[target] || 'Hello';
  const style = document.getElementById('translationDisplayStyle')?.value || chatTranslationSettings.displayStyle;
  textEl.textContent = style === 'inline'
    ? `${target === 'en' ? '你好' : 'Hello'} | ${greeting}`
    : `${prefix} ${greeting}`;
}

function initTranslationScopeAndPreview() {
  const checkbox = document.getElementById('translationTranslateBots');
  const seg = document.getElementById('translationScopeSeg');
  if (checkbox && seg && !seg.dataset.bound) {
    seg.dataset.bound = '1';
    seg.querySelectorAll('button[data-translate-bots]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.translateBots === 'true';
        if (!next && proUnlockedState !== true) { syncTranslationScopeSeg(); return; }
        if (checkbox.checked === next) { syncTranslationScopeSeg(); return; }
        checkbox.checked = next;
        syncTranslationScopeSeg();
        checkbox.dispatchEvent(new Event('change', { bubbles: true }));
      });
    });
  }
  const styleInput = document.getElementById('translationDisplayStyle');
  const styleSeg = document.getElementById('translationStyleSeg');
  if (styleInput && styleSeg && !styleSeg.dataset.bound) {
    styleSeg.dataset.bound = '1';
    styleSeg.querySelectorAll('button[data-display-style]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.displayStyle;
        if (styleInput.value === next) { syncTranslationStyleSeg(); return; }
        styleInput.value = next;
        syncTranslationStyleSeg();
        styleInput.dispatchEvent(new Event('change', { bubbles: true }));
      });
    });
  }
  ['customPrefix', 'targetLanguage', 'translationDisplayStyle'].forEach((id) => {
    const el = document.getElementById(id);
    if (el && !el.dataset.previewBound) {
      el.dataset.previewBound = '1';
      el.addEventListener('input', updateTranslationPrefixPreview);
      el.addEventListener('change', updateTranslationPrefixPreview);
    }
  });
  syncTranslationScopeSeg();
  syncTranslationStyleSeg();
  updateTranslationPrefixPreview();
}
let sharedChatSourceEnabledState = false;
let currentAudioState = null;
let currentAudioLoading = null;
let isVolumeInteracting = false;

function formatViewerCount(count) {
  const useKDisplayEl = document.getElementById('useKDisplay');
  const useKDisplay = useKDisplayEl ? useKDisplayEl.checked : false;
  
  if (useKDisplay) {
    if (count >= 1000000) {
      return (count / 1000000).toFixed(1) + 'M';
    } else if (count >= 1000) {
      return (count / 1000).toFixed(1) + 'K';
    }
    return count.toString();
  } else {
    return count.toLocaleString();
  }
}

function formatStreamDuration(startTime) {
  if (!startTime) return t('unknown');
  
  const start = new Date(startTime);
  const now = new Date();
  const diffMs = now - start;
  
  const hours = Math.floor(diffMs / (1000 * 60 * 60));
  const minutes = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
  
  if (hours > 0) {
    return `${hours}${t('hours')}${minutes}${t('minutes')}`;
  } else {
    return `${minutes}${t('minutes')}`;
  }
}

function formatStreamTime(startTime) {
  if (!startTime) return '00:00:00';
  
  const start = new Date(startTime);
  const now = new Date();
  const diffMs = now - start;
  
  const hours = Math.floor(diffMs / (1000 * 60 * 60));
  const minutes = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
  const seconds = Math.floor((diffMs % (1000 * 60)) / 1000);
  
  return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
}

function getStreamInfoEl(item) {
  return item?.querySelector('.stream-info') || null;
}

function injectStreamAudioBar(item, bar) {
  const info = getStreamInfoEl(item);
  info?.querySelector('.stream-audio-bar')?.remove();
  if (info) {
    info.appendChild(bar);
  } else {
    item?.querySelector('.stream-audio-bar')?.remove();
    item?.appendChild(bar);
  }
}

function styleVolumeSlider(el) {
  if (!el) return;
  const min = Number(el.min) || 0;
  const max = Number(el.max) || 100;
  const val = ((Number(el.value) - min) / (max - min)) * 100;
  el.style.setProperty('--vol', `${val}%`);
  const label = el.closest('.stream-audio-bar')?.querySelector('.stream-audio-volume-label');
  if (label) label.textContent = `${Math.round(val)}%`;
}

function clearStreamAudioLoadingUI() {
  document.querySelectorAll('.stream-item.is-audio-loading .btn-audio').forEach((btn) => {
    btn.disabled = false;
  });
  document.querySelectorAll('.stream-item.is-audio-loading').forEach((item) => {
    item.classList.remove('is-audio-loading');
    getStreamInfoEl(item)?.querySelector('.stream-audio-bar.is-loading')?.remove();
  });
}

function setStreamAudioLoading(login, loading) {
  clearStreamAudioLoadingUI();
  if (!loading) {
    currentAudioLoading = null;
    if (!currentAudioState?.playing) updateGlobalAudioBar(null);
    return;
  }
  bindGlobalAudioBar();
  updateGlobalAudioBar(null, String(login || '').toLowerCase());

  const channel = String(login || '').toLowerCase();
  currentAudioLoading = channel;
  const item = document.querySelector(`.stream-item[data-username="twitch:${channel}"]`);
  if (!item) return;

  item.classList.add('is-audio-loading');
  const btn = item.querySelector('.btn-audio');
  if (btn) btn.disabled = true;

  const bar = document.createElement('div');
  bar.className = 'stream-audio-bar is-loading';
  const loadingText = t('backgroundAudioLoading') || '連線中...';
  bar.innerHTML = `<span class="stream-audio-loading-text">${loadingText}</span>`;
  bar.addEventListener('click', (e) => e.stopPropagation());
  injectStreamAudioBar(item, bar);
}

function syncStreamAudioBar(state) {
  if (!state?.playing) return false;

  const login = String(state.username || '').toLowerCase();
  const item = document.querySelector(`.stream-item[data-username="twitch:${login}"]`);
  if (!item) return false;

  const bar = getStreamInfoEl(item)?.querySelector('.stream-audio-bar:not(.is-loading)');
  const volumeEl = bar?.querySelector('.stream-audio-volume');
  if (!item.classList.contains('is-audio-playing') || !volumeEl) return false;

  const vol = typeof state.volume === 'number' ? Math.round(state.volume * 100) : 100;
  if (!isVolumeInteracting && Number(volumeEl.value) !== vol) {
    volumeEl.value = String(vol);
    styleVolumeSlider(volumeEl);
  }

  document.querySelectorAll('.stream-item .btn-audio').forEach((btn) => {
    const btnLogin = String(btn.dataset.username || '').toLowerCase();
    const isActive = btnLogin === login;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
  });
  return true;
}

function clearStreamAudioStrips() {
  document.querySelectorAll('.stream-item.is-audio-playing').forEach((item) => {
    item.classList.remove('is-audio-playing');
    getStreamInfoEl(item)?.querySelector('.stream-audio-bar')?.remove();
  });
}

function bindStreamAudioBar(bar) {
  const volumeEl = bar.querySelector('.stream-audio-volume');
  const item = bar.closest('.stream-item');

  const startVolumeDrag = () => {
    isVolumeInteracting = true;
    item?.classList.add('is-volume-dragging');
  };
  const endVolumeDrag = () => {
    isVolumeInteracting = false;
    item?.classList.remove('is-volume-dragging');
  };

  volumeEl?.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    startVolumeDrag();
    if (volumeEl.setPointerCapture && e.pointerId != null) {
      try { volumeEl.setPointerCapture(e.pointerId); } catch (_) {}
    }
    const onPointerEnd = () => {
      if (volumeEl.releasePointerCapture && e.pointerId != null) {
        try { volumeEl.releasePointerCapture(e.pointerId); } catch (_) {}
      }
      endVolumeDrag();
      document.removeEventListener('pointerup', onPointerEnd);
      document.removeEventListener('pointercancel', onPointerEnd);
    };
    document.addEventListener('pointerup', onPointerEnd);
    document.addEventListener('pointercancel', onPointerEnd);
  });

  volumeEl?.addEventListener('input', (e) => {
    e.stopPropagation();
    styleVolumeSlider(volumeEl);
    const volume = Number(volumeEl.value) / 100;
    if (currentAudioState) currentAudioState = { ...currentAudioState, volume };
    const globalVol = document.getElementById('globalAudioVolume');
    if (globalVol) {
      globalVol.value = volumeEl.value;
      globalVol.style.setProperty('--vol', `${volumeEl.value}%`);
      const globalLabel = document.getElementById('globalAudioVolumeLabel');
      if (globalLabel) globalLabel.textContent = `${volumeEl.value}%`;
    }
    chrome.runtime.sendMessage({ type: 'audio:volume', volume }, (response) => {
      if (chrome.runtime.lastError || !response?.ok) return;
      if (response.state?.volume != null && currentAudioState) {
        currentAudioState = { ...currentAudioState, volume: response.state.volume };
      }
    });
  });
  volumeEl?.addEventListener('click', (e) => e.stopPropagation());
  bar.addEventListener('click', (e) => e.stopPropagation());
  styleVolumeSlider(volumeEl);
}

function createStreamAudioBar(state) {
  const bar = document.createElement('div');
  bar.className = 'stream-audio-bar';
  const vol = typeof state.volume === 'number' ? Math.round(state.volume * 100) : 100;
  bar.innerHTML = `
    <svg class="stream-audio-speaker" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>
      <path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path>
    </svg>
    <input type="range" class="stream-audio-volume" min="0" max="100" value="${vol}" aria-label="Volume">
    <span class="stream-audio-volume-label" aria-hidden="true">${vol}%</span>
  `;
  bindStreamAudioBar(bar);
  return bar;
}


let belowBarObserver = null;
function updateListFades() {
  document.querySelectorAll('.stream-list, .channels-container, .settings-container, .schedule-container').forEach((el) => {
    const more = el.scrollHeight - el.scrollTop - el.clientHeight > 4;
    el.classList.toggle('fade-bottom', more);
  });
}
function fitListsAboveAudioBar() {
  const bar = document.getElementById('belowSearchBar');
  const barVisible = !!(bar && !bar.hidden && bar.style.display !== 'none');
  if (barVisible) {
    const barTop = bar.getBoundingClientRect().top;
    const list = document.querySelector('#streamsContent .stream-list');
    if (list) {
      const top = list.getBoundingClientRect().top;
      list.style.height = `${Math.max(0, Math.floor(barTop - top))}px`;
    }
  }
  const channels = document.querySelector('#channelsContent .channels-container');
  if (channels && document.getElementById('channelsContent')?.classList.contains('active')) {
    const top = channels.getBoundingClientRect().top;
    let limit;
    if (barVisible) {
      limit = bar.getBoundingClientRect().top;
    } else {
      const tabs = document.querySelector('.tabs');
      limit = tabs ? tabs.getBoundingClientRect().top : window.innerHeight;
    }
    channels.style.height = `${Math.max(0, Math.floor(limit - top))}px`;
    channels.style.paddingBottom = '12px';
  }
  const schedule = document.querySelector('#scheduleContent .schedule-container');
  if (schedule && document.getElementById('scheduleContent')?.classList.contains('active')) {
    const top = schedule.getBoundingClientRect().top;
    let limit;
    if (barVisible) {
      limit = bar.getBoundingClientRect().top;
    } else {
      const status = document.getElementById('scheduleStatus')?.closest('.status-bar');
      const tabs = document.querySelector('.tabs');
      limit = status ? status.getBoundingClientRect().top : (tabs ? tabs.getBoundingClientRect().top : window.innerHeight);
    }
    schedule.style.height = `${Math.max(0, Math.floor(limit - top))}px`;
    schedule.style.paddingBottom = '12px';
  }
  updateListFades();
}
function updateBelowSearchLayout() {
  const bar = document.getElementById('belowSearchBar');
  const audio = document.getElementById('globalAudioBar');
  if (!bar) return;
  const inSettings =
    document.body.dataset.activeTab === 'settings' ||
    document.getElementById('settingsContent')?.classList.contains('active') ||
    document.getElementById('settingsTab')?.classList.contains('active');
  const visible = !inSettings && audio && !audio.hidden;
  bar.hidden = !visible;
  bar.style.display = visible ? '' : 'none';
  const list = document.querySelector('#streamsContent .stream-list');
  if (!visible && list) list.style.height = '';
  if (!belowBarObserver && typeof ResizeObserver !== 'undefined') {
    belowBarObserver = new ResizeObserver(() => fitListsAboveAudioBar());
    belowBarObserver.observe(bar);
    const channelsUserInfo = document.getElementById('channelsUserInfo');
    if (channelsUserInfo) belowBarObserver.observe(channelsUserInfo);
    const channelsStatusBar = document.getElementById('channelsStatusBar');
    if (channelsStatusBar) belowBarObserver.observe(channelsStatusBar);
    window.addEventListener('resize', fitListsAboveAudioBar);
    if (document.fonts?.ready) document.fonts.ready.then(() => fitListsAboveAudioBar());
  }
  fitListsAboveAudioBar();
  requestAnimationFrame(fitListsAboveAudioBar);
  setTimeout(fitListsAboveAudioBar, 300);
}

function updateGlobalAudioBar(state, loadingLogin = null) {
  const bar = document.getElementById('globalAudioBar');
  if (!bar) return;
  const label = document.getElementById('globalAudioLabel');
  const volumeEl = document.getElementById('globalAudioVolume');
  const volumeLabel = document.getElementById('globalAudioVolumeLabel');
  const stopBtn = document.getElementById('globalAudioStop');
  if (stopBtn && !stopBtn.textContent) {
    stopBtn.textContent = t('backgroundAudioStop') || 'Stop';
  }
  if (state?.playing) {
    const name = state.displayName || state.username || '';
    if (label) label.textContent = t('backgroundAudioPlaying', [name]) || name;
    const vol = typeof state.volume === 'number' ? Math.round(state.volume * 100) : 100;
    if (volumeEl && document.activeElement !== volumeEl) volumeEl.value = String(vol);
    if (volumeEl) volumeEl.style.setProperty('--vol', `${vol}%`);
    if (volumeLabel) volumeLabel.textContent = `${vol}%`;
    if (volumeEl) volumeEl.disabled = false;
    bar.hidden = false;
  } else if (loadingLogin) {
    if (label) label.textContent = `${t('backgroundAudioLoading') || '...'} ${loadingLogin}`;
    if (volumeEl) volumeEl.disabled = true;
    bar.hidden = false;
  } else {
    bar.hidden = true;
  }
  updateBelowSearchLayout();
}

function bindGlobalAudioBar() {
  const volumeEl = document.getElementById('globalAudioVolume');
  const volumeLabel = document.getElementById('globalAudioVolumeLabel');
  const stopBtn = document.getElementById('globalAudioStop');
  if (volumeEl && !volumeEl.dataset.tsnBound) {
    volumeEl.dataset.tsnBound = '1';
    volumeEl.addEventListener('input', () => {
      const vol = Number(volumeEl.value);
      volumeEl.style.setProperty('--vol', `${vol}%`);
      if (volumeLabel) volumeLabel.textContent = `${vol}%`;
      if (currentAudioState) currentAudioState = { ...currentAudioState, volume: vol / 100 };
      syncStreamAudioBar(currentAudioState);
      const cardVol = document.querySelector('.stream-item.is-audio-playing .stream-audio-volume');
      if (cardVol && Number(cardVol.value) !== vol) {
        cardVol.value = String(vol);
        styleVolumeSlider(cardVol);
      }
      chrome.runtime.sendMessage({ type: 'audio:volume', volume: vol / 100 }, () => {
        void chrome.runtime.lastError;
      });
    });
  }
  if (stopBtn && !stopBtn.dataset.tsnBound) {
    stopBtn.dataset.tsnBound = '1';
    stopBtn.addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: 'audio:stop' }, (response) => {
        if (chrome.runtime.lastError) {
          showStatus(`❌ ${chrome.runtime.lastError.message}`, 'error');
          return;
        }
        if (response?.ok) {
          setStreamAudioLoading(null, false);
          updateAudioBar(null);
          showStatus(t('backgroundAudioStopped'), 'success');
        }
      });
    });
  }
}

function updateAudioBar(state) {
  bindGlobalAudioBar();
  updateGlobalAudioBar(state, state?.playing ? null : currentAudioLoading);
  if (isVolumeInteracting && state?.playing) {
    currentAudioState = state;
    syncStreamAudioBar(state);
    return;
  }

  const pendingLoading = currentAudioLoading;
  currentAudioState = state || null;

  if (state?.playing && syncStreamAudioBar(state)) {
    return;
  }

  clearStreamAudioStrips();

  document.querySelectorAll('.stream-item .btn-audio').forEach((btn) => {
    const login = String(btn.dataset.username || '').toLowerCase();
    const isActive = !!(state?.playing && login === String(state.username || '').toLowerCase());
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
  });

  if (state?.playing) {
    currentAudioLoading = null;
    clearStreamAudioLoadingUI();

    const login = String(state.username || '').toLowerCase();
    const item = document.querySelector(`.stream-item[data-username="twitch:${login}"]`);
    if (!item) return;

    item.classList.add('is-audio-playing');
    injectStreamAudioBar(item, createStreamAudioBar(state));
    return;
  }

  if (pendingLoading) {
    setStreamAudioLoading(pendingLoading, true);
  } else {
    clearStreamAudioLoadingUI();
  }
}

function refreshAudioStatus() {
  chrome.runtime.sendMessage({ type: 'audio:status' }, (response) => {
    if (chrome.runtime.lastError || !response?.ok) return;
    updateAudioBar(response.playing ? response.state : null);
  });
}

function stopBackgroundAudioIfMatching(login, { notify = false } = {}) {
  const channel = String(login || '').toLowerCase();
  if (
    !currentAudioState?.playing ||
    String(currentAudioState.username || '').toLowerCase() !== channel
  ) {
    return;
  }

  chrome.runtime.sendMessage({ type: 'audio:stop' }, (response) => {
    if (chrome.runtime.lastError) {
      if (notify) showStatus(`❌ ${chrome.runtime.lastError.message}`, 'error');
      return;
    }
    if (response?.ok) {
      setStreamAudioLoading(null, false);
      updateAudioBar(null);
      if (notify) {
        showStatus(t('backgroundAudioStopped'), 'success');
      }
    }
  });
}

function toggleBackgroundAudio(stream) {
  const login = String(stream?.username || '').toLowerCase();
  const displayName = stream?.channel?.display_name || stream?.displayName || login;
  const streamTitle = stream?.channel?.status || stream?.title || '';
  const artwork = stream?.channel?.profile_image_url || '';
  const isPlayingSame =
    currentAudioState?.playing &&
    String(currentAudioState.username || '').toLowerCase() === login;

  if (isPlayingSame) {
    stopBackgroundAudioIfMatching(login, { notify: true });
    return;
  }

  if (currentAudioState?.playing) {
    clearStreamAudioStrips();
    document.querySelectorAll('.stream-item .btn-audio.active').forEach((btn) => {
      btn.classList.remove('active');
      btn.setAttribute('aria-pressed', 'false');
    });
  }
  setStreamAudioLoading(login, true);
  chrome.runtime.sendMessage({
    type: 'audio:start',
    username: login,
    displayName,
    streamTitle,
    artwork
  }, (response) => {
    if (chrome.runtime.lastError) {
      setStreamAudioLoading(null, false);
      showStatus(`❌ ${chrome.runtime.lastError.message}`, 'error');
      return;
    }
    if (response?.pending) {
      return;
    }
    if (response?.ok) {
      updateAudioBar(response.state);
      showStatus(t('backgroundAudioStarted', [displayName]), 'success');
    } else {
      setStreamAudioLoading(null, false);
      if (response?.error === 'not_authorized') {
        showStatus(t('backgroundAudioNeedAuth'), 'error');
      } else {
        showStatus(`❌ ${response?.error || t('backgroundAudioFailed')}`, 'error');
      }
    }
  });
}

function attachAudioPlayButton(item, stream) {
  if (stream.platform === 'kick') return;

  const login = String(stream.username || '').toLowerCase();
  const btn = document.createElement('button');
  btn.className = 'btn-audio';
  btn.dataset.username = login;
  btn.setAttribute('aria-label', t('backgroundAudioPlay'));
  btn.setAttribute('aria-pressed', 'false');
  btn.innerHTML = '<svg class="audio-icon" xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 18v-6a9 9 0 0 1 18 0v6"></path><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"></path></svg>';

  if (
    currentAudioState?.playing &&
    String(currentAudioState.username || '').toLowerCase() === login
  ) {
    btn.classList.add('active');
    btn.setAttribute('aria-pressed', 'true');
  } else if (currentAudioLoading === login) {
    btn.disabled = true;
  }

  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (btn.disabled) return;
    toggleBackgroundAudio(stream);
  });

  btn.addEventListener('mouseenter', (e) => {
    const tip = btn.disabled
      ? (t('backgroundAudioLoading') || '連線中...')
      : currentAudioState?.playing &&
        String(currentAudioState.username || '').toLowerCase() === login
        ? t('backgroundAudioStop')
        : t('backgroundAudioPlay');
    showUnifiedTooltip(e, tip);
  });
  btn.addEventListener('mousemove', (e) => moveUnifiedTooltip(e));
  btn.addEventListener('mouseleave', () => hideUnifiedTooltip());

  item.appendChild(btn);
}

function initAudioBarControls() {
  refreshAudioStatus();
}

function switchTab(tabName) {
  document.body.dataset.activeTab = tabName;
  if (tabName !== 'channels' && document.body.classList.contains('ch-selecting') && typeof setChannelSelectMode === 'function') setChannelSelectMode(false);
  const belowBar = document.getElementById('belowSearchBar');
  if (belowBar) belowBar.style.display = tabName === 'settings' ? 'none' : '';
  document.querySelectorAll('.tab-content').forEach(content => {
    content.classList.remove('active');
  });
  
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.classList.remove('active');
  });
  
  document.getElementById(tabName + 'Content').classList.add('active');
  
  document.getElementById(tabName + 'Tab').classList.add('active');
  updateBelowSearchLayout();
  
  if (tabName === 'settings') {
  const manualChannelSection = document.getElementById('manualChannelSection');
  const autoTrackingSection = document.getElementById('autoTrackingSection');
  const notificationSettingsSection = document.getElementById('notificationSettingsSection');
  const translationSection = document.getElementById('translationSection');
  const backupSection = document.getElementById('backupSection');
  const settingsStatusBar = document.getElementById('settingsStatusBar');
  if (manualChannelSection) manualChannelSection.style.display = 'none';
  if (autoTrackingSection) autoTrackingSection.style.display = 'none';
  if (notificationSettingsSection) notificationSettingsSection.style.display = 'none';
  if (backupSection) backupSection.style.display = 'none';
  if (settingsStatusBar) settingsStatusBar.style.display = 'none';

    loadSettings();
    loadChannels();
    loadKickChannels();
    checkAuthStatus();
  }
}

function parseChannels(input) {
  return input
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const twitchUrlMatch = s.match(/https?:\/\/(?:www\.)?twitch\.tv\/([^\/\?]+)/i);
      if (twitchUrlMatch) {
        return twitchUrlMatch[1].toLowerCase();
      }
      return s.toLowerCase();
    });
}

function parseKickSlugs(input) {
  return input
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const kickUrlMatch = s.match(/https?:\/\/(?:www\.)?kick\.com\/([^\/\?\#]+)/i);
      if (kickUrlMatch) {
        return kickUrlMatch[1].toLowerCase();
      }
      return s.toLowerCase();
    });
}

function getStreamItemKey(stream) {
  const platform = stream?.platform || 'twitch';
  const username = stream?.username || stream?.channel?.display_name || '';
  return `${platform}:${String(username)}`.toLowerCase();
}

function getStreamIdentityKey(stream) {
  const u = stream?.username ?? stream?.channel?.display_name ?? '';
  return String(u).toLowerCase();
}

function dedupeStreamsPreferTwitch(streams) {
  const byId = new Map();
  for (const s of streams || []) {
    const id = getStreamIdentityKey(s);
    if (!id) continue;
    const cur = byId.get(id);
    if (!cur) {
      byId.set(id, s);
      continue;
    }
    const isTwitch = (x) => x?.platform !== 'kick';
    if (isTwitch(s) && !isTwitch(cur)) byId.set(id, s);
  }
  return Array.from(byId.values());
}

function renderChips(channels) {
  const chips = document.getElementById('chips');
  if (!chips) return;
  while (chips.firstChild) {
    chips.removeChild(chips.firstChild);
  }
  (channels || []).forEach((c) => {
    const tag = document.createElement('div');
    tag.className = 'tag';
    const textNode = document.createTextNode(c + ' ');
    const removeBtn = document.createElement('button');
    removeBtn.className = 'tag-remove';
    removeBtn.setAttribute('data-channel', c);
    removeBtn.textContent = '×';
    tag.appendChild(textNode);
    tag.appendChild(removeBtn);
    chips.appendChild(tag);
  });
  chips.querySelectorAll('.tag-remove').forEach((el) => {
    el.addEventListener('click', () => {
      const toRemove = el.getAttribute('data-channel');
      const confirmMessage = t('confirmDeleteChannel', [toRemove]);
      showConfirmDialog(confirmMessage, () => {
        if (el.disabled) return;
      el.disabled = true;
      chrome.runtime.sendMessage({ type: 'streams:remove', username: toRemove }, (response) => {
        if (chrome.runtime.lastError) {
          showStatus(`❌ ${chrome.runtime.lastError.message}`, 'error');
          el.disabled = false;
          return;
        }
        if (response?.ok) {
          renderChips(response.channels || []);
          showStatus(t('channelRemoved'), 'success');
        } else {
          const msg = response?.error || t('deleteFailed') || 'Delete failed';
          showStatus(`❌ ${msg}`, 'error');
          el.disabled = false;
        }
      });
      }, null, t('confirmDelete'));
    });
  });
}

function renderKickChips(channels) {
  const chips = document.getElementById('kickChips');
  if (!chips) return;
  while (chips.firstChild) {
    chips.removeChild(chips.firstChild);
  }

  (channels || []).forEach((c) => {
    const slug = String(c).toLowerCase();
    if (!slug) return;

    const tag = document.createElement('div');
    tag.className = 'tag';
    const textNode = document.createTextNode(slug + ' ');
    const removeBtn = document.createElement('button');
    removeBtn.className = 'tag-remove';
    removeBtn.setAttribute('data-kick-slug', slug);
    removeBtn.textContent = '×';
    tag.appendChild(textNode);
    tag.appendChild(removeBtn);
    chips.appendChild(tag);
  });

  chips.querySelectorAll('.tag-remove').forEach((el) => {
    el.addEventListener('click', () => {
      const toRemove = el.getAttribute('data-kick-slug');
      if (!toRemove) return;

      const confirmMessage = t('confirmDeleteChannel', [toRemove]) || `確定要刪除 Kick 頻道「${toRemove}」嗎？`;
      showConfirmDialog(confirmMessage, () => {
        if (el.disabled) return;
        el.disabled = true;

        chrome.runtime.sendMessage({ type: 'kick:channels:remove', slug: toRemove }, (response) => {
          if (chrome.runtime.lastError) {
            showStatus(`❌ ${chrome.runtime.lastError.message}`, 'error');
            el.disabled = false;
            return;
          }
          if (response?.ok) {
            loadKickChannels();
            showStatus(t('channelRemoved') || '已刪除', 'success');
          } else {
            const msg = response?.error || t('deleteFailed') || 'Delete failed';
            showStatus(`❌ ${msg}`, 'error');
            el.disabled = false;
          }
        });
      }, null, t('confirmDelete'));
    });
  });
}

function renderKickNotificationToggles(channels, notificationSettings) {
  const container = document.getElementById('kickNotificationChannels');
  if (!container) return;

  while (container.firstChild) container.removeChild(container.firstChild);

  (channels || []).forEach((c) => {
    const slug = String(c).toLowerCase();
    if (!slug) return;

    const kickKey = `kick:${slug}`;
    const enabled = notificationSettings?.[kickKey] === true;

    const row = document.createElement('div');
    row.style.cssText =
      'display:flex;align-items:center;justify-content:space-between;gap:12px;padding:6px 0;border-bottom:1px solid var(--border-light);';

    const left = document.createElement('div');
    left.style.cssText = 'font-size:calc(13px * var(--tsn-font-scale,1));color:var(--text-primary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
    left.textContent = slug;

    const label = document.createElement('label');
    label.className = 'toggle-switch';
    label.style.flexShrink = '0';

    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = enabled;
    input.setAttribute('data-kick-slug', slug);

    const slider = document.createElement('span');
    slider.className = 'toggle-slider';

    label.appendChild(input);
    label.appendChild(slider);

    row.appendChild(left);
    row.appendChild(label);
    container.appendChild(row);
  });
}

function loadKickChannels() {
  chrome.runtime.sendMessage({ type: 'kick:channels:list' }, (response) => {
    if (chrome.runtime.lastError) {
      debugLog('Error loading kick channels:', chrome.runtime.lastError.message);
      return;
    }
    const channels = response?.channels || [];
    renderKickChips(channels);

    chrome.runtime.sendMessage({ type: 'notification:get' }, (notificationResponse) => {
      if (chrome.runtime.lastError) {
        debugLog('Error loading notification settings:', chrome.runtime.lastError.message);
        return;
      }
      const notificationSettings = notificationResponse?.settings || {};
      renderKickNotificationToggles(channels, notificationSettings);
    });
  });
}

function loadChannels() {
  chrome.runtime.sendMessage({ type: 'streams:list' }, (response) => {
    if (chrome.runtime.lastError) {
      debugLog('Error loading channels:', chrome.runtime.lastError.message);
      return;
    }
    if (response?.payload) {
      const channels = response.payload
        .filter((item) => !item?.platform || item.platform === 'twitch')
        .map((s) => s.username)
        .filter(Boolean);
      renderChips(channels);
    }
  });
}

function loadSettings() {
  chrome.runtime.sendMessage({ type: 'settings:get' }, (res) => {
    if (chrome.runtime.lastError) {
      debugLog('Error loading settings:', chrome.runtime.lastError.message);
      return;
    }
    const s = res?.settings || {};
    
    const muteNotificationsEl = document.getElementById('muteNotifications');
    const hidePreviewsEl = document.getElementById('hidePreviews');
    const pollMinutesEl = document.getElementById('pollMinutes');
    const autoFollowEl = document.getElementById('autoFollow');
    const translationEnabledEl = document.getElementById('translationEnabled');
    const translationProviderEl = document.getElementById('translationProvider');
    const targetLanguageEl = document.getElementById('targetLanguage');
    const customPrefixEl = document.getElementById('customPrefix');
    const useKDisplayEl = document.getElementById('useKDisplay');
    const autoBonusEnabledEl = document.getElementById('autoBonusEnabled');
    const chattersCountEnabledEl = document.getElementById('chattersCountEnabled');
    const sharedChatSourceEnabledEl = document.getElementById('sharedChatSourceEnabled');
    const themeModeEl = document.getElementById('themeMode');
    if (themeModeEl) themeModeEl.value = ['auto', 'light', 'dark'].includes(s.themeMode) ? s.themeMode : 'auto';
    applyThemeMode(s.themeMode);
    const extensionLanguageEl = document.getElementById('extensionLanguage');
    if (extensionLanguageEl) extensionLanguageEl.value = ['zh_TW', 'zh_CN', 'en', 'ja', 'ko'].includes(s.language) ? s.language : 'auto';

    if (muteNotificationsEl) muteNotificationsEl.checked = !!s.muteNotifications;
    if (hidePreviewsEl) hidePreviewsEl.checked = !!s.hidePreviews;
    if (pollMinutesEl) pollMinutesEl.value = Number(s.pollMinutes || 1);
    if (autoFollowEl) autoFollowEl.checked = !!s.autoFollow;
    
    if (translationEnabledEl) {
      translationEnabledEl.checked = !!s.translationEnabled;
    }
    if (translationProviderEl) {
      translationProviderEl.value = s.translationProvider || 'microsoft';
    }
    if (targetLanguageEl) {
      targetLanguageEl.value = [...targetLanguageEl.options].some((o) => o.value === s.targetLanguage) ? s.targetLanguage : 'auto';
    }
    if (customPrefixEl) {
      customPrefixEl.value = migrateLegacyCustomPrefix(s.customPrefix, s.customPrefixRaw);
    }
    const translationDisplayStyleEl = document.getElementById('translationDisplayStyle');
    if (translationDisplayStyleEl) {
      translationDisplayStyleEl.value = ['replace', 'inline'].includes(s.translationDisplayStyle) ? s.translationDisplayStyle : 'replace';
    }
    const translationTranslateBotsEl = document.getElementById('translationTranslateBots');
    if (translationTranslateBotsEl) {
      translationTranslateBotsEl.checked = s.translationTranslateBots === true;
    }
    chatTranslationSettings.inputPreviewManualOff = s.translationInputPreviewManualOff === true;
    chatTranslationSettings.inputPreview = !chatTranslationSettings.inputPreviewManualOff;
    const translationInputPreviewEl = document.getElementById('translationInputPreview');
    if (translationInputPreviewEl) translationInputPreviewEl.checked = proUnlockedState === true && !chatTranslationSettings.inputPreviewManualOff;
    syncTranslationScopeSeg();
    syncTranslationStyleSeg();
    updateTranslationPrefixPreview();
    if (useKDisplayEl) {
      useKDisplayEl.checked = s.useKDisplay === true;
    }
    if (autoBonusEnabledEl) {
      autoBonusEnabledEl.checked = s.autoBonusEnabled !== false;
    }
    if (chattersCountEnabledEl) {
      const chattersDefault = (s.chattersCountEnabled !== false);
      chattersCountEnabledEl.checked = chattersDefault;
      addListenerOnce(chattersCountEnabledEl, 'change', saveSettings, 'chatters');
    }
    if (sharedChatSourceEnabledEl) {
      sharedChatSourceEnabledEl.checked = s.sharedChatSourceEnabled !== false;
      addListenerOnce(sharedChatSourceEnabledEl, 'change', saveSharedChatSourceSetting, 'sharedChat');
    }
    sharedChatSourceEnabledState = s.sharedChatSourceEnabled !== false;

    renderProSummary(s);
    refreshProSection();

    viewerCountSettings.useKDisplay = s.useKDisplay === true;
    
    pollInterval = Number(s.pollMinutes || 1) * 60;
    
    updateManualChannelVisibility(!!s.autoFollow);
  });
  
  
  chrome.storage.local.get(['chatTranslationSettings'], (result) => {
    const translationSettings = result.chatTranslationSettings || {};
    const translationEnabledEl = document.getElementById('translationEnabled');
    const translationProviderEl = document.getElementById('translationProvider');
    const targetLanguageEl = document.getElementById('targetLanguage');
    const customPrefixEl = document.getElementById('customPrefix');
    
    if (translationEnabledEl) {
      translationEnabledEl.checked = translationSettings.enabled !== false;
    }
    if (translationProviderEl) {
      translationProviderEl.value = translationSettings.provider || 'microsoft';
    }
    if (targetLanguageEl) {
      targetLanguageEl.value = [...targetLanguageEl.options].some((o) => o.value === translationSettings.language) ? translationSettings.language : 'auto';
    }
    if (customPrefixEl) {
      customPrefixEl.value = migrateLegacyCustomPrefix(translationSettings.customPrefix, translationSettings.customPrefixRaw);
    }
    const translationDisplayStyleEl2 = document.getElementById('translationDisplayStyle');
    if (translationDisplayStyleEl2 && translationSettings.displayStyle) {
      translationDisplayStyleEl2.value = ['replace', 'inline'].includes(translationSettings.displayStyle) ? translationSettings.displayStyle : 'replace';
    }
    const translationTranslateBotsEl2 = document.getElementById('translationTranslateBots');
    if (translationTranslateBotsEl2) {
      translationTranslateBotsEl2.checked = translationSettings.translateBots === true;
    }
    const translationInputPreviewEl2 = document.getElementById('translationInputPreview');
    if (translationInputPreviewEl2) translationInputPreviewEl2.checked = proUnlockedState === true && translationSettings.inputPreviewManualOff !== true;
    syncTranslationScopeSeg();
    syncTranslationStyleSeg();
    updateTranslationPrefixPreview();
    
    chatTranslationSettings.enabled = translationSettings.enabled !== false;
    chatTranslationSettings.provider = translationSettings.provider || 'microsoft';
    chatTranslationSettings.language = translationSettings.language || 'auto';
    chatTranslationSettings.customPrefix = migrateLegacyCustomPrefix(translationSettings.customPrefix, translationSettings.customPrefixRaw);
    chatTranslationSettings.customPrefixRaw = true;
    chatTranslationSettings.displayStyle = ['replace', 'inline'].includes(translationSettings.displayStyle) ? translationSettings.displayStyle : 'replace';
    chatTranslationSettings.translateBots = translationSettings.translateBots === true;
    chatTranslationSettings.inputPreviewManualOff = translationSettings.inputPreviewManualOff === true;
    chatTranslationSettings.inputPreview = !chatTranslationSettings.inputPreviewManualOff;
    
    chrome.runtime.sendMessage({
      type: 'updateTranslationSettings',
      settings: chatTranslationSettings
    });
    });
}


function updateAllGlobalSettings() {
  const useKDisplayEl = document.getElementById('useKDisplay');
  if (useKDisplayEl) {
    viewerCountSettings.useKDisplay = useKDisplayEl.checked;
  }
  
  const translationEnabledEl = document.getElementById('translationEnabled');
  if (translationEnabledEl) {
    chatTranslationSettings.enabled = translationEnabledEl.checked;
  }
  
  const translationProviderEl = document.getElementById('translationProvider');
  if (translationProviderEl) {
    chatTranslationSettings.provider = translationProviderEl.value;
  }
  
  const targetLanguageEl = document.getElementById('targetLanguage');
  if (targetLanguageEl) {
    chatTranslationSettings.language = targetLanguageEl.value;
  }
  
  const customPrefixEl = document.getElementById('customPrefix');
  if (customPrefixEl) {
    chatTranslationSettings.customPrefix = customPrefixEl.value;
  }
  const translationDisplayStyleEl = document.getElementById('translationDisplayStyle');
  if (translationDisplayStyleEl) {
    chatTranslationSettings.displayStyle = translationDisplayStyleEl.value;
  }
  const translationTranslateBotsEl = document.getElementById('translationTranslateBots');
  if (translationTranslateBotsEl) {
    chatTranslationSettings.translateBots = translationTranslateBotsEl.checked;
  }
  const translationInputPreviewEl = document.getElementById('translationInputPreview');
  if (translationInputPreviewEl && proUnlockedState === true) { chatTranslationSettings.inputPreview = translationInputPreviewEl.checked; chatTranslationSettings.inputPreviewManualOff = !translationInputPreviewEl.checked; }
  
  chrome.runtime.sendMessage({
    type: 'updateTranslationSettings',
    settings: chatTranslationSettings
  });
}

function updateManualChannelVisibility(autoFollowEnabled) {
  const manualSection = document.getElementById('manualChannelSection');
  const notificationSection = document.getElementById('notificationSettingsSection');
  const deleteAllBtn = document.getElementById('deleteAllChannels');
  const body = document.body;
  
  chrome.runtime.sendMessage({ type: 'auth:check' }, (response) => {
    if (chrome.runtime.lastError) {
      debugLog('Error checking auth status in updateManualChannelVisibility:', chrome.runtime.lastError.message);
      return;
    }
    
    const isAuthorized = response?.authorized || false;
    
    if (!isAuthorized) {
      manualSection.style.display = 'none';
      notificationSection.style.display = 'none';
      return;
    }
    
    if (autoFollowEnabled) {
      manualSection.style.display = 'none';
      notificationSection.style.display = 'block';
      body.classList.add('auto-follow-mode');
    } else {
      manualSection.style.display = 'block';
      notificationSection.style.display = 'block';
      body.classList.remove('auto-follow-mode');
      if (deleteAllBtn) {
        deleteAllBtn.style.display = 'block';
      }
    }
  });
}

function loadNotificationSettings() {
}


function updateAuthHintText(authInfo = {}) {
  const authHelpBox = document.getElementById('authorizeHelpBox');
  const authHelpText = document.getElementById('authorizeHelpText');
  if (!authHelpText) return;

  const isBlocked = !!authInfo?.needsManualLogin;
  const key = isBlocked ? 'authNeedsManualReloginHelp' : 'authorizeHelp';
  authHelpText.textContent = t(key) || '';
  if (authHelpBox) {
    authHelpBox.classList.toggle('auth-help-warning', isBlocked);
  }
}

function updateAuthStatus(isAuthorized, authInfo = null) {
  const authSection = document.getElementById('authSection');
  const authPending = document.getElementById('authPending');
  const manualChannelSection = document.getElementById('manualChannelSection');
  const autoTrackingSection = document.getElementById('autoTrackingSection');
  const notificationSettingsSection = document.getElementById('notificationSettingsSection');
  const translationSection = document.getElementById('translationSection');
  const backupSection = document.getElementById('backupSection');
  const autoFollowCheckbox = document.getElementById('autoFollow');
  const settingsStatusBar = document.getElementById('settingsStatusBar');
  
  if (isAuthorized) {
    document.body.classList.remove('unauthorized');
    authSection.classList.add('hidden');
    autoTrackingSection.style.display = 'block';
    notificationSettingsSection.style.display = 'block';
    if (translationSection) translationSection.style.display = 'block';
    if (backupSection) backupSection.style.display = 'block';
    if (settingsStatusBar) settingsStatusBar.style.display = 'flex';
    chrome.runtime.sendMessage({ type: 'settings:get' }, (res) => {
      const s = res?.settings || {};
      const autoFollowEnabled = !!s.autoFollow;
      if (autoFollowCheckbox) autoFollowCheckbox.checked = autoFollowEnabled;
      if (autoFollowEnabled) {
        manualChannelSection.style.display = 'none';
        document.body.classList.add('auto-follow-mode');
      } else {
        manualChannelSection.style.display = 'block';
        document.body.classList.remove('auto-follow-mode');
      }
    });
  } else {
    document.body.classList.add('unauthorized');
    authSection.classList.remove('hidden');
    authPending.classList.remove('hidden');
    manualChannelSection.style.display = 'none';
    autoTrackingSection.style.display = 'none';
    notificationSettingsSection.style.display = 'block';
    if (translationSection) translationSection.style.display = 'block';
    if (backupSection) backupSection.style.display = 'none';
    if (settingsStatusBar) settingsStatusBar.style.display = 'flex';
    updateAuthHintText(authInfo || {});
  }
}

function checkAuthStatus() {
  chrome.runtime.sendMessage({ type: 'auth:check' }, (response) => {
    if (chrome.runtime.lastError) {
      debugLog('Error checking auth status:', chrome.runtime.lastError.message);
      return;
    }
    updateAuthStatus(response?.authorized || false, response || {});
  });
}

function toggleOfflineSection(event) {
  const header = event.currentTarget;
  const content = header.nextElementSibling;
  const toggle = header.querySelector('.offline-toggle');
  
  if (content.classList.contains('collapsed')) {
    content.classList.remove('collapsed');
    toggle.textContent = '▲';
  } else {
    content.classList.add('collapsed');
    toggle.textContent = '▼';
  }
}

let proCheckoutUrlState = '';
let proBindNowInFlight = false;

function renderProBindError(bindError) {
  const errorEl = document.getElementById('proBindError');
  if (!errorEl) return;
  const detail = typeof bindError === 'string' ? bindError.trim() : '';
  errorEl.hidden = !detail;
  errorEl.textContent = detail ? t('proBindFailed', [detail]) : '';
}

function showProMessage(text, isError = false) {
  const el = document.getElementById('proMessage');
  if (!el) return;
  if (!text) {
    el.hidden = true;
    el.textContent = '';
    return;
  }
  el.hidden = false;
  el.textContent = text;
  el.classList.toggle('is-error', !!isError);
}

function renderProSummary(s) {
  const el = document.getElementById('proSummaryText');
  if (!el) return;
  if (!proUnlockedState) {
    el.textContent = '';
    return;
  }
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
  const parts = [];
  parts.push(featuresOn > 0 ? t('proSummaryFeatures', [String(featuresOn)]) : t('proSummaryNone'));
  if (exceptions > 0) parts.push(t('proSummaryExceptions', [String(exceptions)]));
  el.textContent = parts.join(' · ');
}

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

function refreshProSection() {
  if (!proStatusResolved) {
    const statusTextEl = document.getElementById('proStatusText');
    if (statusTextEl?.parentElement) statusTextEl.parentElement.hidden = true;
    const licenseRowEl = document.getElementById('proLicenseRow');
    if (licenseRowEl) licenseRowEl.hidden = true;
  }
  chrome.runtime.sendMessage({ type: 'pro:status' }, (res) => {
    if (chrome.runtime.lastError) {
      proStatusResolved = false;
      applyPopupLock(proUnlockedState, false);
      armProCheckFallback();
      refreshAllBindGates();
      return;
    }
    const unlocked = res?.unlocked === true;
    if (!unlocked && res?.restorePending === true) {
      proStatusResolved = false;
      applyPopupLock(proUnlockedState, false);
      armProCheckFallback();
      refreshAllBindGates();
      return;
    }
    proStatusResolved = true;
    proCheckFallbackCount = 0;
    proCheckFallbackExhausted = false;
    proBindingExistsState = res?.bindingExists === true;
    proUnlockedState = unlocked; applyPopupLock(unlocked, true); if(typeof applyCustomFont==="function")applyCustomFont();
    syncTranslationScopeSeg();
    proCheckoutUrlState = res?.checkoutUrl || '';
    const badge = document.getElementById('proBadge');
    const statusText = document.getElementById('proStatusText');
    const licenseRow = document.getElementById('proLicenseRow');
    const unlockedRow = document.getElementById('proUnlockedRow');
    const buyRow = document.getElementById('proBuyRow');
    if (badge) badge.hidden = unlocked;
    const syncBadge = document.getElementById('proBadgeSync');
    if (syncBadge) syncBadge.hidden = unlocked;
    if (statusText) {
      statusText.textContent = t('proLockedNote');
      statusText.parentElement.hidden = unlocked;
    }
    if (licenseRow) licenseRow.hidden = true;
    if (unlockedRow) unlockedRow.hidden = !unlocked;
    const driveBound = res?.driveBound === true;
    const driveSignedIn = res?.driveSignedIn === true;
    const deactivateWrap = document.getElementById('proDeactivateWrap');
    if (deactivateWrap) deactivateWrap.hidden = !(unlocked && !driveBound);
    const boundText = document.getElementById('proBoundText');
    if (boundText) {
      boundText.textContent = driveBound ? t('proBoundYes') : t('proBoundNo');
      boundText.classList.toggle('pro-bound-no', !driveBound);
      boundText.hidden = !unlocked;
    }
    const bindNowBtn = document.getElementById('proBindNowBtn');
    if (bindNowBtn) {
      bindNowBtn.hidden = !(unlocked && !driveBound && driveSignedIn);
      if (!proBindNowInFlight) {
        bindNowBtn.disabled = false;
        bindNowBtn.textContent = t('proBindNowBtn');
      }
    }
    const bindStatusNote = document.getElementById('proBindStatusNote');
    if (bindStatusNote) {
      const showSkippedNote = unlocked && !driveBound && !driveSignedIn;
      bindStatusNote.hidden = !showSkippedNote;
      bindStatusNote.textContent = showSkippedNote ? t('proBindSkippedNote') : '';
    }
    renderProBindError(unlocked && !driveBound ? res?.bindError : '');
    if (unlocked && res?.restored === true) {
      showProMessage(t('proAutoRestored'));
    } else if (!unlocked) {
      showProMessage('');
    }
    if (unlocked) {
      const gate = document.getElementById('proBindGate');
      const note = document.getElementById('proBindNote');
      if (gate) gate.hidden = true;
      if (note) note.hidden = true;
    }
    refreshAllBindGates();
    if (buyRow) buyRow.hidden = unlocked || !proCheckoutUrlState;
    const openPageBtn = document.getElementById('proOpenPageBtn');
    if (openPageBtn) openPageBtn.hidden = !unlocked;
    if (unlocked) {
      chrome.runtime.sendMessage({ type: 'settings:get' }, (sres) => {
        if (!chrome.runtime.lastError) renderProSummary(sres?.settings || {});
      });
    } else {
      renderProSummary({});
    }
  });
}

function fillProSchedules(root) {
  const spans = Array.from((root || document).querySelectorAll('[data-pro-schedule]'));
  if (!spans.length) return;
  chrome.runtime.sendMessage({ type: 'pro:status' }, (res) => {
    if (chrome.runtime.lastError || res?.unlocked !== true) return;
    spans.forEach((span) => {
      const login = span.getAttribute('data-pro-schedule');
      if (!login || span.dataset.filled) return;
      chrome.runtime.sendMessage({ type: 'schedule:get', username: login }, (schedRes) => {
        if (chrome.runtime.lastError || !schedRes?.ok) return;
        if (!schedRes.nextStart) {
          if (schedRes.patternText) {
            span.dataset.filled = '1';
            span.textContent = schedRes.patternText;
          }
          return;
        }
        span.dataset.filled = '1';
        const when = new Date(schedRes.nextStart);
        if (Number.isNaN(when.getTime())) return;
        const label = when.toLocaleString(uiLocaleTag(), {
          month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false
        });
        span.textContent = t('nextStreamAt', [label]);
      });
    });
  });
}

let proFollowersRequestKey = '';
let proFollowersRequestAt = 0;
function fillProFollowers(root) {
  const spans = Array.from((root || document).querySelectorAll('[data-pro-follower]'));
  if (!spans.length) return;
  const emptySpans = spans.filter((span) => !span.textContent.trim());
  if (!emptySpans.length) return;
  const logins = [...new Set(emptySpans.map((span) => span.getAttribute('data-pro-follower')).filter(Boolean))];
  const requestKey = logins.slice().sort().join(',');
  const now = Date.now();
  if (requestKey === proFollowersRequestKey && now - proFollowersRequestAt < 5000) return;
  proFollowersRequestKey = requestKey;
  proFollowersRequestAt = now;
  chrome.runtime.sendMessage({ type: 'followers:get', logins }, (res) => {
    if (chrome.runtime.lastError || !res?.ok) return;
    const followers = res.followers || {};
    emptySpans.forEach((span) => {
      const info = followers[span.getAttribute('data-pro-follower')];
      if (!info || info.total === null || info.total === undefined) return;
      span.textContent = `${t('proFollowerTotal')} ${Number(info.total).toLocaleString(uiLocaleTag())}`;
    });
  });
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
function applyPopupLock(unlocked, definitive) {
  proUnlockedState = unlocked === true;
  if (definitive) {
    try { if (proUnlockedState) localStorage.setItem('tsn_pro_unlocked', '1'); else localStorage.removeItem('tsn_pro_unlocked'); } catch (_) {}
    document.documentElement.classList.toggle('pro-known-unlocked', proUnlockedState);
  }
  document.getElementById('insightsMain')?.classList.toggle('insights-grayed', !proUnlockedState);
  document.getElementById('clipsMain')?.classList.toggle('insights-grayed', !proUnlockedState);
  document.getElementById('scheduleMain')?.classList.toggle('schedule-grayed', !proUnlockedState);
  const io = document.getElementById('insightsOverlay'); if (io) io.hidden = proUnlockedState || scheduleSubTab !== 'stats';
  const co = document.getElementById('clipsOverlay'); if (co) co.hidden = proUnlockedState || scheduleSubTab !== 'clips';
  const so = document.getElementById('scheduleOverlay'); if (so) so.hidden = proUnlockedState || (scheduleSubTab !== 'official' && scheduleSubTab !== 'typical');
  const container = document.getElementById('scheduleContainer');
  if (container) { container.classList.toggle('schedule-noscroll', !proUnlockedState); if (!proUnlockedState) container.scrollTop = 0; }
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
    try { chrome.storage.local.set({ tsn_clips_sort: clipsSortMode }).catch(() => {}); } catch (_) {}
    syncClipsWeekNav();
    if (popupInsightsData) renderClipsWeekly();
    loadInsights();
  });
});
function sortVisibleClips(list) {
  const created = (clip) => Date.parse(clip?.createdAt || clip?.created_at || '') || 0;
  return list.sort((a, b) => clipsSortMode === 'new'
    ? (created(b) - created(a)) || (Number(b.views || 0) - Number(a.views || 0))
    : (Number(b.views || 0) - Number(a.views || 0)) || (created(b) - created(a)));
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
  const definitive = !!res && res.ok !== false;
  const unlocked = definitive ? res.unlocked === true : proUnlockedState;
  applyPopupLock(unlocked, definitive);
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
    const W = 368;
    const H = 132;
    const PAD_L = 34;
    const PAD_R = 10;
    const PAD_T = 18;
    const PAD_B = 8;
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
    const barW = rangeDays <= 14 ? Math.min(30, slot * 0.52) : Math.min(56, slot * 0.55);
    const cxOf = (dI) => PAD_L + slot * dI + slot / 2;
    const trendBarPath = (x, y, w, h, r) => {
      const rr = Math.max(0, Math.min(r, w / 2, h));
      return `M ${x} ${y + h} L ${x} ${y + rr} Q ${x} ${y} ${x + rr} ${y} L ${x + w - rr} ${y} Q ${x + w} ${y} ${x + w} ${y + rr} L ${x + w} ${y + h} Z`;
    };

    let svgInner = '';
    [0.25, 0.5, 0.75, 1].forEach((f) => {
      const gy = y(yMax * f);
      svgInner += `<line x1="${PAD_L}" y1="${gy}" x2="${W - PAD_R}" y2="${gy}" class="trend-grid"/>`
        + (hasRangeData ? `<text x="${PAD_L - 5}" y="${gy + 3}" text-anchor="end" class="trend-axis">${fmtK(Math.round(yMax * f))}</text>` : '');
    });
    svgInner += `<line x1="${PAD_L}" y1="${PAD_T + ih}" x2="${W - PAD_R}" y2="${PAD_T + ih}" class="trend-baseline"/>`;
    if (!hasRangeData) {
      svgInner += `<text x="${PAD_L + iw / 2}" y="${PAD_T + ih / 2}" text-anchor="middle" dominant-baseline="middle" class="trend-no-data">${t('proInsightsNoDataDay')}</text>`;
    }
    days.forEach((d, dI) => {
      const cx = cxOf(dI);
      if (d.peak > 0) {
        const by = y(d.peak);
        svgInner += `<path class="trend-bar" data-day="${dI}" d="${trendBarPath(cx - barW / 2, by, barW, PAD_T + ih - by, Math.min(10, barW / 2))}"/>`;
      } else {
        svgInner += `<path class="trend-bar-empty" data-day="${dI}" d="${trendBarPath(cx - barW / 2, PAD_T + ih - 4, barW, 4, 2)}"/>`;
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
      frac: d.peak > 0 ? d.peak / yMax : 4 / ih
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
    const skelHeights = [52, 40, 68, 80, 46, 58, 64];
    const skelSlot = 324 / skelCount;
    const skelBarW = Math.min(26, skelSlot * 0.52);
    const skelBars = Array.from({ length: skelCount }, (_, i) => {
      const h = skelHeights[i % skelHeights.length];
      const cx = 34 + skelSlot * i + skelSlot / 2;
      return `<rect x="${(cx - skelBarW / 2).toFixed(1)}" y="${124 - h}" width="${skelBarW}" height="${h}" rx="${Math.min(5, skelBarW / 2)}" fill="var(--bg-tertiary)"/>`;
    }).join('');
    wrap.innerHTML = '<svg viewBox="0 0 368 132" xmlns="http://www.w3.org/2000/svg" role="img">'
      + skelBars
      + '<line x1="34" y1="124" x2="358" y2="124" stroke="var(--border-medium)"/>'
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

const CLIPS_BATCH_SIZE = 20;
let clipsPendingClips = [];
let clipsRenderedCount = 0;
let clipsRenderKey = '';
let clipsInfiniteObserver = null;
let clipsAppending = false;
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
function appendNextClipsBatch(body, targetCount = CLIPS_BATCH_SIZE) {
  if (!body || clipsAppending) return;
  if (clipsRenderedCount >= clipsPendingClips.length) return;
  clipsAppending = true;
  disconnectClipsInfinite();
  try {
    const end = Math.min(clipsPendingClips.length, clipsRenderedCount + Math.max(CLIPS_BATCH_SIZE, targetCount));
    const fragment = document.createDocumentFragment();
    clipsPendingClips.slice(clipsRenderedCount, end).forEach((clip) => {
      fragment.appendChild(createClipCard(clip));
    });
    clipsRenderedCount = end;
    body.appendChild(fragment);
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
  const text = document.createElement('div');
  text.className = 'clips-loading-text';
  text.textContent = t('loading');
  body.appendChild(text);
  [100, 100, 100].forEach((w) => {
    const bar = document.createElement('div');
    bar.className = 'insights-skeleton-bar';
    bar.style.width = `${w}%`;
    bar.style.height = '98px';
    bar.style.borderRadius = '16px';
    body.appendChild(bar);
  });
}
function renderClipsWeekly() {
  bindClipPreviewCleanup();
  hideClipHoverPreviews();
  const body = document.getElementById('clipsWeeklyBody');
  if (!body) return;
  disconnectClipsInfinite();
  body.textContent = '';
  if (!popupInsightsData) {
    renderClipsLoading(body);
    return;
  }
  syncClipsWeekNav();
  syncClipsExcludedInfo();
  const clipsWeek = popupInsightsData?.clipsWeek || {};
  const clipsStartMs = Number((clipsSortMode === 'new' ? clipsWeek.latestStart : clipsWeek.weekStart) || 0);
  const clipsEndMs = Number((clipsSortMode === 'new' ? clipsWeek.latestEnd : clipsWeek.weekEnd) || 0);
  const clipsSource = clipsSortMode === 'new' ? popupInsightsData?.clipsLatest : popupInsightsData?.clips;
  const clips = (Array.isArray(clipsSource) ? clipsSource : [])
    .filter((clip) => {
      const createdMs = Date.parse(clip?.createdAt || clip?.created_at || '');
      return Number.isFinite(createdMs) && (!clipsStartMs || (createdMs >= clipsStartMs && createdMs <= clipsEndMs));
    });
  if (!clips.length && (clipsSortMode === 'new' ? clipsWeek.latestLoading : clipsWeek.loading)) {
    renderClipsLoading(body);
    return;
  }
  const rangeClips = clips;
  syncClipsStreamerOptions(rangeClips);
  if (!clips.length) {
    const empty = document.createElement('div');
    empty.className = 'insights-empty';
    empty.textContent = (clipsStreamerFilter || clipsSearchQuery || clipsExcludedCount()) ? t('clipsSearchNoResults') : t('proClipsEmpty');
    body.appendChild(empty);
    return;
  }
  const visibleClips = sortVisibleClips(rangeClips.filter((clip) =>
    !clipsExcluded[clipsStreamerKey(clip)] &&
    (!clipsStreamerFilter || clipsStreamerKey(clip) === clipsStreamerFilter) &&
    (!clipsSearchQuery || `${clip.title || ''} ${clip.name || ''} ${clip.login || ''}`.toLowerCase().includes(clipsSearchQuery))));
  if (!visibleClips.length) {
    const empty = document.createElement('div');
    empty.className = 'insights-empty';
    empty.textContent = (clipsStreamerFilter || clipsSearchQuery || clipsExcludedCount()) ? t('clipsSearchNoResults') : t('proClipsEmpty');
    body.appendChild(empty);
    return;
  }
  const renderKey = [clipsOffsetWeeks, clipsStreamerFilter, clipsSearchQuery, clipsSortMode, clipsLatestRange, Object.keys(clipsExcluded).sort().join(',')].join('|');
  const preserveCount = renderKey === clipsRenderKey ? clipsRenderedCount : 0;
  clipsRenderKey = renderKey;
  clipsPendingClips = visibleClips;
  clipsRenderedCount = 0;
  appendNextClipsBatch(body, Math.max(CLIPS_BATCH_SIZE, preserveCount));
}
function createClipCard(clip) {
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
    row.addEventListener('click', () => {
      if (clip.url) chrome.tabs.create({ url: clip.url });
    });
    return row;
}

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
    const definitive = !chrome.runtime.lastError && !!res;
    const unlocked = definitive ? res.unlocked === true : proUnlockedState;
    main.hidden = false;
    applyPopupLock(unlocked, definitive);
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

setInterval(() => {
  if (document.body.dataset.activeTab === 'schedule' && scheduleSubTab === 'clips' && (clipsSortMode === 'new' ? popupInsightsData?.clipsWeek?.latestLoading : popupInsightsData?.clipsWeek?.loading) && !((clipsSortMode === 'new' ? popupInsightsData.clipsLatest : popupInsightsData.clips) || []).length) loadInsights();
}, 3000);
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

function bindProSection() {
  const activateBtn = document.getElementById('proActivateBtn');
  const bindNowBtn = document.getElementById('proBindNowBtn');
  const deactivateBtn = document.getElementById('proDeactivateBtn');
  const buyBtn = document.getElementById('proBuyBtn');
  const keyInput = document.getElementById('proLicenseKey');
  if (keyInput) keyInput.placeholder = t('proLicenseKeyPlaceholder');

  const doActivate = () => {
    const key = keyInput?.value?.trim() || '';
    if (!key) {
      showProMessage(t('proInvalidKey'), true);
      return;
    }
    if (activateBtn) activateBtn.disabled = true;
    chrome.runtime.sendMessage({ type: 'pro:activate', key }, (res) => {
      if (activateBtn) activateBtn.disabled = false;
      if (chrome.runtime.lastError || !res?.ok) {
        const err = res?.error || 'network';
        const keyByError = {
          invalid: 'proInvalidKey',
          disabled: 'proDisabledKey',
          limit: 'proLimitReached',
          network: 'proNetworkError',
          not_configured: 'proNotConfigured',
          empty: 'proInvalidKey'
        };
        showProMessage(t(keyByError[err] || 'proNetworkError'), true);
        if (err === 'limit') openProResetPage(key);
        return;
      }
      showProMessage('');
      if (keyInput) keyInput.value = '';
      refreshProSection();
    });
  };
  if (activateBtn) activateBtn.addEventListener('click', doActivate);
  if (bindNowBtn) {
    bindNowBtn.addEventListener('click', () => {
      if (proBindNowInFlight) return;
      proBindNowInFlight = true;
      bindNowBtn.disabled = true;
      bindNowBtn.textContent = t('proBindingNow');
      chrome.runtime.sendMessage({ type: 'pro:bindNow' }, (res) => {
        proBindNowInFlight = false;
        bindNowBtn.disabled = false;
        bindNowBtn.textContent = t('proBindNowBtn');
        if (chrome.runtime.lastError) {
          renderProBindError(chrome.runtime.lastError.message || 'network');
        } else if (res?.driveBound !== true && res?.bindError) {
          renderProBindError(res.bindError);
        }
        refreshProSection();
        if (typeof window.refreshDriveAuthUI === 'function') window.refreshDriveAuthUI();
      });
    });
  }
  if (keyInput) {
    keyInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') doActivate();
    });
  }
  if (deactivateBtn) {
    deactivateBtn.addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: 'pro:getKeyForDeactivate' }, (res) => {
        const box = document.getElementById('proDeactivateConfirm');
        const keyText = document.getElementById('proDeactivateKeyText');
        const check = document.getElementById('proDeactivateBackupCheck');
        const confirmBtn = document.getElementById('proDeactivateConfirmBtn');
        if (!box || !keyText) return;
        keyText.dataset.key = res?.key || '';
        keyText.textContent = '••••-••••-••••-••••';
        const toggleBtn = document.getElementById('proDeactivateToggleBtn');
        if (toggleBtn) {
          toggleBtn.dataset.shown = '0';
          const toggleLabel = toggleBtn.querySelector('span');
          if (toggleLabel) toggleLabel.textContent = t('proDeactivateShowKey');
        }
        if (check) { check.checked = false; check.disabled = true; }
        const backupHint = document.getElementById('proDeactivateBackupHint');
        if (backupHint) backupHint.hidden = false;
        if (confirmBtn) confirmBtn.disabled = true;
        box.hidden = false;
      });
    });
  }
  const deactivateToggleBtn = document.getElementById('proDeactivateToggleBtn');
  if (deactivateToggleBtn) {
    deactivateToggleBtn.addEventListener('click', () => {
      const keyText = document.getElementById('proDeactivateKeyText');
      const label = deactivateToggleBtn.querySelector('span');
      const shown = deactivateToggleBtn.dataset.shown === '1';
      deactivateToggleBtn.dataset.shown = shown ? '0' : '1';
      if (keyText) keyText.textContent = shown ? '••••-••••-••••-••••' : (keyText.dataset.key || '');
      if (!shown) {
        const check = document.getElementById('proDeactivateBackupCheck');
        if (check) check.disabled = false;
        const backupHint = document.getElementById('proDeactivateBackupHint');
        if (backupHint) backupHint.hidden = true;
      }
      if (label) label.textContent = t(shown ? 'proDeactivateShowKey' : 'proDeactivateHideKey');
    });
  }
  const deactivateCopyBtn = document.getElementById('proDeactivateCopyBtn');
  if (deactivateCopyBtn) {
    deactivateCopyBtn.addEventListener('click', async () => {
      const keyText = document.getElementById('proDeactivateKeyText');
      const label = deactivateCopyBtn.querySelector('span');
      try { await navigator.clipboard.writeText(keyText?.dataset.key || keyText?.textContent || ''); } catch (_) {}
      const check = document.getElementById('proDeactivateBackupCheck');
      if (check) check.disabled = false;
      const backupHint = document.getElementById('proDeactivateBackupHint');
      if (backupHint) backupHint.hidden = true;
      if (label) {
        const original = label.textContent;
        label.textContent = t('proDeactivateCopied');
        setTimeout(() => { label.textContent = original; }, 1500);
      }
    });
  }
  const deactivateCheck = document.getElementById('proDeactivateBackupCheck');
  if (deactivateCheck) {
    deactivateCheck.addEventListener('change', () => {
      const confirmBtn = document.getElementById('proDeactivateConfirmBtn');
      if (confirmBtn) confirmBtn.disabled = !deactivateCheck.checked;
    });
  }
  const deactivateCancelBtn = document.getElementById('proDeactivateCancelBtn');
  if (deactivateCancelBtn) {
    deactivateCancelBtn.addEventListener('click', () => {
      const box = document.getElementById('proDeactivateConfirm');
      if (box) box.hidden = true;
    });
  }
  const deactivateConfirmBtn = document.getElementById('proDeactivateConfirmBtn');
  if (deactivateConfirmBtn) {
    deactivateConfirmBtn.addEventListener('click', () => {
      const box = document.getElementById('proDeactivateConfirm');
      if (box) box.hidden = true;
      chrome.runtime.sendMessage({ type: 'pro:deactivate' }, () => {
        showProMessage('');
        refreshProSection();
      });
    });
  }
  if (buyBtn) {
    buyBtn.addEventListener('click', () => {
      if (proCheckoutUrlState) chrome.tabs.create({ url: proCheckoutUrlState });
    });
  }
  const openPageBtn = document.getElementById('proOpenPageBtn');
  if (openPageBtn) {
    openPageBtn.addEventListener('click', () => {
      chrome.tabs.create({ url: chrome.runtime.getURL('options.html?section=pro-notify') });
    });
  }
  refreshProSection();
}

function saveSettings() {
  const muteNotificationsEl = document.getElementById('muteNotifications');
  const hidePreviewsEl = document.getElementById('hidePreviews');
  const pollMinutesEl = document.getElementById('pollMinutes');
  const autoFollowEl = document.getElementById('autoFollow');
  const translationEnabledEl = document.getElementById('translationEnabled');
  const translationProviderEl = document.getElementById('translationProvider');
  const targetLanguageEl = document.getElementById('targetLanguage');
  const customPrefixEl = document.getElementById('customPrefix');
  const translationDisplayStyleEl = document.getElementById('translationDisplayStyle');
  const translationTranslateBotsEl = document.getElementById('translationTranslateBots');
  const translationInputPreviewEl = document.getElementById('translationInputPreview');
  const useKDisplayEl = document.getElementById('useKDisplay');
  const autoBonusEnabledEl = document.getElementById('autoBonusEnabled');
  const chattersCountEnabledEl = document.getElementById('chattersCountEnabled');
  const sharedChatSourceEnabledEl = document.getElementById('sharedChatSourceEnabled');
  const themeModeEl = document.getElementById('themeMode');
  const extensionLanguageEl = document.getElementById('extensionLanguage');

  const settings = {
    muteNotifications: muteNotificationsEl ? muteNotificationsEl.checked : false,
    hidePreviews: hidePreviewsEl ? hidePreviewsEl.checked : false,
    pollMinutes: pollMinutesEl ? Math.min(5, Math.max(0.5, Math.round((Number(pollMinutesEl.value) || 1) * 2) / 2)) : 1,
    autoFollow: autoFollowEl ? autoFollowEl.checked : false,
    translationEnabled: translationEnabledEl ? translationEnabledEl.checked : chatTranslationSettings.enabled === true,
    translationProvider: translationProviderEl ? translationProviderEl.value : (chatTranslationSettings.provider || 'microsoft'),
    targetLanguage: targetLanguageEl ? targetLanguageEl.value : (chatTranslationSettings.language || 'auto'),
    customPrefix: customPrefixEl ? customPrefixEl.value : (chatTranslationSettings.customPrefix || ''),
    customPrefixRaw: true,
    translationDisplayStyle: translationDisplayStyleEl ? translationDisplayStyleEl.value : (chatTranslationSettings.displayStyle || 'replace'),
    translationTranslateBots: translationTranslateBotsEl ? translationTranslateBotsEl.checked : chatTranslationSettings.translateBots === true,
    translationInputPreview: translationInputPreviewEl && proUnlockedState === true ? translationInputPreviewEl.checked : chatTranslationSettings.inputPreviewManualOff !== true,
    translationInputPreviewManualOff: translationInputPreviewEl && proUnlockedState === true ? !translationInputPreviewEl.checked : chatTranslationSettings.inputPreviewManualOff === true,
    useKDisplay: useKDisplayEl ? useKDisplayEl.checked : false,
    autoBonusEnabled: autoBonusEnabledEl ? autoBonusEnabledEl.checked : true,
    chattersCountEnabled: chattersCountEnabledEl ? chattersCountEnabledEl.checked : false,
    sharedChatSourceEnabled: sharedChatSourceEnabledEl
      ? sharedChatSourceEnabledEl.checked
      : sharedChatSourceEnabledState === true,
    themeMode: themeModeEl ? themeModeEl.value : currentThemeMode,
    language: extensionLanguageEl ? extensionLanguageEl.value : currentLanguage,
  };
  applyThemeMode(settings.themeMode);
  if (settings.language !== currentLanguage) applyLanguage(settings.language);
  
  viewerCountSettings.useKDisplay = settings.useKDisplay;
  chatTranslationSettings.enabled = settings.translationEnabled;
  chatTranslationSettings.provider = settings.translationProvider;
  chatTranslationSettings.language = settings.targetLanguage;
  chatTranslationSettings.customPrefix = settings.customPrefix;
  chatTranslationSettings.customPrefixRaw = true;
  chatTranslationSettings.displayStyle = settings.translationDisplayStyle;
  chatTranslationSettings.translateBots = settings.translationTranslateBots === true;
  chatTranslationSettings.inputPreviewManualOff = settings.translationInputPreviewManualOff === true;
  chatTranslationSettings.inputPreview = !chatTranslationSettings.inputPreviewManualOff;
  
  pollInterval = settings.pollMinutes * 60;
  
  updateManualChannelVisibility(settings.autoFollow);
  
  chrome.runtime.sendMessage({ type: 'settings:save', settings }, (response) => {
    if (chrome.runtime.lastError) {
      debugLog('Error saving settings:', chrome.runtime.lastError.message);
      return;
    }
    if (response?.ok) {
      sharedChatSourceEnabledState = settings.sharedChatSourceEnabled === true;
      debugLog(t('settingsAutoSaved'));
      
      

      chrome.storage.local.set({
        chatTranslationSettings: {
          enabled: settings.translationEnabled,
          provider: settings.translationProvider,
          language: settings.targetLanguage,
          customPrefix: settings.customPrefix,
          customPrefixRaw: true,
          displayStyle: settings.translationDisplayStyle,
          translateBots: settings.translationTranslateBots === true,
          inputPreview: settings.translationInputPreviewManualOff !== true,
          inputPreviewManualOff: settings.translationInputPreviewManualOff === true
        }
      }).catch(() => {});
      
      chrome.runtime.sendMessage({
        type: 'updateTranslationSettings',
        settings: chatTranslationSettings
      });
      chrome.runtime.sendMessage({
        type: 'updateSharedChatSourceSettings',
        settings: {
          enabled: settings.sharedChatSourceEnabled === true
        }
      });
      
      if (settings.autoFollow) {
        debugLog('Auto-follow enabled, triggering immediate fetch...');
        chrome.runtime.sendMessage({ type: 'test:autoFollow' }, (fetchResponse) => {
          if (chrome.runtime.lastError) {
            debugLog('Error triggering auto-follow after settings save:', chrome.runtime.lastError.message);
          } else if (fetchResponse?.ok) {
            debugLog('Auto-follow triggered successfully after settings save');
            loadChannels();
            
            const currentTab = document.querySelector('.tab-btn.active');
            if (currentTab && currentTab.id === 'channelsTab') {
              renderChannelsList();
            }
          } else {
            debugLog('Auto-follow failed after settings save:', fetchResponse?.error);
          }
        });
      } else {
        chrome.runtime.sendMessage({ type: 'streams:list' }, async (res2) => {
          if (!chrome.runtime.lastError && res2?.payload) {
            const settingsRes = await new Promise((resolve) => {
              chrome.runtime.sendMessage({ type: 'settings:get' }, (res) => {
                resolve(res);
              });
            });
            await renderStreamList(res2.payload, settingsRes?.settings || {});
          }
        });
      }
    }
  });
}

function saveSharedChatSourceSetting() {
  const sharedChatSourceEnabledEl = document.getElementById('sharedChatSourceEnabled');
  const enabled = sharedChatSourceEnabledEl ? sharedChatSourceEnabledEl.checked === true : false;
  sharedChatSourceEnabledState = enabled;

  chrome.runtime.sendMessage({ type: 'settings:get' }, (res) => {
    if (chrome.runtime.lastError) {
      debugLog('Error loading settings for shared chat source:', chrome.runtime.lastError.message);
      return;
    }

    const nextSettings = {
      ...(res?.settings || {}),
      sharedChatSourceEnabled: enabled
    };

    chrome.runtime.sendMessage({ type: 'settings:save', settings: nextSettings }, (saveRes) => {
      if (chrome.runtime.lastError) {
        debugLog('Error saving shared chat source setting:', chrome.runtime.lastError.message);
        return;
      }
      if (!saveRes?.ok) {
        debugLog('Failed to save shared chat source setting:', saveRes?.error);
      }
    });
  });

  chrome.runtime.sendMessage({
    type: 'updateSharedChatSourceSettings',
    settings: { enabled }
  });
}

function showStatus() {}

function smallAvatarUrl(url) {
  if (!url) return url;
  return String(url).replace(/-profile_image-\d+x\d+\./, '-profile_image-70x70.').replace(/\/300x300\//, '/70x70/');
}

function getPreviewUrl(username, width = 320, height = 180) {
  const login = String(username || '').toLowerCase();
  return `https://static-cdn.jtvnw.net/previews-ttv/live_user_${login}-${width}x${height}.jpg`;
}

function formatTwitchThumbnailUrl(template, width, height) {
  if (!template) return '';
  return String(template)
    .replace(/%\{width\}/g, String(width))
    .replace(/%\{height\}/g, String(height))
    .replace(/\{width\}/g, String(width))
    .replace(/\{height\}/g, String(height));
}

function isVodFromToday(vod) {
  if (!vod?.created_at) return false;
  const created = new Date(vod.created_at);
  if (Number.isNaN(created.getTime())) return false;
  return created.toDateString() === new Date().toDateString();
}

function getVodChannelLogin(vod, channelLogin) {
  return String(channelLogin || vod?.user_login || vod?.user_name || '').toLowerCase();
}

function getVodThumbnailCandidates(vod, channelLogin, width = 320, height = 180) {
  const login = getVodChannelLogin(vod, channelLogin);
  const candidates = [];

  if (login && isVodFromToday(vod)) {
    const created = vod?.created_at ? new Date(vod.created_at) : null;
    const ts = created && !Number.isNaN(created.getTime())
      ? Math.floor(created.getTime() / 1000)
      : Math.floor(Date.now() / 1000);
    candidates.push(`${getPreviewUrl(login, width, height)}?t=${ts}`);
    candidates.push(`${getPreviewUrl(login, width, height)}?t=${Date.now()}`);
  }

  const apiThumb = formatTwitchThumbnailUrl(vod?.thumbnail_url, width, height);
  if (apiThumb) candidates.push(apiThumb);
  const apiThumbLarge = formatTwitchThumbnailUrl(vod?.thumbnail_url, 640, 360);
  if (apiThumbLarge && apiThumbLarge !== apiThumb) candidates.push(apiThumbLarge);

  if (vod?.id) {
    const vodId = String(vod.id).replace(/^v/, '');
    candidates.push(`https://static-cdn.jtvnw.net/previews-ttv/vod_${vodId}-${width}x${height}.jpg`);
    candidates.push(`https://static-cdn.jtvnw.net/previews-ttv/vod_${vodId}-640x360.jpg`);
  }

  if (login) {
    candidates.push(getPreviewUrl(login, width, height));
  }

  return [...new Set(candidates.filter(Boolean))];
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

function applyImageFallback(img, candidates, retryOnce = false) {
  if (!img || !candidates.length) {
    if (img) img.style.display = 'none';
    return;
  }

  let index = 0;
  let retried = false;
  const onError = () => {
    index += 1;
    if (index < candidates.length) {
      img.src = candidates[index];
    } else if (retryOnce && !retried) {
      retried = true;
      setTimeout(() => {
        if (!img.isConnected) return;
        index = 0;
        img.style.display = '';
        img.src = candidates[0] + (candidates[0].includes('?') ? '&' : '?') + 'r=' + Date.now();
      }, 3000);
    } else {
      img.removeEventListener('error', onError);
      img.style.display = 'none';
    }
  };

  img.addEventListener('error', onError);
  img.style.display = '';
  img.src = candidates[0];
}

function applyVodThumbnail(img, vod, channelLogin, width = 320, height = 180) {
  applyImageFallback(img, getVodThumbnailCandidates(vod, channelLogin, width, height), true);
}

function createVodItemElement(vod, channelLogin) {
  const vodItem = document.createElement('div');
  vodItem.className = 'vod-item';

  const duration = formatDuration(vod.duration);
  const date = formatDate(vod.created_at);
  const isSubOnly = !!(
    vod &&
    (vod.isSubscriberOnly === true ||
      (typeof vod.viewable === 'string' && vod.viewable.toLowerCase() !== 'public'))
  );

  const thumbnailDiv = document.createElement('div');
  thumbnailDiv.className = 'vod-thumbnail';
  const img = document.createElement('img');
  img.alt = vod.title || '';
  applyVodThumbnail(img, vod, channelLogin, 320, 180);
  thumbnailDiv.appendChild(img);

  const contentDiv = document.createElement('div');
  contentDiv.className = 'vod-content';

  const titleDiv = document.createElement('div');
  titleDiv.className = 'vod-title';
  titleDiv.style.cssText = 'display:flex;align-items:center;gap:8px;min-width:0;';

  const titleSpan = document.createElement('span');
  titleSpan.className = 'stream-title';
  titleSpan.setAttribute(
    'data-full',
    (vod.title || '').replace(/\\/g, '\\').replace(/\n/g, ' ').replace(/"/g, '&quot;')
  );
  titleSpan.style.cssText =
    'flex:1;min-width:0;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;white-space:normal;line-height:1.4;min-height: calc(1.4em * 2);';
  titleSpan.textContent = vod.title || '';
  titleDiv.appendChild(titleSpan);

  const metaDiv = document.createElement('div');
  metaDiv.className = 'vod-meta';
  metaDiv.style.cssText = 'display:flex;align-items:center;gap:10px;flex-wrap:wrap;';

  if (isSubOnly) {
    const badge = document.createElement('span');
    badge.className = 'vod-badge';
    badge.style.cssText =
      'padding:2px 6px;border-radius:6px;background:#ef4444;color:#ffffff;border:1px solid #ef4444;font-size:calc(10px * var(--tsn-font-scale,1));';
    badge.textContent = t('subscriberOnly') || 'Subscriber-only';
    metaDiv.appendChild(badge);
  }

  const durationDiv = document.createElement('div');
  durationDiv.className = 'vod-duration-badge';
  durationDiv.textContent = duration;
  thumbnailDiv.appendChild(durationDiv);

  const dateDiv = document.createElement('div');
  dateDiv.className = 'vod-date';
  dateDiv.textContent = date;
  metaDiv.appendChild(dateDiv);

  contentDiv.appendChild(titleDiv);
  contentDiv.appendChild(metaDiv);
  vodItem.appendChild(thumbnailDiv);
  vodItem.appendChild(contentDiv);

  const hoverCandidates = getVodThumbnailCandidates(vod, channelLogin, 640, 360);
  let previewEl = null;
  const showPreview = (e) => {
    if (previewEl) return;
    previewEl = document.createElement('div');
    previewEl.style.cssText = [
      'position: fixed',
      'z-index: 10001',
      'pointer-events: none',
      'border-radius: 8px',
      'overflow: hidden',
      'box-shadow: 0 8px 24px rgba(0,0,0,0.35)',
      'border: none',
      'background: var(--bg-secondary)'
    ].join(';');
    const previewImg = document.createElement('img');
    previewImg.style.cssText = 'display:block;width:320px;height:180px;object-fit:cover;';
    showPreviewImage(previewImg, thumbnailDiv.querySelector('img')?.src || '', hoverCandidates.length ? hoverCandidates : [getPreviewUrl(channelLogin, 640, 360)]);
    previewEl.appendChild(previewImg);
    document.body.appendChild(previewEl);
    positionPreview(e);
  };
  const positionPreview = (e) => {
    if (!previewEl) return;
    const padding = 12;
    let x = e.clientX + padding;
    let y = e.clientY + padding;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const rect = previewEl.getBoundingClientRect();
    if (x + rect.width > vw - 4) x = Math.max(4, vw - rect.width - 4);
    if (y + rect.height > vh - 4) y = Math.max(4, vh - rect.height - 4);
    previewEl.style.left = `${x}px`;
    previewEl.style.top = `${y}px`;
  };
  const hidePreview = () => {
    if (previewEl) {
      previewEl.remove();
      previewEl = null;
    }
  };

  thumbnailDiv.addEventListener('mouseover', showPreview);
  thumbnailDiv.addEventListener('mousemove', positionPreview);
  thumbnailDiv.addEventListener('mouseout', hidePreview);

  vodItem.addEventListener('click', () => {
    chrome.tabs.create({ url: vod.url });
  });

  return vodItem;
}

async function renderStreamList(streams, settings) {
  const streamList = document.getElementById('streamList');
  const emptyState = document.getElementById('empty');
  const loadingState = document.getElementById('loading');
  const errorState = document.getElementById('error');
  const statusBar = document.getElementById('status');
  const errorMessageEl = document.getElementById('errorMessage');

  if (!settings || Object.keys(settings).length === 0) {
    const settingsRes = await new Promise((resolve) => {
      chrome.runtime.sendMessage({ type: 'settings:get' }, (res) => {
        resolve(res);
      });
    });
    settings = settingsRes?.settings || {};
  }

  loadingState.classList.add('hidden');
  errorState.classList.add('hidden');
  errorMessageEl.textContent = '';
  
  let liveStreams = (streams || []).filter(stream => stream.channel);
  liveStreams = dedupeStreamsPreferTwitch(liveStreams);
  
  if (liveStreams.length === 0) {
    emptyState.classList.remove('hidden');
    const noStreamsText = t('noStreams');
    statusBar.textContent = noStreamsText;
    
    const settingsStatus = document.getElementById('settingsStatus');
    if (settingsStatus) {
      settingsStatus.textContent = noStreamsText;
      settingsStatus.className = 'status success';
    }

    const insightsStatus = document.getElementById('insightsStatus');
    if (insightsStatus) {
      insightsStatus.textContent = noStreamsText;
    }

    const scheduleStatus = document.getElementById('scheduleStatus');
    if (scheduleStatus) {
      scheduleStatus.textContent = noStreamsText;
    }

    streamList.querySelectorAll('.stream-item, .offline-section').forEach((el) => el.remove());
    setupStreamTitleTooltips();
    return;
  }

  emptyState.classList.add('hidden');
  
  const plural = liveStreams.length === 1 ? '' : 's';
  const statusText = t('streamsLive', [liveStreams.length, plural]);
  statusBar.textContent = statusText;
  
  const settingsStatus = document.getElementById('settingsStatus');
  if (settingsStatus) {
    settingsStatus.textContent = statusText;
    settingsStatus.className = 'status success';
  }

  const insightsStatus = document.getElementById('insightsStatus');
  if (insightsStatus) {
    insightsStatus.textContent = statusText;
  }

  const scheduleStatus = document.getElementById('scheduleStatus');
  if (scheduleStatus) {
    scheduleStatus.textContent = statusText;
  }

  const lastUpdate = document.getElementById('lastUpdate');
  const settingsLastUpdate = document.getElementById('settingsLastUpdate');
  const channelsLastUpdate = document.getElementById('channelsLastUpdate');
  const timeText = new Date().toLocaleTimeString(uiLocaleTag(), { 
    hour12: true, 
    hour: '2-digit', 
    minute: '2-digit', 
    second: '2-digit' 
  });
  
  if (lastUpdate) {
    lastUpdate.textContent = timeText;
  }
  
  if (settingsLastUpdate) {
    settingsLastUpdate.textContent = timeText;
  }
  
  if (channelsLastUpdate) {
    channelsLastUpdate.textContent = timeText;
  }

  const insightsLastUpdate = document.getElementById('insightsLastUpdate');
  if (insightsLastUpdate) {
    insightsLastUpdate.textContent = timeText;
  }
  const scheduleLastUpdate = document.getElementById('scheduleLastUpdate');
  if (scheduleLastUpdate) {
    scheduleLastUpdate.textContent = timeText;
  }
  

  const sortedLiveStreams = liveStreams.sort((a, b) => (b.viewers || 0) - (a.viewers || 0));

  await new Promise((resolve) => {
    chrome.storage.local.get(['tsn_favorites'], async (obj) => {
      const favMap = obj?.tsn_favorites || {};
      const isFav = (login) => !!favMap[String(login || '').toLowerCase()];
      const favLive = sortedLiveStreams.filter(s => isFav(s.username || s.channel?.display_name || ''));
      const otherLive = sortedLiveStreams.filter(s => !isFav(s.username || s.channel?.display_name || ''));

      const allLiveStreams = [...favLive, ...otherLive];
      const existingItems = Array.from(streamList.querySelectorAll('li:not(.fav-separator)'));
      
      await updateLiveStreamItems(streamList, existingItems, allLiveStreams, settings);
      
      const existingSep = streamList.querySelector('.fav-separator');
      if (existingSep) existingSep.remove();

      const existingOfflineSection = streamList.querySelector('.offline-section');
      if (existingOfflineSection) existingOfflineSection.remove();
      setupStreamTitleTooltips();
      updateAudioBar(currentAudioState);
      resolve();
    });
  });
}

function isTextOverflowing(element) {
  if (!element) return false;
  
  
  return element.scrollHeight > element.clientHeight || element.scrollWidth > element.clientWidth;
}

function shouldShowTooltip(element, context = '') {
  if (!element) return false;
  
  
  if (element.classList.contains('follow-age') && context === 'channels') {
    return true;
  }
  
  
  if (element.classList.contains('stream-title') && context === 'streams') {
    return isTextOverflowing(element);
  }
  
  
  return isTextOverflowing(element);
}


let __globalUnifiedTooltipEl = null;
function ensureGlobalUnifiedTooltip() {
  if (__globalUnifiedTooltipEl) return __globalUnifiedTooltipEl;
  const el = document.createElement('div');
  el.style.cssText = [
    'position: fixed',
    'z-index: 9999',
    'pointer-events: none',
    'max-width: 320px',
    'max-height: 260px',
    'overflow: auto',
    'padding: 8px 10px',
    'border-radius: 8px',
    'border: 1px solid var(--border-light)',
    'background: var(--bg-secondary)',
    'color: var(--text-primary)',
    'box-shadow: var(--shadow-medium)',
    'line-height: 1.5',
    'white-space: pre-wrap',
    'display: none'
  ].join(';');
  document.body.appendChild(el);
  __globalUnifiedTooltipEl = el;
  return el;
}
function showUnifiedTooltip(ev, text) {
  const tip = ensureGlobalUnifiedTooltip();
  tip.textContent = text || '';
  tip.style.display = text ? 'block' : 'none';
  moveUnifiedTooltip(ev);
}
function moveUnifiedTooltip(ev) {
  if (!__globalUnifiedTooltipEl || __globalUnifiedTooltipEl.style.display === 'none') return;
  const padding = 12;
  let x = ev.clientX + padding;
  let y = ev.clientY + padding;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const rect = __globalUnifiedTooltipEl.getBoundingClientRect();
  if (x + rect.width > vw - 4) x = Math.max(4, vw - rect.width - 4);
  if (y + rect.height > vh - 4) y = Math.max(4, vh - rect.height - 4);
  __globalUnifiedTooltipEl.style.left = `${x}px`;
  __globalUnifiedTooltipEl.style.top = `${y}px`;
}
function hideUnifiedTooltip() {
  if (__globalUnifiedTooltipEl) __globalUnifiedTooltipEl.style.display = 'none';
}

['scroll','wheel','touchstart','touchmove','blur','keydown','resize'].forEach(evt => {
  window.addEventListener(evt, () => hideUnifiedTooltip(), { passive: true });
});


function resolvePopupTargetLanguage(value) {
  if (value && value !== 'auto') return value;
  const candidates = [];
  try { if (chrome?.i18n?.getUILanguage) candidates.push(chrome.i18n.getUILanguage()); } catch (_) {}
  if (Array.isArray(navigator?.languages)) candidates.push(...navigator.languages);
  if (navigator?.language) candidates.push(navigator.language);
  for (const raw of candidates) {
    const lang = String(raw || '').toLowerCase().replace(/_/g, '-');
    if (!lang) continue;
    if (lang.startsWith('zh')) return /(hant|tw|hk|mo)/.test(lang) ? 'zh-tw' : 'zh-cn';
    const base = lang.split('-')[0];
    return { he: 'iw', fil: 'tl', nb: 'no', nn: 'no', in: 'id' }[base] || base;
  }
  return 'en';
}

async function translateText(text, targetLanguage, provider = 'microsoft') {
  if (!text || !targetLanguage) return text;
  
  try {
    
    if (provider === 'google') {
      const response = await fetch(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${resolvePopupTargetLanguage(targetLanguage)}&dt=t&q=${encodeURIComponent(text)}`);
      const data = await response.json();
      return data[0]?.[0]?.[0] || text;
    }
    
    
    return text;
  } catch (error) {
    console.error('Translation error:', error);
    return text;
  }
}


function getStreamTitle(stream) {
  return stream.channel?.status || '';
}

function setupStreamTitleTooltips() {
  let unifiedTooltipEl = null;
  const ensureUnifiedTooltip = () => {
    if (unifiedTooltipEl) return unifiedTooltipEl;
    const el = document.createElement('div');
    el.style.cssText = [
      'position: fixed',
      'z-index: 9999',
      'max-width: 320px',
      'max-height: 260px',
      'overflow: auto',
      'padding: 8px 10px',
      'border-radius: 8px',
      'border: 1px solid var(--border-light)',
      'background: var(--bg-secondary)',
      'color: var(--text-primary)',
      'box-shadow: var(--shadow-medium)',
      'line-height: 1.5',
      'white-space: pre-wrap',
      'display: none'
    ].join(';');
    document.body.appendChild(el);
    unifiedTooltipEl = el;
    return el;
  };

  const positionUnifiedTooltip = (ev) => {
    if (!unifiedTooltipEl || unifiedTooltipEl.style.display === 'none') return;
    const padding = 12;
    let x = ev.clientX + padding;
    let y = ev.clientY + padding;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const rect = unifiedTooltipEl.getBoundingClientRect();
    if (x + rect.width > vw - 4) x = Math.max(4, vw - rect.width - 4);
    if (y + rect.height > vh - 4) y = Math.max(4, vh - rect.height - 4);
    unifiedTooltipEl.style.left = `${x}px`;
    unifiedTooltipEl.style.top = `${y}px`;
  };

  const hoverSelector = '.stream-title';
  const streamList = document.getElementById('streamList');

  if (streamList) {
    addListenerOnce(streamList, 'mouseover', (e) => {
      const target = e.target.closest(hoverSelector);
      if (!target) return;
      
      
      if (!shouldShowTooltip(target, 'streams')) return;
      
      const content = target.getAttribute('data-full') || target.textContent || '';
      if (content.length === 0) return;
      const tip = ensureUnifiedTooltip();
      tip.textContent = content;
      tip.style.display = 'block';
      positionUnifiedTooltip(e);
    });

    addListenerOnce(streamList, 'mousemove', (e) => {
      if (unifiedTooltipEl && unifiedTooltipEl.style.display === 'block') {
        positionUnifiedTooltip(e);
      }
    });

    addListenerOnce(streamList, 'mouseout', (e) => {
      const leavingHover = e.target.closest('.stream-title') && !e.relatedTarget?.closest?.('.stream-title');
      if (leavingHover && unifiedTooltipEl) {
        unifiedTooltipEl.style.display = 'none';
      }
    });
  }
}

async function updateLiveStreamItems(streamList, existingItems, liveStreams, settings) {
  if (!liveStreams || !Array.isArray(liveStreams)) {
    return;
  }
  
  const itemMap = new Map();
  existingItems.forEach(item => {
    const streamKey = item.getAttribute('data-username');
    if (streamKey) {
      itemMap.set(streamKey, item);
    }
  });
  
  const currentStreamKeys = new Set();
  
  for (const [index, stream] of liveStreams.entries()) {
    const streamKey = getStreamItemKey(stream);
    currentStreamKeys.add(streamKey);
    let item = itemMap.get(streamKey);
    
    if (item) {
      updateStreamItemContent(item, stream, settings);
    } else {
      item = await createStreamItem(stream, settings);
      item.setAttribute('data-username', streamKey);
      
      const insertIndex = Math.min(index, streamList.children.length);
      const insertBefore = streamList.children[insertIndex];
      if (insertBefore) {
        streamList.insertBefore(item, insertBefore);
      } else {
        streamList.appendChild(item);
      }
    }
  }
  
  existingItems.forEach(item => {
    const streamKey = item.getAttribute('data-username');
    if (streamKey && !currentStreamKeys.has(streamKey)) {
      item.remove();
    }
  });
}


function animateViewerCount(item, to) {
  const el = item.querySelector('.viewer-count');
  if (!el) return;
  const label = item.querySelector('.viewer-label');
  const target = Math.max(0, Math.round(Number(to) || 0));
  const prevRaw = el.dataset.viewers;
  const from = prevRaw === undefined ? NaN : Number(el.dataset.viewerDisplay ?? prevRaw);
  el.dataset.viewers = String(target);
  const token = String((Number(el.dataset.viewerAnimToken) || 0) + 1);
  el.dataset.viewerAnimToken = token;
  const setText = (v) => {
    el.dataset.viewerDisplay = String(v);
    el.textContent = formatViewerCount(Math.round(v));
    if (label) label.textContent = `${t('viewerCount')}: ${formatViewerCount(Math.round(v))}`;
  };
  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (!Number.isFinite(from) || from === target || reduceMotion) { setText(target); return; }
  const duration = 380;
  const startAt = performance.now();
  const frame = (now) => {
    if (!el.isConnected || el.dataset.viewerAnimToken !== token) return;
    const t01 = Math.max(0, Math.min(1, (now - startAt) / duration));
    const e = 1 - Math.pow(1 - t01, 3);
    setText(t01 >= 1 ? target : from + (target - from) * e);
    if (t01 < 1) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

function updateStreamItemContent(item, stream, settings) {
  const isKick = stream.platform === 'kick';

  const img = item.querySelector('.stream-thumbnail img');
  if (img) {
    if (!isKick) {
      const newUrl = getPreviewUrl(stream.username, 320, 180) + `?t=${Math.floor(Date.now() / 300000)}`;
      if (!(img.dataset.pendingSrc === newUrl || img.src === newUrl)) {
        img.dataset.pendingSrc = newUrl;
        const preloader = new Image();
        preloader.onload = () => {
          if (img.dataset.pendingSrc === newUrl) {
            img.src = newUrl;
            img.style.opacity = '0.999';
            requestAnimationFrame(() => { img.style.opacity = ''; });
            delete img.dataset.pendingSrc;
          }
        };
        preloader.src = newUrl;
      }
    } else {
      const kickThumbnailUrl =
        stream?.channel?.thumbnail_url ||
        stream?.channel?.thumbnailUrl ||
        stream?.channel?.preview_url ||
        stream?.channel?.previewUrl ||
        stream?.channel?.image_url ||
        stream?.channel?.imageUrl ||
        null;
      if (kickThumbnailUrl && img.src !== kickThumbnailUrl) {
        img.src = kickThumbnailUrl;
      }
    }
  }
  
  const title = item.querySelector('.stream-title');
  if (title) {
    title.textContent = stream.channel.status;
    title.setAttribute('data-full', (stream.channel.status || '').replace(/"/g, '&quot;').replace(/'/g, '&#39;'));
  }
  
  const gameName = item.querySelector('.game-name');
  if (gameName) {
    if (stream.game) {
      gameName.textContent = stream.game;
      gameName.style.display = '';
    } else {
      gameName.style.display = 'none';
    }
  }
  
  const avatar = item.querySelector('.streamer-avatar');
  if (avatar && stream.channel.profile_image_url) {
    avatar.src = smallAvatarUrl(stream.channel.profile_image_url);
    avatar.alt = stream.channel.display_name;
  }
  
  animateViewerCount(item, stream.viewers || 0);
  
  const timeBadge = item.querySelector('.live-time-badge');
  if (timeBadge) {
    if (isKick) {
      timeBadge.remove();
      delete item.dataset.startTime;
    } else if (stream.created_at) {
      const newTime = formatStreamTime(stream.created_at);
      if (timeBadge.textContent !== newTime) {
        timeBadge.textContent = newTime;
        item.dataset.startTime = stream.created_at;
      }
    }
  }
  
  const durationLabel = item.querySelector('.duration-label');
  if (!isKick && durationLabel && stream.created_at) {
    const newDurationLabel = t('liveStreamDuration', [formatStreamTime(stream.created_at)]);
    if (durationLabel.textContent !== newDurationLabel) {
      durationLabel.textContent = newDurationLabel;
    }
  }
}

async function createStreamItem(stream, settings) {
    const item = document.createElement('li');
    item.className = 'stream-item fade-in';
    const streamKey = getStreamItemKey(stream);
    item.setAttribute('data-username', streamKey);
    item.dataset.platform = stream?.platform || 'twitch';
    const isKick = stream.platform === 'kick';
  
    if (!isKick && stream.created_at) {
      item.dataset.startTime = stream.created_at;
    }
  
  item.addEventListener('click', () => {
      if (!isKick) {
        stopBackgroundAudioIfMatching(stream.username);
      }
      const url = isKick ? `https://kick.com/${stream.username}` : `https://www.twitch.tv/${stream.username}`;
      try { chrome.runtime.sendMessage({ type: 'stats:open', id: isKick ? `kick:${String(stream.username).toLowerCase()}` : String(stream.username).toLowerCase() }); } catch (_) {}
      chrome.tabs.create({ url });
    });
    
  let removeBtn = null;
  if (!settings?.autoFollow) {
    removeBtn = document.createElement('button');
    removeBtn.className = 'remove-btn';
    removeBtn.textContent = '×';
    removeBtn.setAttribute('aria-label', t('remove'));
    removeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const confirmMessage = t('confirmDeleteChannel', [stream.username]);
      showConfirmDialog(confirmMessage, () => {
      if (removeBtn.disabled) return;
      removeBtn.disabled = true;
      const removeMsg = isKick
        ? { type: 'kick:channels:remove', slug: stream.username }
        : { type: 'streams:remove', username: stream.username };
      chrome.runtime.sendMessage(removeMsg, (response) => {
        if (chrome.runtime.lastError) {
          showStatus(`❌ ${chrome.runtime.lastError.message}`, 'error');
          removeBtn.disabled = false;
          return;
        }
        if (response?.ok) {
          if (isKick) {
            loadKickChannels();
          } else {
            renderChips(response.channels || []);
          }
          refresh();
        } else {
          const msg = response?.error || t('deleteFailed') || 'Delete failed';
          showStatus(`❌ ${msg}`, 'error');
          removeBtn.disabled = false;
        }
      });
      }, null, t('confirmDelete'));
    });

    removeBtn.addEventListener('mouseenter', (e) => {
      const tipText = t('remove') || '移除';
      showUnifiedTooltip(e, tipText);
    });
    removeBtn.addEventListener('mousemove', (e) => {
      moveUnifiedTooltip(e);
    });
    removeBtn.addEventListener('mouseleave', () => {
      hideUnifiedTooltip();
    });
  }
    
  const kickThumbnailUrl =
    stream?.channel?.thumbnail_url ||
    stream?.channel?.thumbnailUrl ||
    stream?.channel?.preview_url ||
    stream?.channel?.previewUrl ||
    stream?.channel?.image_url ||
    stream?.channel?.imageUrl ||
    null;

  const thumbnailHtml = settings.hidePreviews ? '' : (isKick
    ? (kickThumbnailUrl
      ? `
          <div class=\"stream-thumbnail\" style=\"position: relative;\">
            <img src=\"${escapeHtml(safeHttpsUrl(kickThumbnailUrl))}\" alt=\"${escapeHtml(stream.username)} stream\" loading=\"lazy\" decoding=\"async\" />
          </div>
        `
      : `
          <div class=\"stream-thumbnail\" style=\"position: relative;background: var(--bg-tertiary);\"></div>
        `
      )
    : (() => {
        const thumbnailUrl = getPreviewUrl(stream.username, 320, 180) + `?t=${Math.floor(Date.now() / 300000)}`;
        return `
          <div class=\"stream-thumbnail\" style=\"position: relative;\">
            <img src=\"${escapeHtml(thumbnailUrl)}\" alt=\"${escapeHtml(stream.username)} stream\" loading=\"lazy\" decoding=\"async\" />
            <span class=\"live-time-badge\">${formatStreamTime(stream.created_at)}</span>
          </div>
        `;
      })()
  );

  
  const displayTitle = stream.channel.status;
  const originalTitle = stream.channel.status;

  const streamContentHtml = `
        <div class="stream-content">
          ${thumbnailHtml}
          <div class="stream-info">
            <div class=\"stream-header\" style=\"display: flex; align-items: center; gap: 6px; margin-bottom: 4px; min-width: 0;\">
              ${safeHttpsUrl(stream.channel.profile_image_url) ? `<img src=\"${escapeHtml(smallAvatarUrl(safeHttpsUrl(stream.channel.profile_image_url)))}\" alt=\"${escapeHtml(stream.channel.display_name)}\" loading=\"lazy\" decoding=\"async\" class=\"streamer-avatar\" style=\"width: 24px; height: 24px; border-radius: 50%; object-fit: cover; flex-shrink: 0;\">` : ''}
              ${isKick ? `<span class=\"kick-badge\">KICK</span>` : ''}
              <span class=\"streamer-name\">${escapeHtml(stream.channel.display_name)}</span>
          </div>
            <div class="stream-title" data-full="${escapeHtml(originalTitle)}" data-translated="${escapeHtml(displayTitle)}">${escapeHtml(displayTitle)}</div>
            
          <div class="stream-stats">
              <div class="viewer-section" style="gap:3px;">
              <div class="viewer-icon">
                <svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
              </div>
              <strong class="viewer-count" data-viewers="${Math.max(0, Math.round(Number(stream.viewers) || 0))}">${formatViewerCount(stream.viewers || 0)}</strong>
              <p class="viewer-label">${t('viewerCount')}: ${formatViewerCount(stream.viewers || 0)}</p>
                ${stream.game ? `<span class="game-name ${settings.hidePreviews ? 'game-name-full' : ''}" title="${escapeHtml(stream.game)}">${escapeHtml(stream.game)}</span>` : ''}
            </div>
              <div class="duration-section" style="display:none"></div>
            </div>
          </div>
        </div>
      `;
  
    const parser = new DOMParser();
    const doc = parser.parseFromString(streamContentHtml, 'text/html');
    const tempDiv = doc.body;
    while (tempDiv.firstChild) {
      item.appendChild(tempDiv.firstChild);
    }
    {
      const thumbEl = item.querySelector('.stream-thumbnail');
      if (thumbEl && thumbEl.querySelector('img')) {
        const previewCandidates = isKick
          ? (kickThumbnailUrl ? [kickThumbnailUrl] : [])
          : [`${getPreviewUrl(stream.username, 640, 360)}?t=${Math.floor(Date.now() / 300000)}`, getPreviewUrl(stream.username, 640, 360)];
        let previewEl = null;
        const positionPreview = (e) => {
          if (!previewEl) return;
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
          if (previewEl || !previewCandidates.length) return;
          previewEl = document.createElement('div');
          previewEl.style.cssText = [
            'position: fixed',
            'z-index: 10001',
            'pointer-events: none',
            'border-radius: 12px',
            'overflow: hidden',
            'box-shadow: 0 8px 24px rgba(0,0,0,0.35)',
            'border: none',
            'background: var(--bg-secondary)'
          ].join(';');
          const previewImg = document.createElement('img');
          previewImg.style.cssText = 'display:block;width:320px;height:180px;object-fit:cover;';
          showPreviewImage(previewImg, thumbEl.querySelector('img')?.src || '', []);
          previewEl.appendChild(previewImg);
          document.body.appendChild(previewEl);
          positionPreview(e);
        };
        const hidePreview = () => {
          if (previewEl) {
            previewEl.remove();
            previewEl = null;
          }
        };
        thumbEl.addEventListener('mouseover', showPreview);
        thumbEl.addEventListener('mousemove', positionPreview);
        thumbEl.addEventListener('mouseout', hidePreview);
      }
    }
    try {
      chrome.storage.local.get(['tsn_favorites'], (obj) => {
        const fav = obj?.tsn_favorites || {};
        const id = String((stream.username || stream.channel?.display_name) || '').toLowerCase();
        const btn = document.createElement('button');
        btn.className = 'btn-fav';
        btn.setAttribute('data-channel-id', id);
        btn.setAttribute('aria-label', t('favoriteShort') || '我的最愛');
        btn.innerHTML = '<svg class="fav-icon" xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/></svg>';
        const icon = btn.querySelector('.fav-icon');
        if (fav[id]) btn.classList.add('is-fav');
        item.appendChild(btn);
        {
          btn.addEventListener('mouseover', (e) => {
            const b = e.target.closest && e.target.closest('.btn-fav');
            if (b && b === btn) {
              const tipText = fav[id] ? (t('remove') || '移除') + ' ' + (t('favoriteShort') || '我的最愛') : (t('add') || '新增') + ' ' + (t('favoriteShort') || '我的最愛');
              showUnifiedTooltip(e, tipText);
            }
          });
          btn.addEventListener('mousemove', (e) => {
            const b = e.target.closest && e.target.closest('.btn-fav');
            if (b && b === btn) moveUnifiedTooltip(e);
          });
          btn.addEventListener('mouseout', (e) => {
            const wasFav = e.target.closest && e.target.closest('.btn-fav');
            const stillOnFav = e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest('.btn-fav');
            if (wasFav && !stillOnFav) {
              hideUnifiedTooltip();
              btn.style.opacity = '';
              btn.style.visibility = '';
            }
          });
        }
        btn.addEventListener('mouseenter', (e) => {
          const tipText = fav[id] ? (t('remove') || '移除') + ' ' + (t('favoriteShort') || '我的最愛') : (t('add') || '新增') + ' ' + (t('favoriteShort') || '我的最愛');
          showUnifiedTooltip(e, tipText);
        });
        btn.addEventListener('mouseleave', () => {
          hideUnifiedTooltip();
          btn.style.opacity = '';
          btn.style.visibility = '';
        });
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          btn.style.transform = 'scale(0.95)';
          setTimeout(() => { btn.style.transform = 'scale(1)'; }, 100);
          chrome.storage.local.get(['tsn_favorites'], (o2) => {
            const fav2 = o2?.tsn_favorites || {};
            fav2[id] = fav2[id] ? false : true;
            if (!fav2[id]) delete fav2[id];
            chrome.storage.local.set({ tsn_favorites: fav2 }, () => {
              const ic = btn.querySelector('.fav-icon');
              btn.classList.toggle('is-fav', !!fav2[id]);
              hideUnifiedTooltip();
              refresh();
            });
          });
        });
      });
    } catch (_) {}
    attachAudioPlayButton(item, stream);
    if (removeBtn) {
      item.appendChild(removeBtn);
    }
  return item;
}

function showLoading() {
  document.getElementById('loading').classList.remove('hidden');
  document.getElementById('empty').classList.add('hidden');
  document.getElementById('error').classList.add('hidden');
  const streamList = document.getElementById('streamList');
  while (streamList.firstChild) {
    streamList.removeChild(streamList.firstChild);
  }
}

function refresh() {
  showLoading();
  chrome.runtime.sendMessage({ type: 'streams:list' }, (response) => {
    if (chrome.runtime.lastError) {
      debugLog('Error refreshing streams:', chrome.runtime.lastError.message);
      document.getElementById('loading').classList.add('hidden');
      document.getElementById('error').classList.remove('hidden');
      document.getElementById('errorMessage').textContent = t('unableToLoadStreamData');
      return;
    }
    if (response?.payload) {
      chrome.runtime.sendMessage({ type: 'settings:get' }, async (settingsRes) => {
        if (chrome.runtime.lastError) {
          debugLog('Error loading settings for refresh:', chrome.runtime.lastError.message);
          await renderStreamList(response.payload, {});
          return;
        }
        updateAllGlobalSettings();
        await renderStreamList(response.payload, settingsRes?.settings || {});
        document.getElementById('lastUpdate').textContent = new Date().toLocaleTimeString(uiLocaleTag());
      });
    } else {
      document.getElementById('loading').classList.add('hidden');
      document.getElementById('error').classList.remove('hidden');
      document.getElementById('errorMessage').textContent = t('unableToLoadStreamData');
    }
  });
}

function filterStreams(searchTerm) {
  const streamItems = document.querySelectorAll('#streamList li');
  const searchLower = searchTerm.toLowerCase();
  
  streamItems.forEach(item => {
    const streamerName = item.querySelector('.streamer-name')?.textContent.toLowerCase() || '';
    const title = item.querySelector('.stream-title')?.textContent.toLowerCase() || '';
    const login = String(item.getAttribute('data-username') || '').replace(/^(twitch|kick):/, '').toLowerCase();
    
    if (streamerName.includes(searchLower) || title.includes(searchLower) || login.includes(searchLower)) {
      item.style.display = 'block';
    } else {
      item.style.display = 'none';
    }
  });
}

let channelDisplayFilter = 'all';
function applyChannelDisplayFilter() {
  const searchLower = (document.getElementById('channelsSearch')?.value || '').toLowerCase();
  document.querySelectorAll('.channel-item').forEach(item => {
    const channelName = item.querySelector('.channel-name')?.textContent.toLowerCase() || '';
    const login = String(item.getAttribute('data-channel-id') || '').toLowerCase();
    const matchSearch = channelName.includes(searchLower) || login.includes(searchLower);
    const matchFilter = channelDisplayFilter === 'all'
      || (channelDisplayFilter === 'live' && item.getAttribute('data-live') === '1')
      || (channelDisplayFilter === 'fav' && item.getAttribute('data-fav') === '1');
    item.style.display = (matchSearch && matchFilter) ? 'flex' : 'none';
  });
}
function filterChannels(searchTerm) { applyChannelDisplayFilter(); }

function showChannelsLoading() {
  const channelsLoading = document.getElementById('channelsLoading');
  const channelsEmpty = document.getElementById('channelsEmpty');
  const channelsError = document.getElementById('channelsError');
  const channelsList = document.getElementById('channelsList');
  
  if (channelsLoading) channelsLoading.classList.remove('hidden');
  if (channelsEmpty) channelsEmpty.classList.add('hidden');
  if (channelsError) channelsError.classList.add('hidden');
  
  while (channelsList.firstChild) {
    channelsList.removeChild(channelsList.firstChild);
  }
}

function showChannelsEmpty() {
  const channelsLoading = document.getElementById('channelsLoading');
  const channelsEmpty = document.getElementById('channelsEmpty');
  const channelsError = document.getElementById('channelsError');
  const channelsList = document.getElementById('channelsList');
  
  if (channelsLoading) channelsLoading.classList.add('hidden');
  if (channelsEmpty) channelsEmpty.classList.remove('hidden');
  if (channelsError) channelsError.classList.add('hidden');
  
  while (channelsList.firstChild) {
    channelsList.removeChild(channelsList.firstChild);
  }
}

function showChannelsError(message) {
  const channelsLoading = document.getElementById('channelsLoading');
  const channelsEmpty = document.getElementById('channelsEmpty');
  const channelsError = document.getElementById('channelsError');
  const channelsErrorMessage = document.getElementById('channelsErrorMessage');
  const channelsList = document.getElementById('channelsList');
  
  if (channelsLoading) channelsLoading.classList.add('hidden');
  if (channelsEmpty) channelsEmpty.classList.add('hidden');
  if (channelsError) channelsError.classList.remove('hidden');
  
  if (channelsErrorMessage && message) {
    channelsErrorMessage.textContent = message;
  }
  
  while (channelsList.firstChild) {
    channelsList.removeChild(channelsList.firstChild);
  }
}


function renderChannelsList() {
  showChannelsLoading();
  
  chrome.runtime.sendMessage({ type: 'streams:list' }, (response) => {
    if (chrome.runtime.lastError) {
      debugLog('Error loading channels for management:', chrome.runtime.lastError.message);
      showChannelsError(chrome.runtime.lastError.message);
      return;
    }
    
    const channelsList = document.getElementById('channelsList');
    const channelsStatus = document.getElementById('channelsStatus');
    const channelsLastUpdate = document.getElementById('channelsLastUpdate');
    
    const twitchPayload = (response?.payload || []).filter((item) => !item?.platform || item.platform === 'twitch');

    if (!twitchPayload || twitchPayload.length === 0) {
      showChannelsEmpty();
      
      if (channelsStatus) {
        channelsStatus.textContent = t('noChannels');
      }
      if (channelsLastUpdate) {
        channelsLastUpdate.textContent = new Date().toLocaleTimeString(uiLocaleTag(), { 
          hour12: true, 
          hour: '2-digit', 
          minute: '2-digit', 
          second: '2-digit' 
        });
      }
      return;
    }
    
    if (channelsStatus) {
      const totalChannels = twitchPayload.length;
      channelsStatus.textContent = t('trackedChannelsCount', [totalChannels]);
    }
    if (channelsLastUpdate) {
      channelsLastUpdate.textContent = new Date().toLocaleTimeString(uiLocaleTag(), { 
        hour12: true, 
        hour: '2-digit', 
        minute: '2-digit', 
        second: '2-digit' 
      });
    }
    
  chrome.runtime.sendMessage({ type: 'notification:get' }, (notificationResponse) => {
      if (chrome.runtime.lastError) {
        debugLog('Error loading notification settings:', chrome.runtime.lastError.message);
        return;
      }
      
      const notificationSettings = notificationResponse?.settings || {};
      
      chrome.storage.local.get(['tsn_user_desc_cache'], (cacheObj) => {
        const cache = cacheObj?.tsn_user_desc_cache || {};
        const allLogins = twitchPayload.map(c => String(c.username).toLowerCase()).filter(Boolean);
        const userMap = {};
        const missing = [];
        const nowTs = Date.now();
        const maxAge = 7 * 24 * 60 * 60 * 1000;
        allLogins.forEach(login => {
          const entry = cache[login];
          if (entry && entry.desc !== undefined && (nowTs - (entry.ts || 0) < maxAge)) {
            userMap[login] = { 
              description: entry.desc,
              profile_image_url: entry.profile_image_url || ''
            };
          } else {
            missing.push(login);
          }
        });

        const renderWith = (map, forceFullReplace = false) => {
          chrome.storage.local.get(['tsn_favorites'], (favObj) => {
            const fav = favObj?.tsn_favorites || {};
            const isFav = (login) => !!fav[String(login || '').toLowerCase()];
            
            const favChannels = twitchPayload.filter(channel => isFav(channel.username));
            const otherChannels = twitchPayload.filter(channel => !isFav(channel.username));
            
            const createChannelHTML = (channel) => {
        const isNotificationEnabled = notificationSettings[channel.username] === true;
        const login = channel.username;
        const loginKey = String(login || '').toLowerCase();
        const displayName = channel.displayName || login;
          const uinfo = map[loginKey] || {};
          const description = uinfo.description || '';
        const followedAtRaw = channel.followedAt || null;
        let followDisplay = t('unknown') || 'Unknown';
        let followTitle = '';
        if (followedAtRaw) {
          const followedDate = new Date(followedAtRaw);
          const now = new Date();
          const diffMs = now - followedDate;
          const msPerDay = 24 * 60 * 60 * 1000;
          const totalDays = Math.max(0, Math.floor(diffMs / msPerDay));
          const years = Math.floor(totalDays / 365);
          const days = totalDays % 365;
          if (years > 0) {
            followDisplay = days > 0
              ? t('followAgeYearsDays', [years, days])
              : t('followAgeYearsOnly', [years]);
          } else if (totalDays > 0) {
            followDisplay = t('followAgeDaysOnly', [totalDays]);
          } else {
            const hours = Math.floor(diffMs / (1000 * 60 * 60));
            const minutes = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
            const msg = t('followAgeHoursMinutes', [hours, minutes]);
            if (msg) {
              followDisplay = msg;
            } else {
              followDisplay = `${t('followingFor') || 'Following for'} ${hours}${t('hours')}${minutes}${t('minutes')}`;
            }
          }
          followTitle = followedDate.toLocaleString(uiLocaleTag());
        }
        
          const nameLine = displayName || login;

              return `
              <div class="channel-item fade-in" data-channel-id="${escapeHtml(login)}" data-live="${channel.channel ? '1' : '0'}" data-fav="${isFav(login) ? '1' : '0'}" style="position: relative;"><span class="ch-check"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg></span>
                    <button class="btn-fav${isFav(login) ? ' is-fav' : ''}" data-channel-id="${escapeHtml(login)}">
                      <svg class="fav-icon" xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="transition:all 0.2s ease;">
                    <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"></path>
                  </svg>
                </button>
            <div class="channel-header" style="position: relative; padding-right: 24px;">
              <div class="channel-name" style="display: flex; align-items: center; gap: 8px;">
                ${safeHttpsUrl(uinfo.profile_image_url) ? `<img src="${escapeHtml(smallAvatarUrl(safeHttpsUrl(uinfo.profile_image_url)))}" alt="${escapeHtml(displayName)}" loading="lazy" decoding="async" class="channel-avatar" style="width: 28px; height: 28px; border-radius: 50%; object-fit: cover; flex-shrink: 0;">` : ''}
                <span class="channel-name-text"><span>${escapeHtml(nameLine)}</span><span class="pro-follower-line" data-pro-follower="${escapeHtml(loginKey)}"></span></span>
              </div>
            </div>
            <div class="channel-details">
              ${description ? `<div class="channel-desc" data-full="${escapeHtml(description)}">${escapeHtml(description)}</div>` : ''}
              <span class="follow-age" data-full="${escapeHtml(followTitle)}">${escapeHtml(followDisplay)}</span>
              ${channel.channel ? '' : `<span class="pro-next-stream" data-pro-schedule="${escapeHtml(loginKey)}"></span>`}
            </div>
			
            <div class="channel-footer">
            <div class="channel-notification">
              <span class="notification-label">${t('enableNotifications')}</span>
              <label class="toggle-switch">
                <input type="checkbox" ${isNotificationEnabled ? 'checked' : ''} 
                       data-channel-id="${escapeHtml(login)}">
                <span class="toggle-slider"></span>
              </label>
            </div>
              <hr class="channel-hr"><div class="channel-actions">
                <button class="btn-go-channel" data-channel-id="${escapeHtml(login)}" data-channel-name="${escapeHtml(displayName)}" title="${t('goToChannel') || 'Go to channel'}">
                  <svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M3 12h13"></path><path d="m11 18 6-6-6-6"></path>
                  </svg>
                  <span class="btn-label">${t('goToChannel') || 'Go to channel'}</span>
                </button>
                <button class="btn-vod" data-channel-id="${escapeHtml(login)}" data-channel-name="${escapeHtml(displayName)}" title="${t('viewVods') || 'View VODs'}">
                <svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <rect x="2" y="3" width="20" height="14" rx="2" ry="2"></rect>
                  <line x1="8" y1="21" x2="16" y2="21"></line>
                  <line x1="12" y1="17" x2="12" y2="21"></line>
                </svg>
                  <span class="btn-label">${t('vodsShort') || 'VODs'}</span>
              </button>
              </div>
            </div>
          </div>
          `;
            };
            
            let html = '';
            
            favChannels.forEach(channel => {
              html += createChannelHTML(channel);
            });
            

            otherChannels.forEach(channel => {
              html += createChannelHTML(channel);
            });
            
            const existingItems = Array.from(channelsList.querySelectorAll('.channel-item'));
            const existingChannelIds = new Set(existingItems.map(item => item.getAttribute('data-channel-id')));
            const newChannelIds = new Set([...favChannels, ...otherChannels].map(c => c.username));
            const channelSetUnchanged =
              existingChannelIds.size > 0 &&
              existingChannelIds.size === newChannelIds.size &&
              [...existingChannelIds].every((id) => newChannelIds.has(id)) &&
              [...newChannelIds].every((id) => existingChannelIds.has(id));

            if (forceFullReplace || !channelSetUnchanged) {
              const parser = new DOMParser();
              const doc = parser.parseFromString(html, 'text/html');
              const tempDiv = doc.body;
              while (channelsList.firstChild) {
                channelsList.removeChild(channelsList.firstChild);
              }
              while (tempDiv.firstChild) {
                channelsList.appendChild(tempDiv.firstChild);
              }
            }
            
            const channelsLoading = document.getElementById('channelsLoading');
            const channelsEmpty = document.getElementById('channelsEmpty');
            const channelsError = document.getElementById('channelsError');
            
            if (channelsLoading) channelsLoading.classList.add('hidden');
            if (channelsEmpty) channelsEmpty.classList.add('hidden');
            if (channelsError) channelsError.classList.add('hidden');
            
            fillProSchedules(channelsList);
            fillProFollowers(channelsList);
            applyChannelDisplayFilter();
            if (typeof syncChannelSelectionUI === 'function') syncChannelSelectionUI();

            const liveMap = {};
            twitchPayload.forEach(c => { liveMap[String(c.username || '').toLowerCase()] = !!c.channel; });
            const items = Array.from(channelsList.querySelectorAll('.channel-item'));
            items.forEach(it => {
              const key = String(it.getAttribute('data-channel-id') || '').toLowerCase();
              it.setAttribute('data-live', liveMap[key] ? '1' : '0');
              it.setAttribute('data-fav', fav[key] ? '1' : '0');
              const btn = it.querySelector('.btn-fav');
              const icon = it.querySelector('.btn-fav .fav-icon');
              const id = String(it.getAttribute('data-channel-id') || '').toLowerCase();
              if (btn && icon) {
                if (fav[id]) { 
                  btn.style.background = 'rgba(239, 68, 68, 0.9)';
                  icon.style.fill = '#ffffff';
                  icon.style.stroke = '#ffffff';
                } else { 
                  btn.style.background = 'rgba(0,0,0,0.6)';
                  icon.style.fill = 'none';
                  icon.style.stroke = '#ffffff';
                }
              }
            });
          });
      };

        renderWith(userMap);

        if (missing.length > 0) {
          chrome.runtime.sendMessage({ type: 'users:getInfoBatch', logins: missing }, (usersRes) => {
            if (chrome.runtime.lastError) {
              debugLog('users:getInfoBatch failed:', chrome.runtime.lastError.message);
              return;
            }
            const fetched = usersRes?.users || {};
            const nextCache = { ...cache };
            Object.keys(fetched).forEach((login) => {
              nextCache[login] = {
                desc: fetched[login].description || '',
                profile_image_url: fetched[login].profile_image_url || '',
                ts: Date.now()
              };
              userMap[login] = {
                description: fetched[login].description || '',
                profile_image_url: fetched[login].profile_image_url || ''
              };
            });
            chrome.storage.local.set({ tsn_user_desc_cache: nextCache }).catch(() => {});
            renderWith(userMap, true);
          });
        }
      });
      
      addListenerOnce(channelsList, 'change', (e) => {
        if (e.target.type === 'checkbox' && e.target.hasAttribute('data-channel-id')) {
          const channelId = e.target.getAttribute('data-channel-id');
          const enabled = e.target.checked;
          
          chrome.runtime.sendMessage({ type: 'notification:get' }, (getRes) => {
          const freshSettings = { ...(getRes?.settings || notificationSettings), [channelId]: enabled };
          chrome.runtime.sendMessage({
            type: 'notification:save',
            settings: freshSettings
          }, (response) => {
            if (chrome.runtime.lastError) {
              debugLog('Error saving notification settings:', chrome.runtime.lastError.message);
              return;
            }
            if (response?.ok) {
              debugLog(`Notification for ${channelId} ${enabled ? 'enabled' : 'disabled'}`);
              
              if (enabled) {
                chrome.runtime.sendMessage({ 
                  type: 'notification:checkChannel', 
                  channelId: channelId 
                }, (checkResponse) => {
                  if (chrome.runtime.lastError) {
                    debugLog('Error checking channel status:', chrome.runtime.lastError.message);
                    return;
                  }
                  if (checkResponse?.isLive) {
                    debugLog(`Channel ${channelId} is currently live, immediate notification sent`);
                  } else if (checkResponse?.muted) {
                    debugLog(`Channel ${channelId} notification skipped due to global mute setting`);
                  } else {
                    debugLog(`Channel ${channelId} is not currently live, will notify when they go live`);
                  }
                });
              }
            }
          });
          });
        }
      });
    });
  });

  function reorderFavoritesInChannels() {
    chrome.storage.local.get(['tsn_favorites'], (obj) => {
      const fav = obj?.tsn_favorites || {};
      const list = document.getElementById('channelsList');
      if (!list) return;
      const items = Array.from(list.querySelectorAll('.channel-item'));
      const favItems = items.filter(it => fav[String(it.getAttribute('data-channel-id') || '').toLowerCase()]);
      const otherItems = items.filter(it => !fav[String(it.getAttribute('data-channel-id') || '').toLowerCase()]);
      if (favItems.length === 0) return;
      while (list.firstChild) list.removeChild(list.firstChild);
      favItems.forEach(it => list.appendChild(it));
      otherItems.forEach(it => list.appendChild(it));
      items.forEach(it => {
        const btn = it.querySelector('.btn-fav .fav-icon');
        const id = String(it.getAttribute('data-channel-id') || '').toLowerCase();
        if (btn) {
          if (fav[id]) { btn.style.fill = '#ef4444'; btn.style.stroke = '#ef4444'; }
          else { btn.style.fill = 'none'; btn.style.stroke = '#ffffff'; }
        }
      });
    });
  }

  const channelsListEl = document.getElementById('channelsList');
  if (channelsListEl) {
    addListenerOnce(channelsListEl, 'mouseover', (e) => {
      const btn = e.target.closest && e.target.closest('.btn-fav');
      if (btn) {
        const icon = btn.querySelector('.fav-icon');
        const id = String(btn.getAttribute('data-channel-id') || '').toLowerCase();
        chrome.storage.local.get(['tsn_favorites'], (obj) => {
          const fav = obj?.tsn_favorites || {};
          if (icon) {
            if (fav[id]) {
              btn.style.transform = 'translateY(-50%) scale(1.1)';
              btn.style.background = 'rgba(239, 68, 68, 1)';
            } else {
              btn.style.background = 'rgba(239, 68, 68, 0.8)';
              btn.style.transform = 'translateY(-50%) scale(1.05)';
              icon.style.stroke = '#ffffff';
            }
          }
          const tipText = fav[id] ? (t('remove') || '移除') + ' ' + (t('favoriteShort') || '我的最愛') : (t('add') || '新增') + ' ' + (t('favoriteShort') || '我的最愛');
          showUnifiedTooltip(e, tipText);
        });
      }
    });
    addListenerOnce(channelsListEl, 'mousemove', (e) => {
      const btn = e.target.closest && e.target.closest('.btn-fav');
      if (btn) moveUnifiedTooltip(e);
    });
    addListenerOnce(channelsListEl, 'mouseout', (e) => {
      const btn = e.target.closest && e.target.closest('.btn-fav');
      const stillOnFav = e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest('.btn-fav');
      if (btn && !stillOnFav) {
        const icon = btn.querySelector('.fav-icon');
        const id = String(btn.getAttribute('data-channel-id') || '').toLowerCase();
        chrome.storage.local.get(['tsn_favorites'], (obj) => {
          const fav = obj?.tsn_favorites || {};
          if (icon) {
            if (fav[id]) {
              btn.style.background = 'rgba(239, 68, 68, 0.9)';
              icon.style.fill = '#ffffff';
              icon.style.stroke = '#ffffff';
            } else {
              btn.style.background = 'rgba(0,0,0,0.6)';
              icon.style.fill = 'none';
              icon.style.stroke = '#ffffff';
            }
            btn.style.transform = 'translateY(-50%) scale(1)';
          }
          hideUnifiedTooltip();
        });
      }
    });
  }

  let unifiedTooltipEl = null;
  const ensureUnifiedTooltip = () => {
    if (unifiedTooltipEl) return unifiedTooltipEl;
    const el = document.createElement('div');
    el.style.cssText = [
      'position: fixed',
      'z-index: 9999',
      'max-width: 320px',
      'max-height: 260px',
      'overflow: auto',
      'padding: 8px 10px',
      'border-radius: 8px',
      'border: 1px solid var(--border-light)',
      'background: var(--bg-secondary)',
      'color: var(--text-primary)',
      'box-shadow: var(--shadow-medium)',
      'line-height: 1.5',
      'white-space: pre-wrap',
      'display: none'
    ].join(';');
    document.body.appendChild(el);
    unifiedTooltipEl = el;
    return el;
  };

  const positionUnifiedTooltip = (ev) => {
    if (!unifiedTooltipEl || unifiedTooltipEl.style.display === 'none') return;
    const padding = 12;
    let x = ev.clientX + padding;
    let y = ev.clientY + padding;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const rect = unifiedTooltipEl.getBoundingClientRect();
    if (x + rect.width > vw - 4) x = Math.max(4, vw - rect.width - 4);
    if (y + rect.height > vh - 4) y = Math.max(4, vh - rect.height - 4);
    unifiedTooltipEl.style.left = `${x}px`;
    unifiedTooltipEl.style.top = `${y}px`;
  };

  const hoverSelector = '.channel-desc, .follow-age, .stream-title';

  addListenerOnce(channelsList, 'mouseover', (e) => {
    const target = e.target.closest(hoverSelector);
    if (!target) return;
    
    
    if (!shouldShowTooltip(target, 'channels')) return;
    
    const content = target.getAttribute('data-full') || target.textContent || '';
    const tip = ensureUnifiedTooltip();
    tip.textContent = content;
    tip.style.display = 'block';
    positionUnifiedTooltip(e);
  });

  addListenerOnce(channelsList, 'mousemove', (e) => {
    if (unifiedTooltipEl && unifiedTooltipEl.style.display === 'block') {
      positionUnifiedTooltip(e);
    }
  });

  addListenerOnce(channelsList, 'mouseout', (e) => {
    const leavingHover = (e.target.closest('.channel-desc') || e.target.closest('.follow-age')) && !(e.relatedTarget?.closest?.('.channel-desc') || e.relatedTarget?.closest?.('.follow-age'));
    if (leavingHover && unifiedTooltipEl) {
      unifiedTooltipEl.style.display = 'none';
    }
  });
  
      addListenerOnce(channelsList, 'mouseover', (e) => {
        const item = e.target.closest('.channel-item');
        if (item) {
          const btn = item.querySelector('.btn-fav');
          if (btn) { 
            btn.style.opacity = '1'; 
            btn.style.visibility = 'visible'; 
          }
        }
      });
      addListenerOnce(channelsList, 'mouseout', (e) => {
        const from = e.target.closest('.channel-item');
        const to = e.relatedTarget?.closest?.('.channel-item');
        if (from && from !== to) {
          const btn = from.querySelector('.btn-fav');
          if (btn) { 
            btn.style.opacity = '0'; 
            btn.style.visibility = 'hidden'; 
          }
        }
      });
      addListenerOnce(channelsList, 'click', (e) => {
    if (e.target.closest('.btn-vod')) {
      e.stopPropagation();
      const button = e.target.closest('.btn-vod');
      const channelId = button.getAttribute('data-channel-id');
      const channelName = button.getAttribute('data-channel-name');
      showVodModal(channelId, channelName);
        } else if (e.target.closest('.btn-go-channel')) {
      e.stopPropagation();
      const button = e.target.closest('.btn-go-channel');
      const channelId = button.getAttribute('data-channel-id');
      const href = `https://www.twitch.tv/${channelId}`;
        chrome.tabs.create({ url: href });
        } else if (e.target.closest('.btn-fav')) {
          e.stopPropagation();
          const btn = e.target.closest('.btn-fav');
          const id = String(btn.getAttribute('data-channel-id') || '').toLowerCase();
          
          btn.style.transform = 'translateY(-50%) scale(0.95)';
          
          setTimeout(() => {
          chrome.storage.local.get(['tsn_favorites'], (obj) => {
            const fav = obj?.tsn_favorites || {};
            fav[id] = fav[id] ? false : true;
            if (!fav[id]) delete fav[id];
            chrome.storage.local.set({ tsn_favorites: fav }, () => {
              btn.classList.toggle('is-fav', !!fav[id]);
              btn.closest('.channel-item')?.setAttribute('data-fav', fav[id] ? '1' : '0');
              applyChannelDisplayFilter();
              refresh();
                
                setTimeout(() => {
                  btn.style.transform = 'translateY(-50%) scale(1)';
                }, 100);
            });
          });
          }, 100);
    }
  });
}

document.getElementById('streamsTab').addEventListener('click', () => switchTab('streams'));
document.getElementById('channelsTab').addEventListener('click', () => {
  switchTab('channels');
  renderChannelsList();
});

function showOverviewSubTab(name) {
  scheduleSubTab = name;
  ['Stats', 'Official', 'Typical', 'Clips'].forEach((key) => {
    document.getElementById(`scheduleSub${key}`)?.classList.toggle('active', key.toLowerCase() === name);
  });
  const stats = document.getElementById('overviewStats');
  const clipsPage = document.getElementById('overviewClips');
  const main = document.getElementById('scheduleMain');
  const overlay = document.getElementById('scheduleOverlay');
  const container = document.getElementById('scheduleContainer');
  if (stats) stats.hidden = name !== 'stats';
  if (clipsPage) clipsPage.hidden = name !== 'clips';
  if (main) main.hidden = name !== 'official' && name !== 'typical';
  applyPopupLock(proUnlockedState, false);
  if (container) container.scrollTop = 0;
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
  updateBelowSearchLayout();
}

document.getElementById('scheduleSubStats')?.addEventListener('click', () => showOverviewSubTab('stats'));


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

document.getElementById('scheduleTab')?.addEventListener('click', () => {
  switchTab('schedule');
  showOverviewSubTab(scheduleSubTab);
});

document.getElementById('scheduleBuyBtn')?.addEventListener('click', () => {
  if (insightsCheckoutUrl) chrome.tabs.create({ url: insightsCheckoutUrl });
});

const scheduleActivate = () => {
  const keyInput = document.getElementById('scheduleLicenseKey');
  const messageEl = document.getElementById('scheduleMessage');
  const activateBtn = document.getElementById('scheduleActivateBtn');
  const showMessage = (text) => {
    if (!messageEl) return;
    messageEl.textContent = text || '';
    messageEl.hidden = !text;
  };
  const key = keyInput?.value?.trim() || '';
  if (!key) {
    showMessage(t('proInvalidKey'));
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
      showMessage(t(keyByError[res?.error] || 'proInvalidKey'));
      if (res?.error === 'limit') openProResetPage(key);
      return;
    }
    if (keyInput) keyInput.value = '';
    showMessage('');
    loadScheduleTab();
    refreshProSection();
  });
};

document.getElementById('scheduleActivateBtn')?.addEventListener('click', scheduleActivate);

document.getElementById('clipsBuyBtn')?.addEventListener('click', () => {
  if (insightsCheckoutUrl) chrome.tabs.create({ url: insightsCheckoutUrl });
});

const clipsActivate = () => {
  const keyInput = document.getElementById('clipsLicenseKey');
  const messageEl = document.getElementById('clipsMessage');
  const activateBtn = document.getElementById('clipsActivateBtn');
  const showMessage = (text) => {
    if (!messageEl) return;
    messageEl.textContent = text || '';
    messageEl.hidden = !text;
  };
  const key = keyInput?.value?.trim() || '';
  if (!key) {
    showMessage(t('proInvalidKey'));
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
      showMessage(t(keyByError[res?.error] || 'proInvalidKey'));
      if (res?.error === 'limit') openProResetPage(key);
      return;
    }
    if (keyInput) keyInput.value = '';
    showMessage('');
    loadInsights();
    refreshProSection();
  });
};

document.getElementById('clipsActivateBtn')?.addEventListener('click', clipsActivate);
document.getElementById('clipsLicenseKey')?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') clipsActivate();
});
document.getElementById('scheduleLicenseKey')?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') scheduleActivate();
});

document.getElementById('settingsTab').addEventListener('click', () => switchTab('settings'));

document.getElementById('streamsSearch')?.addEventListener('input', (e) => {
  filterStreams(e.target.value);
});

document.getElementById('channelsSearch')?.addEventListener('input', (e) => {
  filterChannels(e.target.value);
});

const chSelected = new Set();
const chVisibleItems = () => Array.from(document.querySelectorAll('.channel-item')).filter(it => it.style.display !== 'none');
function syncChannelSelectionUI() {
  document.querySelectorAll('.channel-item').forEach(it => {
    it.classList.toggle('ch-selected', chSelected.has(String(it.getAttribute('data-channel-id') || '').toLowerCase()));
  });
  const countEl = document.getElementById('channelSelectCount');
  if (countEl) countEl.textContent = t('channelSelectedItems', [chSelected.size]);
  const applyBtn = document.getElementById('channelSelectApply');
  if (applyBtn) applyBtn.disabled = chSelected.size === 0;
  const title = document.getElementById('channelsHeaderTitle');
  if (title && document.body.classList.contains('ch-selecting')) {
    title.removeAttribute('data-i18n');
    title.textContent = t('channelSelectedItems', [chSelected.size]);
  }
}
function setChannelSelectMode(on) {
  document.body.classList.toggle('ch-selecting', on);
  const toggleLabel = document.querySelector('#channelSelectToggle span');
  if (toggleLabel) {
    toggleLabel.setAttribute('data-i18n', on ? 'channelSelectDone' : 'channelSelectMode');
    toggleLabel.textContent = t(on ? 'channelSelectDone' : 'channelSelectMode');
  }
  const title = document.getElementById('channelsHeaderTitle');
  if (title && !on) {
    title.setAttribute('data-i18n', 'channelManagement');
    title.textContent = t('channelManagement');
  }
  if (!on) {
    chSelected.clear();
    document.getElementById('channelSelectMenu')?.classList.remove('open');
  }
  syncChannelSelectionUI();
}
function applyChannelNotifications(enabled) {
  if (chSelected.size === 0) return;
  const ids = Array.from(document.querySelectorAll('.channel-item'))
    .filter(it => chSelected.has(String(it.getAttribute('data-channel-id') || '').toLowerCase()))
    .map(it => it.getAttribute('data-channel-id'));
  chrome.runtime.sendMessage({ type: 'notification:get' }, (getRes) => {
    const settings = { ...(getRes?.settings || {}) };
    ids.forEach(id => { settings[id] = enabled; });
    chrome.runtime.sendMessage({ type: 'notification:save', settings }, (res) => {
      if (chrome.runtime.lastError || !res?.ok) return;
      ids.forEach(id => {
        const cb = document.querySelector(`.channel-item[data-channel-id="${CSS.escape(id)}"] input[type="checkbox"]`);
        if (cb) cb.checked = enabled;
        if (enabled) chrome.runtime.sendMessage({ type: 'notification:checkChannel', channelId: id }, () => void chrome.runtime.lastError);
      });
      setChannelSelectMode(false);
    });
  });
}
document.getElementById('channelSelectToggle')?.addEventListener('click', () => {
  setChannelSelectMode(!document.body.classList.contains('ch-selecting'));
});
document.getElementById('channelFilterRow')?.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-ch-filter]');
  if (!btn) return;
  channelDisplayFilter = btn.getAttribute('data-ch-filter');
  document.querySelectorAll('#channelFilterRow .ch-filter').forEach(b => b.classList.toggle('active', b === btn));
  applyChannelDisplayFilter();
});
document.getElementById('channelsList')?.addEventListener('click', (e) => {
  if (!document.body.classList.contains('ch-selecting')) return;
  const item = e.target.closest('.channel-item');
  if (!item) return;
  e.preventDefault();
  e.stopPropagation();
  const id = String(item.getAttribute('data-channel-id') || '').toLowerCase();
  if (chSelected.has(id)) chSelected.delete(id); else chSelected.add(id);
  syncChannelSelectionUI();
}, true);
document.getElementById('channelSelectMenuBtn')?.addEventListener('click', (e) => {
  e.stopPropagation();
  document.getElementById('channelSelectMenu')?.classList.toggle('open');
});
document.addEventListener('click', (e) => {
  const menu = document.getElementById('channelSelectMenu');
  if (menu?.classList.contains('open') && !e.target.closest('#channelSelectMenu')) menu.classList.remove('open');
});
document.getElementById('channelSelectMenu')?.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-ch-menu]');
  if (!btn) return;
  const action = btn.getAttribute('data-ch-menu');
  document.getElementById('channelSelectMenu')?.classList.remove('open');
  if (action === 'off') { applyChannelNotifications(false); return; }
  const visible = chVisibleItems();
  const pick = (pred) => visible.filter(pred).forEach(it => chSelected.add(String(it.getAttribute('data-channel-id') || '').toLowerCase()));
  if (action === 'all') pick(() => true);
  else if (action === 'live') pick(it => it.getAttribute('data-live') === '1');
  else if (action === 'fav') pick(it => it.getAttribute('data-fav') === '1');
  else if (action === 'invert') visible.forEach(it => {
    const id = String(it.getAttribute('data-channel-id') || '').toLowerCase();
    if (chSelected.has(id)) chSelected.delete(id); else chSelected.add(id);
  });
  syncChannelSelectionUI();
});
document.getElementById('channelSelectApply')?.addEventListener('click', () => applyChannelNotifications(true));

document.getElementById('addChannel').addEventListener('click', () => {
  const input = document.getElementById('channelInput');
  const value = input.value.trim();
  if (!value) {
    showStatus(t('pleaseEnterChannelName'), 'error');
    return;
  }
  
  const newChannels = parseChannels(value);
  chrome.runtime.sendMessage({ type: 'streams:add', usernames: newChannels }, (response) => {
    if (chrome.runtime.lastError) {
      debugLog('Error adding channels:', chrome.runtime.lastError.message);
      showStatus(`❌ ${t('addFailed', [chrome.runtime.lastError.message])}`, 'error');
      return;
    }
    if (response?.ok) {
      input.value = '';
      renderChips(response.channels || []);
      showStatus(t('addedChannels', [newChannels.length]), 'success');
      saveSettings();
      
      const currentTab = document.querySelector('.tab-btn.active');
      if (currentTab && currentTab.id === 'channelsTab') {
        renderChannelsList();
      }
    } else {
      showStatus(t('addChannelFailed'), 'error');
    }
  });
});

document.getElementById('addKickChannel')?.addEventListener('click', () => {
  const input = document.getElementById('kickChannelInput');
  const value = input?.value?.trim?.() || '';
  if (!value) {
    showStatus(t('pleaseEnterChannelName'), 'error');
    return;
  }

  const newSlugs = parseKickSlugs(value);
  chrome.runtime.sendMessage({ type: 'kick:channels:add', slugs: newSlugs }, (response) => {
    if (chrome.runtime.lastError) {
      debugLog('Error adding kick channels:', chrome.runtime.lastError.message);
      showStatus(`❌ ${chrome.runtime.lastError.message}`, 'error');
      return;
    }
    if (response?.ok) {
      if (input) input.value = '';
      loadKickChannels();
      showStatus(t('addedChannels', [newSlugs.length]) || `已新增 ${newSlugs.length} 個 Kick 頻道`, 'success');
      const currentTab = document.querySelector('.tab-btn.active');
      if (currentTab && currentTab.id === 'streamsTab') {
        refresh();
      }
    } else {
      showStatus(t('addChannelFailed') || 'Kick add failed', 'error');
    }
  });
});

        document.getElementById('authorizeBtn').addEventListener('click', () => {
          const btn = document.getElementById('authorizeBtn');
          btn.disabled = true;
          while (btn.firstChild) {
            btn.removeChild(btn.firstChild);
          }
          const authSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
          authSvg.setAttribute('width', '12');
          authSvg.setAttribute('height', '12');
          authSvg.setAttribute('viewBox', '0 0 24 24');
          authSvg.setAttribute('fill', 'none');
          authSvg.setAttribute('stroke', 'currentColor');
          authSvg.setAttribute('stroke-width', '2');
          authSvg.setAttribute('stroke-linecap', 'round');
          authSvg.setAttribute('stroke-linejoin', 'round');
          authSvg.style.cssText = 'margin-right: 4px; animation: spin 1s linear infinite;';
          
          const authPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
          authPath.setAttribute('d', 'M21 12a9 9 0 11-6.219-8.56');
          authSvg.appendChild(authPath);
          btn.appendChild(authSvg);
          btn.appendChild(document.createTextNode(t('authorizing')));
          
          chrome.runtime.sendMessage({ type: 'auth:start' }, (response) => {
            btn.disabled = false;
            btn.textContent = `🔑 ${t('authorizeTwitchAccount')}`;
            
            if (chrome.runtime.lastError) {
              debugLog('Error during authorization:', chrome.runtime.lastError.message);
              showStatus(`❌ ${t('authorizationFailed', [chrome.runtime.lastError.message])}`, 'error');
              return;
            }
            if (response?.ok) {
              showStatus(`✅ ${t('authorizationSuccess')}`, 'success');
              updateAuthStatus(true);
              refresh();
              promptEnableAutoFollow();
            } else {
              showStatus(`❌ ${t('authorizationFailed', [response?.error || t('unknown')])}`, 'error');
            }
          });
        });

        document.getElementById('headerAuthBtn').addEventListener('click', () => {
          const btn = document.getElementById('headerAuthBtn');
          btn.disabled = true;
          while (btn.firstChild) {
            btn.removeChild(btn.firstChild);
          }
          const authSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
          authSvg.setAttribute('width', '12');
          authSvg.setAttribute('height', '12');
          authSvg.setAttribute('viewBox', '0 0 24 24');
          authSvg.setAttribute('fill', 'none');
          authSvg.setAttribute('stroke', 'currentColor');
          authSvg.setAttribute('stroke-width', '2');
          authSvg.setAttribute('stroke-linecap', 'round');
          authSvg.setAttribute('stroke-linejoin', 'round');
          authSvg.style.cssText = 'margin-right: 4px; animation: spin 1s linear infinite;';
          
          const authPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
          authPath.setAttribute('d', 'M21 12a9 9 0 11-6.219-8.56');
          authSvg.appendChild(authPath);
          btn.appendChild(authSvg);
          btn.appendChild(document.createTextNode(t('authorizing')));
          
          chrome.runtime.sendMessage({ type: 'auth:start' }, (response) => {
            btn.disabled = false;
            btn.textContent = `🔑 ${t('authorizeTwitchAccount')}`;
            
            if (chrome.runtime.lastError) {
              debugLog('Error during authorization:', chrome.runtime.lastError.message);
              showStatus(`❌ ${t('authorizationFailed', [chrome.runtime.lastError.message])}`, 'error');
              return;
            }
            if (response?.ok) {
              showStatus(`✅ ${t('authorizationSuccess')}`, 'success');
              updateAuthStatus(true);
              refresh();
              loadUserProfile();
              promptEnableAutoFollow();
            } else {
              showStatus(`❌ ${t('authorizationFailed', [response?.error || t('unknown')])}`, 'error');
            }
          });
        });

        document.getElementById('headerAuthBtn2').addEventListener('click', () => {
          const btn = document.getElementById('headerAuthBtn2');
          btn.disabled = true;
          while (btn.firstChild) {
            btn.removeChild(btn.firstChild);
          }
          const authSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
          authSvg.setAttribute('width', '12');
          authSvg.setAttribute('height', '12');
          authSvg.setAttribute('viewBox', '0 0 24 24');
          authSvg.setAttribute('fill', 'none');
          authSvg.setAttribute('stroke', 'currentColor');
          authSvg.setAttribute('stroke-width', '2');
          authSvg.setAttribute('stroke-linecap', 'round');
          authSvg.setAttribute('stroke-linejoin', 'round');
          authSvg.style.cssText = 'margin-right: 4px; animation: spin 1s linear infinite;';
          
          const authPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
          authPath.setAttribute('d', 'M21 12a9 9 0 11-6.219-8.56');
          authSvg.appendChild(authPath);
          btn.appendChild(authSvg);
          btn.appendChild(document.createTextNode(t('authorizing')));
          
          chrome.runtime.sendMessage({ type: 'auth:start' }, (response) => {
            btn.disabled = false;
            btn.textContent = `🔑 ${t('authorizeTwitchAccount')}`;
            
            if (chrome.runtime.lastError) {
              debugLog('Error during authorization:', chrome.runtime.lastError.message);
              showStatus(`❌ ${t('authorizationFailed', [chrome.runtime.lastError.message])}`, 'error');
              return;
            }
            if (response?.ok) {
              showStatus(`✅ ${t('authorizationSuccess')}`, 'success');
              updateAuthStatus(true);
              refresh();
              loadUserProfile();
              promptEnableAutoFollow();
            } else {
              showStatus(`❌ ${t('authorizationFailed', [response?.error || t('unknown')])}`, 'error');
            }
          });
        });

        document.getElementById('testAutoFollow').addEventListener('click', () => {
          const btn = document.getElementById('testAutoFollow');
          btn.disabled = true;
          while (btn.firstChild) {
            btn.removeChild(btn.firstChild);
          }
          const fetchSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
          fetchSvg.setAttribute('width', '12');
          fetchSvg.setAttribute('height', '12');
          fetchSvg.setAttribute('viewBox', '0 0 24 24');
          fetchSvg.setAttribute('fill', 'none');
          fetchSvg.setAttribute('stroke', 'currentColor');
          fetchSvg.setAttribute('stroke-width', '2');
          fetchSvg.setAttribute('stroke-linecap', 'round');
          fetchSvg.setAttribute('stroke-linejoin', 'round');
          fetchSvg.style.cssText = 'margin-right: 4px; animation: spin 1s linear infinite;';
          
          const fetchPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
          fetchPath.setAttribute('d', 'M21 12a9 9 0 11-6.219-8.56');
          fetchSvg.appendChild(fetchPath);
          btn.appendChild(fetchSvg);
          btn.appendChild(document.createTextNode(t('fetching')));
          
          chrome.runtime.sendMessage({ type: 'test:autoFollow' }, (response) => {
            btn.disabled = false;
            btn.textContent = t('manualTriggerAutoFetch');
            
            if (chrome.runtime.lastError) {
              debugLog('Error triggering auto-follow:', chrome.runtime.lastError.message);
              showStatus(`❌ ${t('fetchFailed', [chrome.runtime.lastError.message])}`, 'error');
              return;
            }
            if (response?.ok) {
              let message = '';
              if (response.newCount > 0 && response.removedCount > 0) {
                message = `✅ ${t('syncComplete', [response.newCount, response.removedCount])}`;
              } else if (response.newCount > 0) {
                message = `✅ ${t('fetchSuccess', [response.newCount])}`;
              } else if (response.removedCount > 0) {
                message = `✅ ${t('removedChannels', [response.removedCount])}`;
              } else {
                message = `✅ ${t('fetchComplete', [response.count])}`;
              }
              showStatus(message, 'success');
              loadChannels();
              
              const currentTab = document.querySelector('.tab-btn.active');
              if (currentTab && currentTab.id === 'channelsTab') {
                renderChannelsList();
              }
            } else {
              showStatus(`❌ ${t('fetchFailed', [response?.error || t('unknown')])}`, 'error');
            }
          });
        });





function showChoiceDialog(title, message, confirmText, onConfirm, onCancel, cancelText = null) {
  const overlay = document.createElement('div');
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
    z-index: 10000;
  `;
  const dialog = document.createElement('div');
  dialog.style.cssText = `
    background: var(--bg-secondary);
    border: 1px solid var(--border-light);
    border-radius: var(--radius-md);
    padding: var(--spacing-lg);
    max-width: 320px;
    width: 90%;
    box-shadow: var(--shadow-strong);
  `;
  const contentDiv = document.createElement('div');
  contentDiv.style.cssText = 'margin-bottom: var(--spacing-md);';
  
  const titleDiv = document.createElement('div');
  titleDiv.style.cssText = 'font-size: calc(16px * var(--tsn-font-scale,1)); font-weight: 600; color: var(--text-primary); margin-bottom: var(--spacing-sm);';
  titleDiv.textContent = title;
  
  const messageDiv = document.createElement('div');
  messageDiv.style.cssText = 'font-size: calc(14px * var(--tsn-font-scale,1)); color: var(--text-secondary); line-height: 1.5;';
  if (message && typeof message === 'string' && message.indexOf('<br>') !== -1) {
    const parts = message.split('<br>');
    parts.forEach((part, index) => {
      if (index > 0) {
        messageDiv.appendChild(document.createElement('br'));
      }
      messageDiv.appendChild(document.createTextNode(part));
    });
  } else {
    messageDiv.textContent = message;
  }
  
  contentDiv.appendChild(titleDiv);
  contentDiv.appendChild(messageDiv);
  
  const buttonDiv = document.createElement('div');
  buttonDiv.style.cssText = 'display: flex; gap: var(--spacing-sm); justify-content: flex-end;';
  
  const cancelBtn = document.createElement('button');
  cancelBtn.id = 'choiceCancel';
  cancelBtn.style.cssText = 'padding: 8px 16px; background: var(--bg-tertiary); color: var(--text-secondary); border: 1px solid var(--border-light); border-radius: var(--radius-sm); cursor: pointer; font-size: calc(13px * var(--tsn-font-scale,1)); font-weight: 500;';
  cancelBtn.textContent = cancelText || t('cancel') || 'Cancel';
  
  const okBtn = document.createElement('button');
  okBtn.id = 'choiceOk';
  okBtn.style.cssText = 'padding: 8px 16px; background: #7c3aed; color: white; border: 1px solid #7c3aed; border-radius: var(--radius-sm); cursor: pointer; font-size: calc(13px * var(--tsn-font-scale,1)); font-weight: 600;';
  okBtn.textContent = confirmText;
  
  buttonDiv.appendChild(cancelBtn);
  buttonDiv.appendChild(okBtn);
  
  dialog.appendChild(contentDiv);
  dialog.appendChild(buttonDiv);
  overlay.appendChild(dialog);
  document.body.appendChild(overlay);
  const cancelBtnEl = dialog.querySelector('#choiceCancel');
  const okBtnEl = dialog.querySelector('#choiceOk');
  const cleanup = () => { document.body.removeChild(overlay); };
  cancelBtnEl.addEventListener('click', () => { cleanup(); if (onCancel) onCancel(); });
  okBtnEl.addEventListener('click', () => { cleanup(); if (onConfirm) onConfirm(); });
  overlay.addEventListener('click', (e) => { if (e.target === overlay) { cleanup(); } });
}

function enableAutoFollowSetting() {
  const autoFollowEl = document.getElementById('autoFollow');
  if (autoFollowEl) autoFollowEl.checked = true;
  saveSettings();
  try { chrome.storage.local.set({ autoFollowPromptCompleted: true }).catch(() => {}); } catch (_) {}
}

function promptEnableAutoFollow() {
  const title = t('autoFollowPromptTitle') || 'Enable Auto Tracking?';
  const message = t('autoFollowPromptMessage') || 'When enabled, it will automatically sync streamers you follow on your Twitch account';
  const confirmText = t('enableAction') || 'Enable';
  showChoiceDialog(title, message, confirmText, enableAutoFollowSetting, () => {
    try { chrome.storage.local.set({ autoFollowPromptCompleted: true }).catch(() => {}); } catch (_) {}
  });
}
document.getElementById('channelInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    document.getElementById('addChannel').click();
  }
});

document.getElementById('kickChannelInput')?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    document.getElementById('addKickChannel')?.click();
  }
});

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

function deleteAllChannels() {
  const confirmMessage = t('deleteAllChannelsConfirm');
  showConfirmDialog(confirmMessage, () => {
    chrome.runtime.sendMessage({ type: 'streams:deleteAll' }, (response) => {
      if (chrome.runtime.lastError) {
        debugLog('Error deleting all channels:', chrome.runtime.lastError.message);
        showStatus(`❌ ${chrome.runtime.lastError.message}`, 'error');
        return;
      }
      if (response?.ok) {
        showStatus(t('allChannelsDeleted'), 'success');
        renderChips([]);
        refresh();
      } else {
        showStatus(`❌ ${response?.error || t('deleteFailed') || 'Delete failed'}`, 'error');
      }
    });
  });
}

function deleteAllKickChannels() {
  const confirmMessage =
    t('deleteAllKickChannelsConfirm') ||
    '確定要刪除所有 Kick 頻道嗎？<br>此操作無法復原。';

  showConfirmDialog(confirmMessage, () => {
    chrome.runtime.sendMessage({ type: 'kick:channels:deleteAll' }, (response) => {
      if (chrome.runtime.lastError) {
        debugLog('Error deleting all kick channels:', chrome.runtime.lastError.message);
        showStatus(`❌ ${chrome.runtime.lastError.message}`, 'error');
        return;
      }
      if (response?.ok) {
        showStatus(t('allKickChannelsDeleted') || '已刪除所有 Kick 頻道', 'success');
        loadKickChannels();
        refresh();
      } else {
        showStatus(`❌ ${response?.error || t('deleteFailed') || 'Delete failed'}`, 'error');
      }
    });
  });
}

document.addEventListener('DOMContentLoaded', () => {
      initAudioBarControls();
      const settingsElements = ['muteNotifications', 'hidePreviews', 'pollMinutes', 'autoFollow', 'translationEnabled', 'translationProvider', 'targetLanguage', 'customPrefix', 'translationDisplayStyle', 'translationTranslateBots', 'translationInputPreview', 'useKDisplay', 'autoBonusEnabled', 'chattersCountEnabled', 'themeMode', 'extensionLanguage'];
  settingsElements.forEach(id => {
    const element = document.getElementById(id);
    if (element) {
      addListenerOnce(element, 'change', saveSettings, `setting_${id}`);
    }
  });
  initTranslationScopeAndPreview();

  window.showSupportHint = (anchor, kind) => {
    if (!anchor) return;
    document.querySelectorAll('.support-hint').forEach((el) => el.remove());
    const hint = document.createElement('div');
    hint.className = 'support-hint';
    const link = document.createElement('a');
    link.href = 'https://ko-fi.com/pocket377';
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = t(kind === 'import' ? 'supportHintImportText' : 'supportHintText') || 'Backup done! If you like this tool, feel free to buy me a coffee!';
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'support-hint-close';
    close.setAttribute('aria-label', 'Close');
    close.textContent = '×';
    close.addEventListener('click', () => hint.remove());
    hint.append(link, close);
    const row = anchor.closest('.backup-buttons, .drive-panel__actions, .settings-grid') || anchor.parentElement;
    (row || anchor).after(hint);
  };

  const exportBtn = document.getElementById('exportSettings');
  if (exportBtn) {
    exportBtn.addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: 'settings:export' }, (response) => {
      if (chrome.runtime.lastError) {
        debugLog('Error exporting settings:', chrome.runtime.lastError.message);
        showStatus(`❌ ${chrome.runtime.lastError.message}`, 'error');
        return;
      }
      if (response?.ok) {
        const dataStr = JSON.stringify(response.data, null, 2);
        const dataBlob = new Blob([dataStr], { type: 'application/json' });
        const url = URL.createObjectURL(dataBlob);
        
        const timestamp = new Date().toISOString().slice(0, 19).replace(/:/g, '-');
        const filename = `twitch-live-extension-settings-${timestamp}.json`;
        
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
        
        showStatus(`✅ ${t('exportSuccess')}`, 'success');
        window.showSupportHint(exportBtn);
      } else {
        showStatus(`❌ ${response?.error || 'Export failed'}`, 'error');
      }
    });
    });
  }

  const importBtn = document.getElementById('importSettings');
  if (importBtn) {
    importBtn.addEventListener('click', () => {
      document.getElementById('importFileInput').click();
    });
  }

  const importFileInput = document.getElementById('importFileInput');
  if (importFileInput) {
    importFileInput.addEventListener('change', (event) => {
    const file = event.target.files[0];
    event.target.value = '';
    if (file && file.size > 5 * 1024 * 1024) {
      showStatus(`❌ ${t('importFailed', ['File too large'])}`, 'error');
      return;
    }
    if (!file) {
      showStatus(`❌ ${t('noFileSelected')}`, 'error');
      return;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const importData = JSON.parse(e.target.result);
        
        if (!importData.version || !importData.settings) {
          throw new Error('Invalid settings file format');
        }

        const confirmMessage = t('importConfirm', [importData.timestamp || 'Unknown']);
        showConfirmDialog(confirmMessage, () => {
          chrome.runtime.sendMessage({ type: 'settings:import', data: importData }, (response) => {
            if (chrome.runtime.lastError) {
              debugLog('Error importing settings:', chrome.runtime.lastError.message);
              showStatus(`❌ ${chrome.runtime.lastError.message}`, 'error');
              return;
            }
            if (response?.ok) {
              showStatus(`✅ ${t('importSuccess')}`, 'success');
              window.showSupportHint(importBtn, 'import');
              loadSettings();
              setTimeout(() => {
                refresh();
              }, 100);
            } else {
              showStatus(`❌ ${t('importFailed', [response?.error || 'Unknown error'])}`, 'error');
            }
          });
        }, null, t('confirmImport'));
      } catch (error) {
        console.error('Error parsing import file:', error);
        showStatus(`❌ ${t('importFailed', [error.message])}`, 'error');
      }
    };
    reader.onerror = () => showStatus(`❌ ${t('importFailed', ['Read error'])}`, 'error');
    reader.readAsText(file);
    });
    
    importFileInput.value = '';
  }
  
  const deleteAllBtn = document.getElementById('deleteAllChannels');
  if (deleteAllBtn) {
    deleteAllBtn.addEventListener('click', deleteAllChannels);
  }

  const deleteAllKickBtn = document.getElementById('deleteAllKickChannels');
  if (deleteAllKickBtn) {
    deleteAllKickBtn.addEventListener('click', deleteAllKickChannels);
  }

  const COLLAPSED_SECTIONS_KEY = 'tsn_collapsed_sections';
  document.querySelectorAll('.settings-section').forEach((section) => {
    if (section.id === 'donationSection' || section.id === 'autoTrackingSection') return;
    const title = section.querySelector(':scope > .section-title');
    if (!title) return;
    section.classList.add('settings-section--collapsible');
    let body = section.querySelector(':scope > .section-body');
    if (!body) {
      body = document.createElement('div');
      body.className = 'section-body';
      if (section.id) body.id = `${section.id}Body`;
      title.after(body);
      let node = body.nextSibling;
      while (node) {
        const next = node.nextSibling;
        body.appendChild(node);
        node = next;
      }
    }
    if (!title.classList.contains('section-title--toggle')) {
      title.classList.add('section-title--toggle');
      title.setAttribute('role', 'button');
      title.setAttribute('tabindex', '0');
      title.setAttribute('aria-expanded', 'true');
      if (body.id) title.setAttribute('aria-controls', body.id);
      const chevron = document.createElement('span');
      chevron.className = 'section-chevron';
      chevron.setAttribute('aria-hidden', 'true');
      chevron.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>';
      title.appendChild(chevron);
    }
  });
  const collapsibleSections = document.querySelectorAll('.settings-section--collapsible');
  if (collapsibleSections.length) {
    const defaults = { kickChannelSection: true };
    const applyCollapsed = (section, toggle, collapsed) => {
      section.classList.toggle('is-collapsed', collapsed);
      toggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    };
    chrome.storage.local.get([COLLAPSED_SECTIONS_KEY, 'tsn_kick_section_collapsed'], (result) => {
      if (chrome.runtime.lastError) return;
      const stored = result?.[COLLAPSED_SECTIONS_KEY] || {};
      if (stored.kickChannelSection === undefined && result?.tsn_kick_section_collapsed !== undefined) {
        stored.kickChannelSection = result.tsn_kick_section_collapsed !== false;
      }
      collapsibleSections.forEach((section) => {
        const toggle = section.querySelector('.section-title--toggle');
        if (!toggle) return;
        const collapsed = stored[section.id] !== undefined ? !!stored[section.id] : !!defaults[section.id];
        applyCollapsed(section, toggle, collapsed);
      });
    });
    collapsibleSections.forEach((section) => {
      const toggle = section.querySelector('.section-title--toggle');
      if (!toggle) return;
      const flip = () => {
        const collapsed = !section.classList.contains('is-collapsed');
        applyCollapsed(section, toggle, collapsed);
        chrome.storage.local.get([COLLAPSED_SECTIONS_KEY], (result) => {
          const stored = result?.[COLLAPSED_SECTIONS_KEY] || {};
          stored[section.id] = collapsed;
          chrome.storage.local.set({ [COLLAPSED_SECTIONS_KEY]: stored }).catch(() => {});
        });
      };
      toggle.addEventListener('click', flip);
      toggle.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          flip();
        }
      });
    });
  }

  const kickNotificationContainer = document.getElementById('kickNotificationChannels');
  if (kickNotificationContainer) {
    kickNotificationContainer.addEventListener('change', (e) => {
      if (e.target?.type !== 'checkbox') return;
      const slug = e.target.getAttribute('data-kick-slug');
      if (!slug) return;

      const kickKey = `kick:${String(slug).toLowerCase()}`;
      const enabled = !!e.target.checked;

      chrome.runtime.sendMessage({ type: 'notification:get' }, (notificationResponse) => {
        if (chrome.runtime.lastError) {
          debugLog('Error loading notification settings:', chrome.runtime.lastError.message);
          return;
        }

        const notificationSettings = notificationResponse?.settings || {};
        notificationSettings[kickKey] = enabled;

        chrome.runtime.sendMessage({ type: 'notification:save', settings: notificationSettings }, (saveResponse) => {
          if (chrome.runtime.lastError) {
            debugLog('Error saving notification settings:', chrome.runtime.lastError.message);
            return;
          }

          if (saveResponse?.ok && enabled) {
            chrome.runtime.sendMessage({ type: 'notification:checkChannel', channelId: kickKey });
          }
        });
      });
    });
  }
  
  const selectAllBtn = document.getElementById('selectAllNotifications');
  const deselectAllBtn = document.getElementById('deselectAllNotifications');
  
  if (selectAllBtn) {
    selectAllBtn.addEventListener('click', () => {
      const checkboxes = document.querySelectorAll('#notificationChannels input[type="checkbox"]');
      checkboxes.forEach(checkbox => {
        checkbox.checked = true;
        checkbox.dispatchEvent(new Event('change', { bubbles: true }));
      });
    });
  }
  
  if (deselectAllBtn) {
    deselectAllBtn.addEventListener('click', () => {
      const checkboxes = document.querySelectorAll('#notificationChannels input[type="checkbox"]');
      checkboxes.forEach(checkbox => {
        checkbox.checked = false;
        checkbox.dispatchEvent(new Event('change', { bubbles: true }));
      });
    });
  }
});

chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === 'pro:stateChanged') {
      refreshProSection();
      refreshAllBindGates();
      if (typeof window.refreshDriveAuthUI === 'function') window.refreshDriveAuthUI();
      return;
    }
    if (msg?.type === 'clips:refreshDone') { stopClipsRefreshing(); loadInsights(); return; }
    if (msg?.type === 'insights:update') {
      fillProFollowers(document.getElementById('channelsList') || document);
      if (document.getElementById('scheduleContent')?.classList.contains('active') && (scheduleSubTab === 'stats' || scheduleSubTab === 'clips')) loadInsights(true);
      if (document.getElementById('scheduleContent')?.classList.contains('active') && (scheduleSubTab === 'official' || scheduleSubTab === 'typical')) loadScheduleTab();
      return;
    }
  if (msg?.type === 'streams:update') {
    if (document.body.dataset.activeTab === 'schedule' && (scheduleSubTab === 'stats' || scheduleSubTab === 'clips')) loadInsights(true);
    if (document.body.dataset.activeTab === 'schedule' && (scheduleSubTab === 'official' || scheduleSubTab === 'typical')) loadScheduleTab();
    chrome.runtime.sendMessage({ type: 'settings:get' }, async (res) => {
      if (chrome.runtime.lastError) {
        debugLog('Error loading settings in message listener:', chrome.runtime.lastError.message);
        await renderStreamList(msg.payload || [], {});
        return;
      }
      await renderStreamList(msg.payload || [], res?.settings || {});
      updateAudioBar(currentAudioState);
    });
  }
  if (msg?.type === 'audio:status') {
    const wasPlaying = !!currentAudioState?.playing;
    const prevLogin = String(currentAudioState?.username || '').toLowerCase();
    updateAudioBar(msg.state || null);
    if (msg.state?.playing) {
      const nextLogin = String(msg.state.username || '').toLowerCase();
      if (!wasPlaying || prevLogin !== nextLogin) {
        const name = msg.state.displayName || msg.state.username || '';
        showStatus(t('backgroundAudioStarted', [name]), 'success');
      }
    }
  }
  if (msg?.type === 'audio:loading') {
    if (msg.loading?.username) {
      setStreamAudioLoading(msg.loading.username, true);
    } else {
      setStreamAudioLoading(null, false);
    }
  }
  if (msg?.type === 'audio:failed') {
    setStreamAudioLoading(null, false);
    updateAudioBar(null);
    if (msg.error === 'not_authorized') {
      showStatus(t('backgroundAudioNeedAuth'), 'error');
    } else {
      showStatus(`❌ ${msg.error || t('backgroundAudioFailed')}`, 'error');
    }
  }
});

function updateStreamTimes() {
  const timeElements = document.querySelectorAll('.live-time-badge');
  timeElements.forEach(element => {
    const streamItem = element.closest('.stream-item');
    if (streamItem) {
      const startTime = streamItem.dataset.startTime;
      if (startTime) {
        const newTime = formatStreamTime(startTime);
        if (element.textContent !== newTime) {
          element.textContent = newTime;
        }
      }
    }
  });
  
}

let timeUpdateInterval;
let countdownInterval;
  let autoRefreshInterval;

let pollInterval = 60;

function startTimeUpdates() {
  if (timeUpdateInterval) {
    clearInterval(timeUpdateInterval);
  }
  timeUpdateInterval = setInterval(updateStreamTimes, 1000);
}

function stopTimeUpdates() {
  if (timeUpdateInterval) {
    clearInterval(timeUpdateInterval);
    timeUpdateInterval = null;
  }
}

function startCountdown() {
  if (countdownInterval) {
    clearInterval(countdownInterval);
  }
  updateCountdown();
  countdownInterval = setInterval(updateCountdown, 1000);
}

function stopCountdown() {
  if (countdownInterval) {
    clearInterval(countdownInterval);
    countdownInterval = null;
  }
}

function startAutoRefresh() {
  if (autoRefreshInterval) {
    clearInterval(autoRefreshInterval);
  }
  autoRefreshInterval = setInterval(() => {
    chrome.runtime.sendMessage({ type: 'streams:list' }, (response) => {
      if (chrome.runtime.lastError) {
        debugLog('Error refreshing streams:', chrome.runtime.lastError.message);
        return;
      }
      if (response?.payload) {
        chrome.runtime.sendMessage({ type: 'settings:get' }, async (settingsRes) => {
          if (chrome.runtime.lastError) {
            await renderStreamList(response.payload, {});
            return;
          }
          await renderStreamList(response.payload, settingsRes?.settings || {});
        });
      }
    });
  }, 10000);
}

function stopAutoRefresh() {
  if (autoRefreshInterval) {
    clearInterval(autoRefreshInterval);
    autoRefreshInterval = null;
  }
}

function updateCountdown() {
  chrome.runtime.sendMessage({ type: 'countdown:get' }, (response) => {
    if (chrome.runtime.lastError) {
      debugLog('Error getting countdown:', chrome.runtime.lastError.message);
      return;
    }
    
    if (response?.ok) {
      const remaining = response.remaining || 0;
      
      const countdownElements = [
        document.getElementById('countdown'),
        document.getElementById('channelsCountdown'),
        document.getElementById('settingsCountdown'),
        document.getElementById('insightsCountdown'),
        document.getElementById('scheduleCountdown')
      ];
      
      countdownElements.forEach(element => {
        if (element) {
          element.textContent = remaining;
        }
      });
      
      const updateInfoElements = [
        document.getElementById('updateInfo'),
        document.getElementById('channelsUpdateInfo'),
        document.getElementById('settingsUpdateInfo'),
        document.getElementById('insightsUpdateInfo'),
        document.getElementById('scheduleUpdateInfo')
      ];
      
      updateInfoElements.forEach(element => {
        if (element) {
          element.style.display = 'flex';
        }
      });

      
      try {
        const settingsLastUpdate = document.getElementById('settingsLastUpdate');
        if (settingsLastUpdate && !settingsLastUpdate.textContent) {
          const now = new Date().toLocaleTimeString(uiLocaleTag(), {
            hour12: true,
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit'
          });
          settingsLastUpdate.textContent = now;
        }
      } catch (_) {}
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
  document.documentElement.classList.remove('tsn-i18n-pending');
}

function loadUserProfile() {
  chrome.runtime.sendMessage({ type: 'auth:check' }, (authResponse) => {
    if (chrome.runtime.lastError) {
      debugLog('Error checking auth status:', chrome.runtime.lastError.message);
      return;
    }
    
    const isAuthorized = authResponse?.authorized || false;
    
    if (isAuthorized) {
      chrome.runtime.sendMessage({ type: 'auth:getUserInfo' }, (response) => {
        if (chrome.runtime.lastError) {
          debugLog('Error loading user profile:', chrome.runtime.lastError.message);
          return;
        }
        
        if (response?.userInfo) {
          const { id, login, display_name, description, profile_image_url, email, created_at } = response.userInfo;
          
          const userAvatar = document.getElementById('userAvatar');
          const userName = document.getElementById('userName');
          const headerAuthBtn = document.getElementById('headerAuthBtn');
          
          if (userAvatar && userName) {
            userAvatar.src = smallAvatarUrl(profile_image_url);
            userAvatar.style.display = 'block';
            userName.textContent = display_name;
            userName.style.display = 'block';
            if (headerAuthBtn) {
              headerAuthBtn.style.display = 'none';
            }
          }
          
          const userAvatar2 = document.getElementById('userAvatar2');
          const userName2 = document.getElementById('userName2');
          const headerAuthBtn2 = document.getElementById('headerAuthBtn2');
          
          if (userAvatar2 && userName2) {
            userAvatar2.src = smallAvatarUrl(profile_image_url);
            userAvatar2.style.display = 'block';
            userName2.textContent = display_name;
            userName2.style.display = 'block';
            if (headerAuthBtn2) {
              headerAuthBtn2.style.display = 'none';
            }
          }

          const uiWrap = document.getElementById('channelsUserInfo');
          const uiAvatar = document.getElementById('channelsUserAvatar');
          const uiName = document.getElementById('channelsUserName');
          const uiEmail = document.getElementById('channelsUserEmail');
          const uiDesc = document.getElementById('channelsUserDesc');
          if (uiWrap && uiAvatar && uiName && uiEmail && uiDesc) {
            uiWrap.style.display = 'block';
            uiAvatar.src = smallAvatarUrl(profile_image_url);
            uiName.textContent = `${display_name} (@${login})`;
            uiEmail.textContent = email ? `· ${email}` : '';
            uiDesc.textContent = description || '';
          }

          const suWrap = document.getElementById('settingsUserInfo');
          const suAvatar = document.getElementById('settingsUserAvatar');
          const suName = document.getElementById('settingsUserName');
          const suLogin = document.getElementById('settingsUserLogin');
          const suEmail = document.getElementById('settingsUserEmail');
          const suCreated = document.getElementById('settingsUserCreatedAt');
          const suDesc = document.getElementById('settingsUserDesc');
          if (suWrap && suAvatar && suName && suLogin && suCreated && suDesc) {
            suWrap.style.display = 'block';
            suAvatar.src = smallAvatarUrl(profile_image_url);
            suName.textContent = display_name || '';
            suLogin.textContent = login ? `(@${login})` : '';
            suCreated.textContent = created_at ? t('accountCreatedAt', [new Date(created_at).toLocaleString(uiLocaleTag())]) : '';
            suDesc.textContent = description || '';
          }

          setTimeout(() => {
            const btn = document.getElementById('logoutBtn');
            if (btn) {
              btn.onclick = null;
              btn.addEventListener('click', () => {
                showConfirmDialog('確定要登出 Twitch 嗎？\n這會清除授權並需要重新登入。', () => {
                  showConfirmDialog('再次確認：立即登出？', () => {
                    chrome.runtime.sendMessage({ type: 'auth:revoke' }, (res) => {
                      if (chrome.runtime.lastError) {
                        showStatus(`❌ ${chrome.runtime.lastError.message}`, 'error');
                        return;
                      }
                      if (res?.ok) {
                        showStatus('✅ 已登出', 'success');
                        updateAuthStatus(false);
                        loadUserProfile();
                      }
                    });
                  }, null, '確定登出');
                }, null, '下一步');
              }, { once: true });
            }
          }, 0);
        }
      });
    } else {
      const userAvatar = document.getElementById('userAvatar');
      const userName = document.getElementById('userName');
      const headerAuthBtn = document.getElementById('headerAuthBtn');
      
      if (userAvatar && userName) {
        userAvatar.style.display = 'none';
        userName.style.display = 'none';
        if (headerAuthBtn) {
          headerAuthBtn.style.display = 'block';
        }
      }
      
      const userAvatar2 = document.getElementById('userAvatar2');
      const userName2 = document.getElementById('userName2');
      const headerAuthBtn2 = document.getElementById('headerAuthBtn2');
      
      if (userAvatar2 && userName2) {
        userAvatar2.style.display = 'none';
        userName2.style.display = 'none';
        if (headerAuthBtn2) {
          headerAuthBtn2.style.display = 'block';
        }
      }

      const uiWrap = document.getElementById('channelsUserInfo');
      if (uiWrap) uiWrap.style.display = 'none';
    }
  });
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
}
async function applyLanguage(lang) {
  await loadLocaleOverride(lang);
  i18n();
  updateLegalLinks();
  if (typeof refreshCustomFontLanguage === 'function') refreshCustomFontLanguage();
  updateTranslationPrefixPreview();
  if (typeof window.refreshDriveBackupI18n === 'function') window.refreshDriveBackupI18n();
  refresh();
  renderChannelsList();
  checkAuthStatus();
  if (currentAudioState) updateGlobalAudioBar(currentAudioState);
}

let currentThemeMode = 'auto';
function applyThemeMode(mode) {
  const valid = ['auto', 'light', 'dark'].includes(mode) ? mode : 'auto';
  currentThemeMode = valid;
  document.body.classList.remove('theme-auto', 'theme-light', 'theme-dark');
  document.body.classList.add(`theme-${valid}`);
}

document.addEventListener('DOMContentLoaded', () => {
  let cachedLang = 'auto';
  try { cachedLang = localStorage.getItem('tsn_language') || 'auto'; } catch (_) {}
  const applyLocale = () => {
    i18n();
    updateLegalLinks();
    if (typeof refreshCustomFontLanguage === 'function') refreshCustomFontLanguage();
    updateTranslationPrefixPreview();
    if (typeof window.refreshDriveBackupI18n === 'function') window.refreshDriveBackupI18n();
  };
  loadLocaleOverride(cachedLang).then(applyLocale);
  chrome.storage.local.get(['tsn_settings'], (result) => {
    applyThemeMode(result?.tsn_settings?.themeMode);
    const lang = ['zh_TW','zh_CN','en','ja','ko'].includes(result?.tsn_settings?.language) ? result.tsn_settings.language : 'auto';
    if (lang !== cachedLang) loadLocaleOverride(lang).then(applyLocale);
  });
  document.querySelectorAll('.stream-list, .channels-container, .settings-container, .schedule-container').forEach((el) => {
    el.addEventListener('scroll', updateListFades, { passive: true });
  });
  const fadeObserver = new MutationObserver(() => requestAnimationFrame(updateListFades));
  ['streamList', 'channelsList', 'scheduleContainer'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) fadeObserver.observe(el, { childList: true });
  });
  updateListFades();
  bindProSection();
  bindBindGate('pro');
  bindBindGate('insights');
  bindBindGate('schedule');
  bindBindGate('clips');
  bindInsightsTab();
  bindInsightsDelete();
  loadSettings();
  setTimeout(() => {
    refresh();
  }, 100);
  checkAuthStatus();
  loadUserProfile();
  startTimeUpdates();
  startCountdown();
    startAutoRefresh();
  
  chrome.runtime.sendMessage({ type: 'settings:get' }, (res) => {
    const s = res?.settings || {};
    chrome.storage.local.get(['tsn_access_token','autoFollowPromptCompleted'], (obj) => {
      const hasToken = !!obj.tsn_access_token || !!s.accessToken;
      const autoFollowEnabled = !!s.autoFollow;
      const alreadyCompleted = obj.autoFollowPromptCompleted === true;
      if (hasToken && !autoFollowEnabled && !alreadyCompleted) {
        promptEnableAutoFollow();
      }
    });
  });

  const refreshBtn = document.getElementById('refreshChannels');
  if (refreshBtn) {
    refreshBtn.addEventListener('click', () => {
      refreshBtn.disabled = true;
      while (refreshBtn.firstChild) {
        refreshBtn.removeChild(refreshBtn.firstChild);
      }
      const refreshSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      refreshSvg.setAttribute('width', '14');
      refreshSvg.setAttribute('height', '14');
      refreshSvg.setAttribute('viewBox', '0 0 24 24');
      refreshSvg.setAttribute('fill', 'none');
      refreshSvg.setAttribute('stroke', 'currentColor');
      refreshSvg.setAttribute('stroke-width', '2');
      refreshSvg.setAttribute('stroke-linecap', 'round');
      refreshSvg.setAttribute('stroke-linejoin', 'round');
      refreshSvg.style.cssText = 'animation: spin 1s linear infinite;';
      
      const polyline1 = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
      polyline1.setAttribute('points', '23 4 23 10 17 10');
      const polyline2 = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
      polyline2.setAttribute('points', '1 20 1 14 7 14');
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', 'm3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15');
      
      refreshSvg.appendChild(polyline1);
      refreshSvg.appendChild(polyline2);
      refreshSvg.appendChild(path);
      refreshBtn.appendChild(refreshSvg);
      
      const span = document.createElement('span');
      span.textContent = 'Refreshing...';
      refreshBtn.appendChild(span);
      
      refresh();
      
      setTimeout(() => {
        refreshBtn.disabled = false;
        while (refreshBtn.firstChild) {
          refreshBtn.removeChild(refreshBtn.firstChild);
        }
        const refreshSvg2 = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        refreshSvg2.setAttribute('width', '14');
        refreshSvg2.setAttribute('height', '14');
        refreshSvg2.setAttribute('viewBox', '0 0 24 24');
        refreshSvg2.setAttribute('fill', 'none');
        refreshSvg2.setAttribute('stroke', 'currentColor');
        refreshSvg2.setAttribute('stroke-width', '2');
        refreshSvg2.setAttribute('stroke-linecap', 'round');
        refreshSvg2.setAttribute('stroke-linejoin', 'round');
        
        const polyline1_2 = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
        polyline1_2.setAttribute('points', '23 4 23 10 17 10');
        const polyline2_2 = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
        polyline2_2.setAttribute('points', '1 20 1 14 7 14');
        const path2 = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path2.setAttribute('d', 'm3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15');
        
        refreshSvg2.appendChild(polyline1_2);
        refreshSvg2.appendChild(polyline2_2);
        refreshSvg2.appendChild(path2);
        refreshBtn.appendChild(refreshSvg2);
        
        const span2 = document.createElement('span');
        span2.setAttribute('data-i18n', 'refresh');
        span2.textContent = 'Refresh';
        refreshBtn.appendChild(span2);
      }, 2000);
    });
  }
  
  const settingsElements = ['muteNotifications', 'hidePreviews', 'pollMinutes', 'autoFollow', 'translationEnabled', 'translationProvider', 'targetLanguage', 'customPrefix', 'translationDisplayStyle', 'translationTranslateBots', 'translationInputPreview', 'useKDisplay', 'autoBonusEnabled', 'chattersCountEnabled'];
  settingsElements.forEach(id => {
    const element = document.getElementById(id);
    if (element) {
      addListenerOnce(element, 'change', saveSettings, `setting_${id}`);
    }
  });


});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    stopTimeUpdates();
    stopCountdown();
    stopAutoRefresh();
  } else {
    startTimeUpdates();
    startCountdown();
    startAutoRefresh();
  }
});

function showVodModal(channelId, channelName) {
  const existingModal = document.querySelector('.vod-modal');
  if (existingModal) {
    existingModal.remove();
  }
  
  const modal = document.createElement('div');
  modal.className = 'vod-modal';
  const modalContent = document.createElement('div');
  modalContent.className = 'vod-modal-content';
  
  const modalHeader = document.createElement('div');
  modalHeader.className = 'vod-modal-header';
  
  const modalTitle = document.createElement('div');
  modalTitle.className = 'vod-modal-title';
  
  const titleSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  titleSvg.setAttribute('width', '16');
  titleSvg.setAttribute('height', '16');
  titleSvg.setAttribute('viewBox', '0 0 24 24');
  titleSvg.setAttribute('fill', 'none');
  titleSvg.setAttribute('stroke', 'currentColor');
  titleSvg.setAttribute('stroke-width', '2');
  titleSvg.setAttribute('stroke-linecap', 'round');
  titleSvg.setAttribute('stroke-linejoin', 'round');
  
  const titlePolygon = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
  titlePolygon.setAttribute('points', '23 7 16 12 23 17 23 7');
  const titleRect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  titleRect.setAttribute('x', '1');
  titleRect.setAttribute('y', '5');
  titleRect.setAttribute('width', '15');
  titleRect.setAttribute('height', '14');
  titleRect.setAttribute('rx', '2');
  titleRect.setAttribute('ry', '2');
  
  titleSvg.appendChild(titlePolygon);
  titleSvg.appendChild(titleRect);
  modalTitle.appendChild(titleSvg);
  modalTitle.appendChild(document.createTextNode(` ${channelName} - ${t('vodsShort') || 'VODs'}`));
  
  const closeBtnEl = document.createElement('button');
  closeBtnEl.className = 'vod-modal-close';
  closeBtnEl.textContent = '×';
  
  modalHeader.appendChild(modalTitle);
  modalHeader.appendChild(closeBtnEl);
  
  const modalBodyEl = document.createElement('div');
  modalBodyEl.className = 'vod-modal-body';
  
  const loadingDiv = document.createElement('div');
  loadingDiv.className = 'vod-loading';
  
  const spinner = document.createElement('div');
  spinner.className = 'spinner';

  const loadingText = document.createElement('div');
  loadingText.textContent = t('loadingVods') || 'Loading VODs...';

  loadingDiv.appendChild(spinner);
  loadingDiv.appendChild(loadingText);
  modalBodyEl.appendChild(loadingDiv);
  
  modalContent.appendChild(modalHeader);
  modalContent.appendChild(modalBodyEl);
  modal.appendChild(modalContent);
  
  document.body.appendChild(modal);
  
  setTimeout(() => {
    modal.classList.add('open');
  }, 10);
  
  closeBtnEl.addEventListener('click', () => {
    modal.classList.remove('open');
    setTimeout(() => {
      modal.remove();
    }, 400);
  });
  
  modal.addEventListener('click', (e) => {
    if (e.target === modal) {
      modal.classList.remove('open');
      setTimeout(() => {
        modal.remove();
      }, 400);
    }
  });
  const modalBodyEl3 = modal.querySelector('.vod-modal-body');
  if (modalBodyEl3 && !modalBodyEl3.dataset.tooltipBound) {
    modalBodyEl3.dataset.tooltipBound = '1';
    let unifiedTooltipEl = null;
    const ensureUnifiedTooltip = () => {
      if (unifiedTooltipEl) return unifiedTooltipEl;
      const el = document.createElement('div');
      el.style.cssText = [
        'position: absolute',
        'z-index: 10001',
        'max-width: 320px',
        'max-height: 260px',
        'overflow: auto',
        'padding: 8px 10px',
        'border-radius: 8px',
        'border: 1px solid var(--border-light)',
        'background: var(--bg-secondary)',
        'color: var(--text-primary)',
        'box-shadow: var(--shadow-medium)',
        'line-height: 1.5',
        'white-space: pre-wrap',
        'pointer-events: none',
        'display: none'
      ].join(';');
      const host = modal.querySelector('.vod-modal-content') || modal;
      host.appendChild(el);
      unifiedTooltipEl = el;
      return el;
    };
    const positionUnifiedTooltip = (ev) => {
      if (!unifiedTooltipEl || unifiedTooltipEl.style.display === 'none') return;
      const host = modal.querySelector('.vod-modal-content') || modal;
      const hostRect = host.getBoundingClientRect();
      const padding = 12;
      let x = (ev.clientX - hostRect.left) + padding;
      let y = (ev.clientY - hostRect.top) + padding;
      const rect = unifiedTooltipEl.getBoundingClientRect();
      const maxX = hostRect.width - rect.width - 4;
      const maxY = hostRect.height - rect.height - 4;
      if (x > maxX) x = Math.max(4, maxX);
      if (y > maxY) y = Math.max(4, maxY);
      unifiedTooltipEl.style.left = `${x}px`;
      unifiedTooltipEl.style.top = `${y}px`;
    };
    modalBodyEl3.addEventListener('mouseover', (e) => {
      const target = e.target.closest('.stream-title');
      if (!target) return;
      const isOverflow = (el) => el && (el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth);
      if (!isOverflow(target)) return;
      const content = target.getAttribute('data-full') || target.textContent || '';
      if (!content) return;
      const tip = ensureUnifiedTooltip();
      tip.textContent = content;
      tip.style.display = 'block';
      positionUnifiedTooltip(e);
    });
    modalBodyEl3.addEventListener('mousemove', (e) => {
      if (unifiedTooltipEl && unifiedTooltipEl.style.display === 'block') positionUnifiedTooltip(e);
    });
    modalBodyEl3.addEventListener('mouseout', (e) => {
      if (e.target.closest('.stream-title') && !e.relatedTarget?.closest?.('.stream-title')) {
        if (unifiedTooltipEl) unifiedTooltipEl.style.display = 'none';
      }
    });
  }
  loadChannelVods(channelId, modal);
}

function loadChannelVods(channelId, modal) {
  debugLog('Loading VODs for channel:', channelId);
  let vodSettled = false;
  const vodTimeout = setTimeout(() => {
    if (vodSettled) return;
    vodSettled = true;
    const body = modal.querySelector('.vod-modal-body');
    if (!body) return;
    while (body.firstChild) body.removeChild(body.firstChild);
    const err = document.createElement('div');
    err.className = 'vod-error';
    err.textContent = t('errorLoadingVods', ['timeout']) || 'Error loading VODs: timeout';
    body.appendChild(err);
  }, 20000);
  chrome.runtime.sendMessage({ 
    type: 'vods:get', 
    username: channelId, 
    limit: 20 
  }, (response) => {
    if (vodSettled) return;
    vodSettled = true;
    clearTimeout(vodTimeout);
    debugLog('VOD response received:', response);
    const modalBodyEl = modal.querySelector('.vod-modal-body');
    
    if (chrome.runtime.lastError) {
      console.error('Chrome runtime error:', chrome.runtime.lastError);
      while (modalBodyEl.firstChild) {
        modalBodyEl.removeChild(modalBodyEl.firstChild);
      }
      const errorDiv = document.createElement('div');
      errorDiv.className = 'vod-error';
      const errorSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      errorSvg.setAttribute('width', '24');
      errorSvg.setAttribute('height', '24');
      errorSvg.setAttribute('viewBox', '0 0 24 24');
      errorSvg.setAttribute('fill', 'none');
      errorSvg.setAttribute('stroke', 'currentColor');
      errorSvg.setAttribute('stroke-width', '2');
      errorSvg.setAttribute('stroke-linecap', 'round');
      errorSvg.setAttribute('stroke-linejoin', 'round');
      const errorCircle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      errorCircle.setAttribute('cx', '12');
      errorCircle.setAttribute('cy', '12');
      errorCircle.setAttribute('r', '10');
      const errorLine1 = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      errorLine1.setAttribute('x1', '15');
      errorLine1.setAttribute('y1', '9');
      errorLine1.setAttribute('x2', '9');
      errorLine1.setAttribute('y2', '15');
      const errorLine2 = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      errorLine2.setAttribute('x1', '9');
      errorLine2.setAttribute('y1', '9');
      errorLine2.setAttribute('x2', '15');
      errorLine2.setAttribute('y2', '15');
      errorSvg.appendChild(errorCircle);
      errorSvg.appendChild(errorLine1);
      errorSvg.appendChild(errorLine2);
      const errorText = document.createElement('div');
      errorText.style.cssText = 'margin-top: 8px;';
      errorText.textContent = t('errorLoadingVods', [chrome.runtime.lastError.message]) || ('Error loading VODs: ' + chrome.runtime.lastError.message);
      errorDiv.appendChild(errorSvg);
      errorDiv.appendChild(errorText);
      modalBodyEl.appendChild(errorDiv);
      return;
    }
    if (response?.ok) {
      const items = response.items || response.vods || [];
      debugLog('VODs loaded successfully:', items.length);
      renderVodList(items, modalBodyEl, channelId, response.cursor || null);
    } else {
      console.error('VOD loading failed:', response);
      while (modalBodyEl.firstChild) {
        modalBodyEl.removeChild(modalBodyEl.firstChild);
      }
      const errorDiv2 = document.createElement('div');
      errorDiv2.className = 'vod-error';
      const errorSvg2 = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      errorSvg2.setAttribute('width', '24');
      errorSvg2.setAttribute('height', '24');
      errorSvg2.setAttribute('viewBox', '0 0 24 24');
      errorSvg2.setAttribute('fill', 'none');
      errorSvg2.setAttribute('stroke', 'currentColor');
      errorSvg2.setAttribute('stroke-width', '2');
      errorSvg2.setAttribute('stroke-linecap', 'round');
      errorSvg2.setAttribute('stroke-linejoin', 'round');
      const errorCircle2 = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      errorCircle2.setAttribute('cx', '12');
      errorCircle2.setAttribute('cy', '12');
      errorCircle2.setAttribute('r', '10');
      const errorLine1_2 = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      errorLine1_2.setAttribute('x1', '15');
      errorLine1_2.setAttribute('y1', '9');
      errorLine1_2.setAttribute('x2', '9');
      errorLine1_2.setAttribute('y2', '15');
      const errorLine2_2 = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      errorLine2_2.setAttribute('x1', '9');
      errorLine2_2.setAttribute('y1', '9');
      errorLine2_2.setAttribute('x2', '15');
      errorLine2_2.setAttribute('y2', '15');
      errorSvg2.appendChild(errorCircle2);
      errorSvg2.appendChild(errorLine1_2);
      errorSvg2.appendChild(errorLine2_2);
      const errorText2 = document.createElement('div');
      errorText2.style.cssText = 'margin-top: 8px;';
      errorText2.textContent = t('errorLoadingVods', [response?.error || 'Unknown error']) || ('Error loading VODs: ' + (response?.error || 'Unknown error'));
      errorDiv2.appendChild(errorSvg2);
      errorDiv2.appendChild(errorText2);
      modalBodyEl.appendChild(errorDiv2);
    }
  });
}

function renderVodList(vods, container, channelId = null, cursor = null) {
  if (!vods || vods.length === 0) {
    while (container.firstChild) {
      container.removeChild(container.firstChild);
    }
    const emptyDiv = document.createElement('div');
    emptyDiv.className = 'vod-error';

    const emptySvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    emptySvg.setAttribute('width', '24');
    emptySvg.setAttribute('height', '24');
    emptySvg.setAttribute('viewBox', '0 0 24 24');
    emptySvg.setAttribute('fill', 'none');
    emptySvg.setAttribute('stroke', 'currentColor');
    emptySvg.setAttribute('stroke-width', '2');
    emptySvg.setAttribute('stroke-linecap', 'round');
    emptySvg.setAttribute('stroke-linejoin', 'round');

    const emptyRect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    emptyRect.setAttribute('x', '2');
    emptyRect.setAttribute('y', '7');
    emptyRect.setAttribute('width', '20');
    emptyRect.setAttribute('height', '15');
    emptyRect.setAttribute('rx', '2');
    emptyRect.setAttribute('ry', '2');
    const emptyPolyline = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
    emptyPolyline.setAttribute('points', '17 2 12 7 7 2');

    emptySvg.appendChild(emptyRect);
    emptySvg.appendChild(emptyPolyline);

    const emptyText = document.createElement('div');
    emptyText.style.cssText = 'margin-top: 8px;';
    emptyText.textContent =
      t('noVodsFoundForChannel') || 'No VODs found for this channel';

    emptyDiv.appendChild(emptySvg);
    emptyDiv.appendChild(emptyText);
    container.appendChild(emptyDiv);
    return;
  }

  const vodList = document.createElement('div');
  vodList.className = 'vod-list';

  vods.forEach((vod) => {
    vodList.appendChild(createVodItemElement(vod, channelId));
  });

  while (container.firstChild) {
    container.removeChild(container.firstChild);
  }
  container.appendChild(vodList);
  if (channelId) {
    setupVodInfiniteScroll(container, channelId, cursor);
  }
}

function setupVodInfiniteScroll(container, channelId, cursor) {
  let loadingMore = false;
  let nextCursor = cursor;
  const sentinel = document.createElement('div');
  sentinel.style.height = '1px';
  sentinel.style.width = '100%';
  container.appendChild(sentinel);
  const statusEl = document.createElement('div');
  statusEl.className = 'vod-load-status';
  statusEl.style.cssText = 'padding: 12px; text-align: center; color: var(--text-muted); font-size: calc(12px * var(--tsn-font-scale,1));';
  container.appendChild(statusEl);
  const loadMore = () => {
    if (loadingMore || !nextCursor) return;
    loadingMore = true;
    statusEl.textContent = t('loadingMoreVods') || 'Loading more...';
    chrome.runtime.sendMessage(
      { type: 'vods:get', username: channelId, limit: 20, after: nextCursor },
      (response) => {
        loadingMore = false;
        if (chrome.runtime.lastError || !response?.ok) return;
        const items = response.items || response.vods || [];
        nextCursor = response.cursor || null;
        const list = container.querySelector('.vod-list');
        items.forEach((vod) => {
          list.appendChild(createVodItemElement(vod, channelId));
        });
        if (!nextCursor) {
          statusEl.textContent = t('noMoreVods') || 'No more VODs';
          observer.disconnect();
        } else {
          statusEl.textContent = '';
        }
      }
    );
  };
  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) loadMore();
      });
    },
    { root: container, rootMargin: '200px' }
  );
  observer.observe(sentinel);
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

function formatViews(count) {
  if (count >= 1000000) {
    return (count / 1000000).toFixed(1) + 'M';
  } else if (count >= 1000) {
    return (count / 1000).toFixed(1) + 'K';
  }
  return count.toString();
}

function formatDate(dateString) {
  const date = new Date(dateString);
  const now = new Date();
  const diffMs = now - date;
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  
  if (diffDays === 0) {
    return t('todayLabel') || 'Today';
  } else if (diffDays === 1) {
    return t('yesterdayLabel') || 'Yesterday';
  } else {
    return date.toLocaleDateString(uiLocaleTag());
  }
}

document.getElementById('openOverviewPageBtn')?.addEventListener('click',()=>{chrome.tabs.create({url:chrome.runtime.getURL('overview.html')})});
