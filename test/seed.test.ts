import { describe, it, expect } from 'vitest';
import { seedFamily, resolveFamily } from '../src/family.js';
import { parse, toHex, gamutClamp } from '../src/color/oklch.js';
import { validateFamilySpec } from '../src/spec.js';
import { defaultChroma, bumpPeakFor } from '../src/curves.js';
import { STEP_NAMES, STEP_T } from '../src/naming.js';

describe('bumpPeakFor', () => {
  it('inverts bump: the derived peak makes the curve pass through the target', () => {
    for (const t of [0.2, 0.45, 0.6, 0.8]) {
      const peak = bumpPeakFor(0.11, t);
      expect(defaultChroma(peak)(t)).toBeCloseTo(0.11, 10);
    }
  });

  it('returns the value itself at the endpoints (floor-only, peak-independent)', () => {
    expect(bumpPeakFor(0.09, 0)).toBe(0.09);
    expect(bumpPeakFor(0.09, 1)).toBe(0.09);
  });

  it('never returns a negative peak, which no bump can have', () => {
    // A chroma below the floors cannot be reached by any peak; the inverse
    // used to answer with a negative one the validator then refused.
    for (const t of [0.1, 0.3, 0.7, 0.9]) expect(bumpPeakFor(0, t)).toBeGreaterThanOrEqual(0);
  });
});

describe('seedFamily from a gray', () => {
  for (const [seed, step] of [
    ['#6b6b6b', '500'],
    ['#262626', '800'],
    ['#ffffff', '25'],
  ] as const) {
    it(`gives a neutral family that validates: ${seed} on ${step}`, () => {
      const spec = seedFamily({ name: 'gray', seed, step });
      expect(validateFamilySpec(spec).ok).toBe(true);
      const fam = resolveFamily(spec);
      // No tinted ends: the default chroma floors would make 50 pink and 950 maroon.
      for (const s of fam.swatches) {
        expect(s.oklch.c).toBeLessThan(1e-6);
        const [r, g, b] = [1, 3, 5].map((i) => s.hex.slice(i, i + 2));
        expect(r === g && g === b).toBe(true);
      }
      expect(fam.swatches.find((s) => s.name === step)!.hex).toBe(seed);
    });
  }
});

describe('seedFamily from a light, vivid seed', () => {
  /** The most chroma sRGB holds at hue `h`, at any lightness: an independent sweep. */
  const cusp = (h: number) => {
    let best = 0;
    for (let l = 0; l <= 1; l += 0.0005) best = Math.max(best, gamutClamp({ l, c: 0.5, h }).c);
    return best;
  };

  it('does not ask for a peak chroma sRGB cannot hold at the seed hue', () => {
    // Near the light end the bump is nearly flat, so inverting it amplifies:
    // #fde047 on 50 asked for a peak of 2.556.
    for (const [seed, step] of [
      ['#fde047', '50'],
      ['#facc15', '100'],
      ['#22d3ee', '200'],
    ] as const) {
      const peak = seedFamily({ name: 'x', seed, step }).chroma as number;
      expect(peak).toBeLessThanOrEqual(cusp(parse(seed).h) + 1e-4);
      expect(peak).toBeGreaterThan(cusp(parse(seed).h) - 1e-3);
    }
  });

  it('leaves a peak sRGB can hold exactly where the inverse put it', () => {
    const seed = parse('#facc15');
    const t = STEP_T[STEP_NAMES.indexOf('500')]!;
    expect(seedFamily({ name: 'x', seed: '#facc15', step: '500' }).chroma).toBe(
      bumpPeakFor(seed.c, t),
    );
  });
});

describe('seedFamily', () => {
  const SEED = '#1d4ed8';

  it('pins the seed exactly at its step and marks it locked', () => {
    const fam = resolveFamily(seedFamily({ name: 'brand', seed: SEED, step: '700' }));
    const s = fam.swatches.find((x) => x.name === '700')!;
    expect(s.locked).toBe(true);
    expect(s.hex).toBe(SEED);
  });

  it('defaults the seed to step 500', () => {
    const fam = resolveFamily(seedFamily({ name: 'brand', seed: SEED }));
    expect(fam.swatches.find((x) => x.name === '500')!.locked).toBe(true);
  });

  it('derives the family hue from the seed (neighbors share the seed hue)', () => {
    const seedHue = parse(SEED).h;
    const fam = resolveFamily(seedFamily({ name: 'brand', seed: SEED, step: '700' }));
    for (const s of fam.swatches) {
      // Chromatic steps track the seed hue; near-achromatic ends may drift, so
      // only assert where there is enough chroma for hue to be meaningful.
      if (s.oklch.c > 0.03) expect(s.oklch.h).toBeCloseTo(seedHue, 0);
    }
  });

  it('derives chroma so the ramp passes through the seed chroma at its step', () => {
    const seed = parse(SEED);
    const spec = seedFamily({ name: 'brand', seed: SEED, step: '700' });
    // The derived chroma peak, evaluated at the seed step, reproduces seed chroma.
    const tSeed = STEP_T[STEP_NAMES.indexOf('700')]!;
    expect(defaultChroma(spec.chroma as number)(tSeed)).toBeCloseTo(seed.c, 6);
  });

  it('is NOT desaturated to gray — the seed color survives (the studio bug)', () => {
    // Regression for the old lock-defaults-to-#888888 behavior: a seeded family
    // keeps real chroma at its anchor rather than collapsing to neutral.
    const fam = resolveFamily(seedFamily({ name: 'brand', seed: SEED, step: '700' }));
    const s = fam.swatches.find((x) => x.name === '700')!;
    expect(s.oklch.c).toBeGreaterThan(0.1);
  });

  it('hue torsion still honors the seed hue exactly at the seed step', () => {
    const seedHue = parse(SEED).h;
    const fam = resolveFamily(
      seedFamily({ name: 'brand', seed: SEED, step: '500', hueTorsion: 30 }),
    );
    const anchor = fam.swatches.find((x) => x.name === '500')!;
    expect(anchor.oklch.h).toBeCloseTo(seedHue, 1);
    // Lightest and darkest ends are rotated away from the seed hue.
    const light = fam.swatches[1]!; // '50', chromatic enough to read hue
    const dark = fam.swatches.find((x) => x.name === '800')!;
    expect(light.oklch.h).not.toBeCloseTo(dark.oklch.h, 0);
  });

  it('respects an explicit chroma override', () => {
    const spec = seedFamily({ name: 'brand', seed: SEED, chroma: 0.2 });
    expect(spec.chroma).toBe(0.2);
  });

  it('resolves to a fully displayable family', () => {
    const fam = resolveFamily(seedFamily({ name: 'brand', seed: SEED, step: '700' }));
    for (const s of fam.swatches) expect(s.hex).toBe(toHex(s.oklch));
  });
});
