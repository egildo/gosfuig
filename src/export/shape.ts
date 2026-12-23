/**
 * Token shape: what the emitted tree is *called* and how it nests.
 *
 * Reshape only, deliberately. This renames and re-nests the ramp the engine
 * produced; it never invents a token, never aliases one, and never decides what
 * a color means. `signal blue` becoming `signal-blue`, or `brand.blue.500`
 * gaining a `color.` prefix, is presentation — the palette is unchanged.
 *
 * All of it is data, for the same reason curves are: a shape lives in the
 * config file, so the studio, the CLI, and a hand-written config express it
 * identically. There are deliberately no callbacks here.
 */

export type SlugStyle = 'kebab' | 'camel' | 'snake' | 'none';

export const SLUG_STYLES = ['kebab', 'camel', 'snake', 'none'] as const;

export interface TokenShape {
  /** Wrapping group(s): `'color'` yields `color.blue.500`. */
  prefix?: string | string[];
  /** Rename family -> token group, applied before slugging. */
  groups?: Record<string, string>;
  /** Rename step -> token name, applied before slugging. */
  steps?: Record<string, string>;
  /** Name style for every path segment. Default `'kebab'`. */
  slug?: SlugStyle;
  /** Emit one flat level of joined keys instead of nested groups. Default false. */
  flatten?: boolean;
  /** Joiner used when `flatten` is on, and by the kebab/snake styles. Default `'-'`. */
  separator?: string;
}

/**
 * Characters DTCG reserves for its own reference syntax. They are stripped from
 * every name regardless of slug style — including `'none'` — because a `.` in a
 * token name silently breaks any consumer that resolves `{group.token}`.
 */
const RESERVED = /[.{}]/g;

const words = (s: string): string[] =>
  s
    .replace(RESERVED, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[\s_\-/\\]+/)
    .filter(Boolean);

/**
 * A separator lands inside names, so a reserved character in it would put back
 * exactly what slugging removed: `signal blue` under `.` emits `signal.blue`.
 */
function checkSeparator(separator: string): string {
  if (separator.search(RESERVED) >= 0) {
    throw new Error(
      `gosfuig: the separator ${JSON.stringify(separator)} contains ".", "{" or "}", ` +
        `which break {group.token} references. Use another separator.`,
    );
  }
  return separator;
}

/**
 * Apply a naming style to one path segment.
 *
 * Refuses a segment starting with `$`: DTCG reserves those names for its own
 * properties (`$value`, `$type`, `$description`), so a family called
 * `$description` would emit as one of them rather than as a group. Refuses
 * `__proto__` too: on a plain object that key sets the prototype, and the
 * tokens under it would never reach the file.
 */
export function slugify(name: string, style: SlugStyle = 'kebab', separator = '-'): string {
  const slug = applyStyle(name, style, checkSeparator(separator));
  if (slug.startsWith('$')) {
    throw new Error(
      `gosfuig: "${name}" emits as "${slug}", and DTCG reserves names starting with "$" ` +
        `for its own properties. Rename it.`,
    );
  }
  if (slug === '__proto__') {
    throw new Error(
      `gosfuig: "${name}" emits as "__proto__", which a plain object cannot hold. Rename it.`,
    );
  }
  return slug;
}

function applyStyle(name: string, style: SlugStyle, separator: string): string {
  if (style === 'none') {
    // Preserve the author's spacing and case; only the reserved characters go.
    const cleaned = name.replace(RESERVED, separator).trim();
    return cleaned === '' ? separator : cleaned;
  }
  const parts = words(name);
  if (parts.length === 0) return separator;
  switch (style) {
    case 'kebab':
      return parts.join(separator).toLowerCase();
    case 'snake':
      return parts.join('_').toLowerCase();
    case 'camel':
      return parts
        .map((w, i) => (i === 0 ? w.toLowerCase() : w[0]!.toUpperCase() + w.slice(1).toLowerCase()))
        .join('');
  }
}

/** One emitted token: where it goes, and what it is. */
export interface ShapedEntry<T> {
  /** Path segments after renaming, slugging and prefixing. */
  path: string[];
  value: T;
}

export interface ShapeInput<T> {
  group: string;
  step: string;
  value: T;
}

/** Normalize a shape's defaults once, so callers don't repeat the fallbacks. */
export function resolveShape(shape: TokenShape = {}): Required<Omit<TokenShape, 'prefix'>> & {
  prefix: string[];
} {
  const separator = checkSeparator(shape.separator ?? '-');
  const slug = shape.slug ?? 'kebab';
  const prefixIn = shape.prefix === undefined ? [] : [shape.prefix].flat();
  return {
    prefix: prefixIn.map((p) => slugify(p, slug, separator)),
    groups: shape.groups ?? {},
    steps: shape.steps ?? {},
    slug,
    flatten: shape.flatten ?? false,
    separator,
  };
}

/** A rename map's entry for `name`, or `name` itself. */
const renamed = (map: Record<string, string>, name: string): string =>
  (Object.hasOwn(map, name) ? map[name] : undefined) ?? name;

/**
 * Turn (group, step) pairs into their emitted paths, applying renames, slugs
 * and the prefix. Throws when two inputs land on the same path, or on the same
 * joined key under `flatten`, since silently dropping one is the worst possible
 * outcome for a token file.
 */
export function shapeEntries<T>(inputs: ShapeInput<T>[], shape: TokenShape = {}): ShapedEntry<T>[] {
  const s = resolveShape(shape);
  const seen = new Map<string, string>();
  const out: ShapedEntry<T>[] = [];

  for (const { group, step, value } of inputs) {
    const g = slugify(renamed(s.groups, group), s.slug, s.separator);
    const st = slugify(renamed(s.steps, step), s.slug, s.separator);
    const path = [...s.prefix, g, st];

    const key = s.flatten ? path.join(s.separator) : path.join('\0');
    const source = `${group}.${step}`;
    const clash = seen.get(key);
    if (clash !== undefined) {
      // A family never repeats a step, so an equal source is a second family.
      throw new Error(
        clash === source
          ? `gosfuig: token name collision — two families are both named "${group}". Rename one.`
          : `gosfuig: token name collision — "${clash}" and "${source}" both emit as ` +
              `"${path.join(s.separator)}". Rename one, or use a different slug style.`,
      );
    }
    seen.set(key, source);
    out.push({ path, value });
  }

  return out;
}

/**
 * The DTCG reference string for a shaped path — what an alias must point at.
 *
 * References address the EMITTED tree, not the source one, so this has to be
 * computed after shaping: `green.500` under `prefix: "color"` and a group
 * rename is `{color.brand.500}`, and under `flatten` it is one joined key.
 */
export function referenceFor(path: string[], shape: TokenShape = {}): string {
  const s = resolveShape(shape);
  return `{${s.flatten ? path.join(s.separator) : path.join('.')}}`;
}

/**
 * Assemble shaped entries into the emitted object.
 *
 * Nested (the default) builds real groups, and `groupMeta` is merged into every
 * group that directly holds tokens — that is where DTCG's `$type` belongs.
 * Flattened joins each full path into one key at the root, so `groupMeta` goes
 * on the root instead, which is still a group as far as DTCG is concerned.
 */
export function assemble<T>(
  entries: ShapedEntry<T>[],
  shape: TokenShape = {},
  groupMeta: Record<string, unknown> = {},
): Record<string, unknown> {
  const s = resolveShape(shape);
  const root: Record<string, unknown> = {};

  if (s.flatten) {
    Object.assign(root, groupMeta);
    for (const { path, value } of entries) root[path.join(s.separator)] = value;
    return root;
  }

  for (const { path, value } of entries) {
    let node = root;
    for (const segment of path.slice(0, -1)) {
      if (!Object.hasOwn(node, segment)) node[segment] = {};
      node = node[segment] as Record<string, unknown>;
    }
    Object.assign(node, groupMeta);
    node[path[path.length - 1]!] = value;
  }
  return root;
}
