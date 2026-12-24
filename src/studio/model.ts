/**
 * The studio's document model, and its bridge to the shared config format.
 *
 * `FamilyState` is what the sliders edit. `toSpec` turns one into a library
 * FamilySpec — both plain data since Phase 1, so a studio session serializes
 * with no lossy step in the middle.
 *
 * Two things a FamilySpec cannot carry, because the engine has no use for them:
 * whether a family is being authored "from color" or on a free hue, and whether
 * its chroma is derived from the seed. Those are authoring intent, not palette
 * definition. They ride along under `$extensions["gosfuig.studio"]`, which the
 * CLI reads past without caring — so one file serves both, losslessly.
 */
import { resolveFamily, seedFamily, type FamilySpec, type NamedColor } from '../family.js';
import { type CurveSpec, isCurveSpec } from '../curves.js';
import { makeScale, stepKeyIndex } from '../naming.js';
import { parse, toHex } from '../color/oklch.js';
import { parsePaletteSpec } from '../spec.js';
import { parseConfig, readExtension, sameData, stringifyConfig, withExtension } from '../config.js';
import type { Template } from '../template.js';
import { resolvePalette, type PaletteSpec } from '../palette.js';
import { toW3CTokens, type W3CExportOptions } from '../export/w3c.js';

export type Mode = 'seed' | 'free';

export interface FamilyState {
  name: string;
  mode: Mode;
  hue: number;
  seed: string;
  seedStep: number;
  chromaAuto: boolean;
  chroma: number;
  tPeak: number;
  chromaLight: number;
  chromaDark: number;
  hueTorsion: number;
  /** The brand's name for the seed colour, when the config gave one. */
  seedName?: string;
  /** The seed's token alias, when the config gave one. */
  seedAlias?: string;
  /**
   * Named colours beyond the first. The studio edits one per family; these are
   * carried verbatim so importing and re-exporting a richer config is lossless.
   */
  carriedColors?: NamedColor[];
  lightMax: number;
  lightMin: number;
  gamma: number;
  sCurve: number;
}

export const LIGHT_DEFAULT = { lightMax: 0.98, lightMin: 0.18, gamma: 1.0, sCurve: 0.13 };
export const CHROMA_DEFAULT = { chroma: 0.14, tPeak: 0.6, chromaLight: 0.025, chromaDark: 0.05 };

export function mkFamily(over: Partial<FamilyState> = {}): FamilyState {
  return {
    name: 'family',
    mode: 'seed',
    hue: 259,
    seed: '#1d4ed8',
    seedStep: 6,
    chromaAuto: true,
    hueTorsion: 0,
    ...LIGHT_DEFAULT,
    ...CHROMA_DEFAULT,
    ...over,
  };
}

export const DEFAULT_STEPS = 12;

/** The palette's name until a config gives one. */
export const DEFAULT_NAME = 'gosfuig studio';

export function defaultFamilies(): FamilyState[] {
  return [
    mkFamily({ name: 'signal blue', seed: '#1d4ed8', seedStep: 8 }),
    mkFamily({ name: 'clay', seed: '#ac543f', seedStep: 6 }),
    mkFamily({ name: 'plum', seed: '#512c59', seedStep: 8 }),
    mkFamily({ name: 'sage', seed: '#4a7c59', seedStep: 7 }),
    mkFamily({ name: 'ember amber', seed: '#c26300', seedStep: 6 }),
    mkFamily({ name: 'slate', seed: '#5b6270', seedStep: 6, chroma: 0.02 }),
  ];
}

/** A name for a new family that no other holds: the export refuses two of one name. */
export function newFamilyName(families: FamilyState[]): string {
  let n = families.length + 1;
  while (families.some((f) => f.name === `family ${n}`)) n++;
  return `family ${n}`;
}

// ---- studio state -> library spec ----

export function lightnessOf(f: FamilyState): CurveSpec {
  return { kind: 'ramp', max: f.lightMax, min: f.lightMin, gamma: f.gamma, sCurve: f.sCurve };
}

export function chromaCurveOf(f: FamilyState): CurveSpec {
  return { kind: 'bump', peak: f.chroma, tPeak: f.tPeak, light: f.chromaLight, dark: f.chromaDark };
}

export function toSpec(f: FamilyState, steps: number): FamilySpec {
  const lightness = lightnessOf(f);
  if (f.mode === 'seed') {
    const spec = seedFamily({
      name: f.name,
      seed: f.seed,
      step: Math.min(f.seedStep, steps - 1),
      steps,
      hueTorsion: f.hueTorsion,
      lightness,
      chroma: f.chromaAuto ? undefined : chromaCurveOf(f),
      ...(f.seedName !== undefined ? { colorName: f.seedName } : {}),
      ...(f.seedAlias !== undefined ? { colorAlias: f.seedAlias } : {}),
    });
    if (!f.carriedColors?.length) return spec;
    // Fold the seed and the carried colours into one list, so a family the
    // studio cannot fully edit still round-trips through it intact.
    const seedColor: NamedColor = spec.colors?.[0] ?? {
      value: f.seed,
      step: Math.min(f.seedStep, steps - 1),
    };
    return { ...spec, locks: undefined, colors: [seedColor, ...f.carriedColors] };
  }
  const hue: number | CurveSpec =
    f.hueTorsion !== 0
      ? { kind: 'hueRamp', start: f.hue - f.hueTorsion / 2, end: f.hue + f.hueTorsion / 2 }
      : f.hue;
  return { name: f.name, hue, chroma: chromaCurveOf(f), lightness, steps };
}

// ---- the config file ----

export const STUDIO_OWNER = 'gosfuig.studio';

export interface StudioSession {
  steps: number;
  families: FamilyState[];
  /**
   * Token shape carried through from an imported config. The studio has no UI
   * for it yet, but dropping it on re-export would silently undo whatever the
   * author declared, so it rides along.
   */
  export?: W3CExportOptions;
  /** The palette's name. Only the stored session carries it: a file has its own. */
  name?: string;
}

/**
 * Why the engine cannot hold this session, or null when it can.
 *
 * Asked before a session replaces another, because a carried color keeps the
 * step its config named: a new step count may not have that step, and a pin may
 * land on it. Family names are left out. A rename is stored half typed, and
 * refusing the session for it would cost the work it holds; the save and the
 * export are where a name is refused.
 */
export function sessionProblem(session: StudioSession): string | null {
  try {
    makeScale(session.steps); // toSpec would refuse it too, but only with a family to build
    parsePaletteSpec({
      families: session.families.map((f) => ({ ...toSpec(f, session.steps), name: 'x' })),
      export: session.export,
    });
    return null;
  } catch (err) {
    const message = (err as Error).message;
    // What to do comes first, since the note is three lines high.
    return /\.colors\[\d+\]\.step: /.test(message)
      ? `The studio edits one color per family. Change another color's step in the config file.\n${message}`
      : message;
  }
}

/**
 * A copy of the session with a template's policy written into every family, so
 * a template the session cannot take leaves the session as it was.
 */
export function withTemplate(session: StudioSession, t: Template): StudioSession {
  const families = session.families.map((family) => {
    const f = { ...family };
    if (t.lightness?.kind === 'ramp') {
      f.lightMax = t.lightness.max;
      f.lightMin = t.lightness.min;
      f.gamma = t.lightness.gamma ?? 1;
      f.sCurve = t.lightness.sCurve ?? 0;
    }
    if (t.chroma !== undefined && typeof t.chroma !== 'number' && t.chroma.kind === 'bump') {
      f.chroma = t.chroma.peak;
      f.tPeak = t.chroma.tPeak ?? f.tPeak;
      f.chromaLight = t.chroma.light ?? f.chromaLight;
      f.chromaDark = t.chroma.dark ?? f.chromaDark;
      f.chromaAuto = false;
    } else if (typeof t.chroma === 'number') {
      f.chroma = t.chroma;
      f.chromaAuto = false;
    }
    return f;
  });
  return { steps: t.steps ?? session.steps, families, export: t.export ?? session.export };
}

/** A studio session as a config file: a real PaletteSpec, plus authoring intent. */
export function toConfig(session: StudioSession, name = DEFAULT_NAME): PaletteSpec {
  const spec: PaletteSpec = {
    name,
    families: session.families.map((f) => toSpec(f, session.steps)),
  };
  if (session.export) spec.export = session.export;
  return withExtension(spec, STUDIO_OWNER, session);
}

/**
 * The text of the file a save writes. Throws, in the engine's words, when the
 * command line would refuse that file, since the note after a save says to run it.
 */
export function savedConfig(session: StudioSession, name?: string): string {
  const text = stringifyConfig(toConfig(session, name));
  const spec = parseConfig(text);
  toW3CTokens(resolvePalette(spec), spec.export); // the export is what refuses two names that meet
  return text;
}

/**
 * Read a config back into studio state. The file's families are what it holds.
 *
 * Our extension only adds what a family cannot say, such as "chroma is auto".
 * It is taken for a family when a save would write that family as the file has
 * it, so a family edited by hand is never shown as it was before the edit.
 * Without it the state is rebuilt from the spec, as far as the controls can hold
 * it. A family with a color comes back as "from color", with its hue read from
 * its first color and not from `hue`. Every family takes the first one's step
 * count. A curve the sliders cannot hold is replaced by the default. So the
 * ramps can differ from the ones the CLI gives: `notAsInFile` says which do.
 */
export function fromConfig(spec: PaletteSpec): StudioSession {
  const ext = readExtension<StudioSession>(spec, STUDIO_OWNER);
  const block = isSession(ext) ? ext : undefined;
  const first = spec.families[0];
  const steps = (first ? first.steps : block?.steps) ?? DEFAULT_STEPS;
  return {
    steps,
    families: spec.families.map((family, i) => {
      const saved = block?.families[i];
      const state = mkFamily({ ...saved, name: family.name });
      return saved && writes(state, family, steps) ? state : stateFromSpec(family, steps);
    }),
    ...(spec.export ? { export: spec.export } : {}),
  };
}

/** What rounding to six decimals can move a number by, with room for float noise. */
const ROUNDING = 1e-6;

/**
 * Whether a save of this state writes this family. The order of its fields does
 * not count, nor rounding to six decimals, nor a default step count left out.
 */
function writes(state: FamilyState, family: FamilySpec, steps: number): boolean {
  // A block edited by hand can hold a setting the sliders cannot print.
  const model = Object.entries(mkFamily()) as [keyof FamilyState, unknown][];
  if (!model.every(([key, value]) => typeof state[key] === typeof value)) return false;
  try {
    const stated = { ...family, steps: family.steps ?? DEFAULT_STEPS };
    return sameData(toSpec(state, steps), stated, ROUNDING);
  } catch {
    return false; // or one the engine refuses
  }
}

/**
 * The names of the file's families that the session shows with other steps,
 * colors or pins than the engine gives them. The session is the one `fromConfig`
 * gives for that file, and one the engine can hold.
 */
export function notAsInFile(spec: PaletteSpec, session: StudioSession): string[] {
  const shown = (f: FamilySpec) =>
    JSON.stringify(resolveFamily(f).swatches.map((s) => [s.name, s.hex, s.locked]));
  return spec.families
    .filter((f, i) => shown(f) !== shown(toSpec(session.families[i]!, session.steps)))
    .map((f) => f.name);
}

function isSession(v: unknown): v is StudioSession {
  return (
    typeof v === 'object' &&
    v !== null &&
    Number.isInteger((v as StudioSession).steps) &&
    Array.isArray((v as StudioSession).families)
  );
}

function stateFromSpec(fs: FamilySpec, steps: number): FamilyState {
  const state = mkFamily({ name: fs.name });

  // Lightness: a ramp maps onto the sliders one-for-one; anything else keeps
  // the defaults, since the studio has no control for it.
  if (isCurveSpec(fs.lightness) && fs.lightness.kind === 'ramp') {
    state.lightMax = fs.lightness.max;
    state.lightMin = fs.lightness.min;
    state.gamma = fs.lightness.gamma ?? 1;
    state.sCurve = fs.lightness.sCurve ?? 0;
  }

  // Chroma: a bump maps onto the sliders; a bare number is the peak.
  if (isCurveSpec(fs.chroma) && fs.chroma.kind === 'bump') {
    state.chroma = fs.chroma.peak;
    state.tPeak = fs.chroma.tPeak ?? CHROMA_DEFAULT.tPeak;
    state.chromaLight = fs.chroma.light ?? CHROMA_DEFAULT.chromaLight;
    state.chromaDark = fs.chroma.dark ?? CHROMA_DEFAULT.chromaDark;
    state.chromaAuto = false;
  } else if (typeof fs.chroma === 'number') {
    state.chroma = fs.chroma;
    state.chromaAuto = false;
  }

  // Hue, and the torsion implied by a hue ramp.
  if (typeof fs.hue === 'number') {
    state.hue = fs.hue;
  } else if (isCurveSpec(fs.hue) && fs.hue.kind === 'hueRamp') {
    state.hue = (fs.hue.start + fs.hue.end) / 2;
    state.hueTorsion = fs.hue.end - fs.hue.start;
  } else if (isCurveSpec(fs.hue) && fs.hue.kind === 'constant') {
    state.hue = fs.hue.value;
  }

  // Named colors and terse locks say the same thing, so read both. The first
  // becomes the editable seed — that is what `seedFamily` produces, and the
  // more useful reading when the authoring intent is unrecorded.
  const scale = makeScale(fs.steps ?? steps);
  const declared: NamedColor[] = [
    ...(fs.colors ?? []),
    ...Object.entries(fs.locks ?? {}).map(([step, value]) => ({
      value: value as string,
      step,
    })),
  ];

  if (declared.length > 0) {
    const [first, ...rest] = declared;
    state.mode = 'seed';
    state.seed = toHex(parse(first!.value));
    if (first!.name !== undefined) state.seedName = first!.name;
    if (first!.alias !== undefined) state.seedAlias = first!.alias;
    // With no step the engine places the color by lightness, so the pin goes
    // where it puts it on the studio's scale. A step this family's scale does
    // not have keeps the default pin.
    const idx =
      first!.step === undefined
        ? placedIndex(fs, declared, steps)
        : stepKeyIndex(first!.step, scale);
    if (idx !== null && idx >= 0) state.seedStep = idx;
    // The studio edits one color per family. Anything else the config declared
    // is carried verbatim so re-exporting does not silently drop it.
    if (rest.length > 0) state.carriedColors = rest;
  } else {
    state.mode = 'free';
  }

  return state;
}

/**
 * Where the engine puts the first color on a scale of `steps`, or -1.
 *
 * Only that color is given a name here, to tell it from another of the same
 * hex. A color whose step the scale does not have is left out, since the engine
 * would throw on it: `sessionProblem` is what refuses it, and says where it is.
 */
function placedIndex(fs: FamilySpec, [first, ...rest]: NamedColor[], steps: number): number {
  const scale = makeScale(steps);
  const others = rest.filter((c) => c.step === undefined || stepKeyIndex(c.step, scale) !== null);
  const colors = [
    { value: first!.value, name: 'first' },
    ...others.map(({ value, step }) => ({ value, step })),
  ];
  const { swatches } = resolveFamily({ ...fs, steps, colors, locks: undefined });
  return swatches.findIndex((s) => s.colorName !== undefined);
}

// ---- session persistence ----

const SESSION_KEY = 'gosfuig.studio.session';

/** Save the session so a reload doesn't discard an afternoon of slider work. */
export function saveSession(session: StudioSession): void {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    // Private mode, quota, or no storage at all — persistence is a convenience,
    // never a precondition for the studio working.
  }
}

export function loadSession(): StudioSession | null {
  try {
    const text = localStorage.getItem(SESSION_KEY);
    if (!text) return null;
    const parsed: unknown = JSON.parse(text);
    if (!isSession(parsed)) return null;
    return {
      steps: parsed.steps,
      families: parsed.families.map((f) => mkFamily(f)),
      ...(parsed.export ? { export: parsed.export } : {}),
      ...(typeof parsed.name === 'string' ? { name: parsed.name } : {}),
    };
  } catch {
    return null;
  }
}

export function clearSession(): void {
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch {
    // See saveSession.
  }
}
