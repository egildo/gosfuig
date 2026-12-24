import { describe, it, expect } from 'vitest';
import { resolvePalette } from '../src/palette.js';
import { toW3CTokens } from '../src/export/w3c.js';
import { validatePaletteSpec } from '../src/spec.js';

const palette = resolvePalette({
  name: 't',
  families: [{ name: 'blue', hue: 259 }],
});

describe('toW3CTokens', () => {
  it('emits a DTCG color group per family', () => {
    const out = toW3CTokens(palette);
    expect((out.blue as any).$type).toBe('color');
    expect(Object.keys(out.blue as object)).toContain('500');
  });

  it('stores the oklch color object with a hex fallback by default', () => {
    const v = (toW3CTokens(palette).blue as any)['500'].$value;
    expect(v.colorSpace).toBe('oklch');
    expect(v.components).toHaveLength(3);
    expect(v.hex).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('emits the DTCG srgb object in srgb mode, its components agreeing with the hex', () => {
    const v = (toW3CTokens(palette, { colorSpace: 'srgb' }).blue as any)['500'].$value;
    expect(Object.keys(v)).toEqual(['colorSpace', 'components', 'hex']);
    expect(v.colorSpace).toBe('srgb');
    expect(v.hex).toMatch(/^#[0-9a-f]{6}$/);
    const bytes = v.components.map((x: number) => Math.round(x * 255));
    expect(bytes).toEqual([1, 3, 5].map((i) => parseInt(v.hex.slice(i, i + 2), 16)));
  });

  it('keeps every component in its DTCG range, in both color spaces', () => {
    // Hues just under 360 round up to it; DTCG's hue range stops short of 360.
    const p = resolvePalette({
      families: [
        { name: 'red', hue: 359.997 },
        { name: 'ink', hue: 259, chroma: 0, lightness: { kind: 'ramp', max: 1, min: 0 } },
      ],
    });
    for (const colorSpace of ['oklch', 'srgb'] as const) {
      const out = toW3CTokens(p, { colorSpace }) as any;
      for (const group of [out.red, out.ink]) {
        for (const [k, t] of Object.entries<any>(group)) {
          if (k.startsWith('$')) continue;
          const [a, b, c] = t.$value.components;
          if (colorSpace === 'srgb') {
            for (const x of [a, b, c]) expect(x >= 0 && x <= 1).toBe(true);
          } else {
            expect(a >= 0 && a <= 1 && b >= 0 && c >= 0 && c < 360).toBe(true);
          }
        }
      }
    }
    expect((toW3CTokens(p) as any).red['500'].$value.components[2]).toBe(0);
  });

  it('omits the hex fallback when disabled', () => {
    const v = (toW3CTokens(palette, { hexFallback: false }).blue as any)['500'].$value;
    expect(v.hex).toBeUndefined();
  });

  it('rounds components to the requested precision', () => {
    const v = (toW3CTokens(palette, { precision: 2 }).blue as any)['500'].$value;
    const [l, c] = v.components;
    expect(l).toBe(Number(l.toFixed(2)));
    expect(c).toBe(Number(c.toFixed(2)));
  });
});

describe('a precision past what a float can scale', () => {
  it('leaves the component as it is, instead of writing null', () => {
    const at = (precision: number) =>
      (toW3CTokens(palette, { precision }).blue as any)['500'].$value.components;
    expect(at(400)).toEqual(at(20));
    expect(at(309).every(Number.isFinite)).toBe(true);
  });
});

describe('names DTCG reserves', () => {
  /** Every key of the emitted tree, at any depth, that is not a token's own property. */
  const names = (node: unknown): string[] =>
    typeof node !== 'object' || node === null
      ? []
      : Object.entries(node).flatMap(([k, v]) =>
          k === '$value' ? [] : [...(k === '$type' ? [] : [k]), ...names(v)],
        );

  it('emits only legal names, whatever the families are called', () => {
    const p = resolvePalette({
      families: ['signal.blue', 'a{b}c', ' spaced  out ', 'Camel Case', 'x/y'].map((name, i) => ({
        name,
        hue: i * 60,
        steps: 3,
        colors: [{ value: '#808080', alias: `${name} alias` }],
      })),
    });
    for (const slug of ['kebab', 'camel', 'snake', 'none'] as const) {
      for (const flatten of [false, true]) {
        for (const k of names(toW3CTokens(p, { slug, flatten, prefix: 'color.core' }))) {
          expect(k, `${slug}${flatten ? ' flat' : ''}`).not.toMatch(/[.{}]|^\$/);
        }
      }
    }
  });

  it('refuses a name that would emit starting with "$", which DTCG keeps for its own properties', () => {
    const p = (name: string, alias?: string) =>
      resolvePalette({
        families: [{ name, hue: 30, colors: [{ value: '#e11d48', step: '500', alias }] }],
      });
    expect(() => toW3CTokens(p('$description'))).toThrow(/"\$description".*"\$"/);
    expect(() => toW3CTokens(p('red', '$value'))).toThrow(/"\$value"/);
    expect(() => toW3CTokens(p('red'), { steps: { '500': '$type' } })).toThrow(/"\$type"/);
    expect(() => toW3CTokens(p('red'), { prefix: '$root' })).toThrow(/"\$root"/);
  });

  it('refuses "." as a separator, since a dotted name breaks {group.token} references', () => {
    expect(() => toW3CTokens(palette, { separator: '.' })).toThrow(/separator/);
    expect(() => toW3CTokens(palette, { flatten: true, separator: '.' })).toThrow(/separator/);
    const r = validatePaletteSpec({
      families: [{ name: 'b', hue: 1 }],
      export: { separator: '.' },
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]!.path).toBe('export.separator');
  });
});
