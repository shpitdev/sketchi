<p align="center">
  <img src="https://sketchi.app/icon.svg" alt="Sketchi" width="64" height="64" />
</p>

<h1 align="center">Sketchi Editor</h1>

`@shpitdev/sketchi-editor` embeds an editor for Excalidraw drawings in a React app. It uses the host's copies of React and React DOM 19.2 or later, Effect 4.2, `@shpitdev/sketchi` and Excalidraw 0.18.1. The editor draws scenes itself and loads Excalidraw only when you call `loadExcalidraw()`.

## Serve the fonts

Copy `node_modules/@excalidraw/excalidraw/dist/prod/fonts/` into your app's public directory as `fonts/`, keeping the family subdirectories intact. Copy `node_modules/@shpitdev/sketchi-editor/fonts/Excalifont/LICENSE` next to the `.woff2` files in `fonts/Excalifont/`. The editor package ships the Excalifont license but not the fonts.

The editor reads `<asset path>/fonts/<Family>/<file>.woff2`. The asset path is `window.EXCALIDRAW_ASSET_PATH`, or `/` when unset. To use another base URL, set it to the URL **above** `fonts/` (for example, `/assets/excalidraw/`) before the first editor mounts. Without the fonts, text falls back to the browser's own.

With TypeScript, use `skipLibCheck: true`: Excalidraw 0.18.1's declarations reference files it does not publish. Your app code can still use `strict: true`.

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

The local gate packs both packages, installs them in a fresh React app, type-checks it, and builds it with Vite. The browser interaction check is run separately.

MIT licensed. See the package's third-party notices for bundled code.
