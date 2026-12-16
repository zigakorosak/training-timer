# Training Timer

Live at [zigakorosak.com/workout/](https://www.zigakorosak.com/workout/)
(the URL kept its old name, so installed copies and the deploy keep working).

A one-button workout timer. **Start workout** starts timing exercise; each
tap after that saves the time and switches between exercise and rest.
**Done** saves the last time; then **Download CSV** saves them all
(`#, phase, start, seconds, duration` plus a total row) and
**New workout** starts over.

**Program mode** (the switch at the top): upload a program written in the
[training tracker](https://github.com/zigakorosak/training-tracker) syntax
(`docs/syntax.md` there), pick a session and week, and the timer walks
through it set by set, with the rests the program prescribes:

- Rest per line `r90s`, else the `###` session heading, the `##` meso
  heading, the preamble `rest:`, else 120 s.
- Supersets (`A.` lines) go round by round; between their exercises only a
  rest written on the line counts (otherwise straight on), and the round's
  rest comes from the last line.
- `e90s` / `every 1min` (EMOM): each set starts on the clock; with `all` the
  whole round shares a slot. `?x … cap8min` (AMRAP): open rounds, no default
  rest between them, the group ends at the cap. `?x` alone: open sets, "End
  group" to move on.
- Rest-pause `2xmyo10(r20s)`: activation set, mini-set rests (15 s
  default), "Set done" ends it.
- Timed sets (`3x45s`, `4x4min`) count down and end on their own; rests count
  down and the next set starts on its own, with a beep and a buzz.
- Week (`x/x/x/d`, `x4`, waves `3x5/4x3`, `@70%/+5%`): the week's sets and
  loads; deload weeks cut sets by the preamble's `deload` (default half),
  except `nodeload`.

Loads are shown as written (`@80%`, `@bw+10`; a per-set list `@70%,75%,80%` shows each set its own); working weights from logs
aren't resolved. The program is kept in the browser, so it's uploaded once;
after a session the next one in the rotation is picked. **Download CSV**
lists every set and rest with its planned rest.

The parser (`src/program/parse.js`) is a JavaScript port of the tracker's
Kotlin `LineParser.kt` / `parseProgram`, cut down to what timing needs;
`plan.js` follows its `Resolver.kt` for rests, deloads and waves. `npm test`
checks it against the tracker's example programs (`scripts/fixtures/`).

Vanilla JS + [Vite](https://vite.dev/), fully static. Keeps the screen
awake while a workout runs (where the browser supports it).

Installable as an app (Add to Home Screen / Install app): opens full
screen without the browser bar. `public/manifest.webmanifest` and the icons
in `public/`; `icon-maskable.svg` is the source of the maskable and Apple
icons, the others are rendered from `public/favicon.svg`.

Works offline: `public/sw.js` caches the page and its assets. The page is
fetched network-first (3 s timeout), so an online launch — installed or not
— always gets the latest deploy. Bump `CACHE` in `sw.js` only when the
icons, favicon or manifest change.

```sh
npm install
npm run dev      # local dev server
npm run build    # → dist/, deployed to /workout/
npm test         # program parser, rests and timing
```
