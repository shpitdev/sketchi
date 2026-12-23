import type { Html } from "effect/ui/html";

import { SAMPLE_FAMILIES } from "../samples/sample-diagrams";
import { Icon, IconButton } from "./icon-view";
import { WorkspaceMessage as Message } from "./workspace-messages";
import { isEdited, type WorkspaceModel } from "./workspace-model";

type H = Html.H<Message>;

const familyName = (type: string) =>
	`${type.charAt(0).toUpperCase()}${type.slice(1).replaceAll("-", " ")}`;

const SampleSwitcher = (h: H, model: WorkspaceModel) => {
	const wasEdited = (id: string) => {
		const drawing = model.drawings[id];
		return drawing !== undefined && isEdited(drawing);
	};
	return h.select
		.class("editor-samples")
		.attr("aria-label", "Sample diagram")
		.value(model.sampleId)
		.on("change", ({ value }) => Message.ChoseSample({ id: value }))
		.children(
			SAMPLE_FAMILIES.map(({ diagrams, type }) =>
				h.optgroup
					.key(type)
					.attr("label", familyName(type))
					.children(
						diagrams.map(({ id, title }) =>
							h.option
								.key(id)
								.attr("value", id)
								.children(wasEdited(id) ? `${title} (edited)` : title),
						),
					),
			),
		);
};

export const TopBarView = (h: H, model: WorkspaceModel) =>
	h.header.class("editor-top-bar").children(
		h.img
			.class("editor-mark")
			.attrs({ alt: "Sketchi", height: "30", src: "/icon.svg", width: "30" }),
		SampleSwitcher(h, model),
		h.span.class("sk-pill editor-unsaved").children("No sign-in · not saved"),
		h.div.class("editor-actions").children(
			h.button
				.class("editor-button")
				.attrs({ title: "Copy the whole drawing for Excalidraw", type: "button" })
				.on("click", Message.ClickedCopy({ isWholeDrawing: true }))
				.children(Icon(h, "copy"), "Copy all"),
			h.button
				.class("editor-button editor-button--primary")
				.attrs({ "aria-label": "Download .excalidraw", type: "button" })
				.on("click", Message.ClickedDownload())
				.children(
					Icon(h, "download"),
					"Download",
					h.span.class("editor-extension").children(".excalidraw"),
				),
			IconButton(h, "inspector", "Inspector")
				.attrs({ "aria-controls": "inspector", "aria-expanded": `${model.isInspectorOpen}` })
				.on("click", Message.ToggledInspector()),
		),
	);
