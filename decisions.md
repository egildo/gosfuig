# gosfuig — Decisions

> **Audience:** contributors and agents who ask why gosfuig is shaped as it is. For the present shape, see the [specs](./specs.md) and the [reference](./reference.md).

This is the archive of the package's design. Each entry is dated. Entries are added to and never rewritten.

The file begins on 25 December 2026. Until then house kept gosfuig's entries, in `.reference/plans/workspace/`. The first entry below is copied whole from `plan-2026-12-25-answers-built.md` there, so its first line speaks of that page. The two after it are older, and say briefly what still holds.

## gosfuig: the note says when a dull color turns a gray ramp

gosfuig has no `decisions.md`, so its entry is here.

A color with less than 0.01 chroma was never reported for its hue, because its hue barely shows. In a gray family everything is that dull, so a warm pin turned a cool gray warm and the note said nothing. Now the note names such a color, with the sentence it already uses for a hue conflict: "the color at 700 pulls the ramp hue by +170° — it may belong on another step".

It does so only when the ramp visibly takes the color's hue: at least one step with no color of its own has a hue nearer to that color's than to the family's, and is 0.01 or more away, in OKLab, from the same step at the family's hue. The 0.01 is `MINOR_CHROMA_LOSS`, the line the notes already draw for chroma that shows; `STRAIN_HUE`, 12°, still says from which pull a hue conflict is named. Where two colors stand beside a step, the one that turns it more is named: by its chroma, its pull and how near it is. A near-black such as `#231f20` near the dark end of a family of peak chroma 0.1 or more goes unreported, since the steps beside it stay nearer to the family's hue. In a muted family of peak chroma 0.05 it is reported at some hues, where the steps beside it do take its hue.

A visible turn of less than half of the way stays silent. In a gray of peak chroma 0.01, a warm pin at 500 turns step 400 by 81° without a note.

Rejected: degrees alone, because a ramp close to an exact gray can turn 170° and nobody sees it; and counting whether more than half of the ramp turned, because a ramp that turns up to the next pin and stops there went unreported.

`Swatch` has one new field, `turn`: the degrees the named colors turned that step away from the hue curve. No palette changes.

Found in review: the notes threw "Reduce of empty array" on a family with no pins that had been saved to JSON by 0.5.0, since its steps have no `turn`. Such a family is read again, without the new remark. Three tests were added: that one, one for two dull colors that each turn the steps near them, and one for a more colorful color standing beside the one that turns the ramp.

Also in gosfuig: the command leaves by its exit code instead of `process.exit`, which could cut its output short, and the help says what `--template`, `--emit-template` and `--strict` do.

## Ruled: the file wins, a pin's hue counts by its chroma, and `flat` is gone (24 December 2026)

**Status:** built in 0.5.0, but for 29a.

**Where it comes from.** Rulings 25a, 26b, 27c, 28a and 29a of house's `.reference/plans/workspace/plan-2026-12-23-rulings.md`, and answers 1a and 2a of `plan-2026-12-24-questions.md`. What was built, broken and measured is in `plan-2026-12-24-rulings-built.md`. Answer 8a is the entry above.

- **25a. The file wins.** The studio always reads a config's `families`. Its own block under `$extensions` adds only what a family cannot say, such as "chroma is auto". After a load, the note names the families the studio cannot show as the file gives them. Not chosen: refusing such files.
- **26b. A pin's hue counts by its chroma.** A pin weighs by its own chroma, and a free end by the family's highest. There is no threshold and no option. Not chosen: a chroma below which a pin does not pull.
- **1a. Between two dull pins the family's own hue counts too**, by the chroma the two lack. It goes further than the words of 26b, and is confirmed. Without it, white and a near-black turned a blue family pink. The cost: with those two pins, 1390 of 2000 families pass the contract, against 1853 in 0.4.0.
- **27c. The template `flat` is removed.** It failed the contract at every hue tried. Not chosen: a wider ramp, which would have changed the colours of the palettes that use it.
- **28a. A house style keeps the chroma** when two families or more all state the same one.
- **2a. A palette of one family saves no chroma** in its house style, because the number may be one brand's.
- **29a. npm publishes only what is on `main`.** Ruled, and not in force: the workflow waits on the branch `r12-publish`, until npm trusts the environment it runs in.

## Decided in review: where a name is refused, and how a step is read (23 December 2026)

**Status:** built in 0.4.0.

**Where it comes from.** The section on gosfuig in house's `.reference/plans/workspace/review-2026-12-23.md`, which also lists the faults that were fixed.

- **The export refuses a repeated family name, and the validator does not.** The studio wrote such files up to 0.3.0, and must be able to open one to repair the name.
- **The studio's check of a session leaves family names out.** A rename is stored half typed, and refusing the session would cost the work it holds.
- **Save refuses what the command line would refuse**, with the engine's message.
- **A number is always an index, and a string that is a step's name is always the name.** Past 50 steps the two ranges overlap. A string of digits that names no step is read as an index.
- **The emitted tree is a plain object.** `Object.create(null)` would carry every name, but `tokens.hasOwnProperty()` and `String(tokens)` throw on it. The one name a plain object cannot hold, `__proto__`, is refused.
- **Only an edit writes to the studio's storage.** A stored session that cannot be shown is not overwritten by opening the page.

## Ruled: a gray ramp that turns by less than half of the way gets no note (25 December 2026)

**Status:** ruled. The code does so since 0.5.1, and does not change.

**Where it comes from.** Answer 14a of house's `.reference/plans/workspace/plan-2026-12-25-questions.md`. It confirms what the first entry above left as it was.

A dull colour is named for its hue only when a step beside it comes nearer to the colour's hue than to the family's. A smaller turn stays silent, even one that shows. In a gray family at hue 260 with a peak chroma of 0.01, a colour of chroma 0.009 at hue 70, pinned at 500, turns step 400 by 81° of the 170° between the two. There is no note.

**Why.** Such a ramp is still nearer to its family's hue than to the colour's. More notes would say little.

**Not chosen:** a note for the smaller turn too.

The [reference](./reference.md#when-colours-disagree) says it with the same example.

## Ruled: the README is split, and gosfuig has its own decisions (25 December 2026)

**Status:** done.

**Where it comes from.** Answer 12a of the same page.

The README had some 7,400 words and did four jobs. It is now what gosfuig is, the install, the quickstart, and where the rest is. The [guide](./guide.md) has the tasks, the [reference](./reference.md) the command line, the config file and the library, and the [specs](./specs.md) how the ramp is routed. The text was moved, not rewritten.

As in the other packages, npm gets the README alone. Its links are full addresses on Codeberg, so they work on npm's page too.

**Not chosen:** leaving it whole.

## Released: 0.5.2 (25 December 2026)

The entries of 25 December 2026 above that no earlier release holds are in this version.
