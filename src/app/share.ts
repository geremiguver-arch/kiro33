/**
 * System share (F-10, §9.2): the finished PDF is handed over through the
 * Web Share API only on an explicit user gesture; when file sharing is
 * unsupported or fails, the file downloads instead. A user cancel never
 * triggers a second action (§9.2).
 */

/** Minimal surface of navigator.share/canShare for injection in tests. */
export interface FileSharer {
  canShare(data: { files: File[] }): boolean;
  share(data: { files: File[] }): Promise<void>;
}

export type ShareOutcome = "shared" | "downloaded" | "cancelled";

const browserSharer: FileSharer = {
  canShare: (data) => typeof navigator.canShare === "function" && navigator.canShare(data),
  share: (data) => navigator.share(data),
};

export function pdfFile(bytes: Uint8Array, filename: string): File {
  return new File([bytes.slice().buffer as ArrayBuffer], filename, { type: "application/pdf" });
}

export async function shareOrDownloadPdf(
  bytes: Uint8Array,
  filename: string,
  sharer: FileSharer = browserSharer,
  download: (bytes: Uint8Array, filename: string) => void = downloadFile,
): Promise<ShareOutcome> {
  const file = pdfFile(bytes, filename);
  if (sharer.canShare({ files: [file] })) {
    try {
      await sharer.share({ files: [file] });
      return "shared";
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return "cancelled";
      download(bytes, filename);
      return "downloaded";
    }
  }
  download(bytes, filename);
  return "downloaded";
}

/** Triggers a browser download; the object URL is released right after. */
export function downloadFile(bytes: Uint8Array, filename: string, mime = "application/pdf"): void {
  const url = URL.createObjectURL(new Blob([bytes.slice().buffer as ArrayBuffer], { type: mime }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

/** Downloads JSON bytes (backup export). */
export function downloadJson(bytes: Uint8Array, filename: string): void {
  downloadFile(bytes, filename, "application/json");
}
