<p align="center">
  <img src="https://sketchi.app/icon.svg" alt="Sketchi" width="64" height="64" />
</p>

<h1 align="center">Sketchi Editor</h1>

`@shpitdev/sketchi-editor` embeds an editable Excalidraw canvas in a web page without Excalidraw itself. Mount it from `@shpitdev/sketchi-editor/dom` in any page, or render `DrawingEditor` in React.

## Install

```sh
npm install @shpitdev/sketchi-editor @shpitdev/sketchi effect@~4.2.2
```

| Peer | Range | Needed for |
| --- | --- | --- |
| `@shpitdev/sketchi` | `^0.2.0` | Both entry points |
| `effect` | `~4.2.2` | Both entry points |
| `react`, `react-dom` | `^19.2.0` | `DrawingEditor` only, optional |

Install React and React DOM only if you use the `DrawingEditor` component.

Import `@shpitdev/sketchi-editor/styles.css` once. Then copy the fonts to the folder your site serves at its root, such as Vite's `public/`. The command is safe to repeat.

```sh
mkdir -p public/fonts
cp -R node_modules/@shpitdev/sketchi-editor/fonts/. public/fonts/
```

The editor loads them from `/fonts/`. To serve them elsewhere, set `window.EXCALIDRAW_ASSET_PATH` to the URL above `fonts/`, such as `/assets/sketchi/`, before the first editor mounts. Without the fonts, text falls back to the browser's own.

## Mount it in any page

`/dom` has no React dependency, so plain pages and Effect UI apps call it directly.

```ts
import { type DrawingEditorOptions, mountDrawingEditor } from "@shpitdev/sketchi-editor/dom";
import "@shpitdev/sketchi-editor/styles.css";

type Scene = DrawingEditorOptions["scene"];

export function openDrawing(element: HTMLElement, scene: Scene, onChange: (scene: Scene) => void) {
  const editor = mountDrawingEditor(element, { title: "Drawing", scene, onSceneChange: onChange });
  return editor.close;
}
```

To open a blank canvas, add an element to your page and pass an empty scene.

```html
<div id="editor"></div>
```

```ts
const close = openDrawing(
  document.getElementById("editor")!,
  { appState: {}, elements: [], files: {} },
  (scene) => console.log(scene.elements.length),
);
```

Call `close()` before the element leaves the page or before you open another drawing in it. It stops the editor and removes everything it added. `mountDrawingEditor` also returns `update`, which takes the full options again and keeps the user's edits and undo history.

## Render it in React

`DrawingEditor` takes the same options plus `revision`, and closes when it unmounts. This example turns each change into edits to a Sketchi flowchart.

```tsx
import { DrawingEditor, type DrawingEditorProps } from "@shpitdev/sketchi-editor";
import "@shpitdev/sketchi-editor/styles.css";
import { flowchartEditsFromExcalidraw } from "@shpitdev/sketchi/flowchart";

type Flowchart = Parameters<typeof flowchartEditsFromExcalidraw>[0];
type Changes = ReturnType<typeof flowchartEditsFromExcalidraw>;

export function FlowchartEditor({
  scene,
  flowchart,
  onEdits,
}: {
  scene: DrawingEditorProps["scene"];
  flowchart: Flowchart;
  onEdits: (changes: Changes) => void;
}) {
  return (
    <DrawingEditor
      title="Order flow"
      scene={scene}
      onSceneChange={({ elements }) => onEdits(flowchartEditsFromExcalidraw(flowchart, elements))}
    />
  );
}
```

## Show a new scene

The editor reads `scene` when it mounts and ignores later values, unless one of these applies.

- A new `revision` in React, or `close` and mount again in a page, opens the current `scene` with a fresh undo history.
- With `followsScene`, each new `scene` passed as a prop or to `update` replaces the drawing in place and drops the user's edits and history. Use it for drawings people watch. Do not pass scenes from `onSceneChange` back into it.

## Read changes

`onSceneChange` receives the whole scene after every change, including pans, zooms and selection changes, so compare or debounce before you save. Its `appState` records the viewport and selection, but reopening the scene fits the whole drawing and does not restore them.

To keep every change, save the whole scene with `onSceneChange: (scene) => localStorage.setItem("drawing", JSON.stringify(scene))`. Flowchart edits and `unrecognizedElements` can leave out visual changes. The callback also fires when the editor first fits the drawing, so reopen the saved scene rather than a blank one, or the blank scene replaces it.

For a Sketchi flowchart, `flowchartEditsFromExcalidraw(spec, elements)` returns `edits` and `unrecognizedElements`. `edits` is the whole difference from `spec`, not the latest action. When it is empty, there are no recognized changes, even if the editor fitted the drawing or the user drew freehand. Clear any pending edits then and skip `editFlowchart`. Otherwise apply them with `editFlowchart({ artifactId, edits })`. `unrecognizedElements` holds what the flowchart cannot express, such as freehand strokes.

The editor keeps fields and element types it does not know. It refuses links that run code and files that are not images, and says so on the canvas.

## Options

| Option | Default | Meaning |
| --- | --- | --- |
| `title` | required | Names the canvas for screen readers and downloaded files |
| `scene` | required | The Excalidraw scene to open |
| `onSceneChange` | none | Called with the whole scene after each change |
| `theme` | `"light"` | `"light"` or `"dark"` |
| `viewModeEnabled` | `false` | Makes the canvas read-only |
| `zenModeEnabled` | `true` | Hides the undo, download and zoom bars |
| `followsScene` | `false` | Replaces the drawing with each new `scene` |
| `openingCamera` | none | `{ x, y, zoom }` to open at before easing to the whole drawing, read on mount |
| `revision` | `"scene"` | React only. A new value remounts the editor |

## Get a scene

Check a scene read from a file with `ExcalidrawScene` from `@shpitdev/sketchi/drawing/excalidraw`.

```ts
import { ExcalidrawScene } from "@shpitdev/sketchi/drawing/excalidraw";
import { Schema } from "effect";

export async function sceneFromFile(file: File) {
  return Schema.decodeUnknownSync(ExcalidrawScene)(JSON.parse(await file.text()));
}
```

For a Sketchi flowchart, build it as the [`@shpitdev/sketchi` README](https://www.npmjs.com/package/@shpitdev/sketchi) shows and call `getArtifact` with `inline: true`. A successful call returns `inline` as an object. Decode the `format: "excalidraw"` result with `ExcalidrawScene` for the scene, and the `format: "document"` result with `StoredFlowchartDocumentSchema`, whose `spec` goes to `flowchartEditsFromExcalidraw`.

The repository's local gate packs this package and `@shpitdev/sketchi`, installs them in a React app on React 19.2.0 and in a page without React, and type-checks and builds the first `ts` and `tsx` examples with Vite.

MIT licensed. See `THIRD-PARTY-NOTICES.md` in the package for bundled code and fonts.
