# UI style contracts

`apps/web`, `apps/studio` and `apps/icons` are Tailwind apps that share one
set of shadcn primitives in `packages/ui` (`@sketchi/ui`). Web's and Studio's
`components.json` point their `ui` and `utils` aliases at that package, so
`shadcn add` writes new primitives there and every app imports the same file:

```tsx
import { Button } from "@sketchi/ui/components/button";
import { cn } from "@sketchi/ui/lib/utils";
```

`packages/ui/src/styles.css` imports Tailwind, `tw-animate-css` and the shared
theme (`packages/editor-surface/src/theme.css`), then maps shadcn's token names onto
the theme. The theme is imported into Tailwind's `base` layer, so utilities win
over its element rules while each app's own unlayered stylesheet still wins over
both. Each app imports that file first and adds `@source` for its own
files; automatic source detection is off. The theme stays the one place for
colours, radii, shadows and fonts. `icons` takes its dialog, command, menu and
tooltip primitives from `@sketchi/ui` and styles its own page in plain CSS;
the standalone `editor` app uses the theme with plain CSS only.

## Rules

Use a primitive's variants and sizes for appearance. `className` on a primitive
owns layout only. When a page needs a new look, add a variant to the primitive
(Button's `brand` fill and `xl` size are the site's call to action) instead of
overriding it at the call site. Page sections keep their own classes in the
app's stylesheet.

Use theme tokens and the Tailwind scale, not raw colours or arbitrary values.
Pass per-element values, such as a hero node's position, through CSS custom
properties in `style`; other inline style properties are rejected.

`tools/oxlint/ui-style-policy.json` enforces these rules and gives each exception its reason.
Lint cannot see the cascade, contrast or the rendered shape: check UI changes on the real
page at desktop and mobile widths.
