/**
 * Offline-PWA glue (§9.1, F-09): service-worker registration, offline
 * readiness for the Settings status, and the user-facing update notice —
 * a new worker never activates behind the user's back; the notice's
 * Reload button applies it.
 */

export type OfflineReadiness = "unsupported" | "preparing" | "ready";

type Listener = () => void;

let waitingWorker: ServiceWorker | null = null;
const updateListeners = new Set<Listener>();

function notifyUpdateListeners(): void {
  for (const listener of updateListeners) listener();
}

/** Subscribes to "a new version is installed and waiting"; fires immediately if one already waits. */
export function onUpdateAvailable(listener: Listener): () => void {
  updateListeners.add(listener);
  if (waitingWorker !== null) listener();
  return () => updateListeners.delete(listener);
}

/** Applies the waiting update: the SW controller change reloads the app. */
export function applyUpdate(): void {
  waitingWorker?.postMessage({ type: "SKIP_WAITING" });
}

let reloaded = false;

export function registerServiceWorker(): void {
  if (!("serviceWorker" in navigator)) return;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    // The user asked for the update; one reload after it takes control.
    if (!reloaded) {
      reloaded = true;
      location.reload();
    }
  });
  void navigator.serviceWorker.register("/sw.js").then((registration) => {
    registration.addEventListener("updatefound", () => {
      const worker = registration.installing;
      worker?.addEventListener("statechange", () => {
        if (worker.state === "installed" && navigator.serviceWorker.controller) {
          waitingWorker = worker;
          notifyUpdateListeners();
        }
      });
    });
  });
}

/** "Ready for offline use" once a service worker is active (F-09). */
export async function offlineReadiness(): Promise<OfflineReadiness> {
  if (!("serviceWorker" in navigator)) return "unsupported";
  const registration = await navigator.serviceWorker.getRegistration();
  if (!registration) return "preparing";
  return registration.active !== null ? "ready" : "preparing";
}
