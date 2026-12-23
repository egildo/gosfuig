/**
 * OKLCH core: the engine's internal color representation.
 *
 * Everything upstream (curves, families, locks) reasons in OKLCH, where the
 * three axes are perceptually meaningful and independent:
 *   L  lightness   0..1   (drives contrast)
 *   C  chroma      0..~0.37 (colorfulness; gamut-limited)
 *   H  hue         0..360  (the "tone" dial: cold / green / red ...)
 *
 * OKLCH can describe colors outside the sRGB gamut, so every value that leaves
 * the engine is gamut-mapped first: chroma is reduced until the color is
 * displayable, preserving L and H (the perceptually load-bearing axes).
 */
import { oklch as toOklch, rgb, clampChroma, inGamut, formatHex } from 'culori';

export interface Oklch {
  /** Lightness, 0..1 */
  l: number;
  /** Chroma, 0..~0.37 */
  c: number;
  /** Hue in degrees, 0..360 (undefined/NaN hue is normalized to 0 for achromatic) */
  h: number;
}

const inSrgb = inGamut('rgb');

/**
 * Parse any CSS color string (hex, rgb(), oklch(), named, ...) into OKLCH.
 *
 * A translucent color is refused: a step is opaque, and dropping the alpha
 * would quietly hand back a different color from the one written.
 */
export function parse(input: string | Oklch): Oklch {
  if (typeof input !== 'string') return normalize(input);
  const o = toOklch(input);
  if (!o) throw new Error(`gosfuig: cannot parse color "${input}"`);
  // culori drops an alpha written `none`, as if the color stated no alpha at all.
  // CSS reads it as 0. A slash stands nowhere else in a color that parsed.
  const alpha = /\/\s*none/.test(input) ? 0 : (o.alpha ?? 1);
  if (alpha < 1) {
    throw new Error(
      `gosfuig: color "${input}" is translucent (alpha ${round(alpha, 3)}), ` +
        `and a palette step is opaque. Give the color without alpha.`,
    );
  }
  // culori leaves a component written `none` undefined, and CSS reads it as 0.
  return normalize({ l: o.l ?? 0, c: o.c ?? 0, h: o.h ?? 0 });
}

/**
 * Chroma below which a color has no hue worth reading.
 *
 * A gray parses with C 0 and the hue `parse` fills in as 0, which is a red. A
 * gray written in another space, like `lab(50% 0 0)`, converts with a chroma of
 * float noise (~1e-8) and an arbitrary hue. Either way the hue is not the
 * color's, and nothing should be steered by it.
 */
const ACHROMATIC_CHROMA = 1e-6;

/** True for a gray, black or white: a color whose `h` carries no information. */
export function isAchromatic(o: Oklch): boolean {
  return o.c < ACHROMATIC_CHROMA;
}

/**
 * Put an OKLCH triple in canonical range: L into [0,1], C non-negative, H wrapped
 * into [0,360). Says nothing about whether the result is displayable.
 */
export function normalize(o: Oklch): Oklch {
  const h = Number.isFinite(o.h) ? ((o.h % 360) + 360) % 360 : 0;
  return { l: clamp(o.l, 0, 1), c: Math.max(0, o.c), h };
}

/**
 * How far an sRGB channel may sit outside [0,1] and still count as displayable.
 *
 * Half a byte step. The point is that `toRgb255` clamps and rounds, so a channel
 * at -0.0008 and a channel at exactly 0 produce the same byte — they are the
 * same displayable color, and treating one of them as out of gamut is wrong.
 *
 * This is not pedantry. A hex color converted to OKLCH and back lands a hair
 * outside on any channel that was at 0 or 255, and a strict test then hands it
 * to the chroma clamp, which "fixes" a color that was already perfect by
 * desaturating it hard: #0000ff came back as #0031e5, a ΔE of 0.047. Saturated
 * primaries are exactly where brand colors live, so a strict test breaks the
 * one promise the engine makes about them.
 */
const GAMUT_EPSILON = 1 / 512;

/** Largest amount by which any sRGB channel falls outside [0,1]. 0 when inside. */
function srgbOvershoot(o: Oklch): number {
  const c = rgb({ mode: 'oklch', ...o });
  return Math.max(0, -c.r, -c.g, -c.b, c.r - 1, c.g - 1, c.b - 1);
}

/**
 * Is this OKLCH color displayable in sRGB?
 *
 * True when every channel is inside [0,1] to within half a byte — i.e. when the
 * color survives the trip to bytes unchanged.
 */
export function isInGamut(o: Oklch): boolean {
  return srgbOvershoot(normalize(o)) <= GAMUT_EPSILON;
}

/** Strict membership, with no tolerance. Exported for tests and diagnostics. */
export function isStrictlyInGamut(o: Oklch): boolean {
  return inSrgb({ mode: 'oklch', ...normalize(o) });
}

/**
 * Gamut-map into sRGB by reducing chroma (preserving L and H). Returns an
 * OKLCH color guaranteed to be displayable. This is culori's chroma-clamp,
 * the standard CSS Color 4 gamut-mapping approach for OKLCH.
 *
 * A color that is already displayable is returned untouched — never routed
 * through the clamp, which cannot be trusted to be a no-op at the boundary.
 */
export function gamutClamp(o: Oklch): Oklch {
  const n = normalize(o);
  if (isInGamut(n)) return n;
  const clamped = clampChroma({ mode: 'oklch', ...n }, 'oklch', 'rgb');
  return { l: clamped.l, c: clamped.c, h: clamped.h ?? 0 };
}

/**
 * The most chroma sRGB holds at hue `h`, at any lightness: the hue's cusp.
 *
 * The displayable slice of one hue rises from black to the cusp and falls to
 * white, so the reachable chroma is unimodal in L and a ternary search finds
 * its peak.
 */
export function maxChroma(h: number): number {
  const reach = (l: number) => gamutClamp({ l, c: 0.5, h }).c;
  let lo = 0;
  let hi = 1;
  for (let k = 0; k < 40; k++) {
    const a = lo + (hi - lo) / 3;
    const b = hi - (hi - lo) / 3;
    if (reach(a) < reach(b)) lo = a;
    else hi = b;
  }
  return reach((lo + hi) / 2);
}

/** OKLCH -> #rrggbb, gamut-mapped. */
export function toHex(o: Oklch): string {
  return formatHex({ mode: 'oklch', ...gamutClamp(o) })!.toLowerCase();
}

/** OKLCH -> sRGB byte triple [0..255], gamut-mapped. Used by APCA. */
export function toRgb255(o: Oklch): [number, number, number] {
  const c = rgb({ mode: 'oklch', ...gamutClamp(o) });
  return [r255(c.r), r255(c.g), r255(c.b)];
}

/** OKLCH -> CSS `oklch(L% C H)` string (not gamut-mapped; faithful to the spec value). */
export function toCss(o: Oklch, precision = 4): string {
  const n = normalize(o);
  const L = round(n.l * 100, 2);
  const C = round(n.c, precision);
  const H = round(n.h, 2);
  return `oklch(${L}% ${C} ${H})`;
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const r255 = (x: number) => Math.round(clamp(x, 0, 1) * 255);
/** Round to `p` decimals. */
export const round = (x: number, p: number) => {
  const f = 10 ** p;
  // Past about 300 decimals the scale overflows, and there is nothing to round.
  return Number.isFinite(x * f) ? Math.round(x * f) / f : x;
};
