# @sketchi/cli

## 0.45.0

### Minor Changes

- [#1034](https://github.com/shpitdev/sketchi/pull/1034) [`2209896`](https://github.com/shpitdev/sketchi/commit/2209896b727f60cbe14859348fd757b07b0abb1f) Thanks [@anandpant](https://github.com/anandpant)! - `sketchi generate`, `revise`, `canvas` and `export` accept `--format svg`. SVG files render locally and carry the fonts they need. PNGs are now drawn by Sketchi itself rather than by a bundled Excalidraw, and mono and sans text keep their own fonts. In files from `--format excalidraw` and canvases from `sketchi share`, arrow labels are attached to their arrows, so they stay editable and follow when you move a shape in Excalidraw; a label with no clear place on its arrow stays beside it.

## 0.44.0

### Minor Changes

- [#1018](https://github.com/shpitdev/sketchi/pull/1018) [`6e295c9`](https://github.com/shpitdev/sketchi/commit/6e295c90180439782f54e4402cfc75a70374a4c3) Thanks [@anandpant](https://github.com/anandpant)! - `sketchi pull` keeps a flowchart record canonical when the canvas was shared from the record's current revision and flowchart edits account for every change on it. Moved steps keep their new positions through later edits, and an unchanged canvas adds no revision. Styling, resizing, reshaped arrows, loose shapes and canvases from older revisions still detach the record. `sketchi share` now marks each element with the diagram and revision it came from.

## 0.43.0

### Minor Changes

- [#1001](https://github.com/shpitdev/sketchi/pull/1001) [`1cc5efe`](https://github.com/shpitdev/sketchi/commit/1cc5efe2a18926b5fb646c4e855953398827f2c2) Thanks [@anandpant](https://github.com/anandpant)! - `sketchi docs TYPE` prints one diagram type's fields, rules and a complete example document that `sketchi create` accepts.

## 0.42.5

### Patch Changes

- [#925](https://github.com/shpitdev/sketchi/pull/925) [`a5876b5`](https://github.com/shpitdev/sketchi/commit/a5876b5b76b8f5abb65a1788562b78b1e00b27bd) Thanks [@anandpant](https://github.com/anandpant)! - `sketchi docs`, `sketchi canvas --help` and the `revise` hint for canvas records now say what the commands accept: `create` and `edit` take a canonical document of any family, `patch` changes every record but a flowchart, and a canvas changes with `patch`, not `edit`. `sketchi docs` and `sketchi patch --help` no longer mention a stored `diagram.png`, and an export that cannot read its source artifacts no longer calls them stored PNG artifacts: records never store a PNG, and export renders one on demand.

## 0.42.4

### Patch Changes

- [#865](https://github.com/shpitdev/sketchi/pull/865) [`6141113`](https://github.com/shpitdev/sketchi/commit/6141113908e464ff56b00c3abed925fc9a6d4a89) Thanks [@anandpant](https://github.com/anandpant)! - `sketchi generate` and `sketchi revise` now fail on HTTP 421 instead of silently resending a paid generation request.

- [#862](https://github.com/shpitdev/sketchi/pull/862) [`4f19fe3`](https://github.com/shpitdev/sketchi/commit/4f19fe3376e2717e9c9f1211bf7ae097e665233b) Thanks [@anandpant](https://github.com/anandpant)! - `sketchi icon draw` sends each paid draw request once. An HTTP 421 from the server can no longer make Node resend the request body and pay for a second draw; the command still retries only a refused-for-capacity 429 with a short `Retry-After`. Requests and responses follow the same contract Studio serves.

## 0.42.3

### Patch Changes

- [#796](https://github.com/shpitdev/sketchi/pull/796) [`11cd8e3`](https://github.com/shpitdev/sketchi/commit/11cd8e391948ff650b43a7a3a98bf77a2e54a854) Thanks [@anandpant](https://github.com/anandpant)! - Keep the words in hand-drawn icons inside the shapes that frame them: AWS database instances and brand marks whose word ran over its frame now draw it smaller or nudged inward, and new icon drawings are held to the same fit.

## 0.42.2

### Patch Changes

- [#792](https://github.com/shpitdev/sketchi/pull/792) [`c517d0c`](https://github.com/shpitdev/sketchi/commit/c517d0c22976aa80ec658728e2da6912ab5f5f5c) Thanks [@anandpant](https://github.com/anandpant)! - `sketchi --help` describes Sketchi in the same words as sketchi.app: Excalidraw diagrams from a description.

## 0.42.1

### Patch Changes

- [#783](https://github.com/shpitdev/sketchi/pull/783) [`694976a`](https://github.com/shpitdev/sketchi/commit/694976a3a889befa26fee4695c0cbe687368c5d0) Thanks [@anandpant](https://github.com/anandpant)! - Refresh the icon provider with ten product marks and hand-drawn versions. Recognize qualified product names without branding everyday phrases such as “plaid shirt” or “honeycomb layout”.

## 0.42.0

### Minor Changes

- [#781](https://github.com/shpitdev/sketchi/pull/781) [`3e460fc`](https://github.com/shpitdev/sketchi/commit/3e460fcbc4d0fe2d67a0b24a7e3ee4103da6b27e) Thanks [@anandpant](https://github.com/anandpant)! - About 430 more brand logos are in the catalog and draw by hand: data and streaming platforms (Kafka, Airflow, Spark, Flink, Trino, DuckDB, CockroachDB, PlanetScale, Elasticsearch), delivery and platform tools (Helm, Argo, Istio, Envoy, Consul, GitHub Actions), observability (Splunk, PagerDuty, Logstash), messaging and SaaS (Discord, Zoom, WhatsApp, Telegram, Mailgun, Confluence), payments (Stripe, PayPal, Square, Adyen) and CDNs (Fastly, Akamai), plus the real Jupyter and RStudio marks. A label names a brand that is also an English word only when it names the product: "Temporal worker" and "Helm chart" draw Temporal and Helm, while "Temporal data" and "Zoom in" draw nothing.

## 0.41.0

### Minor Changes

- [#779](https://github.com/shpitdev/sketchi/pull/779) [`411ae32`](https://github.com/shpitdev/sketchi/commit/411ae32e081e2af9f9fce52a1c3c47b1b24f63f7) Thanks [@anandpant](https://github.com/anandpant)! - Databricks product icons (Unity Catalog, Delta Lake, Databricks SQL, Lakeflow, MLflow and about 60 more) and Snowflake's product and reference-architecture icons (warehouses, dynamic and Iceberg tables, Snowpark, Cortex, roles, policies) are in the catalog and draw by hand, Snowflake's in its brand colors. A label names one only when it names the product ("Unity Catalog", "Snowflake dynamic table"); plain words such as "Notebooks", "Workspace" or "Task" still draw nothing. The CLI now carries its bundled node-logo SVGs compressed, so the package stays small as the catalog grows.

## 0.40.0

### Minor Changes

- [#774](https://github.com/shpitdev/sketchi/pull/774) [`4e156ff`](https://github.com/shpitdev/sketchi/commit/4e156fffb2e584391cd2a1403703b1d65ea0602d) Thanks [@anandpant](https://github.com/anandpant)! - Google Cloud's per-product icons (BigQuery's console set, Pub/Sub, Dataflow, Cloud Functions and about 200 more) are now the "Google Cloud Products" collection and draw by hand in Google's colors, in a new Google Cloud pack. A product in both of Google's sets ships once, as its current icon; its other slug still resolves to it. A node labelled with one everyday word such as "Batch" or "Home" no longer takes the Google Cloud mark of that name.

## 0.39.3

### Patch Changes

- [#772](https://github.com/shpitdev/sketchi/pull/772) [`00e33fc`](https://github.com/shpitdev/sketchi/commit/00e33fc9e867ed0dc9eab80729035d60eee55b16) Thanks [@anandpant](https://github.com/anandpant)! - Improve Palantir icon contrast in light and dark Excalidraw themes, preserve interior details at small sizes, and clarify the MCP Hub and Templates marks.

## 0.39.2

### Patch Changes

- [#768](https://github.com/shpitdev/sketchi/pull/768) [`0808467`](https://github.com/shpitdev/sketchi/commit/08084679972c854f771573645337ddee2da3182d) Thanks [@anandpant](https://github.com/anandpant)! - Icon names now read as their brands do, such as GitHub, Netlify, Vite and AI21 Labs, instead of a capitalized slug. The GitHub Copilot mark that shipped twice now ships once, and its old slug resolves to it.

## 0.39.1

### Patch Changes

- [#763](https://github.com/shpitdev/sketchi/pull/763) [`c718395`](https://github.com/shpitdev/sketchi/commit/c7183955e40729d1d0a2286c95ae3d76a9ff8bf6) Thanks [@anandpant](https://github.com/anandpant)! - The icon catalog adds 105 marks: 58 brand marks (AI labs, inference and gateway providers, and Apache Camel, Solr, Drupal, Fastify, Hibernate, Lodash and others) and 47 wordmarks. Qwen, OpenRouter, Kimi, Copilot and Appwrite take their current artwork. 80 marks gain or get new hand-drawn versions, and a gray mark is no longer drawn in black. Seven Foundry marks that drew the same glyph as another product now ship once, and their old slugs resolve to that mark.

## 0.39.0

### Minor Changes

- [#760](https://github.com/shpitdev/sketchi/pull/760) [`eb71225`](https://github.com/shpitdev/sketchi/commit/eb712259f3ad4b5d8dae296e9565f0a3b4c9b452) Thanks [@anandpant](https://github.com/anandpant)! - Flowcharts can draw their lines as curves. Add `"curved": true` to a flowchart's spec in `sketchi create`, or turn it on and off with `sketchi edit ID --json '{"edits":[{"op":"set","curved":true}]}'`; `generate` draws curves when the prompt asks for them. A curve follows the route a square line takes, so it still passes through no step and runs along no other line. Flowcharts that still crossed after the usual repairs are laid out again and keep the drawing that crosses fewer lines. 890 more catalog logos now draw by hand, a node that names a product and the platform it runs on ("Next.js page on Vercel") draws the product's logo, and `sketchi icon draw` draws a one-color logo in Excalidraw's ink and paper, so it follows dark mode. A corporate, on-premises or hybrid network draws as a network zone, a node whose label names a database ("Orders DB") draws as a database, and `generate` also catches a branch that borrows a step meant for other branches when the choice is drawn as a chain of yes/no decisions.

### Patch Changes

- [#760](https://github.com/shpitdev/sketchi/pull/760) [`eb71225`](https://github.com/shpitdev/sketchi/commit/eb712259f3ad4b5d8dae296e9565f0a3b4c9b452) Thanks [@anandpant](https://github.com/anandpant)! - A flowchart line no longer cuts through a step it leaves or enters. A line moved clear of a label or a nearby step could cross its own decision's tip, the side of a start or end ellipse, or its own box on the way to its arrowhead; each line now meets its steps only along the run that attaches to them, and curved lines keep clear of those shapes too.

## 0.38.2

### Patch Changes

- [#742](https://github.com/shpitdev/sketchi/pull/742) [`f9477d7`](https://github.com/shpitdev/sketchi/commit/f9477d71cc231e37872b3d21810946d105ec98ad) Thanks [@anandpant](https://github.com/anandpant)! - A generate request that doesn't name its diagram kind is now drawn as the one kind Sketchi decides for it, instead of leaving the drawing model to choose between two or three close kinds. A plan of dated phases or workstreams draws as a Gantt chart; a history or a roadmap of events draws as a timeline. A process with checks or decisions that branch it draws as a flowchart, even when it names the systems that carry it out; messages that named participants exchange in order draw as a sequence diagram.

## 0.38.1

### Patch Changes

- [#743](https://github.com/shpitdev/sketchi/pull/743) [`d963656`](https://github.com/shpitdev/sketchi/commit/d9636568d80a31a687cb6f12c281c0cca7b6a61e) Thanks [@anandpant](https://github.com/anandpant)! - Diagram node logos that vanished on light paper, such as a white mark, now draw inverted or on a dark plate, so they read on the light canvas and in Excalidraw's dark mode.

## 0.38.0

### Minor Changes

- [#733](https://github.com/shpitdev/sketchi/pull/733) [`1050a05`](https://github.com/shpitdev/sketchi/commit/1050a05442ff424153bb27098fe047d7328219ef) Thanks [@anandpant](https://github.com/anandpant)! - `sketchi icon draw FILE --name NAME` draws a logo (SVG, PNG, JPEG or WebP) as a hand-drawn Sketchi icon through the public icon service, with no account, and writes `NAME.excalidrawlib`, `NAME.28.png`, `NAME.112.png` and `NAME.recipe.json`. A folder draws every logo in it and adds one `.excalidrawlib` pack; `--publish` adds each icon to the public community set at icons.sketchi.app with the judge's verdict.

## 0.37.1

### Patch Changes

- [#720](https://github.com/shpitdev/sketchi/pull/720) [`3f11037`](https://github.com/shpitdev/sketchi/commit/3f11037cc8d92bb121369e21f15998b5470fdaf2) Thanks [@anandpant](https://github.com/anandpant)! - `sketchi patch` refuses a flowchart and points at `sketchi edit ID --json '{"edits":[...]}'`, which changes its steps, labels, colors and shapes in the document. `generate` and `revise` no longer patch a flowchart's drawing: node colors and diamonds are in its document, and an edge color, a text color or another shape the request asks for comes back as a warning.

## 0.37.0

### Minor Changes

- [#717](https://github.com/shpitdev/sketchi/pull/717) [`4048329`](https://github.com/shpitdev/sketchi/commit/404832933d5e4d669beefa0a0903db8f4a99b74b) Thanks [@anandpant](https://github.com/anandpant)! - `sketchi edit ID --json '{"edits":[...]}'` changes a stored flowchart by node id or label, offline: insert a step into an edge, set fields (including a node's `color`), connect or disconnect edges. `revise` on a flowchart now gets only the edits from the hosted model, so the answer is as long as the change; `--output json` shows them, with the output tokens and time the revision took. Flowchart node colors are part of the document, so a colored flowchart stays editable.

## 0.36.1

### Patch Changes

- [#712](https://github.com/shpitdev/sketchi/pull/712) [`da88193`](https://github.com/shpitdev/sketchi/commit/da88193a752b389406361df1eff99a3160a9c8e6) Thanks [@anandpant](https://github.com/anandpant)! - `generate` and `revise` read flowcharts in the hosted service's new flowchart document, where each step names its swimlane or group. Earlier versions reject those flowcharts with `invalid_generated_document`, so update to keep swimlane and grouped flowcharts working.

## 0.36.0

### Minor Changes

- [#706](https://github.com/shpitdev/sketchi/pull/706) [`e5ad580`](https://github.com/shpitdev/sketchi/commit/e5ad58043068214d61a41cdfeb957f23eee621a3) Thanks [@anandpant](https://github.com/anandpant)! - Flowcharts use the flowchart document: `nodes` maps an id to its label, `edges` are `[from, to, label?]` pairs (an end may list several ids), and groups and lanes list what they `contain`. Node roles come from the edges, so nodes no longer declare a `kind`, and `"logos": true` draws the logo of each product a node label names. Documents in the old node and edge arrays are no longer read.

## 0.35.2

### Patch Changes

- [#698](https://github.com/shpitdev/sketchi/pull/698) [`5d1e57b`](https://github.com/shpitdev/sketchi/commit/5d1e57bf2ff6dd07c45166b1e71ebfea764c6529) Thanks [@anandpant](https://github.com/anandpant)! - A canvas now holds up to 5,000 elements instead of 600, so a diagram within its family's limits, such as a 40-event timeline across five lanes, no longer fails for drawing more than 600 elements. Each family keeps its own limits. A generate request whose diagram still draws too much for one canvas answers `limit_exceeded` (HTTP 413) with the element count, instead of `render_failed` (HTTP 500).

## 0.35.1

### Patch Changes

- [#692](https://github.com/shpitdev/sketchi/pull/692) [`2c7658b`](https://github.com/shpitdev/sketchi/commit/2c7658b1aa15409422b8e1b8a6bea0aeb3163cb0) Thanks [@anandpant](https://github.com/anandpant)! - A generate request that doesn't name its diagram kind now gets the rules of only the kinds it could mean, instead of every kind's. On 76 such requests, 76 came back as diagrams instead of 72, and 75 were the right kind instead of 71. Each used about 70% fewer input tokens; choosing the kind adds about 0.2 s.

## 0.35.0

### Minor Changes

- [#662](https://github.com/shpitdev/sketchi/pull/662) [`bd3ffef`](https://github.com/shpitdev/sketchi/commit/bd3ffef112b5de9076c8ff2b112077628cc207c4) Thanks [@anandpant](https://github.com/anandpant)! - Add `sketchi revise <id> --prompt "..."`, which changes a stored diagram as the request describes and keeps the result as the record's next revision.

- [#664](https://github.com/shpitdev/sketchi/pull/664) [`6af7c26`](https://github.com/shpitdev/sketchi/commit/6af7c26406bb0b1f818451ec06c0455e2881cb35) Thanks [@anandpant](https://github.com/anandpant)! - `generate` and `revise` draw the colors and shapes a prompt asks for ("draw the reject path in red") as one more revision on top of the diagram, the way `sketchi patch` does.

## 0.34.4

### Patch Changes

- [#677](https://github.com/shpitdev/sketchi/pull/677) [`b9c5c6b`](https://github.com/shpitdev/sketchi/commit/b9c5c6b3fe2e8ebfa4b1f3bacd5e99abb786b245) Thanks [@anandpant](https://github.com/anandpant)! - Flowchart branches that converge on the same steps no longer turn on or beside each other. Where one line bent or ended on another, as a "no" branch and a neighboring "yes" branch did in the gap between two checks, a reader could follow one into the other's target; such lines now take separate lanes and cross cleanly, and neighboring checks get the room for it.

## 0.34.3

### Patch Changes

- [#675](https://github.com/shpitdev/sketchi/pull/675) [`c3408c9`](https://github.com/shpitdev/sketchi/commit/c3408c956bdef78b1f58f81a7022d64b63ee70a7) Thanks [@anandpant](https://github.com/anandpant)! - A flowchart wrapped into columns whose text still reads small on a screen now tightens the gaps between its steps, where that makes the drawing shorter without routing worse. The 60-step process that wrapped to 3445 by 3130 now draws 1889 by 2554, its text about a third larger at a screen's size and its converging branches no longer crossing.

## 0.34.2

### Patch Changes

- [#670](https://github.com/shpitdev/sketchi/pull/670) [`0145e83`](https://github.com/shpitdev/sketchi/commit/0145e83e8d525e81f33b03d24a6a4ff46900b934) Thanks [@anandpant](https://github.com/anandpant)! - Large ER diagrams read cleanly at size: no relationship runs along or beside a table it doesn't join, a key row holding many ends always grows so each end meets its own line, and lines out of one table run a row apart instead of detouring around the diagram.

- [#671](https://github.com/shpitdev/sketchi/pull/671) [`e576758`](https://github.com/shpitdev/sketchi/commit/e576758961b178ca82330e593565f7db5b7fa205) Thanks [@anandpant](https://github.com/anandpant)! - A sequence diagram whose message labels would read too small on a screen tightens its rows and lifelines, only as far as every label, bar and header stays apart. Forty messages across ten participants now read at about 10 px on a 2000 px screen, up from 7.

## 0.34.1

### Patch Changes

- [#669](https://github.com/shpitdev/sketchi/pull/669) [`68dfb47`](https://github.com/shpitdev/sketchi/commit/68dfb47bd1e3f1d0bcf3785028a9f4b09a95b96d) Thanks [@anandpant](https://github.com/anandpant)! - A flowchart too long to read at a screen's size now wraps into columns even where branches meeting in the columns cross a few more lines, as long as the columns draw no more flaws in all than the single column. A 60-step process that exported at 1:4.6 now draws near square.

## 0.34.0

### Minor Changes

- [#661](https://github.com/shpitdev/sketchi/pull/661) [`a59c867`](https://github.com/shpitdev/sketchi/commit/a59c8676d7e119fa98eb02f8679e87493ce1aa76) Thanks [@anandpant](https://github.com/anandpant)! - `sketchi generate` handles large diagrams. It waits up to 150 seconds for the generate API, up from 90, so a big diagram that takes two model calls still arrives. A request that needs more than Sketchi can draw, or more than one model answer can hold, fails with the server's message naming that limit and exits 3, instead of a generic provider error. `--output json` reports the generation's model calls, duration and output tokens under `generation`.
  
  PNG export renders drawings up to 16,000 units a side (a 60-step flowchart is about 9,000 tall), scaling down to stay within 25,165,824 pixels and 16,384 pixels a side, the same raster budget as before.

## 0.33.0

### Minor Changes

- [#656](https://github.com/shpitdev/sketchi/pull/656) [`e85aed7`](https://github.com/shpitdev/sketchi/commit/e85aed77cf2273918d19ac438badd8f1102c01ab) Thanks [@anandpant](https://github.com/anandpant)! - `sketchi generate` copies the PNG it writes to the desktop clipboard and says so, so the image is ready to paste. It uses `wl-copy`, `xclip`, `osascript`, or PowerShell, skips CI, `--dest -`, non-PNG formats, and `--no-copy`, and a clipboard failure never changes the exit code. `SKETCHI_CLIPBOARD_COMMAND` replaces the detected tool with a command that reads the PNG on stdin, or turns copying off with `off`. JSON output adds `clipboard: { copied, reason? }`. The text result is now just the title and type, the saved path, the copy status, and the id, plus the inline-Markdown display hint when stdout is not a terminal; the model and other details stay in `--output json` and `show`.
  
  New `sketchi copy [id]` copies any stored diagram's PNG, defaulting to the newest.
  
  Finding past diagrams: records now store when they were created and, for generated diagrams, the prompt. `sketchi list` shows the newest first with relative times, searches titles, ids, and prompts with `sketchi list <words>`, and takes `--type` and `--limit`. `list --output json` keeps its array shape but is now ordered newest first instead of by id, and adds `createdAt`, `updatedAt`, and `prompt`. Every id argument accepts `latest` or a unique prefix, and an unknown id suggests the closest ones. `sketchi show` prints a summary; `--document` adds the document, and `show --output json` is unchanged apart from the new fields.

## 0.32.1

### Patch Changes

- [#654](https://github.com/shpitdev/sketchi/pull/654) [`bead216`](https://github.com/shpitdev/sketchi/commit/bead21655887c0bc123ddf6d360fcbab06a29cf0) Thanks [@anandpant](https://github.com/anandpant)! - A Sankey flow whose label only restates its value now draws the value once, and no longer pushes small flows onto a leader line.

## 0.32.0

### Minor Changes

- [#652](https://github.com/shpitdev/sketchi/pull/652) [`2fa58f1`](https://github.com/shpitdev/sketchi/commit/2fa58f15fa922612a6e42005f8f39d0e85962791) Thanks [@anandpant](https://github.com/anandpant)! - `sketchi generate` no longer has a `--model` flag and no longer names a model in its request: the server chooses the model, and the result still reports which one ran. Scripts that pass `--model` must drop it.

## 0.31.11

### Patch Changes

- [#642](https://github.com/shpitdev/sketchi/pull/642) [`b3ab947`](https://github.com/shpitdev/sketchi/commit/b3ab9475324fa6663ddd3cbc92ba48109883e07e) Thanks [@anandpant](https://github.com/anandpant)! - The error for a transition leaving a final state now says how to model a state that both ends the machine and continues.

## 0.31.10

### Patch Changes

- [#633](https://github.com/shpitdev/sketchi/pull/633) [`c137002`](https://github.com/shpitdev/sketchi/commit/c13700277d181a05e6f0b82a3186abd8d08a635d) Thanks [@anandpant](https://github.com/anandpant)! - `sketchi generate` no longer reports `unsupported_diagram_type`. The server now draws a request for any other kind of diagram as the closest supported family.

## 0.31.9

### Patch Changes

- [#628](https://github.com/shpitdev/sketchi/pull/628) [`2887948`](https://github.com/shpitdev/sketchi/commit/2887948a6a135f95fc29ac75c4a2140dd71fc657) Thanks [@anandpant](https://github.com/anandpant)! - Sankey diagrams with a middle column now build a scene every CLI command can read. Their label backgrounds used to carry an empty label, which the scene contract rejects.

## 0.31.8

### Patch Changes

- [#618](https://github.com/shpitdev/sketchi/pull/618) [`937c61d`](https://github.com/shpitdev/sketchi/commit/937c61d032b8b4bc1f83d5e6c902273534ac49bd) Thanks [@anandpant](https://github.com/anandpant)! - Bundle Effect 4.1.2. The CLI's commands, flags and output are unchanged.

## 0.31.7

### Patch Changes

- [#615](https://github.com/shpitdev/sketchi/pull/615) [`64595b9`](https://github.com/shpitdev/sketchi/commit/64595b9dc96101d90834836dff4b0b567a69fb7f) Thanks [@anandpant](https://github.com/anandpant)! - `sketchi generate --model` now reports a model the server does not support as a typed `unsupported_model` error that names the supported IDs and exits 3.

## 0.31.6

### Patch Changes

- [#612](https://github.com/shpitdev/sketchi/pull/612) [`d319d01`](https://github.com/shpitdev/sketchi/commit/d319d01b8e0cac816f56a242f841216163b947d9) Thanks [@anandpant](https://github.com/anandpant)! - Bundle pako 3.0.3 for Excalidraw share links. The CLI selects pako's classic zlib hash, so `sketchi share` produces the same encrypted payload bytes as before and `sketchi pull` reads existing links unchanged. The bundled third-party notices list pako 3.0.3.

## 0.31.5

### Patch Changes

- [#610](https://github.com/shpitdev/sketchi/pull/610) [`d453073`](https://github.com/shpitdev/sketchi/commit/d453073e4af4244680ffee8bc131facc14d15cd2) Thanks [@anandpant](https://github.com/anandpant)! - Update to Effect 4.1.1, which changes how the CLI parses and documents flags.
  
  - **Repeated flags are rejected.** Giving a single-value flag more than once, such as `--output text --output json` or `--type flowchart --type gantt`, is now a usage error (exit 2, `Expected: at most 1 value`). Previously the first value was used and later ones were ignored. Pass each flag once.
  - Usage errors keep their envelope: the first `--output` value still decides whether the error is text or the `{ ok: false, error: { code: "usage_error", message, hint } }` JSON envelope, and share links in any value stay redacted.
  - Subcommand help lists `--output` under a separate INHERITED FLAGS section.
  - `--completions` also generates PowerShell scripts (`powershell` or `pwsh`).
  - In text mode, an invalid global flag value such as `--completions nushell` prints usage help before the error, like other usage errors.

- [#610](https://github.com/shpitdev/sketchi/pull/610) [`d453073`](https://github.com/shpitdev/sketchi/commit/d453073e4af4244680ffee8bc131facc14d15cd2) Thanks [@anandpant](https://github.com/anandpant)! - Bundle linkedom 0.18.14 for headless PNG rendering. It parses CSS with @acemir/cssom instead of cssom, and the bundled third-party notices list it.

- [#610](https://github.com/shpitdev/sketchi/pull/610) [`d453073`](https://github.com/shpitdev/sketchi/commit/d453073e4af4244680ffee8bc131facc14d15cd2) Thanks [@anandpant](https://github.com/anandpant)! - Bundle pako 2.2.0 for Excalidraw share compression. Shared links keep the `pako@1` compression label and the existing format.

## 0.31.4

### Patch Changes

- [#603](https://github.com/shpitdev/sketchi/pull/603) [`e232809`](https://github.com/shpitdev/sketchi/commit/e232809bb187c780286e4f7cfe9774406f1341c2) Thanks [@anandpant](https://github.com/anandpant)! - `sketchi --help` now opens with "Editable diagrams from a prompt." instead of the "describe it. sketchi draws it." tagline, matching sketchi.app.

## 0.31.3

### Patch Changes

- [#602](https://github.com/shpitdev/sketchi/pull/602) [`33055b3`](https://github.com/shpitdev/sketchi/commit/33055b3298da1d7cc102c4ba1d28a853e0d4e1d3) Thanks [@anandpant](https://github.com/anandpant)! - Flowchart nodes can now carry the TanStack, Linux, Zustand, nano, Dolphin and AionLabs logos. Their catalog marks were over the 64 KB node-logo cap and were dropped with an `unknown_icon` warning; they are now compact vectors, and TanStack uses its official emblem instead of an embedded raster.

## 0.31.2

### Patch Changes

- [#594](https://github.com/shpitdev/sketchi/pull/594) [`4c3d745`](https://github.com/shpitdev/sketchi/commit/4c3d745bfe282382dfc999a5143942321070acbf) Thanks [@anandpant](https://github.com/anandpant)! - Two lines no longer draw as one. In incident escalation flows drawn left to right, the line from Monitoring used to step down midway and run along the fix check's "Yes" branch, one unit from it for about 500 units, into the resolution, so a reader could not tell the two apart. The polish of a line's ends now never moves a step or a port onto another line's track. Monitoring's line now drops to its own lane straight after leaving Monitoring.

## 0.31.1

### Patch Changes

- [#578](https://github.com/shpitdev/sketchi/pull/578) [`2f4bcfd`](https://github.com/shpitdev/sketchi/commit/2f4bcfd1f817de9235a19ad0683d563a74c67f48) Thanks [@anandpant](https://github.com/anandpant)! - Two routing fixes. Lines that merge into one end now nest instead of crossing or winding round it. In patient intake flows with short questions, the self-pay branch used to run down past the routine-scheduling end and round into its far side, or cross the insurance branch on the way in; it now enters the end's free side facing it. In incident escalation flows, the line from Monitoring used to cross the fix check's "Yes" branch into the resolution; both now enter its side, Monitoring's line outside the other. A swimlane diagram still longer than 2.4:1 after tightening now raises its thinnest lanes level with each other, never past its broadest lane, where that brings it within 2.4:1: the incident-response swimlane with short labels goes from 2.55:1 to 2.39:1.

## 0.31.0

### Minor Changes

- [#564](https://github.com/shpitdev/sketchi/pull/564) [`854907c`](https://github.com/shpitdev/sketchi/commit/854907c06f689d5a7a40f9a9fcfbaacc71604ad3) Thanks [@anandpant](https://github.com/anandpant)! - Add native quadrant charts: `sketchi create` builds `{ "type": "quadrant", "spec": { "title", "xAxis", "yAxis", "quadrants", "points" } }` documents offline, and `sketchi generate --type quadrant` generates them. Each axis carries a title and its low and high end labels, the four quadrants are named by corner (`topLeft`, `topRight`, `bottomLeft`, `bottomRight`), and each point's `x` and `y` run from 0 to 1. The chart draws a square plot of four tinted quadrants, every dot at its exact position, and every label clear of the others, on a leader line where the plot is crowded.

## 0.30.0

### Minor Changes

- [#562](https://github.com/shpitdev/sketchi/pull/562) [`857329a`](https://github.com/shpitdev/sketchi/commit/857329a96cdd2733b638fc155c358df361845a81) Thanks [@anandpant](https://github.com/anandpant)! - Wireframes draw navigation between screens: `target` on a button or link names the screen it opens, and the control draws an arrow to that screen's frame, routed around everything in its way. Sheets of screens now balance their rows, so four desktop screens sit two by two.

## 0.29.1

### Patch Changes

- [#568](https://github.com/shpitdev/sketchi/pull/568) [`2ef6af4`](https://github.com/shpitdev/sketchi/commit/2ef6af4955dc042b66bf53f7bd756ffb99a993dc) Thanks [@anandpant](https://github.com/anandpant)! - Sankey labels read cleanly over their bands: a middle column's node label sits on a paper-coloured backing where it rides its own bands out, and a flow value along a band's curve keeps clear of the neighbouring bands instead of sitting against one.

## 0.29.0

### Minor Changes

- [#561](https://github.com/shpitdev/sketchi/pull/561) [`f3b6715`](https://github.com/shpitdev/sketchi/commit/f3b6715607fe51a616037858e2085369548e7b33) Thanks [@anandpant](https://github.com/anandpant)! - Add native wireframes: `sketchi create` builds `{ "type": "wireframe", "spec": { "title", "screens": [{ "name", "device", "children" }] } }` documents offline, and `sketchi generate --type wireframe` generates them. Each screen draws as an Excalidraw frame the size of its device (desktop, tablet or phone), with its header, footer and sidebars in place and every component laid out for you: headings, text, buttons, form fields, toggles, tabs, navigation, tables, lists and image and chart placeholders, each a group that moves as one.

## 0.28.0

### Minor Changes

- [#558](https://github.com/shpitdev/sketchi/pull/558) [`efe8656`](https://github.com/shpitdev/sketchi/commit/efe865672651a81d15a21a8dbd75637af5752ac9) Thanks [@anandpant](https://github.com/anandpant)! - Add native Sankey diagrams: `sketchi create` builds `{ "type": "sankey", "spec": { "title", "nodes", "links", "unit" } }` documents offline, and `sketchi generate --type sankey` generates them. Each node sits one column past the longest run of flows into it and draws as a bar as tall as the larger of its inflow and outflow, labeled with its name and total; each flow draws as a band as wide as its value in its source's color, with its value written beside or on it. A flow too thin to see draws at 3 px and keeps its exact value. Cycles, self-links, repeated flows and non-positive values are rejected with repair hints.

## 0.27.0

### Minor Changes

- [#560](https://github.com/shpitdev/sketchi/pull/560) [`b0ba913`](https://github.com/shpitdev/sketchi/commit/b0ba913d1c2a1f24dd76434732c990e0fe6c6aaf) Thanks [@anandpant](https://github.com/anandpant)! - Add native user journey maps: `sketchi create` builds `{ "type": "journey", "spec": { "title", "persona", "stages" } }` documents offline, and `sketchi generate --type journey` generates them. Stages head columns across the top with each step's card under its stage, an emotion curve runs through a face per step at its 1–5 sentiment score over a dashed neutral baseline, and each stage's pain points and opportunities sit in rows beneath it. A journey too wide to read narrows its cards, then wraps into bands of whole stages with the curve running on between them.

## 0.26.0

### Minor Changes

- [#557](https://github.com/shpitdev/sketchi/pull/557) [`bc303df`](https://github.com/shpitdev/sketchi/commit/bc303df7893d8b90af88f9a5a4ffc37c30354e2d) Thanks [@anandpant](https://github.com/anandpant)! - Add native Venn diagrams: `sketchi create` builds `{ "type": "venn", "spec": { "title", "sets", "regions" } }` documents offline, and `sketchi generate --type venn` generates them. Two or three equal, overlapping translucent circles each carry their set's label outside, and each region's items (or a count) sit centred inside exactly that region; the circles grow until every region's text fits, so a crowded centre or long items never cross an outline.

## 0.25.21

### Patch Changes

- [#548](https://github.com/shpitdev/sketchi/pull/548) [`66e7d20`](https://github.com/shpitdev/sketchi/commit/66e7d20e5f01fadacc9d01be68e8ad77b9a25efd) Thanks [@anandpant](https://github.com/anandpant)! - A flowchart whose groups run in one row, or one column, too long to read now lays its groups out in rows, or columns, of whole groups. In expense approvals drawn left to right across Employee, Manager and Finance groups, the three groups used to run in one strip about 4 to 5 times wider than tall; now Employee and Manager share the first row and Finance sits just under Manager, clear of the taller Employee group beside it, about 1.8 to 2 times wider than tall. Each group keeps its frame, name and members together. The line from one row to the next steps down through the gap between the rows, never around the drawing's edge. A wrap is kept only where the drawing has no more crossings, detours or reader findings, port jogs included, than the single row. State machines and diagrams under the length threshold draw as before.

## 0.25.20

### Patch Changes

- [#543](https://github.com/shpitdev/sketchi/pull/543) [`62f0939`](https://github.com/shpitdev/sketchi/commit/62f0939e3640c8bf457133c8bf43c445ef739a66) Thanks [@anandpant](https://github.com/anandpant)! - Four routing fixes. A line that returns to a decision now rises into the decision's nearest free corner instead of winding round to its far side: in an expense flow, the receipt request's return used to go right, up and back left into the receipt check's far face, beside its "Attached" branch; it now turns once into the check's bottom corner. A line between two neighboring rows that has to step sideways across a gap too short for the step to clear both of its ends now gets a taller gap, so the step sits midway instead of jogging just before the arrowhead: in incident response flows, the line from monitoring to the resolution used to kink right above the arrowhead. And a hybrid diagram whose cloud region, wrapped beside the on-prem data center, would cross two lines once no longer stacks the data center above the cloud when moving one line's end to another side removes that crossing: the data center now stays to the left of the cloud. A line whose start sits just past the span of its target's facing side, with a free corridor between, now slides its start along its side and runs straight in: in hybrid diagrams, the sync function's line to the invoice archive used to rise over the archive's corner and hook down into its top.

## 0.25.19

### Patch Changes

- [#545](https://github.com/shpitdev/sketchi/pull/545) [`46117b7`](https://github.com/shpitdev/sketchi/commit/46117b7e7c08de8781f95e2136a20ee57e835101) Thanks [@anandpant](https://github.com/anandpant)! - The tint behind an ER key row that many relationships share is a step darker, so it still reads on low-contrast displays and at full-diagram zoom. It now meets the name band's rule, with no blank strip between them, and reaches the table's edge when the row is the last.

## 0.25.18

### Patch Changes

- [#542](https://github.com/shpitdev/sketchi/pull/542) [`c7ec82e`](https://github.com/shpitdev/sketchi/commit/c7ec82eca8157d355dd55fce20c75d3d4fad22f0) Thanks [@anandpant](https://github.com/anandpant)! - ER key rows that many relationships share now read as one highlighted row, and their lines run straighter. When a row grows to give each relationship end its own port, it grows by exactly one line for each end past the first. A light tint, a paler shade of the name band, spans the row across the table, and the field stays centred in it. Each end meets a line of its own inside the tint. Before, the field sat in a tall, blank row that read like empty fields. With the ends a full line apart, a line that is level with its partner now runs straight. In a SaaS workspace schema, the line from `organizations.id` to `subscriptions.organization_id` used to drop about 140 px below both rows and climb back. It now runs straight across.

## 0.25.17

### Patch Changes

- [#540](https://github.com/shpitdev/sketchi/pull/540) [`6fba9e9`](https://github.com/shpitdev/sketchi/commit/6fba9e976aff69334d6fef2288b8203c249cb625) Thanks [@anandpant](https://github.com/anandpant)! - ER diagrams give every relationship its own end where several lines meet one column. A table row can hold two line ends on a side with their bars or crow's feet apart; a third used to squeeze in between, so the marks ran together into one stroke and the reader could not tell which end belonged to which line. In a SaaS workspace schema, three relationships into `organizations.id` from the left merged that way. Now a row that holds more than two ends on a side grows taller, so each end has a port of its own on that row and the line still lands on the column it references. A one-row table with two ends on a side also makes room below them, clear of its corner. Lines that loop back to a table in the same column now take the port nearest the turn, which also removes the crossing the SaaS schema drew there. A table only grows when the drawing reads no worse: no more crossings, reader findings, detours or marks on labels, and no larger drawing.

## 0.25.16

### Patch Changes

- [#538](https://github.com/shpitdev/sketchi/pull/538) [`5931c23`](https://github.com/shpitdev/sketchi/commit/5931c236e19ddf820a3713e6f9fb442521c94f08) Thanks [@anandpant](https://github.com/anandpant)! - Lines meet their targets more cleanly in two ways. A bent line that alone enters a side of a box, but lands by its corner, now moves toward the middle of that side, as far as the drawing allows: in an AWS three-tier diagram, the users' requests used to drop into the load balancer beside its rounded corner, because the public subnet's name stood over the middle; they now land just past the name, near the middle of the top. A sideways step just before an arrowhead or just after a line leaves its box now moves to the middle of its run, so the line runs straight into its target: in a hybrid-cloud diagram, the sync function's lines to the orders table and the invoice archive used to step sideways right before their arrowheads. Each change is kept only when the drawing reads no worse.

## 0.25.15

### Patch Changes

- [#532](https://github.com/shpitdev/sketchi/pull/532) [`5d10605`](https://github.com/shpitdev/sketchi/commit/5d10605ab2226b6a2c28ef4dfe546442404f0c5b) Thanks [@anandpant](https://github.com/anandpant)! - Flowcharts render faster, and draw exactly as before. The router measured a branch label's size again on every route it tried; it now measures each label once. And where the crossing repair had moved a decision's branches, the branch-side choice laid out and completed the arrangement the diagram started from, which always drew the same layout again; it now skips it.

- [#533](https://github.com/shpitdev/sketchi/pull/533) [`9940367`](https://github.com/shpitdev/sketchi/commit/994036768bee8e2ff13f4a33e0faa25d2d79340c) Thanks [@anandpant](https://github.com/anandpant)! - A line no longer meets a rounded box inside its corner's curve. Where a line's end sat nearer a corner than the corner's radius, which reads as the line aiming at the corner rather than the side, it moves along the side onto the straight part, kept only when the drawing reads no worse. In a media player's state machine, the seek self-loop left and re-entered Playing on its rounded lower-left corner; it now leaves and enters on its straight sides.

## 0.25.14

### Patch Changes

- [#531](https://github.com/shpitdev/sketchi/pull/531) [`41807e1`](https://github.com/shpitdev/sketchi/commit/41807e1cf0b2efa2a4051e4d4a5f4c971173df8b) Thanks [@anandpant](https://github.com/anandpant)! - A line that passes a node it neither leaves nor enters now keeps clear of it on every run, not only the first one that came too close. In hybrid setups, the ERP's line to the VPN gateway cleared the Oracle database's side, then ran along its foot, where it read as connected to the database; it now passes under the database at the clearance lines keep from every node.

## 0.25.13

### Patch Changes

- [#524](https://github.com/shpitdev/sketchi/pull/524) [`9b76e52`](https://github.com/shpitdev/sketchi/commit/9b76e52fd3a2f015475b9be45a869cba10c6899d) Thanks [@anandpant](https://github.com/anandpant)! - A decision's branches now leave by the vertices that route them best together. Where a branch would double back around its decision, detour, dip into its target or cross a sibling branch, either as drawn or as first arranged before the crossing repair moved it, the other ways of assigning the branches to the decision's side and forward vertices are laid out, and the one with the fewest crossings, then detours and dips, then the shortest lines is kept when it draws no worse and no longer or narrower for its length. Incident flows whose severity check reaches the bridge around the fix check now draw one crossing where they drew two, and an escalation from the fix check drops straight into the bridge below it instead of swinging into its side. A line that turns over its target's corner into a side another line already enters now enters the free side it approaches, a line that dipped past a database's foot steps across midway into its near side, a line that swung around a zone's name drops in clear of it, and a short branch's label sits clear of its own arrowhead's wing.

## 0.25.12

### Patch Changes

- [#517](https://github.com/shpitdev/sketchi/pull/517) [`6a34b72`](https://github.com/shpitdev/sketchi/commit/6a34b7283ebc1063b6cd9c4c2a56c58e64c1d6b1) Thanks [@anandpant](https://github.com/anandpant)! - A swimlane diagram that reads longer than 2.3:1 along its flow now tightens. A handoff to a lane two or more away runs straight across when the lanes in between are empty in that column. Gaps between columns that lines only cross straight shrink from 90 to 56 units, and gaps that lines turn in shrink to the stubs either side of each turn. Each change is kept only when it routes no worse and no line gets longer, hooks or detours. The left-to-right incident-response swimlane goes from 2.6:1 to 2.35:1.

## 0.25.11

### Patch Changes

- [#515](https://github.com/shpitdev/sketchi/pull/515) [`14ed41c`](https://github.com/shpitdev/sketchi/commit/14ed41ccc14e5ed4eb8efff6b78bd128652dcf31) Thanks [@anandpant](https://github.com/anandpant)! - A class diagram whose export reads wider than 2.4:1 now tries a placement in which a whole hierarchy steps a row down beside another. It keeps that placement only when it draws no more crossings, reader findings, detours or hugging lines and no longer a side. A two-interface observer pattern goes from 2.6:1 to 1.3:1. A class at the end of a row with no line to another row, such as an enumeration that only an Order depends on, now sits beside its neighbor instead of past a wide empty gap.

## 0.25.10

### Patch Changes

- [#513](https://github.com/shpitdev/sketchi/pull/513) [`a0fdb78`](https://github.com/shpitdev/sketchi/commit/a0fdb784627cc582a70ef14fd45bb3c12c95ce98) Thanks [@anandpant](https://github.com/anandpant)! - In a zoned flowchart, a line into a band hanging under its source no longer hooks around the region's margin to reach a step that another step of its rank stands in front of. It leaves forward and turns back into that step's far side, while the line to the nearer step drops straight down. A zone wrap that would cross only because of how the plain router drew its lines is routed again across as few lines as possible before it is judged, so sibling zones along a left-to-right flow stay side by side more often instead of stacking.

## 0.25.9

### Patch Changes

- [#511](https://github.com/shpitdev/sketchi/pull/511) [`6bce0d7`](https://github.com/shpitdev/sketchi/commit/6bce0d74133998898a393327c91d6bfd59f430c4) Thanks [@anandpant](https://github.com/anandpant)! - A top-to-bottom flowchart that is still taller than 2.3:1 and cannot wrap draws its rank gaps tighter. A gap that lines only cross straight shrinks from 96 to 56 units; a gap that lines turn in shrinks to the stubs either side of each turn. This applies to the common shape where a decision's failure branch skips down to a shared end. The tighter layout is kept only when it routes no worse and no line gets longer, hooks or detours. A single-row timeline wider than 2.3:1 stands its labels farther out on longer stems instead of drawing a wide, shallow strip.

## 0.25.8

### Patch Changes

- [#509](https://github.com/shpitdev/sketchi/pull/509) [`40a394b`](https://github.com/shpitdev/sketchi/commit/40a394bed4f756686ee8b8f6a6f1885d200a4bf4) Thanks [@anandpant](https://github.com/anandpant)! - A flowchart or state-machine line no longer runs through another line's arrowhead, where that reads as pointing the line into the head's target. When a layout still draws one, the lines through a head are routed again after every other line, clear of arrowheads first, and in a graph of up to 24 edges every line is; the clearer layout is kept when it draws no more crossings, reader findings or crowded labels and no longer a drawing.

## 0.25.7

### Patch Changes

- [#506](https://github.com/shpitdev/sketchi/pull/506) [`7460cf2`](https://github.com/shpitdev/sketchi/commit/7460cf29433ddc557a6165c6f5941278e373391f) Thanks [@anandpant](https://github.com/anandpant)! - Gantt dependency arrows no longer hook back where a straight route exists. An arrow passing a bar that ends just short of a milestone drops straight onto the diamond's edge. A second arrival that would loop around its successor shares the first arrival's last run into one arrowhead. An arrow forced around a bar clears it by half a bar height instead of tracing its edge, then runs back to its successor's start. A chart keeps these routes only when they cross no more often and read no worse than the earlier routing.

## 0.25.6

### Patch Changes

- [#504](https://github.com/shpitdev/sketchi/pull/504) [`a0cf902`](https://github.com/shpitdev/sketchi/commit/a0cf9020ad87e17a8df5e251dfc1777d11cde281) Thanks [@anandpant](https://github.com/anandpant)! - A composite state with no initial entry now starts in its first listed regular substate. The build returns a non-blocking warning naming the composite and chosen substate; an explicit initial still takes precedence and invalid entries are rejected.

## 0.25.5

### Patch Changes

- [#500](https://github.com/shpitdev/sketchi/pull/500) [`a6f8e10`](https://github.com/shpitdev/sketchi/commit/a6f8e107ec1b3b9b6fd09a66820a82b7828cd910) Thanks [@anandpant](https://github.com/anandpant)! - A long flowchart that wraps into rows or columns now carries its flow from one band to the next through the gap between them: the line leaves the band's last step by the side facing the next band, runs along the gap and steps into the next band's first step, instead of running around both outer margins. A decision opening the next band is entered by its side vertex, its branches leaving by the other two. Where that route would add a crossing or a reader finding, the line runs around the end of the band it leaves, or around both ends as before. A transition or edge label that only a frame crowds, rather than another line, no longer slides out past the drawing and widens it.

## 0.25.4

### Patch Changes

- [#495](https://github.com/shpitdev/sketchi/pull/495) [`85f8783`](https://github.com/shpitdev/sketchi/commit/85f87834f094547541a46660c67474008515c234) Thanks [@anandpant](https://github.com/anandpant)! - Flowchart node descriptions now draw: each one is a smaller, muted subtitle under its node's label, inside the node, wrapped at whole words and grouped with the node in Excalidraw. A long description widens its node, up to a bound, so it fits in two lines; past three lines at that width it still draws in full and the build returns a `label_too_long` warning. Nodes without descriptions render exactly as before.

## 0.25.3

### Patch Changes

- [#496](https://github.com/shpitdev/sketchi/pull/496) [`311bd55`](https://github.com/shpitdev/sketchi/commit/311bd5590d683b7e819f797927945476e90dc92c) Thanks [@anandpant](https://github.com/anandpant)! - Transition and flowchart edge labels stay nearer their own line than any other. When another transition's run passes closer to a label than the label's own line, that run moves clear of it, but only where the move adds no crossings or reader findings. Text beside a vertical line now aligns toward that line, so it reads as attached to it. A return label no longer sits under a neighbouring cancellation run, as it did in the order lifecycle.

## 0.25.2

### Patch Changes

- [#492](https://github.com/shpitdev/sketchi/pull/492) [`e811feb`](https://github.com/shpitdev/sketchi/commit/e811feb20bb24f3a942a2130f6d7aafe94570ad2) Thanks [@anandpant](https://github.com/anandpant)! - Sequence diagrams accept self-messages: a message whose source is its target, such as an identity provider validating credentials or a service retrying. It draws as a loop out of the participant's lifeline and back on its own row, with its label clear of the lifeline, and a self-call returns into a short nested activation bar. Self-messages never open or answer a call between participants. Diagrams without self-messages render exactly as before.

## 0.25.1

### Patch Changes

- [#483](https://github.com/shpitdev/sketchi/pull/483) [`6f23984`](https://github.com/shpitdev/sketchi/commit/6f23984070a5805f60f98139f991c640cc9742d1) Thanks [@anandpant](https://github.com/anandpant)! - Vendor logos follow the label: a cloud vendor's or platform's logo (`aws`, `cloudflare`, `kubernetes`, `gke`) stays on a flowchart node or sequence participant whose label names that vendor ("Cloudflare Workers", "AWS Lambda", "GKE cluster") and is dropped with an `icon_dropped` warning elsewhere ("Ingress controller", or "S3 bucket" with `aws`). A product's own logo is never touched.

## 0.25.0

### Minor Changes

- [#476](https://github.com/shpitdev/sketchi/pull/476) [`0ecd7b5`](https://github.com/shpitdev/sketchi/commit/0ecd7b5ecb7215a1421d757126d42a6144239bdf) Thanks [@anandpant](https://github.com/anandpant)! - Draw architecture diagrams: a flowchart spec's groups nest through `parent` (a subnet in a VPC in a region) and say what they stand for through `kind` (`cloud`, `datacenter`, `region`, `zone`, `vpc`, `subnet`, `cluster` or `namespace`), and a node's `shape` draws it as a `database` cylinder, a `queue`, a `document` or a `storage` bucket. Zones come out as styled, locked rectangles with their labels in a header strip, children inside their parents, and edges cross zone outlines without running along them. `sketchi create` builds them offline, and `sketchi generate` nests zones when a prompt describes an architecture.

## 0.24.0

### Minor Changes

- [#478](https://github.com/shpitdev/sketchi/pull/478) [`82185f4`](https://github.com/shpitdev/sketchi/commit/82185f4bf7602fa9318ccba79ac2a9dc41677880) Thanks [@anandpant](https://github.com/anandpant)! - Add native org charts: `sketchi create` builds `{ "type": "org-chart", "spec": { "title", "people", "dottedLines" } }` documents offline, and `sketchi generate --type org-chart` generates them. Each person draws as a card of name, title and department; each manager stands above the reports their bus line feeds, long lists of reports stack in one or two columns, assistants hang beside their manager, and dotted-line reports draw dashed with a head at the second manager, around the hierarchy where they can, with their stated scope as a label on the line. `groupByDepartment: true` draws each department as a labeled region.

## 0.23.1

### Patch Changes

- [#473](https://github.com/shpitdev/sketchi/pull/473) [`3e86361`](https://github.com/shpitdev/sketchi/commit/3e86361da7c5e95e842f8d440eb79036c9acd4bb) Thanks [@anandpant](https://github.com/anandpant)! - ER diagrams of larger schemas read cleaner. Tables move between columns while that leaves fewer crossings, so a hub such as an organizations table sits among its children with links on both sides. Two relationship ends on one side of a row now stand far enough apart that their bars and feet no longer run together, lines no longer wrap around their own table to reach a neighbor, and small schemas stack their tables instead of running out to a wide strip.

## 0.23.0

### Minor Changes

- [#469](https://github.com/shpitdev/sketchi/pull/469) [`cce6c8a`](https://github.com/shpitdev/sketchi/commit/cce6c8a1117ced72b1cd407e0fcb976232872a2e) Thanks [@anandpant](https://github.com/anandpant)! - Gantt charts name every task in a table left of the plot: a name column, indented under phase headers, beside the date column, with a light rule between rows so each name reads against its bar. The plot holds only bars, diamonds and dependency arrows, so arrows take forward routes where names once stood in the way. In Excalidraw, a bar dragged to new dates leaves its name and dates in the table.

## 0.22.0

### Minor Changes

- [#463](https://github.com/shpitdev/sketchi/pull/463) [`32d4ced`](https://github.com/shpitdev/sketchi/commit/32d4cedbe55dfc0ec4a4af56bfbff39b5a90dc72) Thanks [@anandpant](https://github.com/anandpant)! - Draw swimlane flowcharts: a flowchart spec's `lanes: [{ id, label }]` and each node's `lane` draw one full-length band per actor, in order, with its name in a header. Steps sit in their lane's band, a handoff to the neighboring lane runs straight across the boundary, and lanes come out as locked shapes in Excalidraw, so steps stay free to move. `sketchi create` builds them offline, and `sketchi generate` adds lanes when a prompt describes a process across actors.

## 0.21.1

### Patch Changes

- [#465](https://github.com/shpitdev/sketchi/pull/465) [`07d7273`](https://github.com/shpitdev/sketchi/commit/07d72739ce4c450173505d7a0bbc7654c7212b42) Thanks [@anandpant](https://github.com/anandpant)! - Gantt dependency arrows read cleaner on dense plans. Arrows out of one task leave it down a shared trunk and branch off instead of crossing, a successor that starts under its predecessor's end takes a straight drop or a single elbow rather than a small step before the arrowhead, arrivals into one task spread above and below its middle, and arrows keep off the edges of bars they pass.

## 0.21.0

### Minor Changes

- [#464](https://github.com/shpitdev/sketchi/pull/464) [`b689eb5`](https://github.com/shpitdev/sketchi/commit/b689eb599566f0a5a8cf1651b6608b3ad88a008c) Thanks [@anandpant](https://github.com/anandpant)! - Add native UML class diagrams: `sketchi create` builds `{ "type": "class", "spec": { "title", "classes", "relationships" } }` documents offline, and `sketchi generate --type class` generates them. Each class draws as a box of three compartments: its name under any `«interface»`, `«abstract»` or `«enumeration»` keyword, its attributes and its methods, with visibility and `{static}` or `{abstract}` markers. Superclasses and interfaces stand above the classes that extend or implement them. Relationships draw with their UML heads: hollow triangles for inheritance and (dashed) realization, filled and hollow diamonds for composition and aggregation, open arrows for navigable associations and (dashed) dependencies, with multiplicities and roles beside their ends. Members may be written on one line, as in `"+ area(): double"`.

## 0.20.0

### Minor Changes

- [#457](https://github.com/shpitdev/sketchi/pull/457) [`3581590`](https://github.com/shpitdev/sketchi/commit/35815906556edabdf2a4fddd547e40015d136dc8) Thanks [@anandpant](https://github.com/anandpant)! - Add native ER diagrams: `sketchi create` builds `{ "type": "er", "spec": { "title", "entities", "relationships" } }` documents offline, and `sketchi generate --type er` generates them. Each entity draws as a table of its fields, with PK, FK and UK markers, types and nullable fields marked `?`. Each relationship draws as an orthogonal line between the rows it joins, with a crow's-foot end for its cardinality at each table: one, zero or one, many, one or many, or zero or many. Fields may be written on one line, as in `"customer_id uuid FK"`.

## 0.19.0

### Minor Changes

- [#450](https://github.com/shpitdev/sketchi/pull/450) [`5a82007`](https://github.com/shpitdev/sketchi/commit/5a82007ed648c9b12c67cff2635a8089c58d0162) Thanks [@anandpant](https://github.com/anandpant)! - Add native Gantt charts: `sketchi create` builds `{ "type": "gantt", "spec": { "title", "tasks" } }` documents offline, and `sketchi generate --type gantt` generates them. Tasks take a start day and an end day or a duration in calendar days, and may be milestones, sit under phases, record progress, and depend on other tasks finishing first. The chart draws a to-scale date axis, a date column, and dependency arrows routed clear of every bar and label.

## 0.18.0

### Minor Changes

- [#455](https://github.com/shpitdev/sketchi/pull/455) [`606641f`](https://github.com/shpitdev/sketchi/commit/606641f3a9d976e1f5fdba325ca255d8969cf51c) Thanks [@anandpant](https://github.com/anandpant)! - Mindmaps now draw as mindmaps: the central topic sits in the middle as an ellipse, main branches balance on both sides in clockwise order on an arc around it, and each branch's subtree grows outward in its own color, joined by curves that never cross or run through a topic. Label size steps down from the center, and a map too wide to read folds its deepest topics into lists below them. In Excalidraw each curve stays a curved arrow bound to both topics, and each main branch moves as one group.

## 0.17.2

### Patch Changes

- [#448](https://github.com/shpitdev/sketchi/pull/448) [`3c60efa`](https://github.com/shpitdev/sketchi/commit/3c60efadd4aacc90c453a4049a82aee48e57f827) Thanks [@anandpant](https://github.com/anandpant)! - Top-to-bottom flowcharts that run about 2.5 times taller than they are wide now wrap into side-by-side columns, as left-to-right flows already wrap into rows, when the flow splits into columns of similar height; a tall flow then exports closer to square with larger text. A flow whose only split would leave a short column beside a long one stays one column.

## 0.17.1

### Patch Changes

- [#447](https://github.com/shpitdev/sketchi/pull/447) [`1a37c6d`](https://github.com/shpitdev/sketchi/commit/1a37c6d4c231f0c971cfa9a43b45a0ee817ad2bb) Thanks [@anandpant](https://github.com/anandpant)! - Flowcharts and state machines draw fewer crossing lines: where lines still cross after layout, a line may move to another side of its node, a loop to the other side of the flow, or a decision's branches to other vertices, whenever that removes a crossing without adding other defects. Lines also keep a clear gap from every node they pass, rounded and pointed ones included, and a transition's label sits clearly nearer its own line than any other.

## 0.17.0

### Minor Changes

- [#439](https://github.com/shpitdev/sketchi/pull/439) [`fd92ae1`](https://github.com/shpitdev/sketchi/commit/fd92ae12eb8c7b26fc75bcbb6aa62878c57ca5bd) Thanks [@anandpant](https://github.com/anandpant)! - Add native state machines: `sketchi create` builds `{ "type": "state-machine", "spec": { "title", "initial", "states", "transitions" } }` documents offline, and `sketchi generate --type state-machine` generates them. States may be final or choices, states that name a `parent` form a composite drawn as a frame, and transitions are drawn `event [guard] / action`, including self-loops and transitions into or out of a composite.

## 0.16.0

### Minor Changes

- [#437](https://github.com/shpitdev/sketchi/pull/437) [`b78af27`](https://github.com/shpitdev/sketchi/commit/b78af2768cf4321d479283c334be898c3e899784) Thanks [@anandpant](https://github.com/anandpant)! - Add native bar, line and pie charts: `sketchi create` accepts `{"type":"chart"}` documents and `generate --type chart` builds them from a prompt. The renderer draws nice-tick axes, grouped or stacked bars that handle negative values, multi-series lines with distinct markers, and pies or donuts whose percentage labels move outside on leader lines for thin slices. Chart PNGs no longer get a second title banner.

## 0.15.1

### Patch Changes

- [#438](https://github.com/shpitdev/sketchi/pull/438) [`84b6ce3`](https://github.com/shpitdev/sketchi/commit/84b6ce3d4fa91516125e5ef1fb0a03ced7a2125f) Thanks [@anandpant](https://github.com/anandpant)! - Timeline axis breaks now state the time they leave out, such as `5 months` or `4.3 years`, and a break over a longer gap draws longer, so compressed spacing still reads in the order of real time.

## 0.15.0

### Minor Changes

- [#421](https://github.com/shpitdev/sketchi/pull/421) [`5299529`](https://github.com/shpitdev/sketchi/commit/529952956fcc4c9afe48bead342fa55236ccb353) Thanks [@anandpant](https://github.com/anandpant)! - Draw flowchart groups: declare `groups: [{ id, label }]` and set a node's `group` to put related steps in a labeled region, such as a team, a network zone or a phase. Each group exports as an Excalidraw frame named by its label.

## 0.14.1

### Patch Changes

- [#420](https://github.com/shpitdev/sketchi/pull/420) [`7672606`](https://github.com/shpitdev/sketchi/commit/7672606b227fba4e274c117d9de5e05da63124a2) Thanks [@anandpant](https://github.com/anandpant)! - Render PNGs of drawings that contain frames: each frame's name is painted above it instead of failing the offline export.

## 0.14.0

### Minor Changes

- [#404](https://github.com/shpitdev/sketchi/pull/404) [`e8518bb`](https://github.com/shpitdev/sketchi/commit/e8518bb84d83247b844328a9e0f520d0a787314e) Thanks [@anandpant](https://github.com/anandpant)! - Render timelines on a time-scaled axis with humanized dates, alternating labels, axis breaks and wrapped rows, and accept phases (`end`), milestones, lanes, a stated `today`, year or month precision, and zoned instants.

## 0.13.0

### Minor Changes

- [#400](https://github.com/shpitdev/sketchi/pull/400) [`fcf33cb`](https://github.com/shpitdev/sketchi/commit/fcf33cb78c2d34bdea57cbffa9232eb086d96400) Thanks [@anandpant](https://github.com/anandpant)! - Add native timeline creation, generation, storage, and export from semantic events with dates or explicit order.

## 0.12.0

### Minor Changes

- [#380](https://github.com/shpitdev/sketchi/pull/380) [`ac83f4d`](https://github.com/shpitdev/sketchi/commit/ac83f4d0d8f526bdc0bbd697d25a9cae143aeecf) Thanks [@anandpant](https://github.com/anandpant)! - Sequence diagrams now draw brand logos in participant headers. In `sketchi create`, a participant may set `"icon": { "slug": "github" }`. `sketchi generate` places logos only on participants whose labels name a technology the prompt mentions. The logos appear in PNG and Excalidraw exports, using the same catalog, offline resolution, and drop-with-a-warning rules as flowchart node logos.

## 0.11.0

### Minor Changes

- [#379](https://github.com/shpitdev/sketchi/pull/379) [`6cc6b39`](https://github.com/shpitdev/sketchi/commit/6cc6b391463e6372952b7737796e7aeb4bfeb62a) Thanks [@anandpant](https://github.com/anandpant)! - `sketchi generate --type` now lists and accepts only the diagram types Sketchi draws: flowchart, mindmap, and sequence. Help no longer advertises ER, architecture, swimlane, or state-machine. Without `--type`, a prompt that asks for another kind of diagram still fails with the typed `unsupported_diagram_type` error instead of being coerced. `sketchi create` and the generate builder now take their document types from one shared family registry.

## 0.10.0

### Minor Changes

- [#376](https://github.com/shpitdev/sketchi/pull/376) [`49c0292`](https://github.com/shpitdev/sketchi/commit/49c0292023a1a18ac9ab5a8d36dd367357449272) Thanks [@anandpant](https://github.com/anandpant)! - Sequence diagrams from `sketchi create` and `sketchi generate` now draw activation bars. A message of type `return` answers the latest open call between the two participants, and the callee's lifeline shows a bar from that call to its return. Re-entrant calls nest, and calls nobody answers draw no bar. Messages attach to the bars in the PNG and Excalidraw exports.
  
  Activation bars use ids under `<participant>:lifeline:`, so a participant id that starts with another participant's id followed by `:lifeline` (for example `api:lifeline:v2` next to `api`) is now rejected. Before, only an exact `api:lifeline` collided. The repair hint is now "Rename the participant so its id does not start with another participant id followed by :lifeline."

## 0.9.0

### Minor Changes

- [#367](https://github.com/shpitdev/sketchi/pull/367) [`9319c86`](https://github.com/shpitdev/sketchi/commit/9319c866476dfb0ea95df54b2e6501b68889f97e) Thanks [@anandpant](https://github.com/anandpant)! - `sketchi generate` now draws brand logos inside flowchart nodes for the technologies a prompt names, such as GitHub, Docker, or Postgres. Logos are limited to the ones the prompt mentions, and everyday words such as "stream" or "segment" never count as a product name. Unknown slugs in `create` and `edit` point at https://icons.sketchi.app. `sketchi docs` explains how to add a node `icon` by hand.

## 0.8.0

### Minor Changes

- [#366](https://github.com/shpitdev/sketchi/pull/366) [`71d19ca`](https://github.com/shpitdev/sketchi/commit/71d19ca947f56d74863f09fd6f778720f352ca35) Thanks [@anandpant](https://github.com/anandpant)! - Node logos now appear in exported drawings and PNGs. `sketchi export --format png` rasterizes the logo images embedded in a diagram, and `sketchi pull` keeps a shared drawing's image files instead of dropping them. PNG export also handles drawings whose image ids contain characters like `:`, and its embedded-image size limit counts only images still in the drawing.

## 0.7.0

### Minor Changes

- [#357](https://github.com/shpitdev/sketchi/pull/357) [`31eb8e7`](https://github.com/shpitdev/sketchi/commit/31eb8e77a012f0ef0f2b86d1a14c85b3cc732fa0) Thanks [@anandpant](https://github.com/anandpant)! - Flowchart specs accept an optional node `icon: { "slug": "docker" }` from the Sketchi logo catalog, resolved offline from logos bundled with the CLI. Unknown slugs, wordmarks, and oversized marks are dropped with an `unknown_icon` warning and never fail the build.

## 0.6.3

### Patch Changes

- [#355](https://github.com/shpitdev/sketchi/pull/355) [`c2786fb`](https://github.com/shpitdev/sketchi/commit/c2786fb9e0352166e33f33070a548b32d46cd061) Thanks [@anandpant](https://github.com/anandpant)! - Generated diagrams no longer clip CJK, emoji, or long connector labels when opened in Excalidraw. Nodes are sized for wide glyphs, long edge labels wrap, long sequence participant names wrap inside their headers, and a label that would still overflow its node is reported instead of clipped. Latin-only layouts keep their exact previous widths. Text-style symbols such as © ™ ✔ ⚠ keep the default width; only emoji-presentation glyphs count as emoji.

## 0.6.2

### Patch Changes

- [#337](https://github.com/shpitdev/sketchi/pull/337) [`4bfbd96`](https://github.com/shpitdev/sketchi/commit/4bfbd968045cab7c6e7f9f9e61581fbd7baba0b8) Thanks [@anandpant](https://github.com/anandpant)! - List and show stored diagrams faster by avoiding PNG decompression during metadata reads. PNGs are still fully validated when written or consumed; command behavior is otherwise unchanged.

## 0.6.1

### Patch Changes

- [#332](https://github.com/shpitdev/sketchi/pull/332) [`02cc491`](https://github.com/shpitdev/sketchi/commit/02cc4912246048f7a3a036f0e7015fd731533f6e) Thanks [@anandpant](https://github.com/anandpant)! - Keep stored diagrams discoverable when individual records are busy or unreadable, and prevent exports from writing into storage. Bound network requests and response bodies, document 90-second canvas timeouts with exit code 11, cancel pending prompts and browser openers, and keep output-format selection consistent.

## 0.6.0

### Minor Changes

- [#321](https://github.com/shpitdev/sketchi/pull/321) [`641849e`](https://github.com/shpitdev/sketchi/commit/641849e8dba066c2c405cc444aa610a24e94e3f7) Thanks [@anandpant](https://github.com/anandpant)! - Add the noninteractive `sketchi canvas` command for typed Universal CanvasSpec creation, local persistence, and artifact export through the public production API.

## 0.5.0

### Minor Changes

- [#318](https://github.com/shpitdev/sketchi/pull/318) [`5bb5d20`](https://github.com/shpitdev/sketchi/commit/5bb5d202770520b76b39d27cc1cd97e7dc60eb3c) Thanks [@anandpant](https://github.com/anandpant)! - Add native sequence generation, model-selected diagram types, deterministic intent-plan validation, and adaptive PNG export scaling for large diagrams.

## 0.4.3

### Patch Changes

- [#306](https://github.com/shpitdev/sketchi/pull/306) [`074acf7`](https://github.com/shpitdev/sketchi/commit/074acf78a8132f2e6360ed4cf684522579e7cd20) Thanks [@anandpant](https://github.com/anandpant)! - Paint a legible pencil mark on root help and stop dropping colour on terminals that omit `COLORFGBG`. The lockup is a half-block pixel icon and `sketchi` wordmark; root help collapses to `START HERE` and `WORK WITH A DIAGRAM`. Pipes, `NO_COLOR`, JSON and non-UTF-8 locales still render plain text with no block art.

## 0.4.2

### Patch Changes

- [#304](https://github.com/shpitdev/sketchi/pull/304) [`ab9cd3f`](https://github.com/shpitdev/sketchi/commit/ab9cd3fd44e833502dce2342ae1e2b2a51847ead) Thanks [@anandpant](https://github.com/anandpant)! - Add a human-TTY-only generate wizard and responsive, terminal-aware CLI presentation while preserving direct and machine-readable generation contracts.

## 0.4.1

### Patch Changes

- [#302](https://github.com/shpitdev/sketchi/pull/302) [`b8ed328`](https://github.com/shpitdev/sketchi/commit/b8ed328b5d90ed758e016d354c42c8004aec084a) Thanks [@anandpant](https://github.com/anandpant)! - Redesign root help as a progressive, terminal-aware Sketchi landing screen with a recognizable pencil lockup, a prompt-first example, and ANSI-free pipe, JSON, and `NO_COLOR` output.

## 0.4.0

### Minor Changes

- [#300](https://github.com/shpitdev/sketchi/pull/300) [`60e1c1e`](https://github.com/shpitdev/sketchi/commit/60e1c1e6cc2df18841ea79932d743b473c0dc1bf) Thanks [@anandpant](https://github.com/anandpant)! - Make the default CLI help concise and human-readable, move complete automation
  contracts to `sketchi docs`, and export generated diagrams to PNG by default.

## 0.3.0

### Minor Changes

- [#276](https://github.com/shpitdev/sketchi/pull/276) [`9e55dc4`](https://github.com/shpitdev/sketchi/commit/9e55dc4c6d3f254938fb25bf4b7c5c9cde921b52) Thanks [@anandpant](https://github.com/anandpant)! - Apply offline semantic patches to stored diagrams with scene authority, atomic revision recovery, and coherent Excalidraw and PNG export.

## 0.2.0

### Minor Changes

- [#273](https://github.com/shpitdev/sketchi/pull/273) [`01beea6`](https://github.com/shpitdev/sketchi/commit/01beea637c597b57434c027322e66b43c023096b) Thanks [@anandpant](https://github.com/anandpant)! - Add encrypted Excalidraw share links, validated pull-to-detached authority, full-snapshot revisions, and offline restore.

## 0.1.1

### Patch Changes

- [#269](https://github.com/shpitdev/sketchi/pull/269) [`ef6b392`](https://github.com/shpitdev/sketchi/commit/ef6b3925125d197649559331fb5c7c2e0059fd93) Thanks [@anandpant](https://github.com/anandpant)! - Add linked changelog entries and publish matching GitHub Releases for new CLI versions.

## 0.1.0

### Minor Changes

- a78a753: Render deterministic PNG exports on demand from local diagram artifacts and include an agent-friendly display hint for PNG file exports.

## 0.0.2

### Patch Changes

- 7f6e4f3: Ship shell completions, harden `install.sh`, and include the CLI README in the npm package.
