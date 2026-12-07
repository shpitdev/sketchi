# Wireframes

A wireframe draws low-fidelity UI screens: each screen a frame the size of its device, holding a tree of components the renderer lays out. It is a canonical family (`wireframe`), built with `sketchi.buildWireframe`, Studio's `build_wireframe`, `POST /api/v1/wireframes/build`, `sketchi create`, or `generate --type wireframe`.

```json
{"type":"wireframe","spec":{"title":"Login","screens":[{"name":"Login","device":"mobile","children":[{"type":"heading","text":"Welcome back"},{"type":"input","label":"Email","placeholder":"you@example.com"},{"type":"input","label":"Password"},{"type":"checkbox","label":"Remember me","checked":true},{"type":"button","text":"Sign in","variant":"primary"},{"type":"link","text":"Forgot password?"}]}]}}
```

## Contract

- A wireframe has up to 6 `screens`. A screen has a unique `id` (no colon; Code Mode takes one from its name), a `name`, a `device` (`desktop`, the default, `tablet` or `mobile`) and `children`, its components in reading order. Every component tree sits under a screen.
- Containers hold `children`: `header`, `footer`, `sidebar` (`side: "left" | "right"`), `main`, `section`, `card`, `modal`, `row`, `column` and `grid` (`columns`: 1 to 6). Any container may carry a `title`; `align` places its children (`start`, `center` or `end`, and `between` for a row, header or footer).
- Widgets draw from their own fields:
  - `heading` (`text`, `level` 1 to 3), `text` (`text`, or `lines` of placeholder copy when it has none), `link`, `badge` and `button` (`text`; a button's `variant` is `primary` or `secondary`);
  - `input`, `textarea`, `select` and `search` (`label`, `placeholder`, or the `value` they show filled in; a text area's `rows`), `checkbox`, `radio` and `toggle` (`label`, `checked`);
  - `tabs`, `nav` and `breadcrumbs` (`items`, and the `active` tab or nav item), `list` (`items`);
  - `avatar`, `icon`, `image` (`aspect`: `wide`, `square` or `tall`), `chart` (`kind`: `bar`, `line` or `pie`) and their `label`, `table` (`columns`, its headers, and up to 8 placeholder `rows`), and `divider`.
  - `disabled: true` greys out a control, and `target` on a button or link names the screen it opens.
- No field takes a coordinate or a size.
- Code Mode and generation also read `pages` or `views` for screens, a lone screen's components written at the top, `title` for a screen's name, `components` or `elements` for children, `phone` or `web` for a device, type names such as `paragraph`, `h2`, `dialog`, `dropdown`, `switch`, `text-field` and `search-bar`, each widget's words under whichever of `text`, `label` or `title` it names them, items written as objects (`{ label, active: true }`), `primary: true` on a button, `on` or `selected` for `checked`, and a select's `options` (dropped; a closed select shows only its value).
- Validation rejects a widget without the words it shows, tabs, navs, lists or tables without items or columns, an `active` item that is not an item, a field on a component it does not apply to, an empty row, column, grid or screen, a colon in or a repeat of a screen id, texts over 60 characters (80 for headings, 280 for paragraphs), more than 6 screens, 160 components, 12 items, 8 table columns or rows, or 8 levels of nesting, and a wireframe that would draw more than one scene holds. Each rejection carries a repair hint.

## Navigation

- A button or link with `target` opens another screen. It draws as an arrow from the control's side to the edge of that screen's frame, bound to both: a straight line to the next screen, and a route around anything in its way otherwise.
- A link binds its arrow to an invisible box behind its words. Code Mode and generation also read `goTo`, `navigatesTo`, `href` and the like, and a target written as a screen's name or as `#id`.
- Validation rejects a target that names no screen, or the control's own screen. A control boxed in on every side by other components draws no arrow.
