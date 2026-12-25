import { Icon, IconButton } from "@sketchi/editor-surface/scene-editor";
import type { Html } from "effect/ui/html";

import { SAMPLE_FAMILIES } from "../samples/sample-diagrams";
import { WorkspaceMessage as Message } from "./workspace-messages";
import { type CopyTarget, isFile, type WorkspaceModel } from "./workspace-model";

type H = Html.H<Message>;

const familyName = (type: string) =>
	`${type.charAt(0).toUpperCase()}${type.slice(1).replaceAll("-", " ")}`;

const DrawingSwitcher = (h: H, { drawingId, drawings }: WorkspaceModel) => {
	const Choice = (id: string, title: string) =>
		h.option
			.key(id)
			.attr("value", id)
			.children(drawings[id]?.isEdited ? `${title} (edited)` : title);
	const files = Object.entries(drawings).filter(([id]) => isFile(id));
	return h.select
		.class("workspace-drawings")
		.attr("aria-label", "Drawing")
		.value(drawingId)
		.on("change", ({ value }) => Message.ChoseDrawing({ id: value }))
		.children(
			files.length > 0 &&
				h.optgroup
					.key("files")
					.attr("label", "Your files")
					.children(files.map(([id, { title }]) => Choice(id, title))),
			SAMPLE_FAMILIES.map(({ samples, type }) =>
				h.optgroup
					.key(type)
					.attr("label", familyName(type))
					.children(samples.map(({ diagram: { id, title } }) => Choice(id, title))),
			),
		);
};

export const copyLabel = (model: WorkspaceModel, target: CopyTarget, label: string) => {
	if (model.copy?.target !== target) return label;
	return model.copy.isDone ? "Copied" : "Copy blocked";
};

export const TopBarView = (h: H, model: WorkspaceModel) =>
	h.header.class("workspace-top-bar").children(
		h.img
			.class("workspace-mark")
			.attrs({ alt: "Sketchi", height: "30", src: "/icon.svg", width: "30" }),
		DrawingSwitcher(h, model),
		h.span.class("sk-pill workspace-unsaved").children("No sign-in · not saved"),
		h.div.class("workspace-actions").children(
			h.button
				.class("workspace-button")
				.attrs({ title: "Copy the whole drawing for Excalidraw", type: "button" })
				.on("click", Message.ClickedCopy({ target: "drawing" }))
				.children(Icon(h, "copy"), copyLabel(model, "drawing", "Copy all")),
			h.button
				.class("workspace-button workspace-button--primary")
				.attrs({ "aria-label": "Download .excalidraw", type: "button" })
				.on("click", Message.ClickedDownload())
				.children(
					Icon(h, "download"),
					"Download",
					h.span.class("workspace-extension").children(".excalidraw"),
				),
			IconButton(h, "inspector", "Inspector")
				.attrs({ "aria-controls": "inspector", "aria-expanded": `${model.isInspectorOpen}` })
				.on("click", Message.ToggledInspector()),
		),
	);
