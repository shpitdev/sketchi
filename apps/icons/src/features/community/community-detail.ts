import { DateTime, Option } from "effect";
import type { Html } from "effect/ui/html";

import { DetailDialog } from "../../components/detail-dialog";
import { NamesToggle, PreviewToggle } from "../../components/drawing-toggles";
import { DrawnIcon } from "../../components/drawn-icon";
import type { DrawingDisplayState } from "../browser/drawing-display";
import type { CommunityIconEntry } from "./community-icons";
import { type CommunityDetailAction, CommunityMessage } from "./community-message";

const ACTIONS: readonly { readonly action: CommunityDetailAction; readonly label: string }[] = [
	{ action: "copy-excalidraw", label: "Copy for Excalidraw" },
	{ action: "copy-slug", label: "Copy slug" },
	{ action: "download", label: "Download .excalidrawlib" },
];

const publishedOn = (createdAt: string) =>
	Option.map(DateTime.make(createdAt), DateTime.formatLocal({ dateStyle: "medium" }));

export const CommunityDetail = (
	h: Html.H<CommunityMessage>,
	{ isNamed, preview }: DrawingDisplayState,
	icon: CommunityIconEntry | undefined,
) =>
	DetailDialog(h, {
		content: icon
			? {
					body: [
						h.div
							.class("icon-detail__preview")
							.attr("data-preview", preview)
							.children(
								DrawnIcon(h, {
									accessibleName: `${icon.name} preview`,
									className: "community-detail__drawing",
									name: isNamed ? icon.name : null,
									preview,
									recipe: icon.recipe,
								}),
							),
						h.div
							.class("icon-detail__preview-row")
							.children(NamesToggle(h, { key: "detail" }), PreviewToggle(h, { key: "detail" })),
						h.div
							.class("icon-detail__url")
							.children(h.span("Diagram icon slug"), h.code(icon.slug)),
						h.div.class("icon-detail__actions").children(
							ACTIONS.map(({ action, label }) =>
								h.button
									.key(action)
									.class(action === "copy-excalidraw" && "is-primary")
									.attr("type", "button")
									.on("click", CommunityMessage.ClickedDetailAction({ action }))
									.children(label),
							),
						),
					],
					name: icon.name,
					subtitle: Option.getOrNull(
						Option.map(publishedOn(icon.createdAt), (date) =>
							h.time.attr("datetime", icon.createdAt).children(date),
						),
					),
				}
			: null,
		onClose: CommunityMessage.ClosedDetail(),
	});
