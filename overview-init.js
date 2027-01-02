(function () {
  try {
    var cached = localStorage.getItem('tsn_language');
    var ui = String((window.chrome && chrome.i18n && chrome.i18n.getUILanguage && chrome.i18n.getUILanguage()) || navigator.language || '').toLowerCase();
    var browser = ui.indexOf('zh-tw') === 0 || ui.indexOf('zh-hk') === 0 || ui.indexOf('zh-hant') === 0 || ui.indexOf('zh-mo') === 0 ? 'zh_TW'
      : ui.indexOf('zh') === 0 ? 'zh_CN' : ui.indexOf('ja') === 0 ? 'ja' : ui.indexOf('ko') === 0 ? 'ko' : ui.indexOf('en') === 0 ? 'en' : null;
    var target = ['zh_TW', 'zh_CN', 'en', 'ja', 'ko'].indexOf(cached) >= 0 ? cached : browser;
    if (target) {
      document.documentElement.lang = target.replace('_', '-');
      document.documentElement.classList.add('tsn-i18n-pending');
      window.__tsnLocalePrefetch = {
        target: target,
        promise: fetch(chrome.runtime.getURL('_locales/' + target + '/messages.json')).then(function (r) { return r.json(); }).catch(function () { return null; })
      };
      setTimeout(function () { document.documentElement.classList.remove('tsn-i18n-pending'); }, 1500);
    }
  } catch (_) {}
})();
(function () {
  try {
    var s = new URLSearchParams(location.search).get('section') || 'stats';
    if (s === 'schedule') s = 'official';
    if (['stats', 'clips', 'official', 'typical'].indexOf(s) < 0) s = 'stats';
    document.documentElement.dataset.section = s;
    if (localStorage.getItem('tsn_pro_unlocked') === '1') document.documentElement.classList.add('pro-known-unlocked');
  } catch (_) { document.documentElement.dataset.section = 'stats'; }
})();
