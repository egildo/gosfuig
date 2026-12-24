/**
 * The studio's session: what a reload restores, and what a change may do to it.
 *
 * The studio edits one color per family and carries the others verbatim, each
 * on the step its config named. So a new step count, pin or house style can ask
 * for a session the engine cannot resolve. That must be refused before it
 * replaces the session on screen, or the one in storage.
 */
import { readFileSync } from 'node:fs';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  mkFamily,
  toConfig,
  fromConfig,
  notAsInFile,
  saveSession,
  loadSession,
  savedConfig,
  sessionProblem,
  withTemplate,
  defaultFamilies,
  type StudioSession,
} from '../src/studio/model.js';
import { stringifyConfig, parseConfig } from '../src/config.js';
import { findTemplate } from '../src/template.js';
import type { PaletteSpec } from '../src/palette.js';

/** One family with an editable color on 900 and a carried one on 500. */
const twoColors = (): StudioSession => ({
  steps: 12,
  families: [
    mkFamily({
      name: 'blue',
      seed: '#172554',
      seedStep: 10,
      carriedColors: [{ name: 'Signal Blue', value: '#3b82f6', step: '500' }],
    }),
  ],
});

describe('the stored session', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('comes back whole, with its export block and the palette name', () => {
    const session: StudioSession = {
      ...twoColors(),
      name: 'acme',
      export: { prefix: 'color', groups: { blue: 'brand' } },
    };
    saveSession(session);
    expect(loadSession()).toEqual(session);
  });

  it('is restored with a family name that is empty or repeated, since a rename may be half typed', () => {
    const session: StudioSession = {
      steps: 12,
      families: ['', 'family 7', 'family 7'].map((name) => mkFamily({ name })),
    };
    saveSession(session);
    expect(sessionProblem(loadSession()!)).toBeNull();
  });
});

describe('sessionProblem', () => {
  it('finds nothing wrong with a session the engine resolves', () => {
    expect(sessionProblem(twoColors())).toBeNull();
  });

  it('locates a carried color whose step the new count does not have', () => {
    const problem = sessionProblem({ ...twoColors(), steps: 16 });
    expect(problem).toContain('families[0].colors[1].step: not a step of this 16-step scale');
    // The studio has no control for that color, so it says where one is, and
    // first: the note shows three lines, and the list of steps can fill them.
    expect(problem!.split('\n')[0]).toContain('config file');
  });

  it('locates that color in a loaded file too, when the color to pin names no step', () => {
    const problem = sessionProblem(
      fromConfig({
        families: [
          { name: 'green', hue: 150 },
          {
            name: 'blue',
            hue: 259,
            steps: 9,
            colors: [{ value: '#1d4ed8' }, { value: '#172554', step: '850' }],
          },
        ],
      }),
    );
    expect(problem).toContain('families[1].colors[1].step: not a step of this 12-step scale');
  });

  it('locates a pin moved onto the step of a carried color', () => {
    const session = twoColors();
    session.families[0]!.seedStep = 6;
    expect(sessionProblem(session)).toContain(
      'families[0].colors[1].step: step 500 is already claimed by families[0].colors[0]',
    );
  });

  it('refuses what a hand-edited or stored session can hold and toSpec throws on', () => {
    expect(sessionProblem({ ...twoColors(), steps: 200 })).toContain('200 steps');
    expect(sessionProblem({ steps: 200, families: [] })).toContain('200 steps');
    expect(sessionProblem({ steps: 12, families: [mkFamily({ seed: 'nope' })] })).toContain('nope');
  });

  it('refuses an export block the saved file would be refused for', () => {
    const session = { ...twoColors(), export: { slug: 'sausage' } } as unknown as StudioSession;
    expect(sessionProblem(session)).toContain('export.slug');
  });

  it('passes exactly the sessions whose saved file loads again', () => {
    for (let steps = 5; steps <= 16; steps++) {
      const session = { ...twoColors(), steps };
      const load = () => fromConfig(parseConfig(stringifyConfig(toConfig(session))));
      if (sessionProblem(session) === null) expect(load()).toEqual(session);
      else expect(load).toThrow(/invalid palette spec/);
    }
  });
});

describe('a file edited after the studio saved it', () => {
  /** The demo palette and one free family, saved, edited by hand, and loaded again. */
  const saved: StudioSession = {
    steps: 12,
    families: [...defaultFamilies(), mkFamily({ name: 'moss', mode: 'free', hue: 120 })],
  };
  const reload = (edit: (spec: PaletteSpec) => void) => {
    const edited = parseConfig(stringifyConfig(toConfig(saved)));
    edit(edited);
    const spec = parseConfig(stringifyConfig(edited)); // an edit the command line takes too
    const session = fromConfig(spec);
    return { session, named: notAsInFile(spec, session) };
  };
  const last = saved.families.length - 1;

  it('comes back whole, automatic settings too, when nobody edited it', () => {
    expect(reload(() => {})).toEqual({ session: saved, named: [] });
  });

  it('shows an edited chroma, and keeps the other families as they were', () => {
    const { session, named } = reload((spec) => (spec.families[0]!.chroma = 0.05));
    expect(session.families[0]).toMatchObject({ chroma: 0.05, chromaAuto: false });
    expect(session.families.slice(1)).toEqual(saved.families.slice(1));
    expect(named).toEqual([]);
  });

  it('shows an edited hue of a free family, and an edited name', () => {
    const { session, named } = reload((spec) => {
      spec.families[last]!.hue = 200;
      spec.families[1]!.name = 'brick';
    });
    expect(session.families[last]!.hue).toBe(200);
    expect(session.families[1]).toEqual({ ...saved.families[1], name: 'brick' });
    expect(named).toEqual([]);
  });

  it('names a family with a color whose hue was edited, since its hue is read from the color', () => {
    expect(reload((spec) => (spec.families[1]!.hue = 200)).named).toEqual(['clay']);
  });

  it('follows families that were reordered, deleted or added', () => {
    const reversed = reload((spec) => spec.families.reverse());
    expect(reversed.session.families.map((f) => f.name)).toEqual(
      saved.families.map((f) => f.name).reverse(),
    );
    expect(reversed.named).toEqual([]);
    const fewer = reload((spec) => spec.families.splice(0, 1));
    expect(fewer.session.families).toHaveLength(last);
    expect(fewer.named).toEqual([]);
    const more = reload((spec) => spec.families.push({ name: 'sea', hue: 230 }));
    expect(more.session.families.at(-1)).toMatchObject({ name: 'sea', hue: 230, mode: 'free' });
    expect(more.named).toEqual([]);
  });

  it('takes the step count from the file, and names a family with another', () => {
    const { session, named } = reload((spec) => (spec.families[last]!.steps = 9));
    expect(session.steps).toBe(12);
    expect(named).toEqual(['moss']);
    const free = toConfig({ steps: 12, families: [saved.families[last]!] });
    free.families[0]!.steps = 14;
    expect(fromConfig(free)).toEqual({ steps: 14, families: [saved.families[last]] });
  });

  it('falls back to the file where the block holds what the engine refuses', () => {
    const { session, named } = reload((spec) => {
      const block = spec.$extensions!['gosfuig.studio'] as StudioSession;
      block.families[0]!.seed = 'nope';
    });
    expect(session.families[0]!.seed).toBe('#1d4ed8');
    expect(named).toEqual([]);
  });

  it('falls back to the file where the block holds a setting of the wrong type', () => {
    // Automatic chroma hides the saved number, but its slider still prints it.
    const { session } = reload((spec) => {
      const block = spec.$extensions!['gosfuig.studio'] as StudioSession;
      (block.families[0] as unknown as Record<string, unknown>).chroma = null;
    });
    expect(session.families[0]!.chroma).toBeTypeOf('number');
  });

  /** What a formatter may do to a file: sort the keys, and round to six decimals. */
  const reformat = (v: unknown): unknown => {
    if (typeof v === 'number') return Number(v.toFixed(6));
    if (Array.isArray(v)) return v.map(reformat);
    if (typeof v !== 'object' || v === null) return v;
    return Object.fromEntries(
      Object.entries(v)
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([k, x]) => [k, reformat(x)]),
    );
  };

  it('comes back whole after another tool sorted its keys, rounded it, or left out the default steps', () => {
    const file = reformat(toConfig(saved)) as PaletteSpec;
    file.families.forEach((f) => delete f.steps);
    const spec = parseConfig(JSON.stringify(file));
    expect(fromConfig(spec)).toEqual(saved);
    expect(notAsInFile(spec, saved)).toEqual([]);
  });

  it('still takes an edit too small to see', () => {
    const { session } = reload((spec) => (spec.families[last]!.hue = 120.0001));
    expect(session.families[last]!.hue).toBe(120.0001);
  });

  it('restores every automatic setting of the Sardegna example', () => {
    const text = readFileSync(new URL('../examples/sardegna.config.json', import.meta.url), 'utf8');
    const spec = parseConfig(text);
    const block = spec.$extensions!['gosfuig.studio'] as StudioSession;
    expect(fromConfig(spec).families).toEqual(block.families);
    expect(notAsInFile(spec, fromConfig(spec))).toEqual([]);
  });

  it('keeps the step count of a palette with no families', () => {
    const empty = { steps: 9, families: [] };
    expect(fromConfig(parseConfig(stringifyConfig(toConfig(empty))))).toEqual(empty);
  });

  it('names a family whose first color is not of its hue', () => {
    const spec: PaletteSpec = {
      families: [
        { name: 'blue', hue: 259, colors: [{ value: '#111111', step: '950' }] },
        { name: 'green', hue: 150 },
      ],
    };
    expect(notAsInFile(spec, fromConfig(spec))).toEqual(['blue']);
  });
});

describe('savedConfig', () => {
  const named = (...names: string[]): StudioSession => ({
    steps: 12,
    families: names.map((name) => mkFamily({ name })),
  });

  it('gives the text of a file that loads as the same session', () => {
    const session = named('blue', 'green');
    const spec = parseConfig(savedConfig(session, 'acme'));
    expect(spec.name).toBe('acme');
    expect(fromConfig(spec)).toEqual(session);
  });

  it('refuses names the command line would refuse the file for', () => {
    expect(() => savedConfig(named('blue', ''))).toThrow('families[1].name');
    expect(() => savedConfig(named('blue', 'blue'))).toThrow('two families are both named "blue"');
    expect(() => savedConfig(named('signal blue', 'Signal-Blue'))).toThrow('both emit as');
  });

  it('asks with the export block the file carries, as the command line does', () => {
    const session = { ...named('signal blue', 'Signal-Blue'), export: { slug: 'none' as const } };
    expect(fromConfig(parseConfig(savedConfig(session)))).toEqual(session);
  });
});

describe('withTemplate', () => {
  it('writes the house style into every family of a copy', () => {
    const before = twoColors();
    const after = withTemplate(before, findTemplate('contrast')!);
    expect(after.families[0]).toMatchObject({ lightMax: 0.985, lightMin: 0.15, sCurve: 0.3 });
    expect(after.families[0]!.carriedColors).toEqual(before.families[0]!.carriedColors);
    // The session it came from is what stays on screen when the style is refused.
    expect(before).toEqual(twoColors());
  });

  it('gives a session that is refused when a carried color cannot follow', () => {
    expect(sessionProblem(withTemplate(twoColors(), findTemplate('fine')!))).toContain(
      '16-step scale',
    );
  });
});
