# gosfuig

The palette generator of [Toghen](https://codeberg.org/Toghen/house), a design-tokens toolkit: perceptual (OKLCH), with contrast validation and W3C design-token export. It works on its own, and needs nothing else of Toghen.

Describe a color family declaratively — or hand it a single brand color — and gosfuig resolves it into an even, gamut-safe ramp of named steps, checks the accessibility contract (WCAG 2.1 + APCA), and emits [DTCG](https://tr.designtokens.org/format/) design tokens.

- **Perceptual by construction.** All math runs in OKLCH, where lightness, chroma, and hue are independent and perceptually even. Every color that leaves the engine is gamut-mapped into sRGB by reducing chroma, preserving L and H.
- **Your brand colors → full families.** Declare the colors a branding book already gives you and the ramp is built as a path through them — routed in lightness, chroma _and_ hue, so a pinned color is a waypoint rather than a spike. Several per family is normal.
- **Contrast is a first-class output.** Both WCAG 2.1 ratios and APCA Lc (the score of the contrast model drafted for WCAG 3), plus a "contract": the darkest steps must be readable (WCAG AA) on the lightest.
- **Tokens, not screenshots.** Export to the DTCG color format with an OKLCH definition and a hex fallback.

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

It writes `tokens/tokens.json`, the design tokens, and `tokens/dashboard.html`, a page to open in a browser: each family's swatches and the contrast of every pair. The first line under the heading is [the contract](https://codeberg.org/Toghen/gosfuig/src/branch/main/reference.md#the-contract), the second what [sRGB could not hold](https://codeberg.org/Toghen/gosfuig/src/branch/main/reference.md#fidelity-what-the-engine-could-not-deliver). `hue` is the colour's own: [how to find it](https://codeberg.org/Toghen/gosfuig/src/branch/main/guide.md#pin-the-colours-a-brand-owns).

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

[The library](https://codeberg.org/Toghen/gosfuig/src/branch/main/reference.md#the-library) says what a family and a swatch hold.

## Documentation

- **[guide.md](https://codeberg.org/Toghen/gosfuig/src/branch/main/guide.md)**: named colours, one colour to a family, house styles, the studio, a worked example
- **[reference.md](https://codeberg.org/Toghen/gosfuig/src/branch/main/reference.md)**: the command line, the config file, the contract, the notes, the export, and every function of the library
- **[specs.md](https://codeberg.org/Toghen/gosfuig/src/branch/main/specs.md)**: how the ramp is routed through its colours and why, and a known defect
- **[decisions.md](https://codeberg.org/Toghen/gosfuig/src/branch/main/decisions.md)**: the dated rulings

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
- `sardegna.config.json` and `sardegna.template.json`: [the worked example](https://codeberg.org/Toghen/gosfuig/src/branch/main/guide.md#a-worked-example-palette-sardegna).
- `run.ts`: the library without the CLI, which `npm run demo` runs.

## License

MIT. See [LICENSE](https://codeberg.org/Toghen/gosfuig/src/branch/main/LICENSE).
