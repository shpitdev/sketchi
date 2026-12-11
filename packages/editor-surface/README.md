# Sketchi editor

`@shpitdev/sketchi-editor` embeds an editable Excalidraw canvas in a React app. It uses the host's copies of React and React DOM 19, Excalidraw 0.18.1, and `@shpitdev/sketchi`. The core package also needs Effect 4.

## Serve the fonts

Copy `node_modules/@excalidraw/excalidraw/dist/prod/fonts/` into your app's public directory as `fonts/`, keeping the family subdirectories intact. The editor defaults `window.EXCALIDRAW_ASSET_PATH` to `/`, so Excalidraw loads `/fonts/<Family>/<file>.woff2`. To serve Excalidraw's fonts elsewhere, set `window.EXCALIDRAW_ASSET_PATH` to the base URL **above** `fonts/` (for example, `/assets/excalidraw/`) before the first editor mounts or you call `loadExcalidraw()`. The Sketchi theme's Excalifont declarations still use `/fonts/`. Missing fonts can trigger Excalidraw's CDN fallback. The editor tarball does not include the fonts.

With TypeScript, use `skipLibCheck: true`: Excalidraw 0.18.1's declarations reference files it does not publish. Your app code can still use `strict: true`.

## Read edits from the canvas

Pass the decoded Excalidraw scene and the stored flowchart's `spec` to your editor. The callback can run for the same edits more than once; deduplicate them in your host before updating state or saving. Keep elements the reader does not recognize separately if you want to preserve freehand additions.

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
      onSceneChange={({ elements }) => {
        const changes = flowchartEditsFromExcalidraw(flowchart, elements);
        if (changes.edits.length) onEdits(changes);
      }}
    />
  );
}
```

The local gate packs both packages, installs them in a fresh React app, type-checks it, and builds it with Vite. The browser interaction check is run separately.

MIT licensed. See the package's third-party notices for bundled code.
