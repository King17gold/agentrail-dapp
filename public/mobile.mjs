import { hostedWalletUrl } from './mobile-config.mjs';

export function httpsWalletUrl(raw) {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return null;
    if (['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return null;
    return url;
  } catch {
    return null;
  }
}

export function metaMaskLink(site) {
  return site && 'https://link.metamask.io/dapp/' + site.host + site.pathname;
}

export const nativePlatform = () => window.Capacitor?.isNativePlatform?.() === true;

export function walletBrowserTarget() {
  const local = globalThis.location?.href;
  return nativePlatform() ? httpsWalletUrl(hostedWalletUrl) : local && httpsWalletUrl(new URL('./', local).href);
}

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
