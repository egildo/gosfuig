import { describe, it, expect } from 'vitest';
import { validateFamilySpec } from '../src/spec.js';
import {
  parse,
  isInGamut,
  gamutClamp,
  toHex,
  toRgb255,
  toCss,
  type Oklch,
} from '../src/color/oklch.js';

describe('parse', () => {
  it('parses hex to OKLCH', () => {
    const o = parse('#ffffff');
    expect(o.l).toBeCloseTo(1, 2);
    expect(o.c).toBeCloseTo(0, 3);
  });

  it('matches reference values from Ottosson’s published matrices', () => {
    // Computed independently of culori: the sRGB transfer function, then the
    // linear-sRGB -> LMS -> OKLab matrices from the OKLab paper.
    const ref: [string, number, number, number][] = [
      ['#ff0000', 0.627955, 0.257683, 29.233885],
      ['#00ff00', 0.86644, 0.294827, 142.495339],
      ['#0000ff', 0.452014, 0.313214, 264.052021],
      ['#1d4ed8', 0.488198, 0.217165, 264.376304],
    ];
    for (const [hex, l, c, h] of ref) {
      const o = parse(hex);
      expect(o.l).toBeCloseTo(l, 5);
      expect(o.c).toBeCloseTo(c, 5);
      expect(o.h).toBeCloseTo(h, 4);
    }
    // A neutral has no chroma, and so no hue to read.
    expect(parse('#808080')).toEqual({ l: expect.closeTo(0.599871, 5), c: 0, h: 0 });
  });

  it('round-trips an oklch() string', () => {
    const o = parse('oklch(50% 0.1 200)');
    expect(o.l).toBeCloseTo(0.5, 3);
    expect(o.c).toBeCloseTo(0.1, 3);
    expect(o.h).toBeCloseTo(200, 1);
  });

  it('reads the CSS keyword none as 0, in every component', () => {
    expect(parse('oklch(0.5 none 200)')).toEqual({ l: 0.5, c: 0, h: 200 });
    expect(parse('oklch(none 0.1 200)')).toEqual({ l: 0, c: 0.1, h: 200 });
    expect(parse('oklch(0.5 0.1 none)')).toEqual({ l: 0.5, c: 0.1, h: 0 });
    expect(parse('oklab(none 0.1 0.1)').l).toBe(0);
    for (const c of ['oklch(none none none)', 'oklab(0.5 none 0.1)', 'oklab(0.5 0.1 none)'])
      expect(Object.values(parse(c)).every(Number.isFinite)).toBe(true);
  });

  it('passes an Oklch object through normalization', () => {
    expect(parse({ l: 0.5, c: 0.1, h: 120 })).toEqual({ l: 0.5, c: 0.1, h: 120 });
  });

  it('throws on unparseable input', () => {
    expect(() => parse('not-a-color')).toThrow(/cannot parse/);
  });

  it('refuses a translucent color with a sentence, rather than making it opaque', () => {
    for (const c of ['#1d4ed880', 'rgb(0 0 0 / 0.5)', 'transparent']) {
      expect(() => parse(c)).toThrow(/is translucent/);
    }
    expect(parse('rgb(0 0 0 / 1)')).toEqual(parse('#000000'));
    const r = validateFamilySpec({ name: 'b', hue: 259, locks: { '700': '#1d4ed880' } });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]!.message).toMatch(/^color "#1d4ed880" is translucent/);
  });

  it('refuses an alpha written none, which CSS reads as 0', () => {
    for (const c of ['oklch(0.5 0.1 200 / none)', 'rgb(0 0 0 /none)', 'color(srgb 0 0 0 / none)'])
      expect(() => parse(c)).toThrow(/is translucent \(alpha 0\)/);
    // In any other component it leaves the color opaque.
    expect(parse('oklch(0.5 0.1 none / 1)')).toEqual({ l: 0.5, c: 0.1, h: 0 });
  });

  it('normalizes hue into [0,360)', () => {
    expect(parse({ l: 0.5, c: 0.1, h: -30 }).h).toBeCloseTo(330, 6);
    expect(parse({ l: 0.5, c: 0.1, h: 400 }).h).toBeCloseTo(40, 6);
  });

  it('maps a non-finite hue (achromatic) to 0', () => {
    expect(parse({ l: 0.5, c: 0, h: NaN }).h).toBe(0);
  });

  it('clamps lightness to [0,1] and chroma to >= 0', () => {
    expect(parse({ l: 2, c: -1, h: 0 })).toEqual({ l: 1, c: 0, h: 0 });
  });
});

describe('gamut', () => {
  it('recognizes an in-gamut color', () => {
    expect(isInGamut({ l: 0.6, c: 0.05, h: 200 })).toBe(true);
  });

  it('recognizes an out-of-gamut color', () => {
    expect(isInGamut({ l: 0.5, c: 0.4, h: 0 })).toBe(false);
  });

  it('gamut-maps by reducing chroma while preserving L and H', () => {
    const src: Oklch = { l: 0.5, c: 0.4, h: 30 };
    const mapped = gamutClamp(src);
    expect(mapped.l).toBeCloseTo(src.l, 6);
    expect(mapped.h).toBeCloseTo(src.h, 6);
    expect(mapped.c).toBeLessThan(src.c);
    expect(isInGamut(mapped)).toBe(true);
  });

  it('leaves an already-displayable color essentially unchanged', () => {
    const src: Oklch = { l: 0.6, c: 0.05, h: 200 };
    const mapped = gamutClamp(src);
    expect(mapped.c).toBeCloseTo(src.c, 4);
  });
});

describe('output formats', () => {
  it('toHex is lowercase #rrggbb', () => {
    expect(toHex(parse('#FFFFFF'))).toBe('#ffffff');
    expect(toHex(parse('#000000'))).toBe('#000000');
    expect(toHex({ l: 0.6, c: 0.05, h: 200 })).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('toRgb255 returns byte triples', () => {
    expect(toRgb255(parse('#ffffff'))).toEqual([255, 255, 255]);
    expect(toRgb255(parse('#000000'))).toEqual([0, 0, 0]);
  });

  it('toCss emits oklch(L% C H)', () => {
    expect(toCss({ l: 0.5, c: 0.1, h: 200 })).toBe('oklch(50% 0.1 200)');
  });

  it('toCss leaves a chroma as it is past what a float can scale', () => {
    expect(toCss({ l: 0.5, c: 0.1, h: 200 }, 400)).toBe('oklch(50% 0.1 200)');
  });
});
