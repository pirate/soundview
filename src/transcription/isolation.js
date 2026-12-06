let previous = Promise.resolve();

export function setCaptionIsolation(enabled) {
  if (!navigator.serviceWorker) return;
  const scope = new URL('./', document.baseURI);
  const script = new URL('caption-isolation.js', scope);

  // Preserve the user's last toggle even if install and disable overlap.
  previous = previous.then(async () => {
    const registration = await navigator.serviceWorker.getRegistration(scope);
    if (registration) {
      const workers = [registration.installing, registration.waiting, registration.active].filter(Boolean);
      if (registration.scope !== scope.href || !workers.length || workers.some(worker => worker.scriptURL !== script.href)) return;
      if (!enabled) await registration.unregister();
    } else if (enabled && !crossOriginIsolated) {
      await navigator.serviceWorker.register(script, { scope: scope.href });
    }
  }).catch(() => {
    // Storage- or policy-restricted browsers can still use single-threaded decoding.
  });
}
