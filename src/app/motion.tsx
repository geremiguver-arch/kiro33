/**
 * Stage C motion primitives: CountUp (results count up over ~450ms) and
 * ProgressRing (the gold ring fills). Both degrade honestly: when motion
 * cannot run (prefers-reduced-motion, hidden tab, or an environment
 * without rAF/matchMedia — node/jsdom tests) they render the final state
 * immediately, so no test ever sees an intermediate value.
 */

import { useEffect, useState } from "react";
import { formatMinor } from "./model/workflow";

/** True when the environment allows a run animation at this moment. */
function motionAllowed(): boolean {
  if (typeof requestAnimationFrame !== "function") return false;
  if (typeof window.matchMedia !== "function") return false;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
  return !document.hidden;
}

const COUNT_UP_MS = 450;

/**
 * Money amount that counts up on mount, 0 → value, transform/opacity only
 * via text content (the layout is a plain inline span). Reduced motion or
 * any non-browser environment renders the final formatted value directly.
 */
export function CountUp({ minor, className }: { minor: bigint; className?: string }) {
  // Above 2^53 minor units Number loses integer precision — render final.
  const animatable = minor <= BigInt(Number.MAX_SAFE_INTEGER);
  const [display, setDisplay] = useState(() => (motionAllowed() && animatable ? 0n : minor));
  useEffect(() => {
    if (!motionAllowed() || !animatable) {
      setDisplay(minor);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const tick = (now: number): void => {
      const t = Math.min(1, (now - start) / COUNT_UP_MS);
      const eased = 1 - Math.pow(1 - t, 3); // ease-out cubic
      setDisplay(BigInt(Math.round(eased * Number(minor))));
      if (t < 1) raf = requestAnimationFrame(tick);
      else setDisplay(minor);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [minor, animatable]);
  return (
    <span className={className} style={{ fontVariantNumeric: "tabular-nums" }}>
      {formatMinor(display)}
    </span>
  );
}

/**
 * The gold progress ring: fills to `ratio` (0–1) on mount with a CSS
 * stroke-dashoffset transition. Reduced motion / hidden tab → full target
 * immediately. Purely decorative — the labelled readout lives next to it.
 */
export function ProgressRing({ ratio, size = 64 }: { ratio: number; size?: number }) {
  const clamped = Math.max(0, Math.min(1, ratio));
  const stroke = 6;
  const r = (size - stroke) / 2;
  const circumference = 2 * Math.PI * r;
  const target = circumference * (1 - clamped);
  // First paint at the empty ring, then ease to the target so the CSS
  // transition runs; when motion is off, the target is the first paint.
  const [offset, setOffset] = useState(() => (motionAllowed() ? circumference : target));
  useEffect(() => {
    if (!motionAllowed()) {
      setOffset(target);
      return;
    }
    const raf = requestAnimationFrame(() => setOffset(target));
    return () => cancelAnimationFrame(raf);
  }, [target]);
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      className="progress-ring"
      aria-hidden="true"
      focusable={false}
    >
      <circle className="progress-ring-track" cx={size / 2} cy={size / 2} r={r} strokeWidth={stroke} fill="none" />
      <circle
        className="progress-ring-fill"
        cx={size / 2}
        cy={size / 2}
        r={r}
        strokeWidth={stroke}
        fill="none"
        strokeDasharray={circumference}
        strokeDashoffset={offset}
      />
    </svg>
  );
}
