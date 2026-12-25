import type { Html } from "effect/ui/html";

import { DrawingCanvas } from "@/components/lazy-drawing-canvas";
import { SvgIcon } from "@/components/svg-icon";
import { drawsOwnTitle, sceneDrawing, type StudioBuildState } from "./build-result";
import { DrawingActions } from "./drawing-actions";

/** One sheet of paper: the first screen writes on it, and every drawing lands on it. */
export const DrawingSheet = <M>(
	h: Html.H<M>,
	{
		build: { current, incomingParts, shown },
		isBusy,
		onShowCurrent,
		onStop,
	}: {
		readonly build: StudioBuildState;
		readonly isBusy: boolean;
		readonly onShowCurrent: M;
		readonly onStop: M;
	},
) =>
	h.section
		.id("playground-diagram")
		.class("studio__stage")
		.attrs({ "aria-busy": `${isBusy}`, "aria-label": "Diagram" })
		.children(
			h.div.class("studio__sheet sk-paper").children(
				(shown !== undefined || isBusy) &&
					h.header.class("studio__sheet-head").children(
						shown &&
							h.h2
								.class(drawsOwnTitle(shown.scene) && "sr-only")
								.attr("title", shown.title)
								.children(shown.title),
						shown &&
							shown !== current &&
							h.p
								.class("studio__sheet-older")
								.children(
									`Version ${shown.number}. Your next change starts from here.`,
									h.button
										.class("studio__button studio__button--link")
										.attr("type", "button")
										.on("click", onShowCurrent)
										.children(`Back to version ${current?.number}`),
								),
						shown && DrawingActions(h, { props: { artifactId: shown.artifactId } }),
						isBusy &&
							h.div
								.class("studio__sheet-stop")
								.children(
									h.button
										.class("studio__button studio__button--outline")
										.attr("type", "button")
										.on("click", onStop)
										.children(SvgIcon(h, "square"), "Stop"),
								),
					),
				shown &&
					DrawingCanvas(h, {
						drawing: sceneDrawing(shown.scene),
						followsDrawing: true,
						isReadOnly: true,
						title: shown.title,
					}),
				incomingParts.length > 0 &&
					h.ul
						.class("studio__loose-parts")
						.attr("aria-label", "Parts being drawn")
						.children(incomingParts.map((name) => h.li(name))),
			),
		);
