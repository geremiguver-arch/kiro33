/**
 * Install & About screens (v5 stage 2): the instruction block follows the
 * detected platform (user agent mocked per case), the other platform stays
 * collapsed; the Install button appears only with a captured
 * beforeinstallprompt; the About screen carries the privacy policy, the
 * version and the disclaimer.
 */

// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { enUS } from "../../i18n";
import { AboutScreen } from "./AboutScreen";
import { InstallScreen } from "./InstallScreen";
import { version as appVersion } from "../../../package.json";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function setUa(ua: string): void {
  Object.defineProperty(navigator, "userAgent", { value: ua, configurable: true, writable: true });
}

const IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15";
const IPAD_UA = "Mozilla/5.0 (iPad; CPU OS 16_0 like Mac OS X) AppleWebKit/605.1.15";
const ANDROID_UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/120.0";
const DESKTOP_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0";

describe("InstallScreen", () => {
  it("shows the iOS steps first for an iPhone, Android collapsed", () => {
    setUa(IPHONE_UA);
    render(<InstallScreen />);
    expect(screen.getByRole("heading", { level: 2, name: enUS["install.ios.title"] })).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 2, name: enUS["install.android.title"] })).toBeNull();
    expect(screen.getByText(enUS["install.ios.step1"])).toBeTruthy();
    expect(screen.queryByText(enUS["install.android.step1"])).toBeNull();
    // The other platform expands on demand.
    fireEvent.click(screen.getByRole("button", { name: enUS["install.android.title"] }));
    expect(screen.getByText(enUS["install.android.step1"])).toBeTruthy();
  });

  it("shows the Android steps first for Android, iOS collapsed", () => {
    setUa(ANDROID_UA);
    render(<InstallScreen />);
    expect(screen.getByRole("heading", { level: 2, name: enUS["install.android.title"] })).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 2, name: enUS["install.ios.title"] })).toBeNull();
    expect(screen.getByText(enUS["install.android.step2"])).toBeTruthy();
    expect(screen.queryByText(enUS["install.ios.step2"])).toBeNull();
  });

  it("shows both blocks for iPad (iOS primary, Android collapsed)", () => {
    setUa(IPAD_UA);
    render(<InstallScreen />);
    expect(screen.getByRole("heading", { level: 2, name: enUS["install.ios.title"] })).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 2, name: enUS["install.android.title"] })).toBeNull();
  });

  it("hides the Install button when no beforeinstallprompt arrived", () => {
    setUa(DESKTOP_UA);
    render(<InstallScreen />);
    expect(screen.queryByRole("button", { name: enUS["install.button"] })).toBeNull();
    expect(screen.getByText(enUS["install.buttonAbsent"])).toBeTruthy();
  });

  it("shows the Install button and calls prompt when the event arrived", async () => {
    setUa(ANDROID_UA);
    const prompt = vi.fn(async () => undefined);
    // Capture through the real listener: dispatch a synthetic event.
    const { listenForInstallPrompt } = await import("../install");
    listenForInstallPrompt();
    const event = new Event("beforeinstallprompt", { cancelable: true }) as Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };
    Object.assign(event, {
      prompt,
      userChoice: Promise.resolve({ outcome: "accepted" as const }),
    });
    window.dispatchEvent(event);
    render(<InstallScreen />);
    const button = screen.getByRole("button", { name: enUS["install.button"] });
    fireEvent.click(button);
    await vi.waitFor(() => expect(prompt).toHaveBeenCalledTimes(1));
  });
});

describe("AboutScreen", () => {
  it("carries the privacy policy, the version and the disclaimer", () => {
    render(<AboutScreen />);
    expect(screen.getByText(enUS["about.privacy"])).toBeTruthy();
    expect(screen.getByText(enUS["about.backups"])).toBeTruthy();
    expect(screen.getByText(enUS["about.disclaimer"])).toBeTruthy();
    // The version line uses the same interpolation as Settings.
    expect(screen.getByText(`App version: ${appVersion}`)).toBeTruthy();
  });
});
