/**
 * Backup encryption v2 (v4 stage 1): the export format moves to
 * AES-GCM-PBKDF2-v2 with 600 000 PBKDF2-SHA-256 iterations (OWASP 2023),
 * while imports still open the v3-release v1 files (210 000 iterations)
 * unchanged and the plain historical JSON. Also pins the export-password
 * policy: minimum length and the weak/medium/strong indicator classes.
 */

import { describe, expect, it } from "vitest";
import {
  BACKUP_ENCRYPTION_FORMAT,
  base64ToBytes,
  bytesToBase64,
  decryptBackupJson,
  encryptBackupJson,
  exportPasswordMeetsMinLength,
  exportPasswordStrength,
  isEncryptedBackupJson,
  LEGACY_BACKUP_ENCRYPTION_FORMAT,
  LEGACY_PBKDF2_ITERATIONS,
  MIN_EXPORT_PASSWORD_LENGTH,
  PBKDF2_ITERATIONS,
} from "./backup-crypto";

const PLAIN = JSON.stringify({
  schemaVersion: 1,
  exportedAt: "2026-12-18T00:00:00.000Z",
  data: { projects: [{ uuid: "p2" }], rooms: [], works: [], priceList: [], settings: [] },
});

/** Builds a v3-release v1 envelope by hand with the old 210 000 iterations. */
async function legacyV1Envelope(plain: string, password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const baseKey = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations: LEGACY_PBKDF2_ITERATIONS },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt"],
  );
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: iv as BufferSource }, key, new TextEncoder().encode(plain)));
  return JSON.stringify({
    encryption: LEGACY_BACKUP_ENCRYPTION_FORMAT,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(ciphertext),
  });
}

describe("backup-crypto v2: export format", () => {
  it("round-trips through the v2 envelope", async () => {
    const encrypted = await encryptBackupJson(PLAIN, "horse staple battery 42");
    const decrypted = await decryptBackupJson(encrypted, "horse staple battery 42");
    expect(decrypted).toBe(PLAIN);
  });

  it("writes the v2 format with the 600 000 iteration count", async () => {
    expect(PBKDF2_ITERATIONS).toBe(600_000);
    expect(BACKUP_ENCRYPTION_FORMAT).toBe("AES-GCM-PBKDF2-v2");
    const envelope: unknown = JSON.parse(await encryptBackupJson(PLAIN, "pw"));
    const record = envelope as Record<string, unknown>;
    expect(record["encryption"]).toBe("AES-GCM-PBKDF2-v2");
    expect(base64ToBytes(record["salt"] as string)).toHaveLength(16);
    expect(base64ToBytes(record["iv"] as string)).toHaveLength(12);
    // No plaintext leak: a known payload fragment and the quoted password are
    // absent. Random base64 bytes are deliberately NOT asserted — an exact
    // pair like "pw" or "p2" can occur in ciphertext by chance (flaky).
    expect(JSON.stringify(record)).not.toContain("schemaVersion");
    expect(JSON.stringify(record)).not.toContain('"pw"');
  });

  it("rejects a wrong password on a v2 envelope with WRONG_PASSWORD", async () => {
    const encrypted = await encryptBackupJson(PLAIN, "correct horse v2");
    await expect(decryptBackupJson(encrypted, "wrong horse v2")).rejects.toMatchObject({
      name: "BackupCryptoError",
      code: "WRONG_PASSWORD",
    });
  });

  it("rejects a truncated or damaged v2 envelope with INVALID_ENVELOPE", async () => {
    const encrypted = await encryptBackupJson(PLAIN, "pw");
    await expect(decryptBackupJson(encrypted.slice(0, Math.floor(encrypted.length / 2)), "pw")).rejects.toMatchObject({
      code: "INVALID_ENVELOPE",
    });
    const envelope = JSON.parse(encrypted) as Record<string, unknown>;
    const damaged = { ...envelope, salt: bytesToBase64(new Uint8Array(4)) };
    await expect(decryptBackupJson(JSON.stringify(damaged), "pw")).rejects.toMatchObject({ code: "INVALID_ENVELOPE" });
  });
});

describe("backup-crypto v2: legacy v1 import compatibility", () => {
  it("imports a v1 fixture (210 000 iterations) without conversion", async () => {
    const v1 = await legacyV1Envelope(PLAIN, "old release password");
    expect(isEncryptedBackupJson(v1)).toBe(true);
    const decrypted = await decryptBackupJson(v1, "old release password");
    expect(decrypted).toBe(PLAIN);
  });

  it("still refuses a wrong password on a v1 fixture", async () => {
    const v1 = await legacyV1Envelope(PLAIN, "old release password");
    await expect(decryptBackupJson(v1, "wrong")).rejects.toMatchObject({ code: "WRONG_PASSWORD" });
  });
});

describe("backup-crypto v2: export-password policy", () => {
  it("requires at least 8 characters", () => {
    expect(MIN_EXPORT_PASSWORD_LENGTH).toBe(8);
    expect(exportPasswordMeetsMinLength("")).toBe(false);
    expect(exportPasswordMeetsMinLength("Abc12$ef")).toBe(true);
    expect(exportPasswordMeetsMinLength("Abc12$e")).toBe(false);
  });

  it("grades weak: too short or single character class", () => {
    expect(exportPasswordStrength("")).toBe("weak");
    expect(exportPasswordStrength("aaaaaaaa")).toBe("weak");
    expect(exportPasswordStrength("12345678")).toBe("weak");
  });

  it("grades medium: two classes or short mixed", () => {
    expect(exportPasswordStrength("aaaa1234")).toBe("medium");
    expect(exportPasswordStrength("AAAAAAAA")).toBe("weak");
    expect(exportPasswordStrength("abcdEFGH")).toBe("medium");
    expect(exportPasswordStrength("aaaaaaaaA")).toBe("medium");
  });

  it("grades strong: at least three classes and 12+ characters", () => {
    expect(exportPasswordStrength("Abcdefgh123!")).toBe("strong");
    expect(exportPasswordStrength("Abcdefgh123")).toBe("medium");
    expect(exportPasswordStrength("abcdefgh1234")).toBe("medium");
    expect(exportPasswordStrength("abcdefgh123!")).toBe("strong");
  });
});
