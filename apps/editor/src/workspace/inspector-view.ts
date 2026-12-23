import type { CanvasSpec } from "@sketchi/drawing";
import { validateExcalidrawScene } from "@sketchi/drawing/excalidraw";
import type { CanonicalDiagram } from "@sketchi/diagrams/family-registry";
import type { Html } from "effect/ui/html";

import { excalidrawScene } from "../drawing/excalidraw-export";
import { sampleDiagram } from "../samples/sample-diagrams";
import { Icon, IconButton } from "./icon-view";
import { InspectorTabs } from "./workspace-commands";
import { WorkspaceMessage as Message } from "./workspace-messages";
import { drawingOf, type InspectorTab, isEdited, type WorkspaceModel } from "./workspace-model";

type H = Html.H<Message>;

const TABS: readonly { readonly label: string; readonly tab: InspectorTab }[] = [
	{ label: "Overview", tab: "overview" },
	{ label: "Document", tab: "document" },
	{ label: "Scene", tab: "scene" },
];
const LISTED_ISSUES = 8;

function tabWithKey(tab: InspectorTab, key: string): InspectorTab | undefined {
	const index = TABS.findIndex((entry) => entry.tab === tab);
	const steps: Readonly<Record<string, number>> = {
		ArrowLeft: index - 1,
		ArrowRight: index + 1,
		End: -1,
		Home: 0,
	};
	const step = steps[key];
	return step === undefined ? undefined : TABS.at(step % TABS.length)?.tab;
}

const Facts = (h: H, facts: readonly (readonly [name: string, value: string])[]) =>
	h.dl
		.class("editor-facts")
		.children(facts.map(([name, value]) => h.div.key(name).children(h.dt(name), h.dd(value))));

function documentFacts(diagram: CanonicalDiagram): (readonly [string, string])[] {
	const layout = "layout" in diagram ? diagram.layout : undefined;
	const facts: (readonly [string, string])[] = [["Type", diagram.type]];
	if (layout && "direction" in layout) facts.push(["Direction", `${layout.direction}`]);
	if (diagram.type === "mindmap") facts.push(["Edge routing", "curved"]);
	else if (layout && "edgeRouting" in layout) facts.push(["Edge routing", `${layout.edgeRouting}`]);
	return facts;
}

const Overview = (h: H, model: WorkspaceModel) => {
	const diagram = sampleDiagram(model.sampleId);
	const { elements } = drawingOf(model).present;
	const count = (type: string) => `${elements.filter((element) => element.type === type).length}`;
	const { accentColor } = diagram.style;
	return h.div(
		Facts(h, [
			...documentFacts(diagram),
			["Shapes", count("node")],
			["Connectors", count("arrow")],
		]),
		h.dl
			.class("editor-facts")
			.children(
				h.div(
					h.dt("Accent"),
					h.dd
						.class("editor-accent")
						.children(
							h.span.class("editor-swatch").style({ background: accentColor }),
							accentColor,
						),
				),
			),
	);
};

const SourceDocument = (h: H, diagram: CanonicalDiagram) =>
	h.pre
		.class("editor-code")
		.attr("tabindex", "0")
		.children(JSON.stringify(diagram, null, 2));

const Document = (h: H, model: WorkspaceModel) =>
	h.div
		.class("editor-panel-stack")
		.children(
			isEdited(drawingOf(model)) &&
				h.p
					.class("editor-note")
					.children("Your edits change the drawing. This source document stays as it was."),
			h.button
				.class("editor-button")
				.attr("type", "button")
				.on("click", Message.ClickedCopyDocument())
				.children(Icon(h, "copy"), "Copy document"),
			h.lazy(SourceDocument, sampleDiagram(model.sampleId)),
		);

const SceneReport = (h: H, canvas: CanvasSpec) => {
	const scene = excalidrawScene(canvas);
	const { issues, ok } = validateExcalidrawScene(scene);
	const counts = new Map<string, number>();
	for (const { type } of scene.elements) counts.set(type, (counts.get(type) ?? 0) + 1);
	return h.div.class("editor-panel-stack").children(
		h.p
			.class("editor-validity")
			.class(ok ? "editor-validity--ok" : "editor-validity--warn")
			.children(
				ok ? "No issues found" : `${issues.length} ${issues.length === 1 ? "issue" : "issues"}`,
			),
		!ok &&
			h.ul
				.class("editor-issues")
				.children(issues.slice(0, LISTED_ISSUES).map(({ message }) => h.li(message))),
		h.p.class("editor-total").children(`${scene.elements.length} Excalidraw elements`),
		Facts(
			h,
			[...counts].toSorted(([a], [b]) => (a < b ? -1 : 1)).map(([type, n]) => [type, `${n}`]),
		),
	);
};

export const InspectorView = (h: H, model: WorkspaceModel) =>
	h.aside
		.class("editor-inspector")
		.attrs({ "aria-label": "Inspector", id: "inspector" })
		.children(
			h.div.class("editor-inspector-head").children(
				h.div
					.class("editor-tabs")
					.attrs({ "aria-label": "Inspect diagram", role: "tablist" })
					.on(
						"keydown",
						({ key }) => {
							const tab = tabWithKey(model.inspectorTab, key);
							return tab && Message.ChoseInspectorTab({ tab });
						},
						{ preventDefault: true },
					)
					.children(
						TABS.map(({ label, tab }) =>
							h.button
								.key(tab)
								.ref(InspectorTabs[tab])
								.class("editor-tab")
								.attrs({
									"aria-controls": "inspector-panel",
									"aria-selected": `${tab === model.inspectorTab}`,
									id: `inspector-tab-${tab}`,
									role: "tab",
									tabindex: tab === model.inspectorTab ? "0" : "-1",
									type: "button",
								})
								.on("click", Message.ChoseInspectorTab({ tab }))
								.children(label),
						),
					),
				IconButton(h, "close", "Close inspector").on("click", Message.ToggledInspector()),
			),
			h.div
				.class("editor-inspector-panel")
				.attrs({
					"aria-labelledby": `inspector-tab-${model.inspectorTab}`,
					id: "inspector-panel",
					role: "tabpanel",
				})
				.children(
					model.inspectorTab === "overview" && Overview(h, model),
					model.inspectorTab === "document" && Document(h, model),
					model.inspectorTab === "scene" && h.lazy(SceneReport, drawingOf(model).present),
				),
		);
