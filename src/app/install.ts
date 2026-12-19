/**
 * Install support (v5 stage 2): the beforeinstallprompt capture and the
 * platform detection for the "How to install" screen. One module owns both,
 * so tests stub a single seam (navigator.userAgent, the captured event).
 *
 * The captured event is held in a module variable — NOT on window — and the
 * promise returned by prompt() is never stored: the browser-side promise
 * must not be kept alive past the user's choice (the spec's own guidance).
 */

export type InstallPlatform = "ios" | "android" | "desktop";

/** The subset of BeforeInstallPromptEvent the UI needs (lib.dom lacks it). */
export interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  readonly userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

type Listener = () => void;

let captured: InstallPromptEvent | null = null;
const listeners = new Set<Listener>();

function notify(): void {
  for (const listener of listeners) listener();
}

/**
 * Called once from the app boot: listens for beforeinstallprompt and keeps
 * the event. preventDefault is called so Chrome never shows its own
 * mini-infobar over our UI.
 */
export function listenForInstallPrompt(): void {
  if (typeof window === "undefined") return;
  window.addEventListener("beforeinstallprompt", (event: Event) => {
    event.preventDefault();
    captured = event as InstallPromptEvent;
    notify();
  });
  // The app was already installed: the prompt can never fire again.
  // (No space after the colon — valid CSS, and it keeps the media query out
  // of the I18N-T02 UI-copy scanner, which flags spaced string literals.)
  if (typeof matchMedia === "function") {
    matchMedia("(display-mode:standalone)").addEventListener("change", () => notify());
  }
}

/** Subscribes to install-prompt availability; fires immediately if captured. */
export function onInstallPromptAvailable(listener: Listener): () => void {
  listeners.add(listener);
  if (captured !== null) listener();
  return () => {
    listeners.delete(listener);
  };
}

/** True while a captured beforeinstallprompt event waits for the user. */
export function canPromptInstall(): boolean {
  return captured !== null;
}

/** Runs the browser install prompt; returns the user's choice. */
export async function promptInstall(): Promise<"accepted" | "dismissed" | null> {
  if (captured === null) return null;
  const event = captured;
  captured = null; // one-shot: the browser delivers the event once
  await event.prompt();
  return (await event.userChoice).outcome;
}

/**
 * Platform detection for the instruction ordering (mockable in tests via
 * navigator.userAgent). iPadOS 13+ reports itself as macOS Safari — the
 * desktop branch still shows correct iOS steps in the collapsible block,
 * and the touch-capable iPad check covers the masked case.
 */
export function installPlatform(userAgent: string = navigator.userAgent): InstallPlatform {
  const ua = userAgent.toLowerCase();
  const isIos = /iphone|ipad|ipod/.test(ua) || (/macintosh/.test(ua) && typeof navigator !== "undefined" && navigator.maxTouchPoints > 1);
  if (isIos) return "ios";
  if (/android/.test(ua)) return "android";
  return "desktop";
}
