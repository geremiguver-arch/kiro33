/**
 * Install support tests (v5 stage 2): platform detection from the user
 * agent (iPhone, iPad-masked-as-Mac, Android, desktop), the
 * beforeinstallprompt capture and the one-shot prompt() run.
 */

// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { installPlatform, onInstallPromptAvailable, promptInstall, type InstallPromptEvent } from "./install";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("installPlatform (user-agent detection)", () => {
  it("detects iPhone", () => {
    expect(installPlatform("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15")).toBe("ios");
  });

  it("detects iPad by user agent", () => {
    expect(installPlatform("Mozilla/5.0 (iPad; CPU OS 16_0 like Mac OS X) AppleWebKit/605.1.15")).toBe("ios");
  });

  it("detects iPad masked as Mac (iPadOS 13+ desktop-class UA + touch)", () => {
    Object.defineProperty(navigator, "maxTouchPoints", { value: 5, configurable: true, writable: true });
    expect(installPlatform("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15")).toBe("ios");
    // A real desktop Mac reports zero touch points — stays desktop.
    Object.defineProperty(navigator, "maxTouchPoints", { value: 0, configurable: true, writable: true });
    expect(installPlatform("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15")).toBe("desktop");
  });

  it("detects Android", () => {
    expect(installPlatform("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/120.0")).toBe("android");
  });

  it("falls back to desktop for Windows user agents", () => {
    expect(installPlatform("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0")).toBe("desktop");
  });
});

function fakeInstallEvent(): InstallPromptEvent & { prompt: ReturnType<typeof vi.fn> } {
  return {
    preventDefault: () => {},
    prompt: vi.fn(async () => undefined),
    userChoice: Promise.resolve({ outcome: "accepted" as const }),
  } as unknown as InstallPromptEvent & { prompt: ReturnType<typeof vi.fn> };
}

describe("beforeinstallprompt capture", () => {
  it("starts with no prompt available and promptInstall is a no-op", async () => {
    expect(onInstallPromptAvailable(() => {}).toString()).toBeTruthy();
    await expect(promptInstall()).resolves.toBeNull();
  });

  it("captures the event, notifies the subscriber and runs prompt once", async () => {
    let handler: ((event: Event) => void) | null = null;
    const addSpy = vi.spyOn(window, "addEventListener").mockImplementation(((type: string, listener: EventListener) => {
      if (type === "beforeinstallprompt") handler = listener as (event: Event) => void;
    }) as typeof window.addEventListener);
    // jsdom has no matchMedia; the listener guards with typeof anyway.
    const matchSpy = vi.fn().mockImplementation(() => ({ addEventListener: () => {}, removeEventListener: () => {} }));
    Object.defineProperty(window, "matchMedia", { value: matchSpy, configurable: true, writable: true });

    const { listenForInstallPrompt, canPromptInstall } = await import("./install");
    listenForInstallPrompt();
    expect(handler).not.toBeNull();
    expect(canPromptInstall()).toBe(false);

    // No subscriber notification before the event; immediate fire after.
    let fired = 0;
    const off = onInstallPromptAvailable(() => {
      fired += 1;
    });
    expect(fired).toBe(0);

    const event = fakeInstallEvent();
    handler!(event);
    expect(fired).toBe(1);
    expect(canPromptInstall()).toBe(true);

    // promptInstall consumes the captured event exactly once.
    await expect(promptInstall()).resolves.toBe("accepted");
    expect(event.prompt).toHaveBeenCalledTimes(1);
    expect(canPromptInstall()).toBe(false);
    off();
    expect(fired).toBe(1);

    addSpy.mockRestore();
    matchSpy.mockRestore();
  });
});
