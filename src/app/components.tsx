/**
 * Shared UI primitives (F-13): mobile-first, numeric keypads via
 * inputMode, large touch targets. All strings come from the typed en-US
 * resources; no component holds hardcoded copy.
 */

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { t, type MessageKey } from "../i18n";
import { parseCountInput, parseUserNumber, type CountErrorCode } from "../core/units";
import { formatMinor, parseMoneyMinor } from "./model/workflow";
import { buyUrl } from "../demo";
import { quickEstimateWithRoom } from "./quick-estimate";
import { IconEstimates, IconHome, IconSettings, IconTools } from "./icons";
import type { TraceStep } from "../core/calc";

export type SaveStatus = "idle" | "saving" | "saved" | "error";

const SAVE_STATUS_KEY: Record<SaveStatus, MessageKey> = {
  idle: "common.done",
  saving: "common.saving",
  saved: "common.saved",
  error: "common.notSaved",
};

export function SaveStatusBadge({ status }: { status: SaveStatus }) {
  if (status === "idle") return null;
  return <span className={`save-badge save-${status}`}>{t(SAVE_STATUS_KEY[status])}</span>;
}

export function BackBar({ title, backHref }: { title: string; backHref: string }) {
  return (
    <div className="backbar">
      <a className="backlink" href={backHref}>
        ← {t("nav.back")}
      </a>
      <span className="backbar-title">{title}</span>
    </div>
  );
}

interface NumFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  maxDecimals?: number;
  error?: string | null;
  /** Example hint shown as the placeholder (e.g. "e.g. 12"). */
  placeholder?: string;
}

/** Numeric input with the N-01 validation rules surfaced inline. */
export function NumField({ label, value, onChange, maxDecimals = 3, error, placeholder }: NumFieldProps) {
  const id = useId();
  const errorId = `${id}-error`;
  const parsed = parseUserNumber(value, maxDecimals);
  const invalid = value !== "" && !parsed.ok;
  const showError = invalid || (error !== undefined && error !== null);
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <input
        type="text"
        inputMode="decimal"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className={invalid ? "invalid" : undefined}
        aria-invalid={invalid || error ? true : undefined}
        aria-describedby={showError ? errorId : undefined}
      />
      {showError && (
        <span className="field-error" id={errorId}>
          {error ?? t("room.dimensionError")}
        </span>
      )}
    </label>
  );
}

/** Maps a strict count-parse error to its localized message. */
const COUNT_ERROR_KEYS: Record<CountErrorCode, MessageKey> = {
  EMPTY: "input.errorEmpty",
  NOT_A_NUMBER: "input.errorNotANumber",
  NOT_AN_INTEGER: "input.errorNotAnInteger",
  NEGATIVE: "input.errorNegative",
  OUT_OF_RANGE: "input.errorOutOfRange",
};

interface CountFieldProps {
  label: string;
  value: number | null;
  min?: number;
  max: number;
  /** Empty input commits null instead of an error (e.g. the manual beacon count off-switch). */
  allowEmpty?: boolean;
  onValue: (value: number | null) => void;
}

/**
 * Whole-number input with the strict count validation: invalid input stays
 * visible with a localized error and is never committed — no silent
 * Math.max/Math.trunc coercion.
 */
export function CountField({ label, value, min = 0, max, allowEmpty = false, onValue }: CountFieldProps) {
  const id = useId();
  const errorId = `${id}-error`;
  const [draft, setDraft] = useState<string | null>(null);
  const displayed = draft ?? (value === null ? "" : String(value));
  const parsed = parseCountInput(displayed, min, max);
  const emptyAllowed = draft !== null && draft.trim() === "" && allowEmpty;
  const parseError = emptyAllowed || parsed.ok ? null : parsed.error;
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <input
        type="text"
        inputMode="numeric"
        value={displayed}
        onChange={(e) => {
          const raw = e.target.value;
          if (allowEmpty && raw.trim() === "") {
            setDraft(null);
            onValue(null);
            return;
          }
          const parsed = parseCountInput(raw, min, max);
          if (parsed.ok) {
            setDraft(null);
            onValue(parsed.value);
          } else {
            setDraft(raw);
          }
        }}
        className={parseError !== null ? "invalid" : undefined}
        aria-invalid={parseError !== null ? true : undefined}
        aria-describedby={parseError !== null ? errorId : undefined}
      />
      {parseError !== null && (
        <span className="field-error" id={errorId}>
          {parseError.code === "OUT_OF_RANGE" ? t(COUNT_ERROR_KEYS[parseError.code], { min, max }) : t(COUNT_ERROR_KEYS[parseError.code])}
        </span>
      )}
    </label>
  );
}

export function TextField({
  label,
  value,
  onChange,
  placeholder,
}: {
  label?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  return (
    <label className="field">
      {label && <span className="field-label">{label}</span>}
      <input type="text" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

/**
 * Money input (v7 stage A fix): the value is a draft — it NEVER clears on
 * save; the saved price stays visible until the next edit. Accepts "25",
 * "25.50", "25,50" and a leading currency symbol; anything else shows the
 * localized inline error. A disabled Save states why it is disabled.
 */
export function MoneyField({
  label,
  value,
  onChange,
  error,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** Empty value: the save is blocked until a price is entered. */
  error?: string | null;
  /** Example hint shown while the field is empty (e.g. "25.50"). */
  placeholder?: string;
}) {
  const id = useId();
  const errorId = `${id}-error`;
  const invalid = value.trim() !== "" && parseMoneyMinor(value) === null;
  const showError = (invalid || (error !== undefined && error !== null)) && error !== "";
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <input
        type="text"
        inputMode="decimal"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className={invalid ? "invalid" : undefined}
        aria-invalid={invalid || error ? true : undefined}
        aria-describedby={showError ? errorId : undefined}
      />
      {showError && (
        <span className="field-error" id={errorId}>
          {invalid ? t("input.moneyInvalid") : error}
        </span>
      )}
    </label>
  );
}

export function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="toggle">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

export function Select<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/**
 * The one confirmation dialog (stage 2): replaces window.confirm everywhere.
 * Localized buttons, focus trap with focus returned to the trigger, Esc and
 * backdrop click cancel, aria-modal dialog semantics. Follows the
 * inline-confirm pattern of the project list.
 *
 * v5: optional `children` render between the message and the buttons — the
 * demo upsell dialog puts its purchase link there; the focus trap treats
 * links as focusable so the anchor stays inside the cycle.
 */
export function ConfirmDialog({
  message,
  danger = false,
  children,
  confirmLabel,
  cancel = true,
  onConfirm,
  onCancel,
}: {
  message: string;
  danger?: boolean;
  children?: ReactNode;
  /** Localized confirm-button label; defaults to common.confirm. */
  confirmLabel?: string;
  /** False hides the cancel button (the demo upsell closes without a choice). */
  cancel?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const confirmButtonRef = useRef<HTMLButtonElement>(null);

  // Focus the dialog on open; return focus to the trigger on unmount.
  useEffect(() => {
    const trigger = document.activeElement as HTMLElement | null;
    confirmButtonRef.current?.focus();
    return () => trigger?.focus();
  }, []);

  const handleKeyDown = (event: React.KeyboardEvent): void => {
    if (event.key === "Escape") {
      event.preventDefault();
      onCancel();
      return;
    }
    // Focus trap: the two dialog buttons and any link content are focusable.
    if (event.key !== "Tab" || dialogRef.current === null) return;
    const focusables = dialogRef.current.querySelectorAll<HTMLElement>("button,a[href]");
    if (focusables.length === 0) return;
    const first = focusables[0]!;
    const last = focusables[focusables.length - 1]!;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <div className="dialog-backdrop" onClick={onCancel}>
      <div
        className="dialog"
        role="dialog"
        aria-modal="true"
        ref={dialogRef}
        onKeyDown={handleKeyDown}
        onClick={(e) => e.stopPropagation()}
      >
        <p className="dialog-message">{message}</p>
        {children}
        <div className="row-actions">
          <button type="button" className={`btn ${danger ? "btn-danger" : "btn-primary"}`} ref={confirmButtonRef} onClick={onConfirm}>
            {confirmLabel ?? t("common.confirm")}
          </button>
          {cancel && (
            <button type="button" className="btn btn-secondary" onClick={onCancel}>
              {t("common.cancel")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function Button({
  onClick,
  children,
  kind = "primary",
  disabled,
}: {
  onClick: () => void;
  children: ReactNode;
  kind?: "primary" | "secondary" | "danger";
  disabled?: boolean;
}) {
  return (
    <button type="button" className={`btn btn-${kind}`} onClick={onClick} disabled={disabled}>
      {children}
    </button>
  );
}

/**
 * The "Why?" view (F-06): the trace of a core line — values, operation,
 * rounding with substituted numbers — one collapsible per line.
 */
export function WhyView({ steps, unitPrice }: { steps: readonly TraceStep[]; unitPrice: string }) {
  const [open, setOpen] = useState(false);
  if (steps.length === 0) return null;
  return (
    <div className="why">
      <button type="button" className="why-toggle" onClick={() => setOpen(!open)} aria-expanded={open}>
        {t("why.title")}
      </button>
      {open && (
        <ul className="why-steps">
          {steps.map((step, i) => (
            <li key={`${step.op}-${i}`}>
              <span className="why-op">{step.op}</span>
              <span className="why-detail">{step.detail}</span>
              {step.exactValue !== undefined && (
                <span className="why-exact">
                  exact: {step.exactValue}
                </span>
              )}
              {step.roundedTo !== undefined && <span className="why-rounded">→ {step.roundedTo}</span>}
            </li>
          ))}
          {unitPrice !== "—" && (
            <li>
              <span className="why-op">amount</span>
              <span className="why-detail">amount = packs (or quantity) × unit price = {unitPrice}</span>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

/** Line amount with the N-04 incomplete marker. */
export function Amount({ minor, incomplete }: { minor: bigint | null; incomplete: boolean }) {
  if (minor === null) {
    return <span className="amount amount-incomplete">{incomplete ? t("estimate.unevaluated", { count: 1 }) : "—"}</span>;
  }
  return <span className="amount">{formatMinor(minor)}</span>;
}

export function ErrorList({ messages }: { messages: readonly string[] }) {
  if (messages.length === 0) return null;
  return (
    <div className="errors" role="alert">
      <strong>{t("result.errors")}</strong>
      <ul>
        {messages.map((m, i) => (
          <li key={i}>{m}</li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Bottom navigation (v7 stage C): the owner's four tabs — Home, Estimates,
 * Tools, Settings. Home is the friendly landing (quick estimate + recent);
 * Estimates is the full project list; Tools is the hub for the price list,
 * trash, install and about; every pre-existing screen stays reachable.
 */
export function BottomNav({ current }: { current: "home" | "estimates" | "tools" | "settings" }) {
  const items = [
    { id: "home", href: "#/", label: t("nav.home"), Icon: IconHome },
    { id: "estimates", href: "#/estimates", label: t("nav.estimates"), Icon: IconEstimates },
    { id: "tools", href: "#/tools", label: t("nav.tools"), Icon: IconTools },
    { id: "settings", href: "#/settings", label: t("nav.settings"), Icon: IconSettings },
  ] as const;
  return (
    <nav className="bottom-nav" aria-label={t("nav.mainAria")}>
      {items.map(({ id, href, label, Icon }) => (
        <a key={id} href={href} aria-current={id === current ? "page" : undefined}>
          <Icon size={22} decorative />
          <span>{label}</span>
        </a>
      ))}
    </nav>
  );
}

/**
 * Tools-hub card (v7 stage C): an icon, a title and a one-line hint, the
 * whole card one tap target with the colored left accent.
 */
export function CardLink({ to, icon, title, hint }: { to: string; icon: ReactNode; title: string; hint: string }) {
  return (
    <a className="card card-link card-tool" href={to}>
      <span className="card-tool-icon" aria-hidden="true">
        {icon}
      </span>
      <span className="card-tool-text">
        <strong>{title}</strong>
        <span className="muted">{hint}</span>
      </span>
    </a>
  );
}

/**
 * The purchase link (v5): VITE_BUY_URL in a new tab. Renders NOTHING when
 * the URL is unset — never a dead link; the demo texts still carry the price.
 */
export function BuyLink({ label, className = "btn btn-primary" }: { label: string; className?: string }) {
  const url = buyUrl();
  if (url === null) return null;
  return (
    <a className={className} href={url} target="_blank" rel="noopener">
      {label}
    </a>
  );
}

/**
 * The demo paywall dialog (v7 stage B): ONE dialog for every paywall
 * trigger — exports, the second room/project, price list, procurement,
 * templates, backup. Friendly: it names what the $5 full version adds and
 * always leaves the user in control — "Keep exploring" closes it, nothing
 * ever redirects automatically. Built on ConfirmDialog so the focus trap,
 * Esc/backdrop handling and focus return stay identical everywhere.
 */
export function DemoPaywallDialog({ onClose }: { onClose: () => void }) {
  return (
    <ConfirmDialog
      message={t("demo.dialogTitle")}
      confirmLabel={t("demo.keepExploring")}
      cancel={false}
      onConfirm={onClose}
      onCancel={onClose}
    >
      <p className="dialog-body">{t("demo.dialogBody")}</p>
      <div className="row-actions">
        <BuyLink label={t("demo.buy")} />
      </div>
    </ConfirmDialog>
  );
}

/**
 * The persistent demo banner (v5 stage 1): rendered by the demo build only,
 * never closable. Sticky at the top of the flow — it occupies layout space,
 * so it never overlaps content. v7 stage A fix: the buy link is a compact
 * tappable gold button (full AA contrast kept); with no VITE_BUY_URL it
 * renders nothing — never a dead link.
 */
export function DemoBanner() {
  return (
    <div className="demo-banner" role="note">
      <span className="demo-banner-text">{t("demo.banner")}</span>
      <BuyLink label={t("demo.buy")} className="btn btn-gold demo-banner-link" />
    </div>
  );
}

/**
 * First-run welcome (v7 stage A): "Calculate a room in a minute" + Start.
 * Opaque overlay above the mounted app; Start marks the localStorage flag
 * (the Dexie schema is untouched) and hides itself — no app state is lost.
 */
export function WelcomeOverlay({ onStart }: { onStart: () => void }) {
  return (
    <div className="welcome-overlay" role="dialog" aria-modal="true" aria-label={t("welcome.title")}>
      <div className="welcome-card">
        <h1>{t("welcome.title")}</h1>
        <p>{t("welcome.subtitle")}</p>
        <button type="button" className="btn btn-gold" onClick={onStart} autoFocus>
          {t("welcome.start")}
        </button>
      </div>
    </div>
  );
}

/** One guided-flow step label; done steps render muted-green, current gold. */
function FlowStep({ label, state }: { label: string; state: "done" | "current" | "todo" }) {
  const stateClass = state === "current" ? "flow-current" : state === "done" ? "flow-done" : "";
  return <span className={stateClass === "" ? "flow-step" : `flow-step ${stateClass}`}>{label}</span>;
}

/**
 * Guided flow strip (v7 stage A): the named next action is highlighted on
 * every screen of the estimate path — dimensions → add work → result.
 */
export function FlowStrip({ current }: { current: "room" | "work" | "result" }) {
  const steps: readonly { readonly key: "room" | "work" | "result"; readonly label: string }[] = [
    { key: "room", label: t("room.dimensions") },
    { key: "work", label: t("flow.addWork") },
    { key: "result", label: t("result.title") },
  ];
  const currentIndex = steps.findIndex((s) => s.key === current);
  return (
    <div className="flow-strip">
      {steps.map((step, i) => (
        <span key={step.key} style={{ display: "contents" }}>
          {i > 0 && (
            <span className="flow-arrow" aria-hidden="true">
              →
            </span>
          )}
          <FlowStep label={step.label} state={i < currentIndex ? "done" : i === currentIndex ? "current" : "todo"} />
        </span>
      ))}
    </div>
  );
}

/**
 * The big gold Quick estimate button (v7 stage A): one tap creates the
 * localized "Estimate <date>" project with its first room and lands in the
 * room dimension input. In the demo past the project cap it opens the same
 * upsell dialog as every other creation path — the limit behavior is
 * unchanged.
 */
export function QuickEstimateButton(): JSX.Element {
  const [demoLimit, setDemoLimit] = useState(false);
  function onClick(): void {
    void quickEstimateWithRoom().then((target) => {
      if (target === null) {
        setDemoLimit(true);
        return;
      }
      location.hash = `#/project/${target.projectId}/room/${target.roomId}`;
    });
  }
  return (
    <>
      <button type="button" className="btn btn-gold btn-hero" onClick={onClick}>
        {t("home.quickEstimate")}
      </button>
      {demoLimit && <DemoPaywallDialog onClose={() => setDemoLimit(false)} />}
    </>
  );
}
