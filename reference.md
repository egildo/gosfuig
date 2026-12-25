# gosfuig — Reference

This page lists what gosfuig takes and gives: the command line, the config file, the contract, the notes, the token file and the library. For tasks, see the [guide](./guide.md). For how the ramp is routed and why, see the [specs](./specs.md).

## Contents

- [CLI](#cli): options and exit codes
- [The config file](#the-config-file): every field
  - [What the studio keeps in it](#what-the-studio-keeps-in-it)
- [Families and curves](#families-and-curves)
- [Step scales](#step-scales)
- [Templates](#templates): the format, and the built-in ones
- [Validation](#validation)
- [The contract](#the-contract)
- [The notes](#the-notes)
  - [Fidelity: what the engine could not deliver](#fidelity-what-the-engine-could-not-deliver)
  - [When colours disagree](#when-colours-disagree)
- [Export](#export)
  - [Shaping the emitted tree](#shaping-the-emitted-tree)
- [The library](#the-library)
  - [What a palette holds](#what-a-palette-holds)
  - [Every export](#every-export)

## CLI

```sh
npx gosfuig <config> [options]
```

Resolves a palette spec, prints the contract summary, and writes `tokens.json` (and an HTML dashboard) to an output directory. The config is a `.json` PaletteSpec, or a `.js`/`.mjs` module whose default export is a PaletteSpec. Both forms are equally expressive — curves are data, so JSON carries them too; the module form is for when you want `seedFamily()` to compute the spec for you. Either way the config is validated before it reaches the engine, and every problem is [located](#validation).

| option                   | effect                                                                                                                      |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| `-o`, `--out <dir>`      | the output directory, `out` by default                                                                                      |
| `--srgb`                 | write sRGB components instead of OKLCH ones                                                                                 |
| `--no-dashboard`         | do not write `dashboard.html`                                                                                               |
| `--strict`               | exit 1 when a family fails [the contract](#the-contract), for CI                                                            |
| `--emit-config`          | also write the config, with any template resolved into it, as `palette.config.json`. A `.mjs` config is thus frozen to JSON |
| `--template <name>`      | use a [template](#templates) as the base: a built-in name, or the path of a `.json` file                                    |
| `--templates`            | list the built-in templates and exit                                                                                        |
| `--emit-template <name>` | also write this config's template, as `<name>.template.json`                                                                |
| `-h`, `--help`           | print the help and exit                                                                                                     |

A word that starts with `-` is never read as a value, so write a directory called `-name` as `./-name`.

| exit code | when                                                                                                            | files                |
| --------- | --------------------------------------------------------------------------------------------------------------- | -------------------- |
| 0         | the run went through, whether or not every family passes the contract                                           | written              |
| 1         | `--strict`, and a family fails the contract                                                                     | written all the same |
| 1         | the config or the template was refused, or the export was, as for a [name collision](#shaping-the-emitted-tree) | none                 |
| 2         | a usage error: no config, more than one config, an unknown option, or an option without its value               | none                 |

`--strict` judges the contract alone. The notes under a family never fail a run.

## The config file

The CLI and the studio both read and write this format, and you can write it by hand. It is a `PaletteSpec` in JSON. A field that is not in these tables is refused.

The palette:

| field         | type   | default     | what it is                                                                                                  |
| ------------- | ------ | ----------- | ----------------------------------------------------------------------------------------------------------- |
| `families`    | array  | required    | the families, below                                                                                         |
| `name`        | string | `"palette"` | the palette's name                                                                                          |
| `export`      | object | none        | how the token file is shaped on the way out. See [Shaping the emitted tree](#shaping-the-emitted-tree)      |
| `$version`    | number | 1           | the config format version. A config newer than your build is rejected rather than half-read                 |
| `$extensions` | object | none        | [other tools' data](#what-the-studio-keeps-in-it), keyed by owner. The engine carries it and never reads it |

A family:

| field         | type                                    | default          | what it is                                                                               |
| ------------- | --------------------------------------- | ---------------- | ---------------------------------------------------------------------------------------- |
| `name`        | string                                  | required         | the family's name, and its group in the token file                                       |
| `hue`         | number or [curve](#families-and-curves) | required         | degrees. [Which one to write](./guide.md#pin-the-colours-a-brand-owns)                   |
| `chroma`      | number or curve                         | 0.14             | a number is the peak of the default bump                                                 |
| `lightness`   | curve                                   | the default ramp | from 0.98 to 0.18, with `sCurve` 0.13                                                    |
| `steps`       | integer, 2 to 91                        | 12               | the [step count](#step-scales)                                                           |
| `colors`      | array                                   | none             | the [colours the ramp must pass through](./guide.md#pin-the-colours-a-brand-owns), below |
| `locks`       | object                                  | none             | the terse form of `colors`: step to colour                                               |
| `$extensions` | object                                  | none             | as in the palette                                                                        |

A colour in `colors`:

| field   | type                                 | default                       | what it is                                                           |
| ------- | ------------------------------------ | ----------------------------- | -------------------------------------------------------------------- |
| `value` | a CSS colour, or `{ "l", "c", "h" }` | required                      | the colour, opaque                                                   |
| `name`  | string                               | none                          | the brand's name for it, shown on the swatch                         |
| `alias` | string                               | none                          | a [second name](./guide.md#give-a-colour-an-alias) in the token file |
| `step`  | step name, or index from 0           | where the lightness fits best | the step that holds it                                               |

### What the studio keeps in it

The studio stores its authoring state (which families are "from color", whether chroma is auto) under `"gosfuig.studio"` in `$extensions`, so a session round-trips exactly while the CLI reads the same file and ignores what it doesn't own. The CLI also keeps other tools' data when it writes a config. The studio does not: a file it saves holds only its own block, so keep the original if another tool stores data there.

`families` always wins over that block: the studio takes a family's settings from it only when a save of them would write that family as the file has it. The order of the fields does not count, nor rounding to six decimals, so a file may pass through a formatter. And you can edit, reorder or delete families by hand in it. A family you edit loses only what the block alone knew, such as "chroma is auto".

```sh
# studio → save ↓ → palette.config.json
npx gosfuig palette.config.json -o tokens --strict
```

For a family the block does not cover, or a config with no block, the studio rebuilds its state from the spec. The ramp can then differ from the one the CLI gives. The note after the load names every family whose steps, colors or pins do, and the next save writes them as the studio shows them. It happens in these cases:

- A family with a color, whether in `colors` or in `locks`, comes back as "from color". Its hue is read from its first color and not from `hue`, and so is its chroma when the config states none.
- The step count is palette-wide, so every family takes the first one's.
- The sliders hold a `ramp` for lightness, a number or a `bump` for chroma, and a number, a `constant` or a `hueRamp` for hue. Any other curve is replaced by the studio's default.

## Families and curves

A family is three curves over `t ∈ [0,1]` (t=0 lightest, t=1 darkest) — **lightness**, **chroma**, **hue** — plus the [named colors](./guide.md#pin-the-colours-a-brand-owns) the ramp must pass through.

```ts
resolveFamily({
  name: 'blue',
  hue: 259, // a number, or a CurveSpec for hue torsion
  chroma: 0.14, // peak chroma with the default bump, or a CurveSpec
  lightness: { kind: 'ramp', max: 0.98, min: 0.18, sCurve: 0.13 }, // optional
  steps: 12, // default 12
  colors: [{ name: 'Corporate Blue', value: '#1d4ed8', step: '700' }], // see the table above
});
```

**A curve is data, not a function.** Every curve is a plain tagged object — a `CurveSpec` — which is what makes a spec serializable:

| `kind`     | fields                              | defaults                                | used for     |
| ---------- | ----------------------------------- | --------------------------------------- | ------------ |
| `constant` | `value`                             |                                         | a fixed hue  |
| `linear`   | `from`, `to`                        |                                         | anything     |
| `gamma`    | `from`, `to`, `gamma?`              | `gamma` 1                               | biased ramps |
| `hueRamp`  | `start`, `end`                      |                                         | hue torsion  |
| `ramp`     | `max`, `min`, `gamma?`, `sCurve?`   | `gamma` 1, `sCurve` 0                   | lightness    |
| `bump`     | `peak`, `tPeak?`, `light?`, `dark?` | `tPeak` 0.6, `light` 0.025, `dark` 0.05 | chroma       |

- `gamma` above 1 gives finer light steps, below 1 finer dark ones.
- `sCurve`, from 0 to 1, makes the light steps lighter and the dark ones darker, which buys contrast. Near 1 it crushes the tints and the shades together. A family that states no lightness gets 0.13; a `ramp` that states no `sCurve` gets 0.
- `tPeak` is where on the ramp the chroma peaks, and `light` and `dark` are the chroma at its two ends.
- Hue torsion is a hue that turns along the ramp: `start` is the hue of the lightest step, `end` of the darkest.

Because a spec is data, a `.json` config and a `.js` config express exactly the same things, and a palette built in the studio can be written to disk, read by the CLI, and handed to CI unchanged. `compile(spec)` turns a `CurveSpec` into the `(t) => number` closure the engine evaluates; the same-named builders (`constant`, `linear`, `gamma`, `ramp`, `bump`, `hueRamp`, `defaultLightness`, `defaultChroma`) construct that closure directly. `defaultLightnessSpec()` and `defaultChromaSpec(peak)` give the defaults in data form.

## Step scales

The default scale is 12 steps (`25`, `50`, `100` … `950`). Any family can pick a different count via `steps`, from 2 to 91; names for non-default counts are generated on a `50…950` ladder, which cannot name more than 91 steps uniquely. `makeScale(n)` exposes a scale directly.

## Templates

The whole format of a [template](./guide.md#reuse-a-house-style) is six fields — `name`, `description`, `steps`, `lightness`, `chroma` and `export`. `name` is required, the rest optional, and anything else is rejected. Saving writes all but `description`, and leaves out what the palette does not state. The lightness and the step count come from one family: the first that states a lightness, or the first of all when none does. The chroma is saved only when the palette has two families or more and all of them state the same one: it is then the house's, and not read from one brand's color. **Brand facts are never written into a template**: no colors, no hues, no family names. That's the point of the split, and there's a test asserting it.

| built-in   | what it is                                                           |
| ---------- | -------------------------------------------------------------------- |
| `default`  | the shipped defaults: 12 steps, gentle S-curve                       |
| `contrast` | stronger S-curve, for palettes that must clear AA with room to spare |
| `fine`     | 16 steps on a wider range                                            |

A family with only a hue passes [the contract](#the-contract) under each of them, at every hue the tests try.

No built-in spaces the steps evenly. For that, save `{ "name": "flat", "steps": 12, "lightness": { "kind": "ramp", "max": 0.97, "min": 0.2 } }` as `flat.template.json` and pass its path to `--template`. A family with only a hue fails the contract under it.

## Validation

`parsePaletteSpec(input)` turns untrusted input into a `PaletteSpec` or throws with every problem located:

```
gosfuig: invalid palette spec (3 problems)
  families[0].lightness.kind: unknown curve kind "smoothstep" (expected one of constant, linear, gamma, hueRamp, ramp, bump)
  families[1].hue: expected a number or a curve spec, got "blue"
  families[1].lightnes: unknown field (expected name, hue, chroma, lightness, steps, colors, locks, $extensions)
```

Unknown fields are errors, not warnings, so a typo fails loudly instead of silently resolving to the default. A colour with alpha below 1 is refused too: a step is opaque, and dropping the alpha would quietly deliver a different colour. The CSS keyword `none` counts as 0, in the alpha too. A colour written as an object, `{ "l": 0.55, "c": 0.18, "h": 259 }`, is held to the same rules, with `l` from 0 to 1 and `c` not negative. `validatePaletteSpec` / `validateFamilySpec` return `{ ok, value }` or `{ ok, errors }` if you would rather not catch.

## The contract

The accessibility contract is: the **darkest K** steps, used as foreground text, must clear **WCAG AA (≥ 4.5)** on the **lightest K** steps, with `K = round(N/3)` (the familiar lightest-4 / darkest-4 at N=12). `checkContract` reports pass/fail, the worst pair, and every failing pair — it never mutates the palette. Locks are sacred: if a pinned brand color can't meet AA at its step, gosfuig tells you which pairs fail and by how much rather than "fixing" it.

With the default curves the contract holds at 12 steps for every hue the tests try, one every 5°. It does not hold at every step count: of the counts up to 24, families of 8, 11, 14, 15, 17, 18 and 20 to 24 steps fail at some hue. Check the report when you change `steps`.

## The notes

### Fidelity: what the engine could not deliver

sRGB does not hold the same chroma at every hue. Magenta reaches C 0.322, cyan only 0.150 — a factor of two — so a chroma your spec asks for is often simply unreachable. The engine reduces it, and every swatch keeps both the request and the result:

```ts
const s = palette.families[0].swatches[7];

s.oklch; // what you got — displayable
s.requested; // what the curves asked for, before gamut mapping
s.clamped; // true when chroma had to be reduced
chromaLoss(s); // how much
```

and the family lists `clampedSteps` alongside `monotoneBreaks`, the steps where lightness stops decreasing. The CLI, the dashboard and the studio all surface it: the CLI prints a note under each family, the dashboard marks the swatch with `~` and outlines a non-monotone step, and the studio does the same with the request in the tooltip. For `{ "name": "cyan", "hue": 200, "chroma": 0.16 }` the CLI prints:

```
  cyan: PASS — worst 700 on 200 = 4.93 WCAG (APCA 52)
    ↳ chroma clamped at 7 step(s) [400, 500, 600, 700, 800, 900, 950] — worst 600: 0.158 → 0.078 (sRGB cannot hold this chroma at this hue)
```

`summarizeNotes` ranks by `MINOR_CHROMA_LOSS` (0.01) so a float-level difference doesn't read like a real one; the underlying data is exact regardless.

The default curves ask for more than sRGB holds at the lightest step: a [known defect](./specs.md#a-known-defect-of-the-default-curves).

### When colours disagree

Routing hits every named colour exactly, so a conflict never shows up as a missed colour — it shows up as a **distorted ramp**. A colour pinned where its lightness doesn't belong drags the whole curve, and every other step pays for it. Each swatch records how far it pulled, and the note reports a pull of 0.04 or more in lightness, or of 12° or more in hue:

```
  dragged: FAIL — worst 700 on 200 = 2.20 WCAG (APCA 35); 8 pair(s) below AA: 700/25=2.98, …
    ↳ …; "Signal Blue" (800) pulls the ramp lightness by +0.312 — it may belong on another step
  wrong hue: FAIL — worst 700 on 200 = 4.10 WCAG (APCA 49); 1 pair(s) below AA: 700/200=4.10
    ↳ …; "House Teal" (700) pulls the ramp lightness by +0.051 and hue by -55° — it may belong on another step
```

Both families have hue 259. The first pins `#3b82f6` at 800, the second `#0d5c63` at 700, and `…` marks text left out here. A large hue pull usually means that the family's `hue` is wrong, whatever the note says of the step: set it to the colour's own.

Deliberate hue torsion lives in the hue _curve_, so a seed sitting on it pulls nothing — anything reported here is the colours disagreeing with the family they're in. The hue of a colour with less than 0.01 chroma barely shows, so it is reported only when the ramp visibly takes that hue, as a cool gray family does around a warm gray. That means at least one step with no colour of its own whose hue is nearer to the colour's than to the family's, and which is 0.01 or more away, in OKLab, from the same step at the family's hue. A smaller turn of the steps beside it goes without a note.

For example, take `{ "name": "gray", "hue": 260, "chroma": 0.01 }`, a cool gray, and pin a warm one at 500: `{ "value": { "l": 0.56, "c": 0.009, "h": 70 }, "step": "500" }`. The colour turns its own step by 170°, and step 400 by 81°, which is less than half of the way. The rest of the ramp stays nearer to the family's hue, so the note does not name the colour.

Two colours claiming the same step is refused outright at validation, since one of them would otherwise be silently discarded.

## Export

```ts
toW3CTokens(palette); // OKLCH components + hex fallback (default)
toW3CTokens(palette, { colorSpace: 'srgb' }); // sRGB components (0..1) + hex fallback
```

Either way a token's `$value` is the DTCG color object, `{ colorSpace, components, hex }`, with every component in its DTCG range. `hexFallback: false` drops the `hex`. `precision` is the number of decimals a component is rounded to, 4 by default; an OKLCH hue always keeps 2.

### Shaping the emitted tree

What the tokens are **called** and how they **nest** is separate from what they are. Apart from [aliases](./guide.md#give-a-colour-an-alias), which you ask for one by one, this only reshapes: no token is invented or given a meaning, and the colors are byte-for-byte the same whatever shape you pick. It is all plain data, so it lives in the config file:

```json
{
  "export": {
    "prefix": "color",
    "groups": { "signal blue": "brand" },
    "steps": { "25": "lightest" },
    "slug": "kebab",
    "flatten": false,
    "separator": "-"
  }
}
```

| field       | effect                                                                  |
| ----------- | ----------------------------------------------------------------------- |
| `prefix`    | wrapping group(s): `"color"` → `color.brand.500`. A string or an array. |
| `groups`    | rename family → token group, applied before slugging                    |
| `steps`     | rename step → token name, applied before slugging                       |
| `slug`      | `kebab` (default), `camel`, `snake`, `none`                             |
| `flatten`   | one level of joined keys (`color-brand-500`) instead of nested groups   |
| `separator` | joiner for `flatten`, and for the `kebab` style. Default `-`            |

`colorSpace`, `hexFallback` and `precision` go in the same block, and so does [`aliases`](./guide.md#give-a-colour-an-alias).

`export.aliases` picks the form: `reference` (default), `inline` — the colour duplicated, for consumers that don't resolve references, like Figma variables — or `off`. An alias colliding with a family group, or two colours claiming one alias, is refused with both offenders named.

**Names are made safe by default.** The default `kebab` style is what turns a family called `signal blue` into `signal-blue` — a group key with a space in it is legal DTCG but breaks CSS variable names, Tailwind keys and Figma variable paths. `slug: "none"` preserves your spacing and case, but still replaces `.`, `{` and `}` with the separator, since those break `{group.token}` reference resolution. For the same reason a separator containing one of them is refused, and so is a name that would emit starting with `$`, which DTCG keeps for its own properties (`$value`, `$type`). `slug: "none"` also refuses `__proto__`, which a plain object cannot hold as a key.

**Collisions are refused, never silently merged.** If two families would emit the same name, the export fails and says which two:

```
gosfuig: token name collision — "signal blue.25" and "Signal-Blue.25" both emit as "signal-blue-25". Rename one, or use a different slug style.
```

Two families with the same name are refused too, and under `flatten` the joined key is what must be unique.

CLI flags override the config block, since a flag is the more specific instruction — so `--srgb` wins over `"colorSpace": "oklch"`.

## The library

The CLI is a thin layer over these functions, imported from `gosfuig`.

### What a palette holds

`resolvePalette(spec)` returns `{ name, families }`, and `resolveFamily(spec)` one family. A spec's `export` block is not in the result, so hand it on yourself: `toW3CTokens(palette, spec.export)`. A family:

| field            | what it is                                         |
| ---------------- | -------------------------------------------------- |
| `name`           | the family's name                                  |
| `swatches`       | one swatch for each step, light to dark            |
| `monotone`       | true when every step is darker than the one before |
| `monotoneBreaks` | the names of the steps that are not                |
| `clampedSteps`   | the names of the steps whose chroma sRGB reduced   |

A swatch:

| field       | what it is                                                                            |
| ----------- | ------------------------------------------------------------------------------------- |
| `name`      | the step's name, such as `"500"`                                                      |
| `index`     | its place on the ramp, from 0                                                         |
| `t`         | the same as a number from 0 to 1                                                      |
| `oklch`     | the colour delivered, `{ l, c, h }`                                                   |
| `requested` | what the curves or the pinned colour asked for, before gamut mapping                  |
| `clamped`   | true when chroma was reduced                                                          |
| `hex`       | the colour as `#rrggbb`                                                               |
| `css`       | the colour as a CSS `oklch(…)` string                                                 |
| `locked`    | true when the step holds a pinned colour                                              |
| `colorName` | the pinned colour's `name`, if it has one                                             |
| `alias`     | the pinned colour's `alias`, if it has one                                            |
| `pull`      | on a pinned step only: how far the colour pulled the curves, `{ l, c, h }`            |
| `turn`      | the degrees by which the pinned colours turned this step's hue away from the family's |

### Every export

| export                                                             | what it does                                                                                                    |
| ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| **Palettes and families**                                          |                                                                                                                 |
| `resolvePalette`, `resolveFamily`                                  | a spec to its swatches                                                                                          |
| `seedFamily`                                                       | one colour to a [family spec](./guide.md#start-from-one-colour)                                                 |
| `chromaLoss`                                                       | the chroma a swatch lost to sRGB                                                                                |
| `hueDelta`                                                         | the degrees from one hue to another, the short way round                                                        |
| **Colours**                                                        |                                                                                                                 |
| `parse`                                                            | any opaque CSS colour to `{ l, c, h }`. Throws on another                                                       |
| `toHex`, `toRgb255`                                                | OKLCH to `#rrggbb` or to three bytes, gamut-mapped                                                              |
| `toCss`                                                            | OKLCH to a CSS `oklch(…)` string, not gamut-mapped                                                              |
| `normalize`                                                        | lightness into 0 to 1, chroma not negative, hue into 0 to 360                                                   |
| `gamutClamp`                                                       | chroma reduced until sRGB can show the colour                                                                   |
| `isInGamut`, `isStrictlyInGamut`                                   | whether sRGB can show the colour, to half a byte or with no tolerance                                           |
| **Contrast**                                                       |                                                                                                                 |
| `wcag`, `apca`                                                     | the contrast of a foreground on a background, as a ratio or as a signed Lc                                      |
| `evaluate`                                                         | both, and whether the pair passes AA for large text, AA and AAA                                                 |
| `contrastMatrix`                                                   | `evaluate` for every pair of a family                                                                           |
| **Contract and notes**                                             |                                                                                                                 |
| `checkContract`, `summarizeContract`                               | [the contract](#the-contract) as data, and as the line the CLI prints                                           |
| `contractRegion`                                                   | the indexes the contract compares, for a step count                                                             |
| `familyNotes`, `summarizeNotes`                                    | what the engine could not deliver, as data, and as the CLI's note, or `null`                                    |
| `hasNotableLoss`                                                   | whether a family is not monotone, or lost 0.01 chroma or more at a step                                         |
| `AA`, `MINOR_CHROMA_LOSS`, `LIGHTEST_4`, `DARKEST_4`               | 4.5, 0.01, and the contract's indexes at 12 steps                                                               |
| **Curves**                                                         |                                                                                                                 |
| `compile`                                                          | a `CurveSpec` to a function of `t`                                                                              |
| `constant`, `linear`, `gamma`, `hueRamp`, `ramp`, `bump`           | the same function, built directly                                                                               |
| `defaultLightness`, `defaultChroma`                                | the default curves as functions                                                                                 |
| `defaultLightnessSpec`, `defaultChromaSpec`                        | the default curves as data                                                                                      |
| `bumpPeakFor`                                                      | the peak that makes a bump pass through a given chroma                                                          |
| `isCurveSpec`, `CURVE_KINDS`                                       | whether a value has the `kind` of a curve, and the six kinds                                                    |
| **Specs and config files**                                         |                                                                                                                 |
| `parsePaletteSpec`                                                 | untrusted data to a spec, or [throws](#validation)                                                              |
| `validatePaletteSpec`, `validateFamilySpec`                        | the same with a result in place of a throw                                                                      |
| `formatSpecErrors`                                                 | the errors of that result as text                                                                               |
| `parseConfig`, `stringifyConfig`                                   | the text of a [config file](#the-config-file) to a spec, and back                                               |
| `normalizeConfig`                                                  | a spec with its version stated and its fields in the file's order                                               |
| `readExtension`, `withExtension`                                   | read or set one owner's data in `$extensions`                                                                   |
| `CONFIG_VERSION`                                                   | the config format this build knows, 1                                                                           |
| **Templates**                                                      |                                                                                                                 |
| `applyTemplate`                                                    | fill what a spec leaves unsaid from a [template](#templates)                                                    |
| `forceTemplate`                                                    | write the template over what the spec says                                                                      |
| `templateFromSpec`                                                 | read a template out of a spec                                                                                   |
| `findTemplate`, `templateNames`, `BUILTIN_TEMPLATES`               | the built-in templates                                                                                          |
| `isTemplate`                                                       | whether a value has a name and only a template's fields                                                         |
| **Step scales**                                                    |                                                                                                                 |
| `makeScale`                                                        | the names and positions for a step count                                                                        |
| `stepIndex`, `DEFAULT_SCALE`, `STEP_NAMES`, `STEP_T`, `STEP_COUNT` | the default scale of 12: a step's index, the scale, its names, its positions and its count                      |
| **Output**                                                         |                                                                                                                 |
| `toW3CTokens`                                                      | a palette to [DTCG tokens](#export)                                                                             |
| `renderDashboard`                                                  | a palette to a self-contained HTML page: each family's swatch strip and full pairwise contrast grid             |
| `slugify`, `SLUG_STYLES`                                           | a name in one of the four [slug styles](#shaping-the-emitted-tree)                                              |
| `resolveShape`, `shapeEntries`, `assemble`                         | the steps of `toW3CTokens` that name and nest: the options with their defaults, each token's path, and the tree |

The types come with them, among them `PaletteSpec`, `FamilySpec`, `NamedColor`, `SeedSpec`, `CurveSpec`, `Template`, `Palette`, `Family`, `Swatch` and `W3CExportOptions`.
