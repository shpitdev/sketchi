# editor

Internal Excalidraw workspace for inspecting Sketchi diagram artifacts. It
deploys as `sketchi-excalidraw` and uses the shared `@sketchi/editor-surface`
package.

```mermaid
flowchart LR
  Fixtures["diagram fixtures"] --> Packages["diagrams, drawing, editor-surface"]
  Packages --> Workspace["Excalidraw workspace"]
  Workspace --> Inspector["diagram inspector"]
  Workspace --> Switcher["diagram switcher"]
```

| Owns                              | Does not own                   |
| --------------------------------- | ------------------------------ |
| internal Excalidraw workspace     | generation or model calls      |
| diagram workspace UI              | shared conversion internals    |
| app-local inspector and switcher  | Studio Code Mode API routes    |
| Worker deployment for the surface | authentication or account data |

## Commands

```sh
pnpm nx dev editor          # http://127.0.0.1:6202
pnpm nx typecheck editor
pnpm nx build editor
```

## Usage

Use this app when validating the actual Excalidraw experience independently of
Studio chat or Code Mode. It composes shared diagram packages and app-local
workspace UI so artifact rendering problems can be isolated from generation.
Do not link it from the public homepage as a standalone product surface. Product
review and edit entry points belong under an owning product flow.
