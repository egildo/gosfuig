/**
 * gosfuig CLI: resolve a palette spec, print the contract summary, and emit
 * DTCG tokens (+ an HTML dashboard) to an output directory.
 *
 *   gosfuig <config> [options]
 *
 * The config is a palette spec:
 *   - .json  — a PaletteSpec. Curves are data, so JSON expresses everything.
 *   - .js/.mjs — an ES module whose default export is a PaletteSpec, for when
 *     you want seedFamily() and the curve builders to compute it for you.
 *
 * This module is side-effect free: it parses, runs, and returns an exit code.
 * The executable entry point is `bin.ts`, which is the only thing that touches
 * `process`. That split is what makes the CLI testable in-process.
 */
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  resolvePalette,
  checkContract,
  summarizeContract,
  summarizeNotes,
  renderDashboard,
  toW3CTokens,
  parsePaletteSpec,
  applyTemplate,
  findTemplate,
  isTemplate,
  templateNames,
  BUILTIN_TEMPLATES,
  templateFromSpec,
  type Template,
  parseConfig,
  stringifyConfig,
  type PaletteSpec,
  type W3CExportOptions,
} from './index.js';

export interface Opts {
  config?: string;
  out: string;
  srgb: boolean;
  dashboard: boolean;
  strict: boolean;
  /** Also write the normalized spec back out as `palette.config.json`. */
  emitConfig: boolean;
  /** Template to apply as a base: a built-in name, or a path to a JSON file. */
  template?: string;
  /** List the available templates and exit. */
  listTemplates: boolean;
  /** Also write the config's reusable half out as a template file. */
  emitTemplate?: string;
  /** `-h` / `--help` was passed. */
  help: boolean;
  /** Usage errors collected while parsing (unknown options, missing values). */
  errors: string[];
}

/** Where the CLI writes. Injectable so tests can capture output. */
export interface CliIO {
  log(message: string): void;
  error(message: string): void;
}

const consoleIO: CliIO = {
  log: (m) => console.log(m),
  error: (m) => console.error(m),
};

export function helpText(): string {
  return `gosfuig — perceptual OKLCH palette generator

Usage:
  gosfuig <config> [options]

Arguments:
  <config>            Palette spec: .json (plain) or .js/.mjs (default export)

Options:
  -o, --out <dir>     Output directory (default: out)
  --srgb              Export sRGB components + hex instead of OKLCH + hex
  --no-dashboard      Skip writing dashboard.html
  --emit-config       Also write the normalized spec as palette.config.json
  --template <t>      Apply a house style as a base: a built-in name or a .json
                      file. The config always wins where the two disagree;
                      its export block replaces the template's whole.
  --templates         List the built-in templates and exit
  --emit-template <n> Also write this config's template as <n>.template.json
  --strict            Exit 1 if any family fails the contract; the files are
                      still written
  -h, --help          Show this help

Outputs <out>/tokens.json and (unless --no-dashboard) <out>/dashboard.html.
With --emit-config, also <out>/palette.config.json — the same spec in the
canonical file format, so a .mjs config can be frozen to JSON and a studio
session can be handed to CI.`;
}

export function parseArgs(argv: string[]): Opts {
  const o: Opts = {
    out: 'out',
    srgb: false,
    dashboard: true,
    strict: false,
    emitConfig: false,
    listTemplates: false,
    help: false,
    errors: [],
  };
  let i = 0;
  /**
   * The value after an option, or undefined with the usage error recorded.
   *
   * An option is not taken for a value: `-o $OUT --strict` with OUT unset would
   * otherwise write to a directory called --strict and never check anything. It
   * is left in place, so that it still counts as the option it is.
   */
  const valueOf = (option: string, what: string): string | undefined => {
    const value = argv[i + 1];
    if (value !== undefined && !value.startsWith('-')) i++;
    if (value === undefined || value.startsWith('-') || value.trim() === '') {
      o.errors.push(`gosfuig: ${option} needs ${what}`);
      return undefined;
    }
    return value;
  };
  for (; i < argv.length; i++) {
    const a = argv[i];
    switch (a) {
      case '-o':
      case '--out':
        o.out = valueOf(a, 'a directory') ?? o.out;
        break;
      case '--srgb':
        o.srgb = true;
        break;
      case '--no-dashboard':
        o.dashboard = false;
        break;
      case '--emit-config':
        o.emitConfig = true;
        break;
      case '--template':
        o.template = valueOf(a, 'a name or a path');
        break;
      case '--templates':
        o.listTemplates = true;
        break;
      case '--emit-template':
        o.emitTemplate = valueOf(a, 'a name for the template');
        break;
      case '--strict':
        o.strict = true;
        break;
      case '-h':
      case '--help':
        o.help = true;
        break;
      default:
        if (!a || a.startsWith('-')) o.errors.push(`gosfuig: unknown option "${a}"`);
        else if (o.config === undefined) o.config = a;
        else o.errors.push(`gosfuig: one config at a time, got "${o.config}" and "${a}"`);
    }
  }
  return o;
}

/**
 * Read a config and validate it into a PaletteSpec. Everything that leaves here
 * is known-good, so `resolvePalette` never has to defend itself against input.
 */
export async function loadSpec(path: string): Promise<PaletteSpec> {
  const abs = resolve(path);
  let raw: unknown;

  if (abs.endsWith('.json')) {
    let text: string;
    try {
      text = readFileSync(abs, 'utf8');
    } catch {
      throw new Error(`gosfuig: cannot read ${path}`);
    }
    // The .json branch IS the config file format, so it goes through the same
    // parser the studio uses — one reader, one set of error messages.
    return parseConfig(text, path);
  } else {
    const mod = (await import(pathToFileURL(abs).href)) as {
      default?: unknown;
      palette?: unknown;
    };
    raw = mod.default ?? mod.palette;
    if (raw === undefined) {
      throw new Error(`gosfuig: ${path} has no default export (a PaletteSpec)`);
    }
  }

  return parsePaletteSpec(raw);
}

/**
 * Resolve `--template`: a built-in name, or a path to a JSON template file.
 * A name that is neither is an error naming what is available.
 */
export function loadTemplate(nameOrPath: string): Template {
  const builtin = findTemplate(nameOrPath);
  if (builtin) return builtin;

  if (!nameOrPath.endsWith('.json')) {
    throw new Error(
      `gosfuig: unknown template "${nameOrPath}" (built-ins: ${templateNames().join(', ')}; ` +
        `or pass a path to a .json file)`,
    );
  }

  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(resolve(nameOrPath), 'utf8'));
  } catch (err) {
    throw new Error(`gosfuig: cannot read template ${nameOrPath} — ${(err as Error).message}`);
  }
  if (!isTemplate(raw)) {
    throw new Error(
      `gosfuig: ${nameOrPath} is not a template ` +
        `(needs a "name", and only name/description/steps/lightness/chroma/export)`,
    );
  }
  return raw;
}

/**
 * Run the CLI and return a process exit code.
 *   0 — success
 *   1 — a thrown error, or --strict with at least one failing family
 *   2 — usage error (no config or more than one, unknown option, missing value)
 */
export async function runCli(argv: string[], io: CliIO = consoleIO): Promise<number> {
  const opts = parseArgs(argv);

  if (opts.help) {
    io.log(helpText());
    return 0;
  }
  if (opts.listTemplates) {
    io.log('Built-in templates:\n');
    for (const t of BUILTIN_TEMPLATES) {
      io.log(`  ${t.name.padEnd(10)} ${t.description ?? ''}`);
    }
    io.log('\nApply one with --template <name>, or pass a path to your own .json.');
    return 0;
  }
  if (opts.errors.length > 0) {
    for (const e of opts.errors) io.error(e);
    return 2;
  }
  if (!opts.config) {
    io.log(helpText());
    return 2;
  }

  let spec: PaletteSpec;
  try {
    spec = await loadSpec(opts.config);
  } catch (err) {
    io.error(err instanceof Error ? err.message : String(err));
    return 1;
  }

  if (opts.template !== undefined) {
    try {
      spec = applyTemplate(spec, loadTemplate(opts.template));
      // Re-validate: a template may change the step count, and step NAMES are
      // scale-dependent ("500" exists on the 12-step scale, not the 16-step
      // one). Without this the mismatch surfaces as a raw error from inside the
      // engine instead of a located one naming the color.
      spec = parsePaletteSpec(spec);
    } catch (err) {
      io.error(err instanceof Error ? err.message : String(err));
      return 1;
    }
  }

  const palette = resolvePalette(spec);
  const results = palette.families.map((f) => checkContract(f));

  io.log(`Contract check (darkest steps AA on lightest):\n`);
  palette.families.forEach((family, i) => {
    io.log('  ' + summarizeContract(results[i]!));
    // Fidelity is reported separately from the contract: what the engine could
    // not deliver exactly, whether or not the family passes.
    const notes = summarizeNotes(family);
    if (notes) io.log('    ↳ ' + notes);
  });

  // The config's own `export` block is the base; CLI flags override it, since
  // a flag is the more specific instruction.
  const exportOpts: W3CExportOptions = {
    ...spec.export,
    ...(opts.srgb ? { colorSpace: 'srgb' as const } : {}),
  };

  let tokens: string;
  try {
    tokens = JSON.stringify(toW3CTokens(palette, exportOpts), null, 2);
  } catch (err) {
    // Reshaping can fail on a name collision, which is a config error, not a bug.
    io.error(err instanceof Error ? err.message : String(err));
    return 1;
  }

  mkdirSync(opts.out, { recursive: true });
  writeFileSync(join(opts.out, 'tokens.json'), tokens);
  if (opts.dashboard) {
    writeFileSync(join(opts.out, 'dashboard.html'), renderDashboard(palette));
  }
  if (opts.emitConfig) {
    writeFileSync(join(opts.out, 'palette.config.json'), stringifyConfig(spec));
  }
  if (opts.emitTemplate !== undefined) {
    // The reusable half only — curves, step count, export block. Brand colors
    // are never written into a template.
    writeFileSync(
      join(opts.out, `${opts.emitTemplate}.template.json`),
      JSON.stringify(templateFromSpec(spec, opts.emitTemplate), null, 2) + '\n',
    );
  }

  const failed = results.filter((r) => !r.passes).length;
  const passed = results.length - failed;
  io.log(`\ngosfuig: ${passed}/${results.length} families pass → wrote ${opts.out}/`);

  return opts.strict && failed > 0 ? 1 : 0;
}
