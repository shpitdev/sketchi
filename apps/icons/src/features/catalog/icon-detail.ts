import type { IconRecipe } from "@sketchi/drawing";
import { formatCollectionLabel, type SketchiIcon } from "@sketchi/icon-catalog";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";

import { DetailDialog } from "../../components/detail-dialog";
import { NamesToggle, PreviewToggle } from "../../components/drawing-toggles";
import { DrawnIcon } from "../../components/drawn-icon";
import { IconMark } from "../../components/icon-mark";
import type { DrawingDisplayState } from "../browser/drawing-display";
import { CatalogMessage } from "./catalog-model";
import type { IconDetailAction } from "./icon-exports";
import { permanentSvgUrl } from "./permanent-svg-url";

const ACTIONS: readonly { readonly action: IconDetailAction; readonly label: string }[] = [
	{ action: "copy-svg", label: "Copy SVG" },
	{ action: "copy-url", label: "Copy URL" },
	{ action: "copy-jsx", label: "Copy JSX" },
	{ action: "copy-data-uri", label: "Copy data URI" },
	{ action: "download", label: "Download SVG" },
	{ action: "copy-excalidraw", label: "Copy for Excalidraw" },
];

function formatBytes(bytes: number): string {
	return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`;
}

export interface IconDetailProps {
	readonly busyAction: IconDetailAction | null;
	readonly display: DrawingDisplayState;
	/** `null` once the drawings are in and this icon has none. */
	readonly drawing: IconRecipe | "loading" | null;
	readonly icon: SketchiIcon | undefined;
}

const DetailBody = (
	h: Html.H<CatalogMessage>,
	icon: SketchiIcon,
	{ busyAction, display, drawing }: IconDetailProps,
) => {
	const { isNamed, preview } = display;
	const figure = (caption: string, preview: View.Input<CatalogMessage>) =>
		h.figure
			.class("icon-detail__figure")
			.children(
				h.div.class("icon-detail__preview").attr("data-preview", display.preview).children(preview),
				h.figcaption(caption),
			);
	const fact = (term: string, value: string) => h.div(h.dt(term), h.dd(value));
	return [
		drawing
			? h.div.class("icon-detail__previews").children(
					figure("SVG", IconMark(h, { alt: `${icon.name} SVG`, icon, preview })),
					figure(
						"Hand-drawn",
						drawing === "loading"
							? h.span
									.class("icon-detail__drawing-loading")
									.attrs({ "aria-label": "Loading the drawing", role: "status" })
							: DrawnIcon(h, {
									accessibleName: `${icon.name} hand-drawn`,
									className: "icon-detail__drawing",
									name: isNamed ? icon.name : null,
									preview,
									recipe: drawing,
								}),
					),
				)
			: h.div
					.class("icon-detail__preview")
					.attr("data-preview", preview)
					.children(IconMark(h, { alt: `${icon.name} preview`, icon, preview })),
		h.div
			.class("icon-detail__preview-row")
			.children(drawing && NamesToggle(h, { key: "detail" }), PreviewToggle(h, { key: "detail" })),
		h.dl
			.class("icon-detail__meta")
			.children(
				fact("Dimensions", `${icon.viewBox.width} × ${icon.viewBox.height}`),
				fact("File size", formatBytes(icon.bytes)),
				icon.variant && fact("Style", icon.variant === "text" ? "Wordmark" : icon.variant),
			),
		h.div
			.class("icon-detail__url")
			.children(h.span("Permanent SVG URL"), h.code(permanentSvgUrl(icon.slug))),
		h.div.class("icon-detail__actions").children(
			ACTIONS.filter(({ action }) => action !== "copy-excalidraw" || drawing).map(
				({ action, label }) =>
					h.button
						.key(action)
						.class(action === "copy-svg" && "is-primary")
						.attr("type", "button")
						.disabled(
							busyAction !== null || (action === "copy-excalidraw" && drawing === "loading"),
						)
						.on("click", CatalogMessage.ClickedDetailAction({ action }))
						.children(busyAction === action ? "Working" : label),
			),
		),
		icon.aliases.length > 0 &&
			h.p.class("icon-detail__aliases").children(`Also found by: ${icon.aliases.join(", ")}`),
	];
};

export const IconDetail = (h: Html.H<CatalogMessage>, props: IconDetailProps) =>
	DetailDialog(h, {
		content: props.icon
			? {
					body: DetailBody(h, props.icon, props),
					name: props.icon.name,
					subtitle: formatCollectionLabel(props.icon.collection),
				}
			: null,
		onClose: CatalogMessage.ClosedDetail(),
	});
