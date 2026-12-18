/**
 * Export-password gate on the Settings screen (v4 stage 1): the confirmation
 * field blocks a mismatch, a too-short password is rejected with a localized
 * error, the irreversible-loss warning is visible, and the strength
 * indicator grades weak/medium/strong while typing. The export button is
 * disabled while a password is set but the gate is not satisfied.
 */

// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { setUiLocale } from "../../i18n";
import { SettingsScreen } from "./SettingsScreen";

const PASSWORD_LABEL = "Encryption password (optional)";
const REPEAT_LABEL = "Repeat the password";
const MISMATCH = "The passwords do not match.";
const TOO_SHORT = "The password is too short — use at least 8 characters.";
const WARNING = "Warning: if you forget this password, the backup data is lost irretrievably — there is no recovery and there will be none. Keep the password in a safe place.";

afterEach(() => {
  cleanup();
  setUiLocale("en-US");
});

function exportButton(): HTMLButtonElement {
  const button = screen.getByRole("button", { name: "Export backup" });
  expect(button instanceof HTMLButtonElement).toBe(true);
  return button as HTMLButtonElement;
}

function typePassword(label: string, value: string): void {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

describe("Settings export-password gate", () => {
  it("shows the irreversible-loss warning and confirmation field while typing", async () => {
    render(<SettingsScreen />);
    // The profile and app settings load asynchronously; wait for the
    // backup section to mount.
    await screen.findByText(WARNING);
    // No confirmation field, no indicator until a password is entered.
    expect(screen.queryByLabelText(REPEAT_LABEL)).toBeNull();
    typePassword(PASSWORD_LABEL, "Abcdefgh123!");
    expect(screen.getByLabelText(REPEAT_LABEL)).toBeTruthy();
    expect(screen.getByText("Password strength: strong")).toBeTruthy();
  });

  it("a too-short password shows the localized error and disables export", async () => {
    render(<SettingsScreen />);
    await screen.findByText(WARNING);
    typePassword(PASSWORD_LABEL, "Ab1$x");
    expect(screen.getByText(TOO_SHORT)).toBeTruthy();
    expect(exportButton().disabled).toBe(true);
  });

  it("a mismatched confirmation shows the localized error and blocks export", async () => {
    render(<SettingsScreen />);
    await screen.findByText(WARNING);
    typePassword(PASSWORD_LABEL, "Abcdefgh123!");
    typePassword(REPEAT_LABEL, "Abcdefgh124!");
    expect(screen.getByText(MISMATCH)).toBeTruthy();
    expect(exportButton().disabled).toBe(true);
  });

  it("matching passwords of acceptable length enable export", async () => {
    render(<SettingsScreen />);
    await screen.findByText(WARNING);
    typePassword(PASSWORD_LABEL, "aaaa1234");
    expect(screen.getByText("Password strength: medium")).toBeTruthy();
    typePassword(REPEAT_LABEL, "aaaa1234");
    expect(screen.queryByText(MISMATCH)).toBeNull();
    expect(exportButton().disabled).toBe(false);
  });
});
