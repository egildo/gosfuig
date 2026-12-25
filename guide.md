# gosfuig — User guide

> How to do each task with gosfuig. To install it and make a first palette, start with the [README](./README.md). Every option, field and export is in the [reference](./reference.md).

## Contents

- [Pin the colours a brand owns](#pin-the-colours-a-brand-owns)
  - [Give a colour an alias](#give-a-colour-an-alias)
- [Start from one colour](#start-from-one-colour)
- [Reuse a house style](#reuse-a-house-style)
  - [Save and load a template](#save-and-load-a-template)
- [Edit a palette in the studio](#edit-a-palette-in-the-studio)
- [Read the tokens in other tools](#read-the-tokens-in-other-tools)
- [A worked example: Palette Sardegna](#a-worked-example-palette-sardegna)

## Pin the colours a brand owns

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

With another hue the ramp bends away from it to reach the colour, and the run goes on: only a note [reports the pull](./reference.md#when-colours-disagree), and only from 12° up. [`seedFamily`](#start-from-one-colour) reads the hue for you in a `.js` config, and so does "from color" in the studio.

**`step` is a name or an index.** A name is a string (`"500"`), and a number is always a 0-based index (`6`), so the number `500` is refused. A string of digits that names no step (`"6"`) is an index too.

**Omit `step` and the engine places the colour** on the free step where the ramp's own lightness already comes closest — the placement that pulls the curve least. `locks` still works as the terse form (`{ "700": "#1d4ed8" }`) and desugars into the same thing, without a name.

How the ramp is routed through the colours, and how much each one turns its hue, is in the [specs](./specs.md#the-path-through-the-named-colours).

### Give a colour an alias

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

[`export.aliases`](./reference.md#shaping-the-emitted-tree) picks another form.

> This is the one thing the export layer does that isn't pure reshape: an alias is a token that wasn't in the ramp. It stays at the root rather than nesting under a group, which keeps it an alias rather than the beginning of a semantic hierarchy.

## Start from one colour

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

`seedFamily` returns a `FamilySpec`, so it drops straight into a palette's `families` array. `colorName` and `colorAlias` give the seed a name and an [alias](#give-a-colour-an-alias), and `lightness` and `chroma` set those curves yourself.

Two seeds get special treatment. A gray, black or white seed has no hue, so it makes a neutral family with no chroma at any step. A light, vivid seed near the light end, where the chroma bump is nearly flat, would need an absurd peak to pass through it; the peak is capped at the most chroma sRGB holds at the seed's hue, and the routing makes up the rest at the seed's step.

## Reuse a house style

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

### Save and load a template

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

The [reference](./reference.md#templates) has the fields, what a save writes, and the built-in templates.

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

## Edit a palette in the studio

An interactive browser front-end lives in `src/studio`. It is not in the npm package, so run it from a clone:

```sh
npm ci
npm run dev          # dev server
npm run studio:build # or one HTML file, dist-studio/index.html, that opens from disk
```

Each family has a hue source — **from color** (a base-color picker drives the hue and, by default, the chroma) or **free hue** (a hue slider, with no pinned color). A "from color" family also carries a **color name** and a **token alias**, so the brand fact and the token identifier are authored where you can see the ramp react. A per-family curves panel exposes lightness, chroma shape, and hue torsion, and the ▦ button opens the family's contrast grid; a palette-wide control sets the step count, from 5 to 16.

A sticky bar at the top holds everything you reach for repeatedly: the pass count, the **house style** picker, add family, save/load config, reset, and export tokens. The controls stay in one row at every width and scroll sideways rather than wrap, because a sticky element that changes height makes the page jump. A note under them says what a load, a save or a refused change did.

A saved session is a [config file](./reference.md#what-the-studio-keeps-in-it), which the CLI takes as it is. The export panel opens on sRGB, and its toggle takes the place of the config's `colorSpace`, while the CLI writes OKLCH unless told otherwise. When the export is refused, the panel shows the reason and offers no copy or download.

**Save** refuses a session whose file the CLI would refuse, such as one with an unnamed family or with two families of one name, and a note says why. The session is also kept in `localStorage`, with the palette's name and its `export` block, so a reload doesn't discard an afternoon of slider work; **reset** clears it back to the demo palette.

The studio edits one colour per family, and carries any others as the config gave them. A step count or a house style that lacks one of those steps, or a pin moved onto one, is refused with a note, and the session stays as it was. To move such a colour, change its `step` in the config file. A stored session with the same problem is not shown, and storage keeps it until your first edit.

## Read the tokens in other tools

`tokens.json` is an ordinary DTCG token file, so any reader of that format takes it. The rest of [Toghen](https://codeberg.org/Toghen/house) does: `npx @toghen/query --tokens tokens/tokens.json check` looks it over, and `load()` of `@toghen/lib` takes it first in a list, with your own files after it, as in [Start from token files](https://codeberg.org/Toghen/lib/src/branch/main/guide.md#start-from-token-files).

## A worked example: Palette Sardegna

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
