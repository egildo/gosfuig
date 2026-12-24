# gosfuig

The palette generator of [Toghen](https://codeberg.org/Toghen/house), a design-tokens toolkit: perceptual (OKLCH), with contrast validation and W3C design-token export. It works on its own, and needs nothing else of Toghen.

Describe a color family declaratively — or hand it a single brand color — and gosfuig resolves it into an even, gamut-safe ramp of named steps, checks the accessibility contract (WCAG 2.1 + APCA), and emits [DTCG](https://tr.designtokens.org/format/) design tokens.

- **Perceptual by construction.** All math runs in OKLCH, where lightness, chroma, and hue are independent and perceptually even. Every color that leaves the engine is gamut-mapped into sRGB by reducing chroma, preserving L and H.
- **Your brand colors → full families.** Declare the colors a branding book already gives you and the ramp is built as a path through them — routed in lightness, chroma _and_ hue, so a pinned color is a waypoint rather than a spike. Several per family is normal.
- **Contrast is a first-class output.** Both WCAG 2.1 ratios and APCA Lc (the score of the contrast model drafted for WCAG 3), plus a "contract": the darkest steps must be readable (WCAG AA) on the lightest.
- **Tokens, not screenshots.** Export to the DTCG color format with an OKLCH definition and a hex fallback.

## Contents

- [Install](#install)
- [Quickstart](#quickstart)
- [CLI](#cli): options and exit codes
- [The config file](#the-config-file): every field
- [Concepts](#concepts)
  - [Families and curves](#families-and-curves)
  - [Validation](#validation)
  - [Named colours, and the path through them](#named-colours-and-the-path-through-them)
  - [Templates](#templates)
  - [A worked example: Palette Sardegna](#a-worked-example-palette-sardegna)
  - [Seed-driven families](#seed-driven-families)
  - [Step scales](#step-scales)
  - [Fidelity: what the engine could not deliver](#fidelity-what-the-engine-could-not-deliver)
  - [The contract](#the-contract)
  - [Export](#export)
- [Studio](#studio): the editor in a browser
- [The library](#the-library): what a palette holds, and every export
- [Development](#development)

## Install

```sh
npm install gosfuig
```

The command is then `npx gosfuig`, or `gosfuig` in a script of your package.json. The package is an ES module, and CI runs it on Node 20 and 22.

## Quickstart

### From the command line

Save this as `brand.json`: one family, built around one brand colour.

```json
{
  "families": [{ "name": "blue", "hue": 264, "colors": [{ "value": "#1d4ed8" }] }]
}
```

```sh
npx gosfuig brand.json -o tokens
```

```
Contract check (darkest steps AA on lightest):

  blue: PASS — worst 700 on 200 = 4.84 WCAG (APCA 51)
    ↳ chroma clamped at 1 step(s) [25] — worst 25: 0.025 → 0.009 (sRGB cannot hold this chroma at this hue); 3 more clamped slightly

gosfuig: 1/1 families pass → wrote tokens/
```

It writes `tokens/tokens.json`, the design tokens, and `tokens/dashboard.html`, a page to open in a browser: each family's swatches and the contrast of every pair. The first line under the heading is [the contract](#the-contract), the second what [sRGB could not hold](#fidelity-what-the-engine-could-not-deliver). `hue` is the colour's own: [how to find it](#named-colours-and-the-path-through-them).

### From TypeScript

```ts
import { resolvePalette, seedFamily, checkContract, summarizeContract, toW3CTokens } from 'gosfuig';

const palette = resolvePalette({
  name: 'brand',
  families: [
    { name: 'blue', hue: 259 }, // hue-driven family
    { name: 'gray', hue: 260, chroma: 0.01 }, // near-neutral
    seedFamily({ name: 'accent', seed: '#e11d48', step: '500' }), // one color -> a family
  ],
});

for (const family of palette.families) {
  console.log(summarizeContract(checkContract(family)));
}

palette.families[0].swatches[6].hex; // '#396dbd'

const tokens = toW3CTokens(palette); // DTCG { $type: 'color', ... }
```

[The library](#the-library) says what a family and a swatch hold.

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

| field         | type                                    | default          | what it is                                                                                |
| ------------- | --------------------------------------- | ---------------- | ----------------------------------------------------------------------------------------- |
| `name`        | string                                  | required         | the family's name, and its group in the token file                                        |
| `hue`         | number or [curve](#families-and-curves) | required         | degrees. [Which one to write](#named-colours-and-the-path-through-them)                   |
| `chroma`      | number or curve                         | 0.14             | a number is the peak of the default bump                                                  |
| `lightness`   | curve                                   | the default ramp | from 0.98 to 0.18, with `sCurve` 0.13                                                     |
| `steps`       | integer, 2 to 91                        | 12               | the [step count](#step-scales)                                                            |
| `colors`      | array                                   | none             | the [colours the ramp must pass through](#named-colours-and-the-path-through-them), below |
| `locks`       | object                                  | none             | the terse form of `colors`: step to colour                                                |
| `$extensions` | object                                  | none             | as in the palette                                                                         |

A colour in `colors`:

| field   | type                                 | default                       | what it is                                   |
| ------- | ------------------------------------ | ----------------------------- | -------------------------------------------- |
| `value` | a CSS colour, or `{ "l", "c", "h" }` | required                      | the colour, opaque                           |
| `name`  | string                               | none                          | the brand's name for it, shown on the swatch |
| `alias` | string                               | none                          | a [second name](#aliases) in the token file  |
| `step`  | step name, or index from 0           | where the lightness fits best | the step that holds it                       |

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

## Concepts

### Families and curves

A family is three curves over `t ∈ [0,1]` (t=0 lightest, t=1 darkest) — **lightness**, **chroma**, **hue** — plus the [named colors](#named-colours-and-the-path-through-them) the ramp must pass through.

```ts
resolveFamily({
  name: 'blue',
  hue: 259, // a number, or a CurveSpec for hue torsion
  chroma: 0.14, // peak chroma with the default bump, or a CurveSpec
  lightness: { kind: 'ramp', max: 0.98, min: 0.18, sCurve: 0.13 }, // optional
  steps: 12, // default 12
  colors: [{ name: 'Corporate Blue', value: '#1d4ed8', step: '700' }], // see below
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

### Validation

`parsePaletteSpec(input)` turns untrusted input into a `PaletteSpec` or throws with every problem located:

```
gosfuig: invalid palette spec (3 problems)
  families[0].lightness.kind: unknown curve kind "smoothstep" (expected one of constant, linear, gamma, hueRamp, ramp, bump)
  families[1].hue: expected a number or a curve spec, got "blue"
  families[1].lightnes: unknown field (expected name, hue, chroma, lightness, steps, colors, locks, $extensions)
```

Unknown fields are errors, not warnings, so a typo fails loudly instead of silently resolving to the default. A colour with alpha below 1 is refused too: a step is opaque, and dropping the alpha would quietly deliver a different colour. The CSS keyword `none` counts as 0, in the alpha too. A colour written as an object, `{ "l": 0.55, "c": 0.18, "h": 259 }`, is held to the same rules, with `l` from 0 to 1 and `c` not negative. `validatePaletteSpec` / `validateFamilySpec` return `{ ok, value }` or `{ ok, errors }` if you would rather not catch.

### Named colours, and the path through them

A branding book says "our blue is `#1d4ed8`". It does not say "our blue is step 700" — that's a decision someone makes afterwards. So a family declares the colours the brand already owns, and the ramp is built as a **path that passes through them**:

```json
{
  "name": "blue",
  "hue": 259,
  "colors": [
    { "name": "Acme Signal Blue", "value": "#3b82f6", "step": "500" },
    { "name": "Acme Deep Navy", "value": "#172554" }
  ]
}
```

**Several per family is the normal case.** Brands routinely own a bright blue _and_ a deep navy; they become waypoints on one ramp rather than two unrelated families. A colour so declared is **pinned**, or locked: its step holds it exactly, as long as sRGB can show it.

**`hue` is required, even when the family has a colour.** Write the colour's own OKLCH hue. An OKLCH colour picker shows it, and so does the library:

```ts
import { parse } from 'gosfuig';

parse('#1d4ed8').h; // 264.376…
```

With another hue the ramp bends away from it to reach the colour, and the run goes on: only a note [reports the pull](#when-colours-disagree), and only from 12° up. [`seedFamily`](#seed-driven-families) reads the hue for you in a `.js` config, and so does "from color" in the studio.

**`step` is a name or an index.** A name is a string (`"500"`), and a number is always a 0-based index (`6`), so the number `500` is refused. A string of digits that names no step (`"6"`) is an index too.

**Omit `step` and the engine places the colour** on the free step where the ramp's own lightness already comes closest — the placement that pulls the curve least. `locks` still works as the terse form (`{ "700": "#1d4ed8" }`) and desugars into the same thing, without a name.

The path is routed in **all three axes**. This matters more than it sounds: routing only lightness would leave a pinned colour as a _spike_. Its neighbours would keep the curve's chroma and hue while it jumps to its own. This is a family at hue 259 with `#1d4ed8` pinned at 700, both ways:

```
             lightness only               all three axes
step    C      H                  C      H
 500  0.138  259                0.205  263
 600  0.138  259                0.224  264
 700  0.217  264  ★             0.217  264  ★
 800  0.089  259                0.154  263
 900  0.061  259                0.094  261
```

With lightness only, chroma towers at the pinned step and drops off a cliff; with two colours of different hues, the hue would snap away and back across a single step. Routed in all three, the ramp arcs through them, and hue takes the short way round the circle — `350°` to `10°` is +20°, not −340°.

**A hue counts by how colourful its colour is.** A near-black such as `#231f20` has a hue, but nobody sees it, so it hardly turns a blue ramp: pinned at 950 in a family at hue 259, it moves step 500 by 5°. A vivid one pulls the ramp with it. A gray has no hue at all and turns nothing. An end with no colour of its own keeps the family's hue, and counts by the family's highest chroma. Between two dull colours no end is free, so there the family's hue counts by the chroma the two lack: white at one end and `#231f20` at the other still give a blue ramp. Whatever a colour weighs, its own step is exact.

One consequence worth knowing: routing makes the _request_ more ambitious, so more steps get gamut-clamped — 7 in this family, where routing lightness alone would clamp 1. The realized ramp is smoother and more colourful; the engine simply asks for more than sRGB can give in the light half.

#### When colours disagree

Routing hits every named colour exactly, so a conflict never shows up as a missed colour — it shows up as a **distorted ramp**. A colour pinned where its lightness doesn't belong drags the whole curve, and every other step pays for it. Each swatch records how far it pulled, and the note reports a pull of 0.04 or more in lightness, or of 12° or more in hue:

```
  dragged: FAIL — worst 700 on 200 = 2.20 WCAG (APCA 35); 8 pair(s) below AA: 700/25=2.98, …
    ↳ …; "Signal Blue" (800) pulls the ramp lightness by +0.312 — it may belong on another step
  wrong hue: FAIL — worst 700 on 200 = 4.10 WCAG (APCA 49); 1 pair(s) below AA: 700/200=4.10
    ↳ …; "House Teal" (700) pulls the ramp lightness by +0.051 and hue by -55° — it may belong on another step
```

Both families have hue 259. The first pins `#3b82f6` at 800, the second `#0d5c63` at 700, and `…` marks text left out here. A large hue pull usually means that the family's `hue` is wrong, whatever the note says of the step: set it to the colour's own.

Deliberate hue torsion lives in the hue _curve_, so a seed sitting on it pulls nothing — anything reported here is the colours disagreeing with the family they're in. The hue of a colour with less than 0.01 chroma barely shows, so it is reported only when the ramp visibly takes that hue, as a cool gray family does around a warm gray. That means at least one step with no colour of its own whose hue is nearer to the colour's than to the family's, and which is 0.01 or more away, in OKLab, from the same step at the family's hue. A smaller turn of the steps beside it goes without a note. Two colours claiming the same step is refused outright at validation, since one of them would otherwise be silently discarded.

#### Aliases

`green.600` is where a colour sits on its ramp. `brand-green` is what a developer types. A named colour can carry an `alias` — a second way to point at it in the token file:

```json
{ "name": "Acme Forest Green", "alias": "brand green", "value": "#0f7b4a", "step": "600" }
```

which emits, flat at the root beside the family groups:

```json
{
  "green": {
    "$type": "color",
    "600": {
      "$value": { "colorSpace": "oklch", "components": [0.5147, 0.1191, 156.52], "hex": "#0f7b4a" }
    }
  },
  "brand-green": { "$type": "color", "$value": "{green.600}" }
}
```

`alias` is deliberately separate from `name`. A name is prose on a swatch; an alias is an identifier. Deriving one from the other would give you `acme-forest-green`, which nobody wants to type. **Omitting it emits nothing** — token files never grow entries on their own.

It's a DTCG reference, not a copy, so the alias _is_ that step and the two can't drift. The reference addresses the **emitted** tree, so it composes with the whole shaping layer — under `prefix: "color"` and a group rename it becomes `{color.brand.500}`, and under `flatten` it becomes `{signal-blue-500}`.

`export.aliases` picks the form: `reference` (default), `inline` — the colour duplicated, for consumers that don't resolve references, like Figma variables — or `off`. An alias colliding with a family group, or two colours claiming one alias, is refused with both offenders named.

> This is the one thing the export layer does that isn't pure reshape: an alias is a token that wasn't in the ramp. It stays at the root rather than nesting under a group, which keeps it an alias rather than the beginning of a semantic hierarchy.

### Templates

The reusable half of a palette, saved under a name. Take any config apart and the fields fall into two piles: the brand's own colours and which families exist — the branding book, different every time — and the curves, step count, chroma shape and export block, which are house style and identical across every palette you'll make.

A template is the second pile. It is **not a second file format**: it resolves _into_ a `PaletteSpec`, and the config always wins where the two disagree. The studio calls it a house style.

The config wins field by field in a family. The `export` block counts as one field: a config with an `export` of its own, even of one line, takes nothing from the template's, and nothing says so.

```sh
npx gosfuig --templates                                    # list the built-ins
npx gosfuig brand.json --template contrast                 # apply one
npx gosfuig brand.json --emit-template house               # save this config's template, as out/house.template.json
npx gosfuig brand.json --template ./out/house.template.json # apply your own
npx gosfuig brand.json --template contrast --emit-config   # freeze it in
```

#### Saving and loading one

A template is a small JSON file, and the CLI and the studio both read and write it:

|            | load                              | save                                    |
| ---------- | --------------------------------- | --------------------------------------- |
| **CLI**    | `--template <name \| path.json>`  | `--emit-template <name>`                |
| **studio** | house style ▾ → _load from file…_ | house style ▾ → _save current as file…_ |

Saving reads the house style back out of a palette you already tuned, so you produce a template from real work rather than hand-writing one:

```json
{
  "name": "house",
  "steps": 12,
  "lightness": { "kind": "ramp", "max": 0.985, "min": 0.15, "gamma": 1, "sCurve": 0.3 },
  "export": { "prefix": "color" }
}
```

The whole format is six fields — `name`, `description`, `steps`, `lightness`, `chroma` and `export`. `name` is required, the rest optional, and anything else is rejected. Saving writes all but `description`, and leaves out what the palette does not state. The lightness and the step count come from one family: the first that states a lightness, or the first of all when none does. The chroma is saved only when the palette has two families or more and all of them state the same one: it is then the house's, and not read from one brand's color. **Brand facts are never written into a template**: no colors, no hues, no family names. That's the point of the split, and there's a test asserting it.

| built-in   | what it is                                                           |
| ---------- | -------------------------------------------------------------------- |
| `default`  | the shipped defaults: 12 steps, gentle S-curve                       |
| `contrast` | stronger S-curve, for palettes that must clear AA with room to spare |
| `fine`     | 16 steps on a wider range                                            |

A family with only a hue passes [the contract](#the-contract) under each of them, at every hue the tests try.

No built-in spaces the steps evenly. For that, save `{ "name": "flat", "steps": 12, "lightness": { "kind": "ramp", "max": 0.97, "min": 0.2 } }` as `flat.template.json` and pass its path to `--template`. A family with only a hue fails the contract under it.

So a new brand is a short file — house style, plus the colours you own:

```json
{
  "families": [
    { "name": "blue", "hue": 259, "colors": [{ "name": "Acme Blue", "value": "#3b82f6" }] },
    { "name": "green", "hue": 150, "colors": [{ "name": "Acme Green", "value": "#0f7b4a" }] }
  ]
}
```

**`--emit-config` resolves the template away.** The written config carries the merged values and no memory of where they came from, so it stands on its own and produces byte-identical tokens without `--template`. That's what keeps a project portable despite templates living outside it. Flags are not frozen: after a run with `--srgb`, the written config needs `"export": { "colorSpace": "srgb" }`, or the flag again.

**One interaction to know about.** Step _names_ are scale-dependent — `500` is on the 12-step scale and not on the 16-step one — so a template that changes `steps` invalidates any colour that named its step. That's reported as an ordinary located error:

```
gosfuig: invalid palette spec (1 problem)
  families[0].colors[0].step: not a step of this 16-step scale (names: 50, 100, 150, 250, …, 950; or an index 0..15)
```

A colour that leaves placement to the engine has no such problem, which is a good reason to omit `step` when you want a config that travels across house styles.

**The studio applies a template as a visible edit**, not as a silent base. A studio family always carries explicit curves, so `applyTemplate`'s fill-the-gaps behaviour would change nothing at all there; the picker writes the values into every family and says what it did. A template with a `chroma` turns a family's automatic chroma off. The studio can take a `ramp` for lightness, and a number or a `bump` for chroma. Another curve in the template is left out, and the note does not say so.

### A worked example: Palette Sardegna

`examples/sardegna.config.json` and `examples/sardegna.template.json` are a real palette, not a toy: twelve families named for Sardinian places and beaches, each anchored to a verified Pantone.

They are in the repository, not in the npm package. From a clone:

```sh
npm ci && npm run build
node dist/bin.js examples/sardegna.config.json -o tokens \
  --template examples/sardegna.template.json
```

It exercises the whole model at once, and it was tuned in the studio and saved back — so it is also proof the round trip holds.

- **The compound name is the family, the generic word is the alias.** `busachi red` is the ramp; `red` is what a developer types. The token file gets twelve ramps under `color.` and twelve aliases beside them — `red → {color.busachi-red.400}`.
- **Every family carries its own character**: a hue ramp, a chroma bump, a lightness curve, and a deliberately chosen step for its colour. None of that is house style, so none of it belongs in the template.
- **Every hue pull is zero.** Each family's hue ramp is threaded exactly through its own colour, so no colour has to drag the hue to be reached — there is a test asserting it.

All twelve pass the contract, all twelve ramps stay monotone, and eleven of the twelve brand colours are delivered at the hex the branding book prints. The twelfth is one byte off, for the reason below. A test holds all twelve to the book's own values, that one to its OKLCH, so if the engine ever stops honouring a pinned colour it fails against the document rather than against itself.

**Three things it surfaced.**

**The source document disagrees with itself by one byte.** Nuragus Lime's `oklch(0.834 0.190 115.7)` renders `#c4d601`, while the table's indicative hex says `#c4d600`. Chroma at three decimals is not quite enough to round-trip a Pantone. gosfuig follows the OKLCH, since that is the anchor derived from the verified RGB.

**A deliberately placed colour costs its curve, and the report says so.** Because the steps are chosen rather than fitted, several colours sit well away from where their lightness curve would have put them — La Maddalena Blue pulls its ramp by 0.271. That is an authoring decision, not a defect: the ramps stay monotone and pass. The strain report exists so the cost is visible rather than silent.

**"Chroma clamped" does not mean "bad ramp".** Yellow, lime and orange clamp at most steps, because in the middle of the ramp (L 0.473) those hues hold roughly 0.098, 0.108 and 0.111 where purple holds 0.238. The delivered ramps ride the gamut ceiling smoothly and look right; what is wrong is the _request_, which asks for a chroma that hue never had. No per-family constant fixes it, because the routing residual is linear in step index and knows nothing about the gamut. This is the clearest argument for expressing chroma as a fraction of the cusp rather than an absolute.

> Because every family here states its own curves, and the template's 12 steps are the default anyway, `sardegna.template.json` contributes only its `export` block. That is the studio/CLI asymmetry above, landing in practice.

### Seed-driven families

Instead of dialing a hue, hand `seedFamily` a fixed color. It derives the family's hue from the seed, derives the chroma level so the ramp passes through the seed's own chroma, and pins the seed at its step:

```ts
seedFamily({
  name: 'brand',
  seed: '#1d4ed8', // any CSS color or OKLCH
  step: '700', // where the seed lands (default: the middle step)
  hueTorsion: 0, // optional: rotate hue across the ramp, honoring the seed at its step
  steps: 12,
});
```

`seedFamily` returns a `FamilySpec`, so it drops straight into a palette's `families` array. `colorName` and `colorAlias` give the seed a name and an [alias](#aliases), and `lightness` and `chroma` set those curves yourself.

Two seeds get special treatment. A gray, black or white seed has no hue, so it makes a neutral family with no chroma at any step. A light, vivid seed near the light end, where the chroma bump is nearly flat, would need an absurd peak to pass through it; the peak is capped at the most chroma sRGB holds at the seed's hue, and the routing makes up the rest at the seed's step.

### Step scales

The default scale is 12 steps (`25`, `50`, `100` … `950`). Any family can pick a different count via `steps`, from 2 to 91; names for non-default counts are generated on a `50…950` ladder, which cannot name more than 91 steps uniquely. `makeScale(n)` exposes a scale directly.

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

> **Known defect, deliberately not fixed here.** With the shipped defaults the lightest step clamps at **49 of 72 hues**, by up to 0.0157: `defaultChroma`'s floor of C 0.025 sits above what L 0.98 — `defaultLightness`'s `max` — can hold, which is only 0.0093–0.113 depending on hue. The fix is to the defaults (a floor near 0.009, or a `max` near 0.95 where 0.0236 is reachable), and it would move the lightest step of every existing palette. It is pinned by a characterization test rather than papered over.

### The contract

The accessibility contract is: the **darkest K** steps, used as foreground text, must clear **WCAG AA (≥ 4.5)** on the **lightest K** steps, with `K = round(N/3)` (the familiar lightest-4 / darkest-4 at N=12). `checkContract` reports pass/fail, the worst pair, and every failing pair — it never mutates the palette. Locks are sacred: if a pinned brand color can't meet AA at its step, gosfuig tells you which pairs fail and by how much rather than "fixing" it.

With the default curves the contract holds at 12 steps for every hue the tests try, one every 5°. It does not hold at every step count: of the counts up to 24, families of 8, 11, 14, 15, 17, 18 and 20 to 24 steps fail at some hue. Check the report when you change `steps`.

### Export

```ts
toW3CTokens(palette); // OKLCH components + hex fallback (default)
toW3CTokens(palette, { colorSpace: 'srgb' }); // sRGB components (0..1) + hex fallback
```

Either way a token's `$value` is the DTCG color object, `{ colorSpace, components, hex }`, with every component in its DTCG range. `hexFallback: false` drops the `hex`. `precision` is the number of decimals a component is rounded to, 4 by default; an OKLCH hue always keeps 2.

The file is an ordinary DTCG token file, so any reader of that format takes it. The rest of [Toghen](https://codeberg.org/Toghen/house) does: `npx @toghen/query --tokens tokens/tokens.json check` looks it over, and `load()` of `@toghen/lib` takes it first in a list, with your own files after it, as in [Start from token files](https://codeberg.org/Toghen/lib/src/branch/main/guide.md#start-from-token-files).

#### Shaping the emitted tree

What the tokens are **called** and how they **nest** is separate from what they are. Apart from [aliases](#aliases), which you ask for one by one, this only reshapes: no token is invented or given a meaning, and the colors are byte-for-byte the same whatever shape you pick. It is all plain data, so it lives in the config file:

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

`colorSpace`, `hexFallback` and `precision` go in the same block, and so does [`aliases`](#aliases).

**Names are made safe by default.** The default `kebab` style is what turns a family called `signal blue` into `signal-blue` — a group key with a space in it is legal DTCG but breaks CSS variable names, Tailwind keys and Figma variable paths. `slug: "none"` preserves your spacing and case, but still replaces `.`, `{` and `}` with the separator, since those break `{group.token}` reference resolution. For the same reason a separator containing one of them is refused, and so is a name that would emit starting with `$`, which DTCG keeps for its own properties (`$value`, `$type`). `slug: "none"` also refuses `__proto__`, which a plain object cannot hold as a key.

**Collisions are refused, never silently merged.** If two families would emit the same name, the export fails and says which two:

```
gosfuig: token name collision — "signal blue.25" and "Signal-Blue.25" both emit as "signal-blue-25". Rename one, or use a different slug style.
```

Two families with the same name are refused too, and under `flatten` the joined key is what must be unique.

CLI flags override the config block, since a flag is the more specific instruction — so `--srgb` wins over `"colorSpace": "oklch"`.

## Studio

An interactive browser front-end lives in `src/studio`. It is not in the npm package, so run it from a clone:

```sh
npm ci
npm run dev          # dev server
npm run studio:build # or one HTML file, dist-studio/index.html, that opens from disk
```

Each family has a hue source — **from color** (a base-color picker drives the hue and, by default, the chroma) or **free hue** (a hue slider, with no pinned color). A "from color" family also carries a **color name** and a **token alias**, so the brand fact and the token identifier are authored where you can see the ramp react. A per-family curves panel exposes lightness, chroma shape, and hue torsion, and the ▦ button opens the family's contrast grid; a palette-wide control sets the step count, from 5 to 16.

A sticky bar at the top holds everything you reach for repeatedly: the pass count, the **house style** picker, add family, save/load config, reset, and export tokens. The controls stay in one row at every width and scroll sideways rather than wrap, because a sticky element that changes height makes the page jump. A note under them says what a load, a save or a refused change did.

A saved session is a [config file](#what-the-studio-keeps-in-it), which the CLI takes as it is. The export panel opens on sRGB, and its toggle takes the place of the config's `colorSpace`, while the CLI writes OKLCH unless told otherwise. When the export is refused, the panel shows the reason and offers no copy or download.

**Save** refuses a session whose file the CLI would refuse, such as one with an unnamed family or with two families of one name, and a note says why. The session is also kept in `localStorage`, with the palette's name and its `export` block, so a reload doesn't discard an afternoon of slider work; **reset** clears it back to the demo palette.

The studio edits one colour per family, and carries any others as the config gave them. A step count or a house style that lacks one of those steps, or a pin moved onto one, is refused with a note, and the session stays as it was. To move such a colour, change its `step` in the config file. A stored session with the same problem is not shown, and storage keeps it until your first edit.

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
| `seedFamily`                                                       | one colour to a [family spec](#seed-driven-families)                                                            |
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

## Development

```sh
npm run typecheck     # tsc, no emit
npm test              # vitest
npm run check         # typecheck + test + lint
npm run format:check  # prettier on the code, which CI runs too
npm run build         # emit the library to dist/
npm run demo          # run examples/run.ts -> out/
```

The files in `examples/`:

- `brand.config.json`: three families, two with named colours and aliases, and no curves. The one to try templates on.
- `palette.config.json` and `palette.config.mjs`: the same kind of palette as JSON and as a module that calls `seedFamily`.
- `sardegna.config.json` and `sardegna.template.json`: [the worked example](#a-worked-example-palette-sardegna).
- `run.ts`: the library without the CLI, which `npm run demo` runs.

## License

MIT
