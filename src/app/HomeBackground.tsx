/**
 * Stage C living background (Home only): a thin animated construction scene
 * — glowing blueprint grid, a slowly drifting house/city silhouette, a
 * handful of glowing particles, and a slow "breathing" opacity pulse.
 *
 * Budget rules per the brief: pure SVG + CSS, everything local (CSP self);
 * only transform/opacity animate; a fixed small element count (2 silhouette
 * layers + 8 particles) so a cheap Android stays smooth; CSS animations
 * pause via body.animations-paused (App toggles it on visibilitychange) and
 * prefers-reduced-motion freezes the scene as a static frame.
 *
 * The scene is decorative: one container with aria-hidden — a screen reader
 * hears nothing between the heading and the actions.
 */

const PARTICLES: Readonly<{ cx: number; cy: number; r: number; delay: number; dur: number }>[] = [
  { cx: 40, cy: 480, r: 2.2, delay: 0, dur: 9 },
  { cx: 95, cy: 520, r: 1.6, delay: 2.2, dur: 11 },
  { cx: 150, cy: 470, r: 1.8, delay: 4.1, dur: 10 },
  { cx: 205, cy: 530, r: 2.4, delay: 1.2, dur: 12 },
  { cx: 260, cy: 485, r: 1.5, delay: 3.4, dur: 9.5 },
  { cx: 310, cy: 515, r: 2.0, delay: 5.0, dur: 11.5 },
  { cx: 350, cy: 470, r: 1.7, delay: 6.3, dur: 10.5 },
  { cx: 75, cy: 545, r: 1.4, delay: 7.1, dur: 12.5 },
];

/** One skyline row as a closed path of simple house blocks. */
function skyline(base: number, blocks: readonly [number, number, number][]): string {
  // blocks: [x, width, height]; path closes along the baseline.
  let d = `M0 ${base}`;
  for (const [x, w, h] of blocks) {
    d += ` L${x} ${base} L${x} ${base - h} L${x + w} ${base - h} L${x + w} ${base}`;
  }
  d += ` L390 ${base} L390 620 L0 620 Z`;
  return d;
}

const BACK_BLOCKS: Readonly<[number, number, number][]> = [
  [0, 46, 60], [62, 34, 95], [110, 52, 72], [178, 30, 118], [222, 44, 84],
  [282, 36, 100], [332, 58, 66],
];
const FRONT_BLOCKS: Readonly<[number, number, number][]> = [
  [0, 70, 96], [90, 44, 140], [150, 60, 110], [230, 40, 165], [288, 56, 120], [358, 32, 88],
];

export function HomeBackground(): JSX.Element {
  return (
    <div className="home-bg" aria-hidden="true">
      <svg viewBox="0 0 390 620" preserveAspectRatio="xMidYMax slice" focusable={false}>
        {/* Glowing blueprint grid. */}
        <defs>
          <pattern id="home-bg-grid" width="26" height="26" patternUnits="userSpaceOnUse">
            <path d="M26 0H0V26" fill="none" stroke="var(--bg-grid)" strokeWidth="1" />
          </pattern>
          <linearGradient id="home-bg-fade" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--bg-sky-top)" />
            <stop offset="1" stopColor="var(--bg-sky-bottom)" />
          </linearGradient>
        </defs>
        <rect width="390" height="620" fill="url(#home-bg-fade)" />
        <rect width="390" height="620" fill="url(#home-bg-grid)" />
        {/* Skyline: two layers drift slowly in opposite directions. */}
        <g className="home-bg-skyline-back">
          <path d={skyline(560, BACK_BLOCKS)} fill="var(--bg-skyline-back)" />
        </g>
        <g className="home-bg-skyline-front">
          <path d={skyline(580, FRONT_BLOCKS)} fill="var(--bg-skyline-front)" />
        </g>
        {/* A handful of glowing particles, rising and twinkling. */}
        {PARTICLES.map((p, i) => (
          <circle
            key={i}
            className="home-bg-particle"
            cx={p.cx}
            cy={p.cy}
            r={p.r}
            style={{ animationDelay: `${p.delay}s`, animationDuration: `${p.dur}s` }}
          />
        ))}
      </svg>
    </div>
  );
}
