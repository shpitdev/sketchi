# ui

What the apps share besides the theme:

- `src/styles.css` is Tailwind's reset and the theme, for `studio` and `icons`. `web` and `editor`
  import the theme itself, `packages/editor-surface/src/theme.css`.
- `components/brand-marks` draws the wordmark and the GitHub mark in `studio` and `icons`.
- `components/sketchi-wordmark-ink` is the wordmark's outline, for those marks, `web` and the social cards.
- `lib/browser-actions` copies text and saves files in every app.
- `icons/` holds Sketchi's line icons: one SVG each, 24 by 24, stroke 1.6, round caps and joins, paths
  only. `apps/studio/src/components/svg-icon.ts` draws them by name and `web` shows them through CSS.
  `apps/icons/src/components/svg-icon.ts` has its own copy of the few it draws, so change both.
