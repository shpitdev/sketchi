<p align="center">
  <img src="https://sketchi.app/icon.svg" alt="Sketchi" width="64" height="64" />
</p>

<h1 align="center">Sketchi</h1>

Build, edit, and export diagrams in your own Node or browser process. The package does not call a hosted service or install model providers.

```sh
pnpm add @shpitdev/sketchi effect@^4.0
```

Import namespaces from `@shpitdev/sketchi`, or use the corresponding subpaths directly.

| Namespace | Subpath | Use it to |
| --- | --- | --- |
| `Flowchart` | `/flowchart` | Build, edit and read flowchart artifacts, or turn Excalidraw edits back into flowchart edits. |
| `Client` | `/client` | Build other diagram families, create canvases and apply diagram patches. |
| `CodeMode` | `/code-mode` | Describe the operations you offer to a sandbox and call them through a typed client. You supply the sandbox. |
| `Drawing` | `/drawing` | Work with canvas scenes. |
| `Excalidraw` | `/drawing/excalidraw` | Read, write and compose Excalidraw scenes. |
| `Svg` | `/drawing/svg` | Draw an Excalidraw scene as SVG. |

With esbuild, import from `@shpitdev/sketchi/flowchart` for the smallest bundle. In Node without a bundler, use the subpath to avoid loading the other diagram families.

```ts
import { CodeMode, Flowchart } from "@shpitdev/sketchi";
import { Layer } from "effect";

const client = CodeMode.sketchiClient({
  operations: CodeMode.flowchartOperations,
  services: Layer.mergeAll(
    Flowchart.ArtifactStorageMemory,
    Flowchart.makeBuildRuntimeEnvironmentLayer(),
  ),
});
try {
  const build = await client.buildFlowchart({
    spec: { title: "Order", nodes: { cart: "Cart", pay: "Pay" }, edges: [["cart", "pay"]] },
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

Each exported scene has indices starting from the same point. After combining scenes, put the elements in the desired back-to-front order and call `Excalidraw.reindexExcalidrawElements(elements)`. It changes only each element's `index`, in place. The caller must resolve any duplicate element IDs and update bindings before combining scenes.

To read edits back from Excalidraw, preserve the [flowchart element IDs](https://github.com/shpitdev/sketchi/blob/main/docs/flowchart-excalidraw.md).
