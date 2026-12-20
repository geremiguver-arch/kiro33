/**
 * PDF output screen (F-10, §9.2 OUT-01): on-device preview of the project
 * estimate with Print / Download / Share. The Blob URL is released when the
 * screen closes; every button works offline.
 */

import { useEffect, useState, useSyncExternalStore } from "react";
import { t, getUiLocale, subscribeUiLocale } from "../../i18n";
import { db } from "../../data/db";
import { loadPriceMap, loadProfile } from "../../data/repo";
import { buildEstimatePdfData } from "../../pdf/estimatePdfData";
import { documentDateFor, estimatePdfFilename, projectLabeler, projectPdfRooms } from "../../pdf/estimatePdfInput";
import { downloadFile, shareOrDownloadPdf, type ShareOutcome } from "../share";
import { isDemoMode } from "../../demo";
import { BackBar, BottomNav, Button, DemoPaywallDialog } from "../components";

export function PdfScreen({ projectId }: { projectId: string }) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [draft, setDraft] = useState(false);
  const [failed, setFailed] = useState(false);
  const [shareNote, setShareNote] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  // v7 stage B: export/share/print are paywall TRIGGERS in the demo — the
  // buttons stay visible, a click opens the friendly paywall dialog instead
  // of exporting. The watermarked preview itself stays free.
  const [paywall, setPaywall] = useState(false);

  const uiLocale = useSyncExternalStore(subscribeUiLocale, getUiLocale);
  useEffect(() => {
    let url: string | null = null;
    void (async () => {
      try {
        const [prices, profile, project] = await Promise.all([
          loadPriceMap(),
          loadProfile(),
          db.projects.get(projectId),
        ]);
        if (!project) {
          setMissing(true);
          return;
        }
        const rooms = await db.rooms.where("projectUuid").equals(projectId).sortBy("order");
        const works = await db.works.where("projectUuid").equals(projectId).toArray();
        const taxLabel = t(`tax.${project.taxType}`);
        const data = buildEstimatePdfData({
          documentDate: documentDateFor(project),
          contractor: profile,
          project: { name: project.name, address: project.address, clientName: project.clientName },
          rooms: projectPdfRooms(project, rooms, works, prices),
          labeler: projectLabeler(project),
          editedSuffix: t("pdf.editedSuffix"),
          currency: project.currency,
          formatLocale: project.formatLocale,
          taxLabel,
          // A confirmed estimate lifts the Draft mark (v2, §9.2).
          estimateConfirmed: project.status === "CONFIRMED",
        });
        setDraft(data.draft);
        // Dynamic import: pdf-lib stays out of the first-load bundle (NFR §10).
        const { renderEstimatePdf } = await import("../../pdf/render");
        const rendered = await renderEstimatePdf(data);
        // v5 demo: the watermark is a layer over the finished bytes —
        // the PDF engine never knows about the demo mode. The shared gate
        // (v6) is the one demo exit every PDF path goes through.
        const { maybeAddDemoWatermark } = await import("../../pdf/demo-watermark");
        const bytes = await maybeAddDemoWatermark(rendered);
        setPdfBytes(bytes);
        url = URL.createObjectURL(new Blob([bytes.slice().buffer as ArrayBuffer], { type: "application/pdf" }));
        setBlobUrl(url);
      } catch {
        setFailed(true);
      }
    })();
    return () => {
      if (url !== null) URL.revokeObjectURL(url);
    };
    // uiLocale: the document is regenerated in the active UI language.
  }, [projectId, uiLocale]);

  if (missing) {
    return (
      <main className="app">
        <h1>{t("notfound.title")}</h1>
        <p>{t("notfound.hint")}</p>
        <a href="#/"> {t("nav.back")}</a>
      </main>
    );
  }

  const filename = estimatePdfFilename(new Date().toISOString(), projectId);

  function noteFor(outcome: ShareOutcome): string {
    return outcome === "shared" ? t("pdf.shared") : outcome === "downloaded" ? t("pdf.downloaded") : t("pdf.cancelled");
  }

  async function share(): Promise<void> {
    if (pdfBytes === null) return;
    const outcome = await shareOrDownloadPdf(pdfBytes, filename);
    setShareNote(noteFor(outcome));
  }

  function paywalled(action: () => void): void {
    if (isDemoMode()) {
      setPaywall(true);
      return;
    }
    action();
  }

  function print(): void {
    paywalled(() => {
      const frame = document.querySelector<HTMLIFrameElement>("iframe.pdf-frame");
      // The embedded viewer owns printing; when the browser refuses, the PDF
      // downloads so the user can print from a viewer (§9.2 fallback).
      if (frame?.contentWindow) {
        frame.contentWindow.print();
      } else if (pdfBytes !== null) {
        downloadFile(pdfBytes, filename);
      }
    });
  }

  return (
    <main className="app">
      <BackBar title={t("pdf.title")} backHref={`#/project/${projectId}`} />
      <h1>{t("pdf.title")}</h1>
      {draft && (
        <p className="warning" role="alert">
          {t("pdf.draft")}
        </p>
      )}
      {failed && (
        <p className="warning" role="alert">
          {t("pdf.previewError")}
        </p>
      )}
      <div className="row-actions">
        <Button onClick={() => paywalled(() => void share())} disabled={pdfBytes === null}>
          {t("pdf.share")}
        </Button>
        <Button
          kind="secondary"
          disabled={pdfBytes === null}
          onClick={() =>
            paywalled(() => {
              if (pdfBytes !== null) downloadFile(pdfBytes, filename);
            })
          }
        >
          {t("pdf.download")}
        </Button>
        <Button kind="secondary" onClick={print} disabled={pdfBytes === null}>
          {t("pdf.print")}
        </Button>
      </div>
      {isDemoMode() && (
        <p className="muted" role="note">
          {t("demo.pdfNote")}
        </p>
      )}
      {paywall && <DemoPaywallDialog onClose={() => setPaywall(false)} />}
      {shareNote !== null && <p className="muted">{shareNote}</p>}
      {blobUrl === null && !failed && (
        <p className="muted" aria-busy="true">
          {t("pdf.generating")}
        </p>
      )}
      {blobUrl !== null && (
        <iframe className="pdf-frame" src={blobUrl} title={t("pdf.title")} />
      )}
      <BottomNav current="estimates" />
    </main>
  );
}
