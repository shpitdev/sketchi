# ui

The shadcn primitives that `apps/studio` is built from, with `cn` and the stylesheet that maps
shadcn's tokens onto the shared theme.

```tsx
import { Button } from "@sketchi/ui/components/button";
```

Add a primitive with `pnpm dlx shadcn@latest add <name>` from `apps/studio`; its `components.json`
writes it here. Primitives own their appearance through variants. See
[UI style contracts](../../docs/ui-style-contracts.md).

`Icon` draws Sketchi's own line icons by name (`<Icon name="search" />`). Each name is an
SVG in `icons/`: 24 by 24, stroke 1.6, round caps and joins, paths only. Add an icon by
adding a file there and importing it in `src/components/icon.tsx`.

The other apps use no component from here. They share these parts:

- `lib/browser-actions` copies text and saves files in every app.
- `components/sketchi-wordmark-ink` is the wordmark's outline, for `web`, `icons` and the social cards.
- `icons/` holds the line icons `web` shows through CSS. `apps/icons/src/components/svg-icon.ts` has
  its own copy of the few it draws, so change both.
- `src/styles.css` gives `icons` Tailwind's reset and the theme.
