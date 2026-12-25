<p align="center">
  <img src="https://sketchi.app/icon.svg" alt="Sketchi" width="64" height="64" />
</p>

<h1 align="center">Sketchi Editor</h1>

`@shpitdev/sketchi-editor` embeds an editor for Excalidraw drawings in a web page. It uses the host's copies of Effect 4.2 and `@shpitdev/sketchi`, and the React component also uses React and React DOM 19.2 or later. Pages that mount it [without React](#mount-it-without-react) can leave React out. The editor draws scenes itself and does not need Excalidraw.

## Serve the fonts

Copy `node_modules/@shpitdev/sketchi-editor/fonts/` into your app's public directory as `fonts/`, keeping the family subdirectories and their licenses intact. It holds Excalifont, Cascadia Code and Liberation Sans, the fonts drawings are written in.

The editor reads `<asset path>/fonts/<Family>/<file>.woff2`. The asset path is `window.EXCALIDRAW_ASSET_PATH`, or `/` when unset. To use another base URL, set it to the URL **above** `fonts/` (for example, `/assets/sketchi/`) before the first editor mounts. Without the fonts, text falls back to the browser's own.

## Read edits from the canvas

Import the editor's stylesheet once. Pass the decoded Excalidraw scene and the stored flowchart's `spec` to the editor.

Each callback reports the current difference from that spec, not the latest action. An empty `edits` array clears earlier changes when a user reverts them. Keep `unrecognizedElements` if you want to preserve additions such as freehand strokes, and deduplicate repeated results in your host before updating state or saving.

Fields and element types the editor does not know are kept as they are. It refuses links that run code and files that are not images, and says so on the canvas.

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

## Mount it without React

`@shpitdev/sketchi-editor/dom` takes the same options as `DrawingEditor` except `revision`. `mountDrawingEditor` adds the editor to the element you pass and returns two functions. `update` takes the full options again. A settings change keeps the user's edits and undo history. A new `scene` is read only when `followsScene` is set, and showing it replaces those edits and their history. `openingCamera` is read only on mount. To open another drawing, `close` the editor, which removes what it added, and mount it again.

```ts
import { type DrawingEditorOptions, mountDrawingEditor } from "@shpitdev/sketchi-editor/dom";
import "@shpitdev/sketchi-editor/styles.css";

type Scene = DrawingEditorOptions["scene"];

export function openDrawing(element: HTMLElement, scene: Scene, onSave: (scene: Scene) => void) {
  const darkMode = matchMedia("(prefers-color-scheme: dark)");
  const options = (): DrawingEditorOptions => ({
    title: "Order flow",
    scene,
    theme: darkMode.matches ? "dark" : "light",
    onSceneChange: onSave,
  });
  const editor = mountDrawingEditor(element, options());
  const followTheme = () => editor.update(options());
  darkMode.addEventListener("change", followTheme);
  return () => {
    darkMode.removeEventListener("change", followTheme);
    editor.close();
  };
}
```

The local gate packs both packages and installs them in a fresh React app and in a page without React. It type-checks and builds each with Vite. The browser interaction check is run separately.

MIT licensed. See the package's third-party notices for bundled code.
