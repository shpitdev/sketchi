import type { Html } from "effect/ui/html";

export const NotFoundPage = <M>(h: Html.H<M>) =>
	h.main.class("studio-not-found").children(h.h1("Playground route not found"));
