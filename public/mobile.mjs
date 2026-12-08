export const nativePlatform = () => window.Capacitor?.isNativePlatform?.() === true;

export const onAppleMobile = () => /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export function initWebInstall(button) {
  let promptEvent;
  if (nativePlatform()) return () => false;
  const standalone = navigator.standalone === true || window.matchMedia?.('(display-mode: standalone)').matches;
  if (button && onAppleMobile() && !standalone) button.hidden = false;
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    promptEvent = event;
    if (button && !standalone) button.hidden = false;
  });
  window.addEventListener('appinstalled', () => {
    promptEvent = null;
    if (button) button.hidden = true;
  });
  if (window.isSecureContext && navigator.serviceWorker) {
    navigator.serviceWorker.register(new URL('./sw.js', import.meta.url)).catch(() => {});
  }
  return async () => {
    if (!promptEvent) return false;
    const next = promptEvent;
    promptEvent = null;
    await next.prompt();
    if (button) button.hidden = true;
    return true;
  };
}
