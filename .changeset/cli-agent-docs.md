---
"@sketchi/cli": patch
---

`sketchi docs`, `sketchi canvas --help` and the `revise` hint for canvas records now say what the commands accept: `create` and `edit` take a canonical document of any family, `patch` changes every record but a flowchart, and a canvas changes with `patch`, not `edit`. `sketchi docs` and `sketchi patch --help` no longer mention a stored `diagram.png`, and an export that cannot read its source artifacts no longer calls them stored PNG artifacts: records never store a PNG, and export renders one on demand.
