# gosfuig — Specifications

> **Audience:** developers and contributors. How to use gosfuig is in the [guide](./guide.md), and what it takes and gives in the [reference](./reference.md). The rulings are in [decisions.md](./decisions.md).

## Contents

- [The path through the named colours](#the-path-through-the-named-colours)
- [A known defect of the default curves](#a-known-defect-of-the-default-curves)

## The path through the named colours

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

## A known defect of the default curves

> **Known defect, deliberately not fixed here.** With the shipped defaults the lightest step clamps at **49 of 72 hues**, by up to 0.0157: `defaultChroma`'s floor of C 0.025 sits above what L 0.98 — `defaultLightness`'s `max` — can hold, which is only 0.0093–0.113 depending on hue. The fix is to the defaults (a floor near 0.009, or a `max` near 0.95 where 0.0236 is reachable), and it would move the lightest step of every existing palette. It is pinned by a characterization test rather than papered over.
