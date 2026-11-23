import { describe, it, expect } from 'vitest';
import { wcag, apca, evaluate } from '../src/color/contrast.js';
import { parse } from '../src/color/oklch.js';

describe('wcag', () => {
  it('is ~21 for black on white and ~1 for white on white', () => {
    expect(wcag('#000000', '#ffffff')).toBeCloseTo(21, 0);
    expect(wcag('#ffffff', '#ffffff')).toBeCloseTo(1, 5);
  });

  it('is symmetric in its arguments', () => {
    expect(wcag('#123456', '#abcdef')).toBeCloseTo(wcag('#abcdef', '#123456'), 6);
  });

  it('matches the WCAG 2.1 formula on the pairs either side of AA', () => {
    // #767676 is the lightest gray that passes AA on white; #777777 just fails.
    expect(wcag('#767676', '#ffffff')).toBeCloseTo(4.5422, 4);
    expect(wcag('#777777', '#ffffff')).toBeCloseTo(4.4781, 4);
  });
});

describe('apca', () => {
  it('is positive for dark text on a light background', () => {
    expect(apca('#000000', '#ffffff')).toBeGreaterThan(100);
  });

  it('is negative for light text on a dark background', () => {
    expect(apca('#ffffff', '#000000')).toBeLessThan(-100);
  });

  it('matches the APCA reference values (0.0.98G-4g)', () => {
    expect(apca('#888888', '#ffffff')).toBeCloseTo(63.06, 2);
    expect(apca('#ffffff', '#888888')).toBeCloseTo(-68.54, 2);
    expect(apca('#000000', '#aaaaaa')).toBeCloseTo(58.15, 2);
    expect(apca('#aaaaaa', '#000000')).toBeCloseTo(-56.24, 2);
    expect(apca('#112233', '#ddeeff')).toBeCloseTo(91.67, 2);
    expect(apca('#ddeeff', '#112233')).toBeCloseTo(-93.07, 2);
  });
});

describe('evaluate', () => {
  it('flags all thresholds for a maximal pair', () => {
    const v = evaluate('#000000', '#ffffff');
    expect(v.passesAALarge).toBe(true);
    expect(v.passesAA).toBe(true);
    expect(v.passesAAA).toBe(true);
  });

  it('fails AA/AAA for a low-contrast pair', () => {
    const v = evaluate('#bbbbbb', '#ffffff');
    expect(v.passesAA).toBe(false);
    expect(v.passesAAA).toBe(false);
  });

  it('measures a string as displayed, gamut-mapped like an Oklch input', () => {
    // Outside sRGB: unmapped, this string passed AA at 4.60 against white, while
    // the colour that can actually be shown (#ec007d) gives 4.32.
    const s = 'oklch(0.61 0.35 0)';
    expect(wcag(s, '#ffffff')).toBeCloseTo(wcag(parse(s), '#ffffff'), 10);
    expect(evaluate(s, '#ffffff').passesAA).toBe(false);
  });

  it('accepts both string and Oklch inputs', () => {
    const a = evaluate('#000000', '#ffffff');
    const b = evaluate(parse('#000000'), parse('#ffffff'));
    expect(b.wcag).toBeCloseTo(a.wcag, 6);
    expect(b.apca).toBeCloseTo(a.apca, 6);
  });
});
