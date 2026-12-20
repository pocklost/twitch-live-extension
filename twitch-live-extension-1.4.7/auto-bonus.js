(() => {
  const POLL_MS = 4000;
  let timer = null;
  let running = false;

  const check = () => {
    if (document.hidden) return;
    const icon = document.querySelector('.claimable-bonus__icon');
    if (icon && icon.offsetParent !== null) icon.click();
  };
  const start = () => {
    if (running) return;
    running = true;
    check();
    timer = setInterval(check, POLL_MS);
  };
  const stop = () => {
    running = false;
    if (timer) clearInterval(timer);
    timer = null;
  };
  const apply = (settings) => {
    if ((settings || {}).autoBonusEnabled !== false) start(); else stop();
  };
  const init = () => {
    chrome.storage.local.get(['tsn_settings'], (obj) => apply(obj?.tsn_settings));
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.tsn_settings) apply(changes.tsn_settings.newValue);
    });
    document.addEventListener('visibilitychange', () => { if (!document.hidden && running) check(); });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
