# MORPHE in Blood (trial)

Parts of [MORPHE](https://github.com/EmilioYared/morphe), a local learning app that turns sources into lessons on a
shared prerequisite tree, written again in [Blood](https://github.com/anomalyco/blood). Each part is a small program
that MORPHE's Python pipeline calls, with Python's version kept as the fallback:

- `neutral/`: finds a concept's neutral references (Wikipedia, Wikibooks, language references, specifications,
  encyclopedias) and reads their text, politely (one request a second per site, shared across processes).
- `web/` and `graph/`: an experimental frontend (http://localhost:3170): a Blood server reading MORPHE's tree, and the
  tree's layout compiled to WebAssembly for the page.
- `claude/`: one turn with Claude through the signed-in `claude` CLI, every tool off, in a clean context.
- `tree/`: places a unit's concepts on the prerequisite tree, folds concepts that share a reference, and checks it, writing
  the tree exactly as Python does.

Build: `blood build -o neutral.exe` in `neutral/`, `blood build -o tree.exe` in `tree/` (Blood 0.0.25; paths are set
for the author's machine in `fetch.blood` and `main.blood`). Licensed under PolyForm Noncommercial 1.0.0.

A trial, started 2026-12-27: is MORPHE faster to change when Claude writes it in [Blood](https://github.com/anomalyco/blood)
(pre-alpha) instead of Python? Not the AI inside the app: the code we write together. Parts move one at a time, behind
the same boundary the app already uses: a command that prints JSON (`pyJson(...)` in `apps/web/src/lib/pipeline.ts`).
See `docs/research/README.md` for why.

## Setup (this machine)

- Blood 0.0.25 in `D:\Apps\Blood` (official release, SHA-256 checked; user `PATH`).
- LLVM 23.1.7 in `D:\Apps\LLVM\clang+llvm-23.1.7-x86_64-pc-windows-msvc` (user `PATH`, `BLOOD_CC`).
- Blood's cache in `D:\cache\blood` (`BLOOD_CACHE_DIR`); Visual Studio Build Tools 2026 was already here.
- Windows is experimental for Blood; so far it built, tested and ran everything.

## Pieces

| Piece | Replaces | State |
|---|---|---|
| `claude/` | `claude_cli.complete` and `common.extract_json` (one model turn, the object in its reply) | **In use** (2026-12-27): planning's `prereq.ask` calls `claude-ask.exe`; Python's call for a local model, tools, or a failure |
| `tree/` | `prereq.check`, `prereq.fold_same_ref`, and the planner's placing (`_Place.place` and `commit`) | **In use** for `fold` and placing (2026-12-27); `check` ported, not wired (in-process Python is faster than starting a program for it) |
| `neutral/` | `services/ingest/pipeline/neutral.py` (the neutral-source readers) | **In use** (2026-12-27): `neutral.py` calls `neutral.exe` for `options` and `fetch`; Python's readers are the fallback (`MORPHE_BLOOD=0` to force them) |

## The trial log

**neutral, step 1: Wikipedia search** (`neutral.exe "Binary heap"` prints the candidates as JSON).

| Round | What happened | Time |
|---|---|---|
| 1 | Refused: an error type named without its package; the message gave the fix (`http.InvalidHeader`) | 1.4 s |
| 2 | Refused: `+` does not join strings, character literals need a type; both messages said what to write | 17.9 s |
| 3 | (a broken patch of mine changed nothing, then) two tests pass; the stub test fails | 7.3 s |
| 4 | The stub matches an exact path, not an address: fixed; all three tests pass, the unchanged two from cache | 6.4 s |

- Fix rounds: 3, all from not knowing the language yet (string joining, literal types, the stub's API). None was a
  logic error; every one was caught before running, with the fix named in the message.
- A test round takes 1.4 to 18 seconds (first contact with a file is the slow one); a cached test costs nothing.
- Building the program: 14 s. It is 1.8 MB.
- Speed, three live searches: Blood 0.35 to 0.48 s each, Python 0.55 to 0.68 s (mostly the network; Python's start-up
  is the difference). Same results as Python's search.

**neutral, step 2: the whole of `neutral.py`** (8 readers: MediaWiki, Sphinx inventories, index pages, POSIX, arXiv,
the Stanford Encyclopedia, title-addressed sites, MDN; the shared polite queue; the disk cache; HTML to text; the same
command line and JSON as `neutral.options`). About 900 lines in 5 files (`text`, `fetch`, `registry`, `readers`,
`main`), 10 tests.

| Stage | Rounds | What the rounds were |
|---|---|---|
| Text helpers | 4 | wrap-around syntax (`wrapping_mul`), `.to_str` vs `.clone`, no `.to_u64` on a `u64`; then one real bug (a blank line left at the end), found by a test |
| Registry, queue, readers, command (tests) | 4 | no named error sets in Blood; a closure that captures cannot be stored; a list cannot hold borrowed views; a map must own its key |
| The whole package (`blood check`) | 4 | `try` wraps one failure type (`let x: Option<T> = try ...` drops several); array literals have no `.contains`; a borrowed address escaping a loop (a real ownership catch) |
| Comparison with Python | 1 fix round | found 3 real bugs, below; after the fix all tests passed at once |

Bugs the comparison found:
- **Byte slicing inside a character** (an accent, a typographic quote) stopped the program with `utf8_boundary` and the
  line named; Python would have carried on with mangled text. Fixed by copying whole characters.
- **`_` split names**, so POSIX never saw `pthread_cond_timedwait`. Fixed.
- **A wiki's "too busy" reply** (status 200, `{"error": {"code": "cirrussearch-too-busy-error"}}`) was cached as if it
  were results. **Python had the same bug**: it explains the `search failed: 'query'` lines of the Inria run, and 30 such
  replies were sitting in Python's cache, each costing a concept its Wikipedia or Wikibooks candidates. Fixed in both
  (never cached, asked again after a pause) and the caches cleaned.

Results, 7 concepts across every reader: **38 of 41 candidates identical, the same count in every case**; the 3
differences are single Wikipedia search results (Python's from an older cache, Blood's from today).

Speed, warm caches: **Blood 0.01 to 0.06 s per concept, Python 0.21 to 0.29 s** (Python's start-up and imports). Cold,
both are bound by the network and the one-request-a-second politeness. Building: 9 to 24 s; a test round after a small
change: 3 to 7 s, unchanged tests from cache.

**So far.** Every error was caught before running and named its fix; the fix rounds were about not knowing Blood yet
(they shrank as the port went on: the last stage needed one). The ownership and failure rules caught two things Python
lets through silently (a value escaping its scope; text cut inside a character). The cost is real: about 12 rounds of
language learning for 900 lines, and the `--probe` helpers in `main.blood` that debugging needed (Blood has no REPL).

**neutral, step 3: wired into the pipeline.** `neutral.options` and `neutral.fetch` run `neutral.exe` (a `--fetch SOURCE
TITLE URL` mode was added), one run at a time, falling back to Python's readers if it fails; `MORPHE_BLOOD=0` forces
Python. The polite queue is now shared **across processes and both languages**: each site's last request time sits in
`knowledge/tree/pages/neutral-blood/.throttle/<site>`, read and written by Blood's `wait_turn` and Python's, so four
pipeline workers can never add up to more than one request a second to a site again. Text is decoded leniently
(`from_utf8_lossy`), as Python does, for pages in ISO-8859-1 (the POSIX specification). This change type-checked on the
first try. Through the pipeline: `options` 0.04 s, `fetch` 0.02 s with warm caches; `wiki_pick` (planning's reference
step) picks through it.

**tree: `check` and `fold`** (`blood/tree`, about 450 lines in 3 files, 3 tests). `tree.exe check` lists the tree's
problems; `tree.exe fold` merges nodes sharing a neutral reference and writes `tree.json` **byte for byte as Python's
`prereq.save` does** (a writer matching `json.dumps(indent=1, sort_keys=True, ensure_ascii=False)` and Windows line
ends), so either language can write after the other. Python keeps the tree's lock and passes which concepts are held
(that reads the sittings). `prereq.fold_same_ref` calls it, with Python's fold as the fallback.

| Round | What happened | Time |
|---|---|---|
| 1 | Refused, 3 places: a borrowed JSON value passed where an owned one was wanted (`.to_owned()`); `main` reads the environment without saying so | 0.4 s |
| 2 | Refused: `main` also writes output and reads files without saying so; no `.iter()` on a list | 0.2 s |
| 3 | Refused: reading a file can also fail as malformed text | 0.2 s |
| 4 | Checked; 2 of 3 tests pass, the third had the wrong line ends in its own expected text | 3 s |

Compared with Python on the real tree (523 nodes, 811 KB), all on the first try: the writer reproduces the file byte for
byte; `check` gives the same 6 problems; `fold`, on a copy where 4 pairs were made to share references (with a held
node and a would-be self-loop), folded the same 4 and wrote an identical file. The port found real data problems: the
tree has **6 cycles** (Mutex and Condition variable needing each other, Binary heap and Heap property, Deadlock and
Dining philosophers...), which nothing in planning reports today. Build 4 s; a check round 0.2 to 0.5 s.

**claude: the model call** (`blood/claude`, about 250 lines, 3 tests), the first layer of the planner's port. The same
clean call as Python's: the brief in a file, the message in a file, every tool off, an empty working folder, local
settings only, auto-memory off. Blood's process `Command` has no stdin and replaces the whole environment, so the call
goes through `cmd.exe` (`Command.win_shell`), which sets the one variable and redirects the message. 2 rounds (one
function's name, which the refusal suggested), tests passed first time. A live call through each: **the same 724
cached tokens** (only the brief: no CLAUDE.md, memory or tools rode along), the same JSON extraction, no temporary
files left. `prereq.ask` uses it, so every planning call goes through Blood.

Next for the planner: the placing step (`_Place.place` and `commit`: by id, by name, by shared reference, or a new
node), then the embedding of nearby concepts (Ollama), then the orchestration with its four workers.

**Selective from here (2026-12-27).** A full port would be about 95,000 lines of Blood for a backend that is mostly prompts
and JSON, where the checker cannot speed up the real loop (change a prompt, run it, read the model). So Blood takes the
deterministic data code (the tree and its file, the readers, integrity, placing) and new performance-sensitive work;
prompt orchestration stays in Python.

**tree: placing** (`tree.exe place --request FILE`, about 400 lines, 1 test). The planner's deterministic heart: a
unit's concepts become nodes by id, by name, by a Wikidata item or reference shared with a node (a facet when named
differently), or a new node carrying its reference; joined names no article carries, and names with no reference, are
the unit's terms. A request places groups in order (units, or one level of prerequisites) and writes once: new nodes,
facets, the units' records, the edges. Python's `_Place.settle` sends it, holding the lock, with Python's place and
commit as the fallback; `plan_units` uses it for both stages. 2 rounds (three stored loop values needing `.clone()`),
the test passed first time, and the comparison with Python (every path: id, name, Wikidata hit, shared reference, new
node, joined and article-less terms, a repeated name, presets, a level of prerequisites, a new node reused by the next
unit) gave **the same answers and a byte-identical tree on the first try**. The planner's port stops here: its
orchestration is prompts, which stay in Python.

**Frontend experiment: the tree** (`web/`, `graph/`, 2026-12-27). Philos's dark ground and vibrant palette, set in
blood-lang.org's manner (lowercase condensed-mono heads, wide dark space, pill and segmented controls, thin bars). A Blood
HTTP server (`web.exe`, port 3170) serves the page and `/api/tree` (a compact view of `knowledge/tree/tree.json`,
read-only, 0.22 s); the layout runs in the browser from `graph.wasm` (30 KB): cycles found (Tarjan), levels from the
ground up, crossings reduced by eight barycentre sweeps, and the walk of what a concept rests on or is built into.
On the real tree: **0.9 ms** for 523 concepts on 17 levels, 0.1 ms for a walk. The page is plain HTML, CSS and one
script on a canvas, no build step: edit, reload. Colour means something: cyan what the selected concept rests on, yellow
what is built on it, green known, red diamonds the concepts on cycles, violet and pink the two sources. Console line at
the foot (a concept's name, or fit, ground, known, src NAME, clear). Rounds: graph 2 (an untyped float), server 1 (it
checked first time).

Build: `blood build --release -o web.exe` in `web/`, and in `graph/`:
`blood build graph --release --target wasm32-unknown-unknown --emit cdylib -o ../web/static/graph.wasm`.

**The tree page, second look (2026-12-27).** Rebuilt after studying blood-lang.org's front page in the browser: an
editorial label column at the left (UPPERCASE condensed heads, lowercase copy, one coloured link with ↗), ink-stamped
chips for the words that matter, tabs with a brush-stroke underline, halftone bars over hatched tracks, a ▸ prompt
line, faint grain and one glow, and the tree drawn like their dependency diagram: concepts as words, thin hand-drawn
curves rising from what a concept rests on, the selected concept in a stamped chip, the live path in rough colour. Our
palette, not their red: each colour still means one thing.

**Third look: light, not markers (2026-12-27).** After saving their whole front page (`design-reference/`, kept out
of git) and studying it closely: restraint (white and grey at rest, colour only where something is happening),
graphics made of light (dithered halftone halos, four-point sparkles, dotted streaks with a travelling pulse), solid
chips torn at the ends like tape (no holes), bars that dither into the dark over a hatched track, a worn but solid
wordmark, Fragment Mono for the copy. The tree is a dithered starfield whose brightness is how much is built on a
concept; selecting one tapes its name above a sparkle, raises its prerequisites as cyan streaks and what is built on it
as yellow, and a line under the picture says what it shows.

**Writing the tree from the page: "i know these" (2026-12-27).** `tree.exe known IDS on|off` takes the tree's lock
itself (the same folder lock as `prereq.Lock`, two-hour stale rule, about a minute's wait), stamps `known[id]` with
Python's `now()` format or removes it, and writes the file as Python does; compared with `prereq.set_known` on copies
(a group with one already known, then one taken back): identical bytes, the lock always released, a wrong id writes
nothing. The server's `POST /api/known` runs it. On the page: "i know it" / "take it back" in a concept's column, "i
know these N" on each ground-up level, "everything up to here" on a path. Tested on the real tree: marked, checked,
taken back, and the file's SHA-256 was the same as before. Rounds: tree 4 (an untyped `.None`; `std.tasks` needs a
scheduler, the clock sleeps alone; a `try` on something that cannot fail), server 1. One page bug found in the browser:
an absent `disabled` written as the text "null" still disables a button.

**A concept's page: the specimen plate (2026-12-27).** `GET /api/concept/{id}` (Blood, checked first time) gives the
lesson's text (the stand-in or lesson unit the concept is anchored to, cut from the library's `book.md` by its
`partition.json` lines), the facets with their definitions, the units that rest on it, and the reference's text
through `neutral.exe --fetch` (cached pages at once). The page ("its page" tab, "open its page", or `page`): a plate
after their engraved moon, where each element means something: the concept as a lit, dithered sphere; its facets as
craters named by leader lines (click one: a crosshair, and its definition below); what it rests on along a ground line
beneath; the most-used of what is built on it rising above (seven a side, "and N more"). Then editorial sections: the
lesson in a reading column, the reference as a specimen card, the units that use it by source, the facets in words.

**A big chunk of the app (2026-12-27).** The page became an app with addresses (`#/`, `#/source/<name>`,
`#/unit/<name>/<unit>`, `#/tree`, `#/concept/<id>`) and four new Blood endpoints (`library.blood`): `/api/library`
(every source on the shelves and every source registered in the tutor's state, such as Codexion, with where it stands
in the four stages; 0.25 s for 43 sources, a sitting's "ended" read by a quick look rather than a parse), `/api/source`
(units, each with its sitting, your note, and what it rests on), `/api/unit` (the unit's text from book.md, your note,
its sitting), and `POST /api/note` (your notes, the same files as Alt+N in the app, written beside then moved into
place). Screens: home (the four stages as benchmark rows, what to pick up, the library shelf by shelf with stage marks),
a source (a core sample: every unit a slice as long as its text, green taught, yellow a sitting made, hatched
untouched, a cyan line where it is planned on the tree, a dot for your note; then chapters and units), and a unit (the
text in a reading column, your notes beside it with ctrl+s, what it is built on, previous and next). Rounds: 4 (a
global slice of strings, a stored closure, a kept loop value). The note was tested on a real unit and removed after.

**Philos, as a theme (2026-12-27).** `web/static/philos.css`, after the app's `philos.css`: the faint 24px grid, thin
white lines, yellow capitals in Bricolage Grotesque, Inter for reading, JetBrains Mono for labels, sections as panels
with numbered heads (FIG. n), the four stages as Philos's funnel cards with coloured top strips and arrows, flat chips
with a coloured top edge, solid 4px bars (the page draws them instead of the dithered ones), solid yellow and green
actions, and the console line at the foot with the breadcrumbs (morphe › source › unit). Picked at the top right
("theme blood · philos") or from the console (`theme philos`), remembered in the browser; it switches without a
reload. The drawings (the tree, the plate, the core sample) are kept in both themes. Also: lessons now render tables,
and list items that run onto further lines.

**Philos, ported: phase 1 (2026-12-27).** The interim skin was dropped for a real port, detail for detail, of the app's
Philos frontend. Method: the app's own compiled stylesheet (globals, n.css, the stages, philos.css; 650 KB) and the
font files it names are vendored by `web/vendor-philos.sh` (from the app's dev server), and `web/static/philos.js` builds
the same markup with the same class names as Philos's React components; each screen is checked against captures of the
real Philos (`design-reference/philos/`, kept out of git). Phase 1: the frame, the console (breadcrumbs, the list of
commands, stages, units, sources and places with Philos's scoring, Ctrl+K, / and :, Shift+1-5, Tab), home (the funnel,
review, pick up, today), and today itself (the app's component: the day's list a page at a time, sizes, carrying over,
the pager, the 12-week grid). Server (`philos.blood`, checked first time): the source index by the app's rules
(listSources with its title filters, factsOf, withProgress with the partition's staleness, endedUnits; 31 sources,
stages 31/2/1/0, Codexion 14/18, as the app), the cards due and notes kept, and today's files (`today/<date>.json`,
add, toggle, remove, rename, resize, carry). Pixel diff against the real home: 0.053% of pixels differ, all of them the
mouse pointer and compression. Switching: `philos` in the Blood console, `blood` in Philos's (where the app has
`stationery`), remembered in the browser. Not yet: the index takes 2.8 s (the app caches it); the other places say they
come in later phases.

**Philos, phase 2: every source (2026-12-27).** SourceBrowser ported: the search (a kind as a word filters, stage:
too), the sort, the count, the kind and stage chips with their counts, the list drawn 40 px rows at a time (only the
rows in view, a screen either side), arrows and Enter, the query kept in the address. Pixel diff against the real list
at the same size: 72 pixels below the top bar (compression); the top bar differs only because the timing reads "0 ms"
(the port searches in the browser) where the app's server reads "163 ms", so the box ends a little later. The index is
now kept for three minutes as the app keeps it (`philos_index` with a shared cache in the server's layer).
