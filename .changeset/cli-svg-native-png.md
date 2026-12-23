---
"@sketchi/cli": minor
---

`sketchi generate`, `revise`, `canvas` and `export` accept `--format svg`. SVG files render locally and carry the fonts they need. PNGs are now drawn by Sketchi itself rather than by a bundled Excalidraw, and mono and sans text keep their own fonts. In files from `--format excalidraw` and canvases from `sketchi share`, arrow labels are attached to their arrows, so they stay editable and follow when you move a shape in Excalidraw; a label with no clear place on its arrow stays beside it.
