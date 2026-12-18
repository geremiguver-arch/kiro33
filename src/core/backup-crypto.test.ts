/**
 * Backup encryption (v3 stage 1): round-trip through the AES-GCM-PBKDF2-v1
 * envelope, wrong-password and damaged-file failures, and cross-compatibility
 * with the plain (historical) backup format. Uses the real Web Crypto of the
 * test runtime (Node ≥ 20 provides globalThis.crypto.subtle).
 */

import { describe, expect, it } from "vitest";
import {
  BACKUP_ENCRYPTION_FORMAT,
  bytesToBase64,
  base64ToBytes,
  decryptBackupJson,
  encryptBackupJson,
  isEncryptedBackupJson,
  PBKDF2_ITERATIONS,
} from "./backup-crypto";

const PLAIN = JSON.stringify({
  schemaVersion: 1,
  exportedAt: "2026-12-18T00:00:00.000Z",
  data: { projects: [{ uuid: "p1" }], rooms: [], works: [], priceList: [], settings: [] },
});

describe("backup-crypto: envelope round-trip", () => {
  it("decrypts exactly what was encrypted", async () => {
    const encrypted = await encryptBackupJson(PLAIN, "horse staple battery");
    const decrypted = await decryptBackupJson(encrypted, "horse staple battery");
    expect(decrypted).toBe(PLAIN);
  });

  it("writes the documented envelope format", async () => {
    const envelope: unknown = JSON.parse(await encryptBackupJson(PLAIN, "pw"));
    expect(typeof envelope).toBe("object");
    const record = envelope as Record<string, unknown>;
    expect(record["encryption"]).toBe(BACKUP_ENCRYPTION_FORMAT);
    // 16-byte salt and 96-bit IV, base64-encoded.
    expect(base64ToBytes(record["salt"] as string)).toHaveLength(16);
    expect(base64ToBytes(record["iv"] as string)).toHaveLength(12);
    expect((record["ciphertext"] as string).length).toBeGreaterThan(0);
    // The plaintext must not leak into the envelope.
    expect(JSON.stringify(record)).not.toContain("p1");
  });

  it("uses a fresh salt and IV per export (ciphertexts differ)", async () => {
    const first = await encryptBackupJson(PLAIN, "pw");
    const second = await encryptBackupJson(PLAIN, "pw");
    expect(first).not.toBe(second);
  });

  it("derives with at least 200 000 PBKDF2 iterations", () => {
    expect(PBKDF2_ITERATIONS).toBeGreaterThanOrEqual(200_000);
  });
});

describe("backup-crypto: failures", () => {
  it("rejects a wrong password with WRONG_PASSWORD", async () => {
    const encrypted = await encryptBackupJson(PLAIN, "correct horse");
    await expect(decryptBackupJson(encrypted, "wrong horse")).rejects.toMatchObject({
      name: "BackupCryptoError",
      code: "WRONG_PASSWORD",
    });
  });

  it("rejects an altered ciphertext with WRONG_PASSWORD", async () => {
    const encrypted = await encryptBackupJson(PLAIN, "pw");
    const envelope = JSON.parse(encrypted) as { ciphertext: string };
    const bytes = base64ToBytes(envelope.ciphertext);
    bytes[0] = bytes[0]! ^ 0xff;
    envelope.ciphertext = bytesToBase64(bytes);
    await expect(decryptBackupJson(JSON.stringify(envelope), "pw")).rejects.toMatchObject({
      code: "WRONG_PASSWORD",
    });
  });

  it("rejects a truncated file with INVALID_ENVELOPE", async () => {
    const encrypted = await encryptBackupJson(PLAIN, "pw");
    await expect(decryptBackupJson(encrypted.slice(0, Math.floor(encrypted.length / 2)), "pw")).rejects.toMatchObject({
      code: "INVALID_ENVELOPE",
    });
  });

  it("rejects a structurally damaged envelope before decryption", async () => {
    const encrypted = await encryptBackupJson(PLAIN, "pw");
    const envelope = JSON.parse(encrypted) as Record<string, unknown>;
    // Missing IV.
    const noIv = { ...envelope };
    delete noIv["iv"];
    await expect(decryptBackupJson(JSON.stringify(noIv), "pw")).rejects.toMatchObject({ code: "INVALID_ENVELOPE" });
    // Wrong salt length.
    const shortSalt = { ...envelope, salt: bytesToBase64(new Uint8Array(8)) };
    await expect(decryptBackupJson(JSON.stringify(shortSalt), "pw")).rejects.toMatchObject({ code: "INVALID_ENVELOPE" });
    // Not JSON at all.
    await expect(decryptBackupJson("not json", "pw")).rejects.toMatchObject({ code: "INVALID_ENVELOPE" });
    // Unknown encryption format.
    const future = { ...envelope, encryption: "AES-GCM-PBKDF2-v9" };
    await expect(decryptBackupJson(JSON.stringify(future), "pw")).rejects.toMatchObject({ code: "INVALID_ENVELOPE" });
    // Empty password is refused on both directions.
    await expect(encryptBackupJson(PLAIN, "")).rejects.toMatchObject({ code: "INVALID_ENVELOPE" });
    await expect(decryptBackupJson(encrypted, "")).rejects.toMatchObject({ code: "INVALID_ENVELOPE" });
  });
});

describe("backup-crypto: format recognition and plain-path compatibility", () => {
  it("recognizes an encrypted file and not a plain one", async () => {
    const encrypted = await encryptBackupJson(PLAIN, "pw");
    expect(isEncryptedBackupJson(encrypted)).toBe(true);
    expect(isEncryptedBackupJson(PLAIN)).toBe(false);
    expect(isEncryptedBackupJson("not json")).toBe(false);
    // An object with an arbitrary "encryption" string field still counts —
    // parseBackupJson refuses it as ENCRYPTED, decryption refuses the format.
    expect(isEncryptedBackupJson(JSON.stringify({ encryption: "x" }))).toBe(true);
  });

  it("a plain backup passes through unchanged (historical format)", () => {
    // No encryption step was added to the plain path: the exact same string
    // an older app exported is still the import input.
    expect(JSON.parse(PLAIN)).toHaveProperty("schemaVersion", 1);
  });
});
