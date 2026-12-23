/**
 * Spec validation: turn untrusted input (a parsed JSON file, a module's default
 * export, a message from a front-end) into a PaletteSpec, or into located
 * errors explaining why it isn't one.
 *
 * This exists because a spec is now data. Before, `lightness` was a function
 * and a malformed config produced `lightCurve is not a function` from deep
 * inside `resolveFamily` — a stack trace pointing at the engine for a mistake
 * made in the config. Every error here names its path instead:
 *
 *   families[1].lightness.kind: unknown curve kind "smoothstep"
 *
 * Unknown keys are errors, not warnings, so a typo (`lightnes`) fails loudly
 * rather than silently resolving to the default.
 */
import { CURVE_KINDS, type CurveSpec } from './curves.js';
import { SLUG_STYLES } from './export/shape.js';
import { ALIAS_MODES } from './export/w3c.js';
import { makeScale, stepKeyIndex, MAX_STEPS, STEP_COUNT, type Scale } from './naming.js';
import { parse } from './color/oklch.js';
import type { FamilySpec } from './family.js';
import type { PaletteSpec } from './palette.js';

export interface SpecError {
  /** Where the problem is, e.g. `families[0].locks.700`. */
  path: string;
  message: string;
}

export type SpecResult<T> = { ok: true; value: T } | { ok: false; errors: SpecError[] };

/** Required and optional numeric fields of each curve kind. */
const CURVE_FIELDS: Record<string, { required: string[]; optional: string[] }> = {
  constant: { required: ['value'], optional: [] },
  linear: { required: ['from', 'to'], optional: [] },
  gamma: { required: ['from', 'to'], optional: ['gamma'] },
  hueRamp: { required: ['start', 'end'], optional: [] },
  ramp: { required: ['max', 'min'], optional: ['gamma', 'sCurve'] },
  bump: { required: ['peak'], optional: ['tPeak', 'light', 'dark'] },
};

const FAMILY_KEYS = [
  'name',
  'hue',
  'chroma',
  'lightness',
  'steps',
  'colors',
  'locks',
  '$extensions',
];
const NAMED_COLOR_KEYS = ['name', 'alias', 'value', 'step'];
/** `mode` and `alpha` are culori's, whose own objects a module config may pass. */
const OKLCH_KEYS = ['l', 'c', 'h', 'mode', 'alpha'];
/** How far past 0..1 a lightness may sit as float noise: culori's white is a hair over 1. */
const LIGHTNESS_EPSILON = 1e-6;
const PALETTE_KEYS = ['name', 'families', 'export', '$version', '$extensions'];

const EXPORT_KEYS = [
  'colorSpace',
  'hexFallback',
  'precision',
  'prefix',
  'groups',
  'steps',
  'slug',
  'flatten',
  'separator',
  'aliases',
];

/** The config format this build writes and understands. */
export const CONFIG_VERSION = 1;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function validateCurveSpec(input: unknown, path: string, errors: SpecError[]): void {
  if (!isRecord(input)) {
    errors.push({ path, message: `expected a curve spec object, got ${describe(input)}` });
    return;
  }
  const kind = input.kind;
  if (typeof kind !== 'string' || !Object.hasOwn(CURVE_FIELDS, kind)) {
    errors.push({
      path: `${path}.kind`,
      message:
        kind === undefined
          ? `missing "kind" (one of ${CURVE_KINDS.join(', ')})`
          : `unknown curve kind ${JSON.stringify(kind)} (expected one of ${CURVE_KINDS.join(', ')})`,
    });
    return;
  }

  const { required, optional } = CURVE_FIELDS[kind]!;
  for (const f of required) {
    if (!(f in input))
      errors.push({ path: `${path}.${f}`, message: `missing (required for "${kind}")` });
    else if (!isFiniteNumber(input[f]))
      errors.push({
        path: `${path}.${f}`,
        message: `expected a finite number, got ${describe(input[f])}`,
      });
  }
  for (const f of optional) {
    if (f in input && input[f] !== undefined && !isFiniteNumber(input[f]))
      errors.push({
        path: `${path}.${f}`,
        message: `expected a finite number, got ${describe(input[f])}`,
      });
  }
  for (const key of Object.keys(input)) {
    if (key !== 'kind' && !required.includes(key) && !optional.includes(key)) {
      errors.push({
        path: `${path}.${key}`,
        message: `unknown field for curve kind "${kind}" (expected ${[...required, ...optional].join(', ') || 'none'})`,
      });
    }
  }
}

/** A number, or a curve spec. Used for `hue` and `chroma`. */
function validateNumberOrCurve(
  input: unknown,
  path: string,
  errors: SpecError[],
  opts: { min?: number } = {},
): void {
  if (isFiniteNumber(input)) {
    if (opts.min != null && input < opts.min)
      errors.push({ path, message: `expected a number >= ${opts.min}, got ${input}` });
    return;
  }
  if (isRecord(input)) {
    validateCurveSpec(input, path, errors);
    return;
  }
  errors.push({ path, message: `expected a number or a curve spec, got ${describe(input)}` });
}

/**
 * Claim a step for the color at `at`, or report who already holds it.
 *
 * Two colors on one step means one of them is silently discarded, which is the
 * worst outcome available. Caught here, before the engine — across `colors`
 * and `locks` alike, and whether the step is written as a name or an index.
 */
function claimStep(
  index: number,
  scale: Scale,
  claimed: Map<number, string>,
  at: string,
  errors: SpecError[],
): void {
  const clash = claimed.get(index);
  if (clash !== undefined) {
    errors.push({
      path: at,
      message: `step ${scale.names[index]} is already claimed by ${clash} — two colors cannot share a step`,
    });
  } else {
    claimed.set(index, at.replace(/\.step$/, ''));
  }
}

function validateLocks(
  locks: unknown,
  scale: Scale | null,
  claimed: Map<number, string>,
  path: string,
  errors: SpecError[],
): void {
  if (!isRecord(locks)) {
    errors.push({ path, message: `expected an object of step -> color, got ${describe(locks)}` });
    return;
  }
  for (const [key, value] of Object.entries(locks)) {
    if (scale) {
      const index = stepKeyIndex(key, scale);
      if (index === null) {
        errors.push({
          path: `${path}.${key}`,
          message: `not a step of this ${scale.count}-step scale (names: ${scale.names.join(', ')}; or an index 0..${scale.count - 1})`,
        });
        continue;
      }
      claimStep(index, scale, claimed, `${path}.${key}`, errors);
    }
    validateColorValue(value, `${path}.${key}`, errors);
  }
}

/** The named-color list: the brand facts a family's ramp must route through. */
function validateColors(
  colors: unknown,
  scale: Scale | null,
  claimed: Map<number, string>,
  path: string,
  errors: SpecError[],
): void {
  if (!Array.isArray(colors)) {
    errors.push({ path, message: `expected an array of named colors, got ${describe(colors)}` });
    return;
  }
  colors.forEach((color, i) => {
    const at = `${path}[${i}]`;
    if (!isRecord(color)) {
      errors.push({ path: at, message: `expected an object, got ${describe(color)}` });
      return;
    }

    if (color.name !== undefined && (typeof color.name !== 'string' || color.name.trim() === ''))
      errors.push({ path: `${at}.name`, message: `expected a non-empty string` });

    if (color.alias !== undefined && (typeof color.alias !== 'string' || color.alias.trim() === ''))
      errors.push({ path: `${at}.alias`, message: `expected a non-empty string` });

    if (!('value' in color)) {
      errors.push({ path: `${at}.value`, message: 'missing (required)' });
    } else {
      validateColorValue(color.value, `${at}.value`, errors);
    }

    // A missing step is legal — the engine places the color by lightness.
    if (color.step !== undefined && scale) {
      const index = stepKeyIndex(color.step, scale);
      if (index === null) {
        // 500 for "500" is the easy slip in JSON, and the names alone hide it.
        const hint =
          typeof color.step === 'number' && scale.names.includes(String(color.step))
            ? ` — a number is an index, so write it as "${color.step}"`
            : '';
        errors.push({
          path: `${at}.step`,
          message: `not a step of this ${scale.count}-step scale (names: ${scale.names.join(', ')}; or an index 0..${scale.count - 1})${hint}`,
        });
      } else {
        claimStep(index, scale, claimed, `${at}.step`, errors);
      }
    }

    for (const key of Object.keys(color)) {
      if (!NAMED_COLOR_KEYS.includes(key))
        errors.push({
          path: `${at}.${key}`,
          message: `unknown field (expected ${NAMED_COLOR_KEYS.join(', ')})`,
        });
    }
  });
}

/** A CSS color string, or an {l,c,h} object. Shared by locks and named colors. */
function validateColorValue(value: unknown, path: string, errors: SpecError[]): void {
  if (isRecord(value)) {
    for (const c of ['l', 'c', 'h']) {
      if (!isFiniteNumber(value[c]))
        errors.push({ path: `${path}.${c}`, message: `expected a finite number` });
    }
    const { l, c, mode, alpha } = value;
    if (isFiniteNumber(l) && (l < -LIGHTNESS_EPSILON || l > 1 + LIGHTNESS_EPSILON))
      errors.push({ path: `${path}.l`, message: `expected a lightness from 0 to 1, got ${l}` });
    if (isFiniteNumber(c) && c < 0)
      errors.push({ path: `${path}.c`, message: `expected a number >= 0, got ${c}` });
    if (mode !== undefined && mode !== 'oklch')
      errors.push({ path: `${path}.mode`, message: `expected "oklch", got ${describe(mode)}` });
    if (alpha !== undefined && !isFiniteNumber(alpha))
      errors.push({ path: `${path}.alpha`, message: `expected a finite number` });
    else if (alpha !== undefined && alpha < 1)
      errors.push({
        path: `${path}.alpha`,
        message: `translucent (alpha ${alpha}), and a palette step is opaque. Give the color without alpha.`,
      });
    for (const key of Object.keys(value)) {
      if (!OKLCH_KEYS.includes(key))
        errors.push({ path: `${path}.${key}`, message: `unknown field (expected l, c, h)` });
    }
    return;
  }
  if (typeof value !== 'string') {
    errors.push({
      path,
      message: `expected a CSS color string or an {l,c,h} object, got ${describe(value)}`,
    });
    return;
  }
  try {
    parse(value);
  } catch (err) {
    // parse says why: unparseable, or translucent.
    errors.push({ path, message: (err as Error).message.replace(/^gosfuig: /, '') });
  }
}

/** A record whose values are all strings — used by the group and step rename maps. */
function validateStringMap(input: unknown, path: string, errors: SpecError[]): void {
  if (!isRecord(input)) {
    errors.push({ path, message: `expected an object of name -> name, got ${describe(input)}` });
    return;
  }
  for (const [k, v] of Object.entries(input)) {
    if (typeof v !== 'string' || v.trim() === '')
      errors.push({ path: `${path}.${k}`, message: `expected a non-empty string` });
  }
}

function validateExport(input: unknown, path: string, errors: SpecError[]): void {
  if (!isRecord(input)) {
    errors.push({ path, message: `expected an export options object, got ${describe(input)}` });
    return;
  }

  const {
    colorSpace,
    hexFallback,
    precision,
    prefix,
    groups,
    steps,
    slug,
    flatten,
    separator,
    aliases,
  } = input;

  if (colorSpace !== undefined && colorSpace !== 'oklch' && colorSpace !== 'srgb')
    errors.push({
      path: `${path}.colorSpace`,
      message: `expected "oklch" or "srgb", got ${describe(colorSpace)}`,
    });

  if (hexFallback !== undefined && typeof hexFallback !== 'boolean')
    errors.push({
      path: `${path}.hexFallback`,
      message: `expected a boolean, got ${describe(hexFallback)}`,
    });

  if (precision !== undefined && (!Number.isInteger(precision) || (precision as number) < 0))
    errors.push({
      path: `${path}.precision`,
      message: `expected a non-negative integer, got ${describe(precision)}`,
    });

  if (prefix !== undefined) {
    const parts = Array.isArray(prefix) ? prefix : [prefix];
    if (!parts.every((p) => typeof p === 'string' && p.trim() !== ''))
      errors.push({
        path: `${path}.prefix`,
        message: `expected a non-empty string or an array of them, got ${describe(prefix)}`,
      });
  }

  if (groups !== undefined) validateStringMap(groups, `${path}.groups`, errors);
  if (steps !== undefined) validateStringMap(steps, `${path}.steps`, errors);

  if (slug !== undefined && !(SLUG_STYLES as readonly unknown[]).includes(slug))
    errors.push({
      path: `${path}.slug`,
      message: `expected one of ${SLUG_STYLES.join(', ')}, got ${describe(slug)}`,
    });

  if (flatten !== undefined && typeof flatten !== 'boolean')
    errors.push({
      path: `${path}.flatten`,
      message: `expected a boolean, got ${describe(flatten)}`,
    });

  if (aliases !== undefined && !(ALIAS_MODES as readonly unknown[]).includes(aliases))
    errors.push({
      path: `${path}.aliases`,
      message: `expected one of ${ALIAS_MODES.join(', ')}, got ${describe(aliases)}`,
    });

  if (separator !== undefined && (typeof separator !== 'string' || separator === ''))
    errors.push({
      path: `${path}.separator`,
      message: `expected a non-empty string, got ${describe(separator)}`,
    });
  else if (typeof separator === 'string' && /[.{}]/.test(separator))
    errors.push({
      path: `${path}.separator`,
      message: `expected no ".", "{" or "}", which break {group.token} references, got ${describe(separator)}`,
    });

  for (const key of Object.keys(input)) {
    if (!EXPORT_KEYS.includes(key))
      errors.push({
        path: `${path}.${key}`,
        message: `unknown field (expected ${EXPORT_KEYS.join(', ')})`,
      });
  }
}

export function validateFamilySpec(input: unknown, path = 'family'): SpecResult<FamilySpec> {
  const errors: SpecError[] = [];

  if (!isRecord(input)) {
    return { ok: false, errors: [{ path, message: `expected an object, got ${describe(input)}` }] };
  }

  if (typeof input.name !== 'string' || input.name.trim() === '') {
    errors.push({ path: `${path}.name`, message: `expected a non-empty string` });
  }

  if (!('hue' in input)) errors.push({ path: `${path}.hue`, message: 'missing (required)' });
  else validateNumberOrCurve(input.hue, `${path}.hue`, errors);

  if ('chroma' in input && input.chroma !== undefined)
    validateNumberOrCurve(input.chroma, `${path}.chroma`, errors, { min: 0 });

  if ('lightness' in input && input.lightness !== undefined)
    validateCurveSpec(input.lightness, `${path}.lightness`, errors);

  let steps: number | undefined;
  if ('steps' in input && input.steps !== undefined) {
    if (
      !Number.isInteger(input.steps) ||
      (input.steps as number) < 2 ||
      (input.steps as number) > MAX_STEPS
    ) {
      errors.push({
        path: `${path}.steps`,
        message: `expected an integer >= 2 and <= ${MAX_STEPS}, got ${describe(input.steps)}`,
      });
    } else {
      steps = input.steps as number;
    }
  }

  // Step membership is only checked when the step count itself is usable.
  const scale = errors.some((e) => e.path === `${path}.steps`)
    ? null
    : makeScale(steps ?? STEP_COUNT);
  /** step index -> the path of the color that claimed it first. */
  const claimed = new Map<number, string>();

  if ('colors' in input && input.colors !== undefined)
    validateColors(input.colors, scale, claimed, `${path}.colors`, errors);

  if ('locks' in input && input.locks !== undefined)
    validateLocks(input.locks, scale, claimed, `${path}.locks`, errors);

  // Unplaced colors take free steps, so they only collide once there are none.
  const declared =
    (Array.isArray(input.colors) ? input.colors.length : 0) +
    (isRecord(input.locks) ? Object.keys(input.locks).length : 0);
  if (scale && declared > scale.count)
    errors.push({
      path,
      message: `${declared} colors for ${scale.count} steps — a step holds one color, so one would be silently dropped`,
    });

  if ('$extensions' in input && input.$extensions !== undefined && !isRecord(input.$extensions))
    errors.push({
      path: `${path}.$extensions`,
      message: `expected an object keyed by owner, got ${describe(input.$extensions)}`,
    });

  for (const key of Object.keys(input)) {
    if (!FAMILY_KEYS.includes(key))
      errors.push({
        path: `${path}.${key}`,
        message: `unknown field (expected ${FAMILY_KEYS.join(', ')})`,
      });
  }

  return errors.length > 0
    ? { ok: false, errors }
    : { ok: true, value: input as unknown as FamilySpec };
}

export function validatePaletteSpec(input: unknown): SpecResult<PaletteSpec> {
  if (!isRecord(input)) {
    return {
      ok: false,
      errors: [
        { path: '(root)', message: `expected a palette spec object, got ${describe(input)}` },
      ],
    };
  }

  const errors: SpecError[] = [];

  if ('name' in input && input.name !== undefined && typeof input.name !== 'string')
    errors.push({ path: 'name', message: `expected a string, got ${describe(input.name)}` });

  if ('$version' in input && input.$version !== undefined) {
    if (!Number.isInteger(input.$version) || (input.$version as number) < 1) {
      errors.push({
        path: '$version',
        message: `expected a positive integer, got ${describe(input.$version)}`,
      });
    } else if ((input.$version as number) > CONFIG_VERSION) {
      errors.push({
        path: '$version',
        message: `config format ${input.$version} is newer than this build understands (${CONFIG_VERSION}) — upgrade gosfuig`,
      });
    }
  }

  if ('$extensions' in input && input.$extensions !== undefined && !isRecord(input.$extensions))
    errors.push({
      path: '$extensions',
      message: `expected an object keyed by owner, got ${describe(input.$extensions)}`,
    });

  if ('export' in input && input.export !== undefined)
    validateExport(input.export, 'export', errors);

  if (!Array.isArray(input.families)) {
    errors.push({
      path: 'families',
      message: `expected an array of family specs, got ${describe(input.families)}`,
    });
  } else {
    input.families.forEach((f, i) => {
      const r = validateFamilySpec(f, `families[${i}]`);
      if (!r.ok) errors.push(...r.errors);
    });
  }

  for (const key of Object.keys(input)) {
    if (!PALETTE_KEYS.includes(key))
      errors.push({ path: key, message: `unknown field (expected ${PALETTE_KEYS.join(', ')})` });
  }

  return errors.length > 0
    ? { ok: false, errors }
    : { ok: true, value: input as unknown as PaletteSpec };
}

/** Render errors as a multi-line, human-readable block. */
export function formatSpecErrors(errors: SpecError[]): string {
  const head = `gosfuig: invalid palette spec (${errors.length} problem${errors.length === 1 ? '' : 's'})`;
  return [head, ...errors.map((e) => `  ${e.path}: ${e.message}`)].join('\n');
}

/** Validate, or throw a single error carrying every problem found. */
export function parsePaletteSpec(input: unknown): PaletteSpec {
  const r = validatePaletteSpec(input);
  if (!r.ok) throw new Error(formatSpecErrors(r.errors));
  return r.value;
}

/** Short, safe description of an arbitrary value, for error messages. */
function describe(v: unknown): string {
  if (v === null) return 'null';
  if (v === undefined) return 'undefined';
  if (Array.isArray(v)) return 'an array';
  if (typeof v === 'function') return 'a function (curves are data now — see CurveSpec)';
  if (typeof v === 'object') return 'an object';
  if (typeof v === 'string') return JSON.stringify(v);
  return String(v);
}

export type { CurveSpec };
