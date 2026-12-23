<p align="center">
  <img src="https://sketchi.app/icon.svg" alt="Sketchi" width="112" height="112" />
</p>

<h1 align="center">Sketchi CLI</h1>

<p align="center">
  <strong>Typed, deterministic diagrams from your terminal.</strong><br />
  Create, inspect, revise, and export local flowcharts, mindmaps, sequence diagrams, timelines, charts, state machines, Gantt charts, ER diagrams, class diagrams, org charts, Venn diagrams, journey maps, Sankey diagrams, wireframes, and quadrant charts—or turn one prompt into validated, editable Excalidraw.
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/sketchi"><img alt="npm version" src="https://img.shields.io/npm/v/sketchi?logo=npm&color=CB3837" /></a>
  <a href="https://sketchi.app/"><img alt="Sketchi website" src="https://img.shields.io/badge/sketchi.app-live-765264" /></a>
  <a href="https://github.com/shpitdev/sketchi/blob/main/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2F855A" /></a>
</p>

Sketchi stores canonical diagram documents and authoritative Excalidraw artifacts
under `~/.sketchi/diagrams`. Its manual and recovery workflows stay local;
generation, Universal Canvas compilation, icon drawing, and encrypted snapshot exchange are explicit,
credential-free network commands.

## Install

Use the noninteractive installer to install the npm package and configure
completions for a detected Zsh, Bash, or Fish shell:

```sh
curl -fsSL https://raw.githubusercontent.com/shpitdev/sketchi/main/install.sh | sh
```

Or install directly from npm:

```sh
npm install -g sketchi
sketchi --version
```

Sketchi requires Node.js 24.13.0 or newer.

## Generate a PNG from a prompt

`generate` sends one prompt to Sketchi's public generation API, validates and
persists the editable result, then writes `<generated-id>.png` in the current
directory:

```sh
sketchi generate

# Direct and noninteractive:
sketchi generate --prompt "Map release approval with pass and revise branches"
```

With no `--prompt`, Sketchi opens a short wizard only when both standard input
and standard output are human terminals, output is text, and CI is absent. It
asks for prompt text, flowchart (the default), mind map, sequence diagram, timeline, chart, state machine, Gantt chart, ER diagram, class diagram, org chart, Venn diagram, journey map, Sankey diagram, wireframe, or quadrant chart, and where to save the
PNG. The choices are the current directory, a `diagrams/` folder under exactly
the directory where Sketchi was run, or a custom path with the same semantics as
`--dest`. Sketchi does not inspect Git, and it creates `diagrams/` only after
generation succeeds. An explicit `--type` or file `--dest` presets and skips
that wizard question. Explicit `--format png` may proceed; another format or
`--dest -` requires `--prompt` because the interactive wizard writes PNG files.

Scripts, pipes, redirected streams, CI, and `--output json` never prompt or
block. They must pass `--prompt`; omitting it retains the deterministic usage
error. Passing `--prompt` is always direct and noninteractive.
`--type` accepts only flowchart, mindmap, sequence, timeline, chart, state-machine, gantt, er, class, org-chart, venn, journey, sankey, wireframe, or quadrant and is authoritative.
Without it, the generation model selects one of those from the request; a
request for any other kind of diagram gets the closest of those.

The PNG is rendered locally from the returned validated artifacts and is not
written back into the record. Choose another artifact or destination explicitly:

```sh
sketchi generate --prompt "Organize launch readiness" --type mindmap --format excalidraw --dest launch.excalidraw

sketchi generate --prompt "Show Browser calling API and API returning success" --type sequence --dest request-sequence.png
sketchi generate --prompt "Map release approval" --dest - > release.png
sketchi generate --prompt "Map release approval" --output json
```

`--format` accepts `png`, `svg`, `excalidraw`, or `scene`; their default names are
`<id>.png`, `<id>.svg`, `<id>.excalidraw`, and `<id>.scene.json`. With `--dest -`, stdout
contains artifact bytes only and the text or JSON status envelope moves to
stderr.

A successful generate prints the title and type, where the file went, and the id:

```text
Checkout flow (flowchart)
Saved     checkout-flow.png
Copied    to clipboard, paste anywhere
Id        checkout-flow
```

When stdout is not a terminal, as when an agent runs it, a final `Hint` row says to
display the saved PNG as an inline Markdown image. `--output json` keeps everything
else: the full record, the generation model and provider, and export details.

### Clipboard

After writing a PNG file, `generate` copies the image to the desktop clipboard so
you can paste it straight into a doc, chat, or issue. It uses `wl-copy` on Wayland
(install `wl-clipboard`), `xclip` on X11, `osascript` on macOS, and PowerShell on
Windows; Sketchi adds no native dependency. The copy happens whenever a desktop
clipboard is available, including when an agent runs the CLI with piped output.
It is skipped in CI, for `--dest -`, for `--format svg|excalidraw|scene`, and with
`--no-copy`, and nothing is printed when the session has no desktop clipboard.
If the copy fails, one line says why; the file is still saved and the exit code
does not change. JSON output adds `"clipboard": {"copied": true}` or
`{"copied": false, "reason": "..."}`.

Set `SKETCHI_CLIPBOARD_COMMAND` to a command that reads a PNG on standard input to
use a clipboard Sketchi does not detect, or to `off` to never copy.

Copy any stored diagram again, rendering its PNG on demand:

```sh
sketchi copy            # the newest diagram
sketchi copy release    # by id or unique id prefix
```

macOS and Windows clipboard support is unit-tested but not yet verified on
those systems.

## Revise a diagram with a request

`revise` changes a stored diagram the way you describe it. It sends the diagram's
document and your request to the same generate API, keeps the complete revised
diagram as the record's next revision, and writes its PNG:

```sh
sketchi revise checkout --prompt "Add a fraud check before payment"
sketchi revise latest --prompt "Rename Ship to Ship order and drop the manual review"
sketchi revise latest --prompt "Show it as a sequence diagram" --type sequence
```

Colors and shapes a prompt asks for, in `generate` or `revise` ("draw the
reject path in red", "make the gate a purple diamond"), are drawn as one more
revision on top, the way `sketchi patch` draws them; the revision before stays
unstyled and restorable.

The diagram keeps its id and family unless `--type` names another, and
everything the request doesn't mention stays as it was. `sketchi restore ID
--revision N` brings back the earlier revision. If the diagram changes while
the request runs, `revise` keeps that change and exits 6 instead of replacing
it. Patched, detached and canvas records refuse `revise`, as they refuse `edit`. `--format`, `--dest`,
`--no-copy`, the clipboard and `--output json` work as they do for `generate`.

## Find past diagrams

`list` shows the newest diagrams first with id, title, type, and how long ago
each was created. Add words to search titles, ids, and the prompts that generated
them:

```sh
sketchi list
sketchi list checkout
sketchi list --type sequence --limit 5
```

Text output shows 20 diagrams and says how many older ones it hid. `--output json`
returns every match as an array in the same newest-first order, adding `createdAt`,
`updatedAt`, and `prompt` when known. Records made before Sketchi stored creation
times sort by when they last changed.

Every command that takes a diagram id also accepts `latest` for the newest
diagram, or any unique prefix of an id. An unknown id suggests the closest ones:

```sh
sketchi show latest
sketchi export check --format png --dest checkout.png
```

`show` prints a summary: title, type, id, when it was created, its prompt,
revisions, and where it is stored. Add `--document` for the canonical document;
`show --output json` always includes it.

## Build a Universal CanvasSpec

`canvas` sends an already-authored, typed CanvasSpec to Sketchi's public
create-canvas API, validates the response, preserves the normalized scene and
editable Excalidraw artifact in the local store, and exports PNG by default:

```sh
sketchi canvas --file canvas.json --output json
printf '%s' "$CANVAS_SPEC" | sketchi canvas --file - --format excalidraw --dest canvas.excalidraw
```

The input is the CanvasSpec object itself—not a request wrapper and not raw
Excalidraw JSON. The command never prompts, so files and piped stdin are safe for
agents and scripts. `--format` and `--dest` have the same behavior as `generate`.
The endpoint defaults to
`https://playground.sketchi.app/api/v1/canvases/create`; use `--endpoint URL` or
`SKETCHI_CANVAS_ENDPOINT` only for preview and local testing. The existing
`create` command remains the separate, strictly offline command for accepted
flowchart, mindmap, sequence, timeline, chart, state-machine, gantt, er, class, org-chart, venn, journey, sankey, wireframe, and quadrant documents.

## Draw a logo as a hand-drawn icon

`icon draw` sends a logo (SVG, PNG, JPEG or WebP) and its name to Sketchi's
public icon service and writes the hand-drawn icon: an `.excalidrawlib` with one
library item, PNG previews at node size and four times that, and the recipe:

```sh
sketchi icon draw acme.svg --name "Acme"
sketchi icon draw logos/ --dest icons --publish
```

A folder draws every logo file directly in it, names each after its file, and
adds one `<folder>.excalidrawlib` pack. Each icon reports whether a judge from
another model family picked it out of four look-alike logos at 28 px; one it did
not is still written. `--publish` adds each icon to the public community set at
icons.sketchi.app. The service is unauthenticated and limits each client to a few
draws a minute (the CLI waits out a short limit) and everyone to a daily budget.
Use `--endpoint URL` or `SKETCHI_ICON_DRAW_ENDPOINT`, and
`SKETCHI_COMMUNITY_ENDPOINT`, only for preview and local testing.

## Create and work with a diagram offline

Create a canonical flowchart from inline JSON:

```sh
sketchi create --json '{"type":"flowchart","spec":{"id":"release-flow","title":"Release approval","nodes":{"start":"Change proposed","review":"Review evidence","end":"Release approved"},"edges":[["start","review"],["review","end"]]}}'
```

Add `"curved": true` to a flowchart's spec to draw its lines as curves along the
routes square lines take.

Inspect it, replace it with another complete canonical document, change one
step by id, and list the local store:

```sh
sketchi show release-flow

sketchi edit release-flow --json '{"type":"flowchart","spec":{"id":"release-flow","title":"Release approval revised","nodes":{"start":"Change proposed","review":"Review complete evidence","end":"Release approved"},"edges":[["start","review"],["review","end"]]}}'

sketchi edit release-flow --json '{"edits":[{"op":"set","nodes":{"review":{"color":"blue"}}}]}'

sketchi list
```

A flowchart changes only through `edit`: a complete document, or `{"edits":[...]}`
that insert, set, connect, or disconnect steps by id or label.
`sketchi show ID --document` prints the ids.

Every other family, canvases included, changes its drawing with `patch`. Create
a mindmap and color one topic:

```sh
sketchi create --json '{"type":"mindmap","spec":{"id":"launch-map","title":"Launch plan","root":{"label":"Launch","children":[{"label":"Product"},{"label":"Operations"}]}}}'

sketchi patch launch-map --json '{"operations":[{"op":"setStyle","selector":{"labels":["Product"]},"style":{"fillColor":"#dbeafe","strokeColor":"#2563eb","textColor":"#1e3a8a"}}]}'
```

`patch` reuses Sketchi's semantic selectors and operations (`setStyle`,
`setDefaultStyle`, `setShape`, `translate`, `replaceText`, and
`rerouteEdges`) without exposing raw Excalidraw mutation. It is fully offline,
preserves the prior full revision, retains `document.json` unchanged as
provenance, and makes `scene.json` authoritative.
A patch of only `replaceText` operations that rename mindmap topics, org-chart
names, or sequence participants and messages is the exception: it changes
`document.json` and lays the diagram out again, so a longer label fits and the
record stays canonical.
Patched records report `authority: "patched"` and
`documentAuthoritative: false`; restore a canonical revision before using
`edit` again.

Export the stored editable artifact:

```sh
sketchi export release-flow --format excalidraw --dest release-flow.excalidraw
```

Or render a PNG or an SVG directly from the stored scene and Excalidraw artifacts:

```sh
sketchi export release-flow --format png --dest release-flow.png
sketchi export release-flow --format svg --dest release-flow.svg
```

Rendering is deterministic and fully local. Sketchi draws the same strokes
Excalidraw does, with bundled Excalifont, Cascadia Code and Liberation Sans
files and a bundled WASM rasterizer for PNG; it does not start a browser or use the network. An SVG carries the
fonts it needs, so it looks the same wherever it opens. The rendered image is
export-only and is not added to the diagram record.

Every command also supports `--output json` for a stable machine-readable
result envelope. Export status always uses stderr. `export --dest -` writes
only artifact bytes to stdout; a PNG file export also includes one generic
inline-Markdown display hint for calling agents. Its destination is enclosed
in CommonMark angle brackets so local paths containing spaces remain valid.

## Share, pull, and restore browser edits

Create an immutable encrypted Excalidraw snapshot link from the record's current
authoritative artifact:

```sh
sketchi share release-flow
sketchi share release-flow --open --output json
```

The URL is a bearer secret: anyone who receives the complete URL can decrypt the
snapshot. Encryption hides the drawing from the storage service, but the service
can observe connection metadata, timing, and ciphertext size. Retention is
uncontrolled and may be indefinite; Sketchi cannot revoke or delete a link.
`--open` is opt-in, discloses the URL to the local opener and browser history,
and reports only whether the OS accepted the request—not whether a visible
window opened.

Browser edits do not update an existing link. In Excalidraw choose
**Save to… → Export to Link**, then pull the newly exported link:

```sh
sketchi pull release-flow --link 'https://excalidraw.com/#json=ID,KEY'
printf '%s\n' 'https://excalidraw.com/#json=ID,KEY' | sketchi pull release-flow --link -
```

The linked drawing has no trusted Sketchi identity and may be unrelated to
`release-flow`. A successful pull preserves the complete prior record under
`revisions/`.

`sketchi share` marks each element with the diagram and revision it came from.
When the record is a canonical flowchart and the drawing was shared from its
current revision, pull reads the changes as flowchart edits: relabeled steps and
arrows, notes, lane changes, added or deleted steps and arrows, and moved steps.
If those edits account for every change, pull applies them, rebuilds, and the
record stays canonical, so `edit` and `revise` keep working. A moved step keeps
its new position through later edits. An unchanged drawing adds no revision. See
[Flowchart edits from Excalidraw](https://github.com/shpitdev/sketchi/blob/main/docs/flowchart-excalidraw.md) for what
the reader recognizes.

Otherwise pull makes `diagram.excalidraw` the sole authoritative artifact. `show` and `list` then
report `authority: "detached"` and `documentAuthoritative: false`; retained `document.json` and
`scene.json` are provenance only. Detached `edit` refuses, scene export is
unavailable, and on-demand PNG or SVG renders directly from `diagram.excalidraw` using
its background without a stale canonical title. This happens for changes edits
cannot carry (colors, fonts, alignment, resizing, rotation, reshaped arrows, moved
arrow labels, reordering, loose shapes or text), for drawings shared from an older
revision or another diagram, and for records that were not canonical flowcharts.

Recover any retained full snapshot through the strictly offline CLI:

```sh
sketchi restore release-flow --revision 1
```

Restore archives the displaced current state first, does not consume the chosen
snapshot, and advances revision numbering monotonically. New edit/pull/restore
history uses full `revisions/000001/` authority snapshots; legacy
`revisions/000001.json` document revisions remain restorable on canonical
records.

Share/pull v1 supports exactly `rectangle`, `ellipse`, `diamond`, `arrow`,
`line`, `freedraw`, and `text`. Text must use Excalifont `fontFamily` id `5`.
Images, non-empty `files`, frames, embeddables, iframes, external resources,
custom fonts, libraries, and unknown element types are rejected. Compatibility
is pinned to Excalidraw `e6ae6bf` and excalidraw-store `76de642`; both commands
use the unofficial `json.excalidraw.com` API without retries.

The enforced v1 bounds are a 4 KiB bearer link, 2 MiB encrypted body, 16 MiB
inflated contents, 10,000 elements, and JSON depth 64. Before any raster
allocation, Sketchi also limits each element dimension to 16,000 units, each
canvas dimension to 16,000 units, canvas area to 25,165,824 square units, and the
final PNG to 25,165,824 pixels and 16,384 pixels a side. Share enforces its compressed-output budget
while streaming and reserves framing plus encryption overhead before encryption.
Pull requires exactly one literal root
`https://excalidraw.com/#json=ID,KEY` or
`https://www.excalidraw.com/#json=ID,KEY` URL (or one such URL through stdin);
userinfo, ports, query strings, alternate spellings, and repeated `--link`
flags are rejected.

## Shell completions

The installer configures completions automatically. For a direct npm install,
generate the script for your shell and source the dedicated file:

Zsh initializes its completion system before loading Sketchi:

```zsh
mkdir -p ~/.sketchi/completions
sketchi --completions zsh > ~/.sketchi/completions/sketchi.zsh
autoload -Uz compinit
(( ${+functions[compdef]} )) || compinit
source ~/.sketchi/completions/sketchi.zsh
```

For Bash:

```bash
mkdir -p ~/.sketchi/completions
sketchi --completions bash > ~/.sketchi/completions/sketchi.bash
if [ "${BASH_VERSINFO[0]:-0}" -ge 4 ]; then
  source ~/.sketchi/completions/sketchi.bash
fi
```

Generated Bash completions require Bash 4 or newer. The installer silently
skips them on the stock macOS Bash 3.2. Bash login shells may not read
`.bashrc`, so `.bash_profile` may need to source `.bashrc` for completions to be
available.

For Fish:

```fish
mkdir -p ~/.sketchi/completions
sketchi --completions fish > ~/.sketchi/completions/sketchi.fish
source ~/.sketchi/completions/sketchi.fish
```

## For AI agents

The deterministic commands—`create`, `patch`, `show`, `edit`, `list`,
`export`, and `restore`—are fully offline and require no credentials, account,
browser, model, or MCP server. They, and `copy`, never send stored records
to a provider.
Agents can use
`--output json`, complete noninteractive input through `--json` or `--file`, and
raw artifact output through `export --dest -` without prompts.

Agents must pass `--prompt` to `generate`. Interactive prompting is restricted
to human text TTYs and is never enabled by JSON output, pipes, redirects, or CI.

After writing a PNG file, `generate` and `export` give agents a hint to display
that path as an inline Markdown image for the user: a `Hint` row in generate's
text output when stdout is not a terminal, `export.hint` in generate's JSON, and
`hint:` in export's status. When generate reports `Copied`, the user can also
paste the image themselves.

The six network commands are `generate`, `revise`, `canvas`, `icon draw`,
`share`, and `pull`. They remain credential-free; each makes one HTTPS
request (`icon draw` one per logo, and one more per logo with `--publish`). Share
is randomized by its key and IV; pull depends on remote availability and
untrusted input, so neither belongs to determinism claims.

## License

Sketchi CLI's own code is MIT-licensed. The published package also bundles
resvg-wasm, Excalifont, Cascadia Code, Liberation Sans, and code ported from Excalidraw and its drawing
libraries under their respective licenses; see
the included `THIRD_PARTY_NOTICES` file for copyright, license, and source
availability details.

## Help

```sh
sketchi --help
sketchi docs
sketchi create --help
sketchi patch --help
sketchi generate --help
sketchi canvas --help
sketchi share --help
sketchi pull --help
sketchi restore --help
```

The root screen is deliberately progressive: it leads with `generate`, one
copyable prompt, and the few commands used to continue working with a diagram.
`sketchi docs` is the complete command and automation map; targeted
`COMMAND --help` pages retain every flag and example. Interactive terminals get
the Sketchi pencil lockup and restrained brand color. Pipes, `NO_COLOR`, and
JSON output remain plain and contain no ANSI control sequences.

`sketchi docs TYPE` prints one family's fields and rules and a complete example
to pass to `sketchi create`, for any of the types `--type` accepts.

Source and issue tracking live in the
[Sketchi repository](https://github.com/shpitdev/sketchi).

See the [changelog](https://github.com/shpitdev/sketchi/blob/main/apps/cli/CHANGELOG.md)
for everything that changed, or browse published versions on
[GitHub Releases](https://github.com/shpitdev/sketchi/releases).
