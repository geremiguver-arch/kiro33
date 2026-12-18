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

/** "Ready for offline use" only after the FULL precache succeeded (OFF-01). */
export async function offlineReadiness(): Promise<OfflineReadiness> {
  if (!("serviceWorker" in navigator)) return "unsupported";
  const registration = await navigator.serviceWorker.getRegistration();
  const worker = registration?.active;
  if (!worker) return "preparing";
  return new Promise((resolve) => {
    // The SW answers PRECACHE_STATUS from its precache marker; if it never
    // answers (old worker without the protocol), the indicator stays "preparing"
    // rather than falsely claiming readiness.
    const timer = setTimeout(() => resolve("preparing"), 3000);
    const channel = new MessageChannel();
    channel.port1.onmessage = (event: MessageEvent) => {
      clearTimeout(timer);
      resolve(event.data?.complete === true ? "ready" : "preparing");
    };
    worker.postMessage({ type: "PRECACHE_STATUS" }, [channel.port2]);
  });
}

/** Subscribes to the precache-completed broadcast from the installing worker. */
export function onPrecacheComplete(listener: () => void): () => void {
  if (!("serviceWorker" in navigator)) return () => {};
  const handler = (event: MessageEvent): void => {
    if (event.data?.type === "PRECACHE_COMPLETE") listener();
  };
  navigator.serviceWorker.addEventListener("message", handler);
  return () => navigator.serviceWorker.removeEventListener("message", handler);
}
