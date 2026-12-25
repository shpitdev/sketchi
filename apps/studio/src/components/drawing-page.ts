import { Effect } from "effect";
import { Component, Mount, type View } from "effect/ui";
import type { Html } from "effect/ui/html";

import { preloadCanvas } from "./lazy-drawing-canvas";
import { StudioHeader } from "./studio-header";

/** A page that is one drawing under the header. */
export const DrawingPage = <
	M,
	const Route extends View.Children<M>,
	const Stage extends View.Children<M>,
>(
	h: Html.H<M>,
	{ route, stage }: { readonly route: Route; readonly stage: Stage },
) =>
	h.main
		.class("artifact-view")
		.children(
			StudioHeader(h, { isRuled: true, route }),
			h.section.class("artifact-view__stage").children(stage),
		);

const LoadCanvas = Mount.make("LoadCanvas", {}, () => Effect.as(preloadCanvas, Component.noop));

/** Stands in for a drawing while it is read. */
export const DrawingLoading = <M>(h: Html.H<M>, text: string) =>
	h.p.class("artifact-view__message").onMount(LoadCanvas()).children(text);

export const StageError = <M>(h: Html.H<M>, text: string) =>
	h.p.class("artifact-view__message artifact-view__message--error").children(text);
