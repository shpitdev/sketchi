import { Effect, Layer } from "effect";
import { FetchHttpClient } from "effect/http";
import { Router } from "effect/ui";
import { BrowserRouter, HtmlHydrate } from "effect/ui/html";

import { PageRoute, routerOptions } from "./app/page-route";
import { StudioApp } from "./app/studio-app";

// Escape or a press closes the tooltips until the pointer or the focus moves on.
const closeTooltips = (closed: boolean) =>
	document.documentElement.toggleAttribute("data-tooltips-closed", closed);
document.addEventListener("keydown", ({ key }) => closeTooltips(key === "Escape"));
document.addEventListener("pointerdown", () => closeTooltips(true));
document.addEventListener("pointerout", () => closeTooltips(false));

const state = JSON.parse(document.getElementById("state")!.textContent);
Effect.runFork(
	Layer.launch(
		HtmlHydrate.hydrate(
			StudioApp,
			Router.props(PageRoute),
			document.getElementById("app")!,
			state,
		).pipe(Layer.provide([BrowserRouter.layer(routerOptions), FetchHttpClient.layer])),
	),
);
