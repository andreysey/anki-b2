import { ref, onMounted, onUnmounted } from 'vue';

// Browsers look for a new service worker only on page load, which rarely happens on a phone
// that keeps resuming the app. So also check when the user returns, at most this often.
export const UPDATE_CHECK_INTERVAL_MS = 5 * 60 * 1000;
// Reload anyway if the new version doesn't take over in time
export const ACTIVATION_TIMEOUT_MS = 3000;

/**
 * Tells when a new version is downloaded. It stays "waiting" until every tab of the app is
 * closed, so phones could run an old version for days; `reload` activates it right away.
 * We never do that on our own: it would interrupt a study session.
 */
export function useAppUpdate() {
  const isUpdateReady = ref(false);
  const serviceWorker = 'serviceWorker' in navigator ? navigator.serviceWorker : undefined;

  let registration: ServiceWorkerRegistration | undefined;
  let isUnmounted = false;
  let lastCheck = 0;

  const watchInstalling = () => {
    const worker = registration?.installing;
    worker?.addEventListener('statechange', () => {
      if (worker.state === 'installed') isUpdateReady.value = true;
    });
  };

  const checkOnReturn = async () => {
    if (document.visibilityState !== 'visible') return;
    if (Date.now() - lastCheck < UPDATE_CHECK_INTERVAL_MS) return;
    lastCheck = Date.now();
    try {
      await registration?.update();
    } catch {
      // Offline or the server is unreachable: try again next time
    }
  };

  onMounted(async () => {
    if (!serviceWorker) return;
    lastCheck = Date.now();
    // Resolves once a version is active, so the first install never counts as an update
    const ready = await serviceWorker.ready;
    if (isUnmounted) return;
    registration = ready;
    if (registration.waiting) isUpdateReady.value = true;
    watchInstalling();
    registration.addEventListener('updatefound', watchInstalling);
    document.addEventListener('visibilitychange', checkOnReturn);
  });

  onUnmounted(() => {
    isUnmounted = true;
    registration?.removeEventListener('updatefound', watchInstalling);
    document.removeEventListener('visibilitychange', checkOnReturn);
  });

  const reload = () => {
    const reloadPage = () => window.location.reload();
    const waiting = registration?.waiting;
    if (!waiting) return reloadPage(); // already activated from another tab
    const timeout = setTimeout(reloadPage, ACTIVATION_TIMEOUT_MS);
    serviceWorker?.addEventListener(
      'controllerchange',
      () => {
        clearTimeout(timeout);
        reloadPage();
      },
      { once: true }
    );
    waiting.postMessage({ type: 'SKIP_WAITING' });
  };

  return { isUpdateReady, reload, dismiss: () => (isUpdateReady.value = false) };
}
