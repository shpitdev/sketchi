# ui

Shared shadcn primitives for Sketchi's Tailwind apps (`apps/web`,
`apps/studio` and `apps/icons`), plus `cn` and the stylesheet that maps shadcn tokens onto the
shared theme.

```tsx
import { Button } from "@sketchi/ui/components/button";
```

Add a primitive with `pnpm dlx shadcn@latest add <name>` from an app directory;
the app's `components.json` writes it here. Primitives own their appearance
through variants. `HeaderIconLink` and `GitHubMark` keep the site and Icons
headers' icon links identical. See [UI style contracts](../../docs/ui-style-contracts.md).

`Icon` draws Sketchi's own line icons by name (`<Icon name="search" />`). Each name is an
SVG in `icons/`: 24 by 24, stroke 1.6, round caps and joins, paths only. Add an icon by
adding a file there and importing it in `src/components/icon.tsx`.

## Commands

```sh
pnpm nx build ui
pnpm nx typecheck ui
```
