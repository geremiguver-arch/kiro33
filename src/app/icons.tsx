/**
 * Stage C icon set: one consistent inline-SVG family — 24px grid, 1.8px
 * stroke, round caps and joins, currentColor throughout. Icons are
 * decorative by default (aria-hidden); screen semantics live on the parent
 * button/link. All vectors are local (CSP: no external assets).
 */

interface IconProps {
  size?: number;
  /** Set false to give the svg a label via title/aria on the parent. */
  decorative?: boolean;
  className?: string;
}

function iconAttrs(size: number, decorative: boolean): React.SVGProps<SVGSVGElement> {
  return {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": decorative || undefined,
    focusable: false,
  };
}

export function IconHome({ size = 24, decorative = true, className }: IconProps) {
  return (
    <svg {...iconAttrs(size, decorative)} className={className}>
      <path d="M3.5 10.5 12 4l8.5 6.5" />
      <path d="M5.5 9.5V20h13V9.5" />
      <path d="M10 20v-5.5h4V20" />
    </svg>
  );
}

export function IconEstimates({ size = 24, decorative = true, className }: IconProps) {
  return (
    <svg {...iconAttrs(size, decorative)} className={className}>
      <rect x="5" y="4.5" width="14" height="17" rx="2" />
      <path d="M9 4.5V3h6v1.5" />
      <path d="M8.5 10h7M8.5 13.5h7M8.5 17h4.5" />
    </svg>
  );
}

export function IconTools({ size = 24, decorative = true, className }: IconProps) {
  return (
    <svg {...iconAttrs(size, decorative)} className={className}>
      {/* Wrench per the standard 24px geometry: head arc over a diagonal shaft. */}
      <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
    </svg>
  );
}

export function IconSettings({ size = 24, decorative = true, className }: IconProps) {
  return (
    <svg {...iconAttrs(size, decorative)} className={className}>
      <circle cx="12" cy="12" r="3.2" />
      {/* Gear teeth: eight ticks at 45° steps. */}
      <path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M18.5 5.5l-1.7 1.7M7.2 16.8l-1.7 1.7" />
    </svg>
  );
}

/** Plastering trowel: pointed blade, straight handle. */
export function IconPlaster({ size = 24, decorative = true, className }: IconProps) {
  return (
    <svg {...iconAttrs(size, decorative)} className={className}>
      <path d="M6 3.5h12L12 12.5 6 3.5z" />
      <path d="M12 12.5V21" />
    </svg>
  );
}

/** Tile: the 3×3 laying grid. */
export function IconTile({ size = 24, decorative = true, className }: IconProps) {
  return (
    <svg {...iconAttrs(size, decorative)} className={className}>
      <rect x="3.5" y="3.5" width="17" height="17" rx="1.5" />
      <path d="M9.17 3.5v17M14.83 3.5v17M3.5 9.17h17M3.5 14.83h17" />
    </svg>
  );
}

/** Paint roller with the frame arm and handle. */
export function IconPaint({ size = 24, decorative = true, className }: IconProps) {
  return (
    <svg {...iconAttrs(size, decorative)} className={className}>
      <rect x="3" y="4.5" width="13" height="5.5" rx="1.5" />
      <path d="M16 7.2h3.2a1.3 1.3 0 0 1 1.3 1.3v2.4a1.3 1.3 0 0 1-1.3 1.3H11a1.6 1.6 0 0 0-1.6 1.6v2.2" />
      <path d="M9.4 16.5v4" />
    </svg>
  );
}

/** Putty knife: wide flat blade, straight grip. */
export function IconPutty({ size = 24, decorative = true, className }: IconProps) {
  return (
    <svg {...iconAttrs(size, decorative)} className={className}>
      <path d="M4.5 3.5h15v3.5a2.5 2.5 0 0 1-2.5 2.5H7a2.5 2.5 0 0 1-2.5-2.5V3.5z" />
      <path d="M12 9.5V21" />
    </svg>
  );
}

/** Rooms: a floor plan with two inner walls. */
export function IconRooms({ size = 24, decorative = true, className }: IconProps) {
  return (
    <svg {...iconAttrs(size, decorative)} className={className}>
      <rect x="3.5" y="3.5" width="17" height="17" rx="1.5" />
      <path d="M14.5 3.5V10h6M3.5 14.5H9v6" />
    </svg>
  );
}

/** PDF: a document with the folded corner and text lines. */
export function IconPdf({ size = 24, decorative = true, className }: IconProps) {
  return (
    <svg {...iconAttrs(size, decorative)} className={className}>
      <path d="M14 3.5H7.5A1.5 1.5 0 0 0 6 5v14a1.5 1.5 0 0 0 1.5 1.5h9A1.5 1.5 0 0 0 18 19V7.5L14 3.5z" />
      <path d="M14 3.5V8h4" />
      <path d="M9 13.5h6M9 16.5h6" />
    </svg>
  );
}

/** Backup: data leaving to a tray (export). */
export function IconBackup({ size = 24, decorative = true, className }: IconProps) {
  return (
    <svg {...iconAttrs(size, decorative)} className={className}>
      <path d="M4 15.5v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
      <path d="M12 3.5v10.5M8.5 10.5 12 14l3.5-3.5" />
    </svg>
  );
}

export function IconTrash({ size = 24, decorative = true, className }: IconProps) {
  return (
    <svg {...iconAttrs(size, decorative)} className={className}>
      <path d="M4.5 6.5h15" />
      <path d="M9 6.5v-2a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
      <path d="M6.5 6.5 7.5 20.5h9l1-14" />
      <path d="M10 10.5v6M14 10.5v6" />
    </svg>
  );
}

/** Install: a phone receiving the app (arrow inside the screen). */
export function IconInstall({ size = 24, decorative = true, className }: IconProps) {
  return (
    <svg {...iconAttrs(size, decorative)} className={className}>
      <rect x="7" y="2.5" width="10" height="19" rx="2" />
      <path d="M12 8v6M9.5 11.5 12 14l2.5-2.5" />
    </svg>
  );
}

export function IconInfo({ size = 24, decorative = true, className }: IconProps) {
  return (
    <svg {...iconAttrs(size, decorative)} className={className}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v5" />
      <path d="M12 7.8h.01" />
    </svg>
  );
}

export function IconPrices({ size = 24, decorative = true, className }: IconProps) {
  return (
    <svg {...iconAttrs(size, decorative)} className={className}>
      {/* Price tag with the hole and a small tick. */}
      <path d="M3.5 12.2V4.5a1 1 0 0 1 1-1h7.7a1.5 1.5 0 0 1 1.06.44l7.3 7.3a1.5 1.5 0 0 1 0 2.12l-7.7 7.7a1.5 1.5 0 0 1-2.12 0l-7.3-7.3a1.5 1.5 0 0 1-.44-1.06z" />
      <circle cx="8" cy="8" r="1.2" />
    </svg>
  );
}
