import { validateExcalidrawScene } from "@sketchi/drawing/excalidraw";
import type { CanonicalDiagram } from "@sketchi/diagrams/family-registry";
import { type DrawingScene, Icon, IconButton } from "@sketchi/editor-surface/scene-editor";
import type { Html } from "effect/ui/html";

import { sampleDiagram } from "../samples/sample-diagrams";
import { copyLabel } from "./top-bar-view";
import { InspectorTabs } from "./workspace-commands";
import { WorkspaceMessage as Message } from "./workspace-messages";
import { drawingOf, type InspectorTab, type WorkspaceModel } from "./workspace-model";

type H = Html.H<Message>;

const TABS: readonly { readonly label: string; readonly tab: InspectorTab }[] = [
	{ label: "Overview", tab: "overview" },
	{ label: "Document", tab: "document" },
	{ label: "Scene", tab: "scene" },
];
const LISTED_ISSUES = 8;

const tabsFor = (diagram: CanonicalDiagram | undefined) =>
	TABS.filter(({ tab }) => diagram !== undefined || tab !== "document");

function tabWithKey(tabs: typeof TABS, tab: InspectorTab, key: string): InspectorTab | undefined {
	const index = tabs.findIndex((entry) => entry.tab === tab);
	const steps: Readonly<Record<string, number>> = {
		ArrowLeft: index - 1,
		ArrowRight: index + 1,
		End: -1,
		Home: 0,
	};
	const step = steps[key];
	return step === undefined ? undefined : tabs.at(step % tabs.length)?.tab;
}

const Facts = (h: H, facts: readonly (readonly [name: string, value: string])[]) =>
	h.dl
		.class("workspace-facts")
		.children(facts.map(([name, value]) => h.div.key(name).children(h.dt(name), h.dd(value))));

function documentFacts(diagram: CanonicalDiagram): (readonly [string, string])[] {
	const layout = "layout" in diagram ? diagram.layout : undefined;
	const facts: (readonly [string, string])[] = [["Type", diagram.type]];
	if (layout && "direction" in layout) facts.push(["Direction", `${layout.direction}`]);
	if (diagram.type === "mindmap") facts.push(["Edge routing", "curved"]);
	else if (layout && "edgeRouting" in layout) facts.push(["Edge routing", `${layout.edgeRouting}`]);
	return facts;
}

const SHAPES = new Set(["diamond", "ellipse", "rectangle"]);

const Overview = (h: H, scene: DrawingScene, diagram: CanonicalDiagram | undefined) => {
	const count = (types: ReadonlySet<string>) =>
		`${scene.elements.filter(({ type }) => types.has(type)).length}`;
	const accentColor = diagram?.style.accentColor;
	return h.div(
		Facts(h, [
			...(diagram ? documentFacts(diagram) : []),
			["Shapes", count(SHAPES)],
			["Connectors", count(new Set(["arrow"]))],
		]),
		accentColor !== undefined &&
			h.dl
				.class("workspace-facts")
				.children(
					h.div(
						h.dt("Accent"),
						h.dd
							.class("workspace-accent")
							.children(
								h.span.class("workspace-swatch").style({ background: accentColor }),
								accentColor,
							),
					),
				),
	);
};

const SourceDocument = (h: H, diagram: CanonicalDiagram) =>
	h.pre
		.class("workspace-code")
		.attr("tabindex", "0")
		.children(JSON.stringify(diagram, null, 2));

const Document = (h: H, model: WorkspaceModel, diagram: CanonicalDiagram) =>
	h.div.class("workspace-panel-stack").children(
		drawingOf(model).isEdited &&
			h.p
				.class("workspace-note")
				.children("Your edits change the drawing. This source document stays as it was."),
		h.button
			.class("workspace-button")
			.attr("type", "button")
			.on("click", Message.ClickedCopy({ target: "document" }))
			.children(Icon(h, "copy"), copyLabel(model, "document", "Copy document")),
		h.lazy(SourceDocument, diagram),
	);

const SceneReport = (h: H, scene: DrawingScene) => {
	const { issues, ok } = validateExcalidrawScene(scene);
	const counts = new Map<string, number>();
	for (const { type } of scene.elements) counts.set(type, (counts.get(type) ?? 0) + 1);
	return h.div.class("workspace-panel-stack").children(
		h.p
			.class("workspace-validity")
			.class(ok ? "workspace-validity--ok" : "workspace-validity--warn")
			.children(
				ok ? "No issues found" : `${issues.length} ${issues.length === 1 ? "issue" : "issues"}`,
			),
		!ok &&
			h.ul
				.class("workspace-issues")
				.children(issues.slice(0, LISTED_ISSUES).map(({ message }) => h.li(message))),
		h.p.class("workspace-total").children(`${scene.elements.length} Excalidraw elements`),
		Facts(
			h,
			[...counts].toSorted(([a], [b]) => (a < b ? -1 : 1)).map(([type, n]) => [type, `${n}`]),
		),
	);
};

export const InspectorView = (h: H, model: WorkspaceModel) => {
	const diagram = sampleDiagram(model.drawingId);
	const tabs = tabsFor(diagram);
	const tab = tabs.some((entry) => entry.tab === model.inspectorTab)
		? model.inspectorTab
		: "overview";
	const { present } = drawingOf(model);
	return h.aside
		.class("workspace-inspector")
		.attrs({ "aria-label": "Inspector", id: "inspector" })
		.children(
			h.div.class("workspace-inspector-head").children(
				h.div
					.class("workspace-tabs")
					.attrs({ "aria-label": "Inspect diagram", role: "tablist" })
					.on(
						"keydown",
						({ key }) => {
							const next = tabWithKey(tabs, tab, key);
							return next && Message.ChoseInspectorTab({ tab: next });
						},
						{ preventDefault: true },
					)
					.children(
						tabs.map((entry) =>
							h.button
								.key(entry.tab)
								.ref(InspectorTabs[entry.tab])
								.class("workspace-tab")
								.attrs({
									"aria-controls": "inspector-panel",
									"aria-selected": `${entry.tab === tab}`,
									id: `inspector-tab-${entry.tab}`,
									role: "tab",
									tabindex: entry.tab === tab ? "0" : "-1",
									type: "button",
								})
								.on("click", Message.ChoseInspectorTab({ tab: entry.tab }))
								.children(entry.label),
						),
					),
				IconButton(h, "close", "Close inspector").on("click", Message.ToggledInspector()),
			),
			h.div
				.class("workspace-inspector-panel")
				.attrs({
					"aria-labelledby": `inspector-tab-${tab}`,
					id: "inspector-panel",
					role: "tabpanel",
				})
				.children(
					tab === "overview" && Overview(h, present, diagram),
					tab === "document" && diagram && Document(h, model, diagram),
					tab === "scene" && h.lazy(SceneReport, present),
				),
		);
};
