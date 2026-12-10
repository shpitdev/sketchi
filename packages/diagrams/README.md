# @shpitdev/sketchi

Build, edit, and export diagrams in your own Node or browser process. The package does not call a hosted service or install model providers.

```sh
pnpm add @shpitdev/sketchi effect@^4.0
```

| Import | Use it to |
| --- | --- |
| `@shpitdev/sketchi/flowchart` | Build, edit and read flowchart artifacts, or turn Excalidraw edits back into flowchart edits. This entry does not load other diagram families. |
| `@shpitdev/sketchi/client` | Build other diagram families, create canvases and apply diagram patches. |
| `@shpitdev/sketchi/code-mode` | Describe the operations you offer to a sandbox and call them through a typed client. You supply the sandbox. |
| `@shpitdev/sketchi/drawing` | Work with canvas scenes. |
| `@shpitdev/sketchi/drawing/excalidraw` | Read, write and compose Excalidraw scenes. |

```ts
import { Layer } from "effect";
import { flowchartOperations, sketchiClient } from "@shpitdev/sketchi/code-mode";
import {
  ArtifactStorageMemory,
  makeBuildRuntimeEnvironmentLayer,
} from "@shpitdev/sketchi/flowchart";

const client = sketchiClient({
  operations: flowchartOperations,
  services: Layer.mergeAll(ArtifactStorageMemory, makeBuildRuntimeEnvironmentLayer()),
});
try {
  const build = await client.buildFlowchart({
    spec: { nodes: { cart: "Cart", pay: "Pay" }, edges: [["cart", "pay"]] },
  });
  if (build.ok) {
    const canvas = await client.getArtifact({
      artifactId: build.artifact.artifactId,
      format: "excalidraw",
      inline: true,
    });
    if (canvas.ok) console.log(canvas.inline);
  }
} finally {
  await client.dispose();
}
```

The in-memory store lasts until you dispose the client. To use the Effect API directly, provide the same layers to `buildFlowchart`, `editFlowchart`, and `getArtifact` in a shared scope. For code mode, pass the same operation list to `describeCodeMode({ operations })` and `sketchiClient({ operations, services })` so the sandbox only sees operations the client can run.

Node logo SVGs are not included. If you offer logos, supply a `BuildIconCatalog` through `makeBuildRuntimeEnvironmentLayer({ icons })`.

## Composing Excalidraw scenes

Each exported scene has indices starting from the same point. After combining scenes, put the elements in the desired back-to-front order and call `reindexExcalidrawElements(elements)` from `@shpitdev/sketchi/drawing/excalidraw`. It changes only each element's `index`, in place. The caller must resolve any duplicate element IDs and update bindings before combining scenes.

To read edits back from Excalidraw, preserve the [flowchart element IDs](https://github.com/shpitdev/sketchi/blob/main/docs/flowchart-excalidraw.md).
