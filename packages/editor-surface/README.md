<p align="center">
  <img src="https://sketchi.app/icon.svg" alt="Sketchi" width="64" height="64" />
</p>

<h1 align="center">Sketchi Editor</h1>

`@shpitdev/sketchi-editor` embeds an editable Excalidraw canvas in a React app. It uses the host's copies of React and React DOM 19, Excalidraw 0.18.1, and `@shpitdev/sketchi`. The core package also needs Effect 4.

## Serve the fonts

Copy `node_modules/@excalidraw/excalidraw/dist/prod/fonts/` into your app's public directory as `fonts/`, keeping the family subdirectories intact. Copy `node_modules/@shpitdev/sketchi-editor/fonts/Excalifont/LICENSE` next to the `.woff2` files in `fonts/Excalifont/`. The editor package ships the Excalifont license but not the fonts.

The editor defaults `window.EXCALIDRAW_ASSET_PATH` to `/`, so Excalidraw loads `/fonts/<Family>/<file>.woff2`. To use another base URL, set it to the URL **above** `fonts/` (for example, `/assets/excalidraw/`) before the first editor mounts or you call `loadExcalidraw()`. Missing fonts can trigger Excalidraw's CDN fallback.

With TypeScript, use `skipLibCheck: true`: Excalidraw 0.18.1's declarations reference files it does not publish. Your app code can still use `strict: true`.

## Read edits from the canvas

Import Excalidraw's stylesheet for its controls and Sketchi's stylesheet for the canvas wrapper. Pass the decoded Excalidraw scene and the stored flowchart's `spec` to the editor.

Each callback reports the current difference from that spec, not the latest action. An empty `edits` array clears earlier changes when a user reverts them. Keep `unrecognizedElements` if you want to preserve additions such as freehand strokes, and deduplicate repeated results in your host before updating state or saving.

Excalidraw's upstream stylesheet is global: it defines `:root` z-index tokens and styles classes such as `.footer-center`, so avoid reusing those class names in your host app.

```tsx
import { DrawingEditor, type DrawingEditorProps } from "@shpitdev/sketchi-editor";
import "@excalidraw/excalidraw/index.css";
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
