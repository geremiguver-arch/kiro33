/**
 * Typed en-US resources (I18N-01, stage 1 subset). Every user-visible string
 * of the core demo flows lives here as a typed key; the build-time
 * completeness check for the other locales arrives with their locales.
 */

export const enUS = {
  "app.title": "SmetaMaster",
  "app.subtitle": "Preliminary construction estimates — offline",
  "demo.room.title": "Demo room (US-01)",
  "demo.room.dimensions": "Dimensions: {length} × {width} × {height} ft",
  "geo.wallGross": "Wall gross",
  "geo.panorama": "Panorama",
  "geo.openings": "Openings deduction",
  "geo.wallNet": "Wall net",
  "geo.floor": "Floor",
  "geo.ceiling": "Ceiling",
  "geo.noSurface": "Surface absent",
  "geo.preliminary": "Preliminary: unassigned openings need confirmation",
  "warning.OPENINGS_EXCEED_AREA": "Openings exceed the wall surface; net is guarded at 0",
  "warning.OPENING_EXCEEDS_WALL": "An opening exceeds the bounds of its wall",
  "warning.PANORAMIC_OPENING_IGNORED": "An opening on a panoramic wall deducts nothing beyond the panorama",
  "warning.NO_WALL_SURFACE": "Surface absent: wall net area is zero",
  "warning.UNASSIGNED_OPENINGS_WITH_PANORAMA": "Unassigned openings with a panorama present: result is preliminary",
  "warning.ALL_WALLS_PANORAMIC_UNASSIGNED_OPENINGS": "All walls are panoramic; distribute or remove unassigned openings",
  "warning.DIMENSION_OUT_OF_RANGE": "A dimension is outside the allowed range",
  "warning.COUNT_OUT_OF_RANGE": "An opening count is outside the allowed range",
  "warning.THICKNESS_ZERO": "Layer thickness is 0 with plastering enabled",
  "warning.EFFECTIVE_PURCHASE_ZERO": "Effective purchase is 0 with a positive requirement",
  "warning.DISCOUNT_EXCEEDS_BASE": "Fixed discount exceeded the base and was clamped",
  "error.estimate": "Estimate error",
  "estimate.materials": "Materials",
  "estimate.equipment": "Equipment",
  "estimate.labor": "Labor",
  "estimate.delivery": "Delivery",
  "estimate.lifting": "Lifting",
  "estimate.other": "Other",
  "estimate.total": "Total",
  "estimate.knownPart": "Known part",
  "estimate.unevaluated": "{count} line(s) without a price",
  "line.plaster.mix": "Plaster mix",
  "line.plaster.labor": "Plastering work",
  "line.plaster.primer": "Primer",
  "line.plaster.beacons": "Beacons",
  "line.plaster.mesh": "Reinforcing mesh",
  "line.plaster.delivery": "Delivery",
  "line.plaster.lifting": "Lifting",
  "line.tile.floorBoxes": "Floor tile (boxes)",
  "line.tile.floorGlue": "Floor tile adhesive",
  "line.tile.floorLabor": "Floor tiling work",
  "line.tile.wallBoxes": "Wall tile (boxes)",
  "line.tile.wallGlue": "Wall tile adhesive",
  "line.tile.wallLabor": "Wall tiling work",
  "line.tile.grout": "Grout",
  "line.tile.holes": "Pipe holes",
  "line.tile.corners": "Corner trims",
  "line.tile.cuts": "Complex cuts",
  "unit.bag": "bag",
  "unit.kg": "kg",
  "unit.L": "L",
  "unit.pcs": "pcs",
  "unit.m2": "m²",
  "unit.sqft": "sq ft",
  "why.title": "Why?",
} as const;

export type MessageKey = keyof typeof enUS;
export type Dictionary = Record<MessageKey, string>;

export function t(key: MessageKey, params?: Record<string, string | number>): string {
  const template = enUS[key];
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (_, name: string) => {
    const value = params[name];
    return value === undefined ? `{${name}}` : String(value);
  });
}
