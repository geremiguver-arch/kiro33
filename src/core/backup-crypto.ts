/**
 * Optional password encryption for backup files (v3 stage 1, data safety).
 *
 * Format: a JSON envelope with `encryption: "AES-GCM-PBKDF2-v1"`, a random
 * 16-byte salt (base64), a 96-bit IV (base64) and the base64 ciphertext of
 * the plain backup JSON. Key derivation: PBKDF2-HMAC-SHA-256 with well over
 * the required 200 000 iterations — Web Crypto has no memory-hard KDF, so
 * the iteration count is the practical defense for an offline file.
 * Without a password the export stays the historical plain JSON (§9.3) —
 * import recognizes both forms (see parseBackupJson in src/data/backup.ts).
 *
 * A wrong password and a damaged ciphertext both fail AES-GCM authentication
 * with the same WebCrypto error, so decryption reports WRONG_PASSWORD for
 * either — the honest wording ("wrong password or damaged file") lives in
 * the UI layer. Structural damage (missing/short salt or IV, bad base64) is
 * INVALID_ENVELOPE, detected before any decryption.
 */

export const BACKUP_ENCRYPTION_FORMAT = "AES-GCM-PBKDF2-v1";

/** Above the review-required minimum of 200 000 (≈0.1–0.3 s per unlock). */
export const PBKDF2_ITERATIONS = 210_000;

const SALT_LENGTH_BYTES = 16;
const IV_LENGTH_BYTES = 12; // 96-bit AES-GCM IV

export interface EncryptedBackupEnvelope {
  readonly encryption: typeof BACKUP_ENCRYPTION_FORMAT;
  /** Random per-file salt, base64. */
  readonly salt: string;
  /** 96-bit IV, base64. */
  readonly iv: string;
  /** AES-GCM ciphertext of the plain backup JSON, base64. */
  readonly ciphertext: string;
}

export type BackupCryptoErrorCode = "INVALID_ENVELOPE" | "WRONG_PASSWORD";

export class BackupCryptoError extends Error {
  readonly code: BackupCryptoErrorCode;
  constructor(code: BackupCryptoErrorCode, message: string) {
    super(message);
    this.code = code;
    this.name = "BackupCryptoError";
  }
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

/**
 * True when the string looks like an encrypted-backup envelope. Unparseable
 * text returns false — the plain-path parse then reports INVALID_FORMAT, so
 * garbage files keep their existing error.
 */
export function isEncryptedBackupJson(json: string): boolean {
  try {
    const parsed: unknown = JSON.parse(json);
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) && typeof (parsed as Record<string, unknown>)["encryption"] === "string";
  } catch {
    return false;
  }
}

function subtle(): SubtleCrypto {
  const crypto = globalThis.crypto;
  if (crypto?.subtle === undefined) throw new Error("Web Crypto is unavailable in this environment");
  return crypto.subtle;
}

function assertPassword(password: string): void {
  if (password.length === 0) throw new BackupCryptoError("INVALID_ENVELOPE", "encryption password must not be empty");
}

async function deriveKey(password: string, salt: Uint8Array): Promise<CryptoKey> {
  const baseKey = await subtle().importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  return subtle().deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations: PBKDF2_ITERATIONS },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

/** Encrypts a plain backup JSON string into the envelope format. */
export async function encryptBackupJson(json: string, password: string): Promise<string> {
  assertPassword(password);
  const salt = crypto.getRandomValues(new Uint8Array(SALT_LENGTH_BYTES));
  const iv = crypto.getRandomValues(new Uint8Array(IV_LENGTH_BYTES));
  const key = await deriveKey(password, salt);
  const ciphertext = new Uint8Array(
    await subtle().encrypt({ name: "AES-GCM", iv: iv as BufferSource }, key, new TextEncoder().encode(json)),
  );
  const envelope: EncryptedBackupEnvelope = {
    encryption: BACKUP_ENCRYPTION_FORMAT,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(ciphertext),
  };
  return JSON.stringify(envelope);
}

/**
 * Decrypts an envelope back into the plain backup JSON. Structural damage
 * raises INVALID_ENVELOPE; an authentication failure (wrong password or
 * altered ciphertext) raises WRONG_PASSWORD.
 */
export async function decryptBackupJson(json: string, password: string): Promise<string> {
  assertPassword(password);
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new BackupCryptoError("INVALID_ENVELOPE", "encrypted backup is not valid JSON");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new BackupCryptoError("INVALID_ENVELOPE", "encrypted backup root must be an object");
  }
  const envelope = parsed as Record<string, unknown>;
  if (envelope["encryption"] !== BACKUP_ENCRYPTION_FORMAT) {
    throw new BackupCryptoError("INVALID_ENVELOPE", "unsupported backup encryption format");
  }
  const decodeField = (field: string, lengthBytes: number | null): Uint8Array => {
    const value = envelope[field];
    if (typeof value !== "string") throw new BackupCryptoError("INVALID_ENVELOPE", `encrypted backup is missing "${field}"`);
    let bytes: Uint8Array;
    try {
      bytes = base64ToBytes(value);
    } catch {
      throw new BackupCryptoError("INVALID_ENVELOPE", `encrypted backup field "${field}" is not valid base64`);
    }
    if (lengthBytes !== null && bytes.length !== lengthBytes) {
      throw new BackupCryptoError("INVALID_ENVELOPE", `encrypted backup field "${field}" has the wrong length`);
    }
    return bytes;
  };
  const salt = decodeField("salt", SALT_LENGTH_BYTES);
  const iv = decodeField("iv", IV_LENGTH_BYTES);
  const ciphertext = decodeField("ciphertext", null);

  const key = await deriveKey(password, salt);
  let plain: ArrayBuffer;
  try {
    plain = await subtle().decrypt({ name: "AES-GCM", iv: iv as BufferSource }, key, ciphertext as BufferSource);
  } catch {
    // AES-GCM authentication failure: wrong password or altered ciphertext.
    throw new BackupCryptoError("WRONG_PASSWORD", "backup decryption failed — wrong password or damaged file");
  }
  return new TextDecoder().decode(plain);
}
