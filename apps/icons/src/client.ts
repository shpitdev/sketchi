import { Effect, Layer } from "effect";
import { FetchHttpClient } from "effect/http";
import { Router } from "effect/ui";
import { BrowserRouter, HtmlHydrate } from "effect/ui/html";

import { IconsApp } from "./app/icons-app";
import { PageRoute } from "./app/page-route";
import { FirstCatalogIcons } from "./features/catalog/catalog-icons";
import { FirstPackIcons, ShelvedPack, ShelvedPacks } from "./features/packs/published-packs";

const state = JSON.parse(document.getElementById("state")!.textContent);
Effect.runFork(
	Layer.launch(
		HtmlHydrate.hydrate(
			IconsApp,
			Router.props(PageRoute),
			document.getElementById("app")!,
			state,
		).pipe(
			Layer.provide([
				BrowserRouter.layer({ routes: PageRoute }),
				FirstCatalogIcons.browserLayer,
				FirstPackIcons.browserLayer,
				ShelvedPack.browserLayer.pipe(Layer.provideMerge(ShelvedPacks.browserLayer)),
			]),
			Layer.provide(FetchHttpClient.layer),
		),
	),
);
