import type { Html } from "effect/ui/html";

import { PageRoute } from "./page-route";

export const NotFoundPage = <M>(h: Html.H<M>) =>
	h.main
		.class("sketchi-icons-not-found")
		.children(
			h.h1("Not found"),
			h.a.attr("href", PageRoute.Catalog.href()).children("Browse icons"),
		);
