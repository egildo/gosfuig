/**
 * The studio's session: what a reload restores, and what a change may do to it.
 *
 * The studio edits one color per family and carries the others verbatim, each
 * on the step its config named. So a new step count, pin or house style can ask
 * for a session the engine cannot resolve. That must be refused before it
 * replaces the session on screen, or the one in storage.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  mkFamily,
  toConfig,
  fromConfig,
  saveSession,
  loadSession,
  savedConfig,
  sessionProblem,
  withTemplate,
  type StudioSession,
} from '../src/studio/model.js';
import { stringifyConfig, parseConfig } from '../src/config.js';
import { findTemplate } from '../src/template.js';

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
