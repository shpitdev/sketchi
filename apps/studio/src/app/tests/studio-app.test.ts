// @vitest-environment jsdom
import { expect, it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { Router } from "effect/ui";
import { HtmlPlay, TestMediaQueries } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { vi } from "vitest";

import { PageRoute, routerOptions } from "../page-route";
import { StudioApp } from "../studio-app";

const drawingOf = (text: string) => ({
	appState: {},
	elements: [{ height: 20, id: text, text, type: "text", width: 80, x: 0, y: 0 }],
	files: {},
});

/** The part of Studio's API one saved diagram needs. */
function fakeApi() {
	const saves: { readonly drawing: unknown; readonly openedRevision: string | null }[] = [];
	const stored = { drawing: drawingOf("First"), revision: "rev_first" };
	const answers = {
		auth: { message: "Anonymous", status: "anonymous" },
		ok: true,
		session: { kind: "anonymous" },
	};
	const diagram = () => ({
		artifactId: "artifact",
		createdAt: "2026-12-24",
		drawingRevision: stored.revision,
		editUrl: "/diagrams/dia_test/edit",
		id: "dia_test",
		projectId: "proj_test",
		reviewUrl: "/diagrams/dia_test",
		source: { artifactId: "artifact", kind: "playground-artifact" },
		title: "Test diagram",
		updatedAt: "2026-12-24",
	});
	const project = {
		createdAt: "2026-12-24",
		diagramCount: 1,
		id: "proj_test",
		source: { artifactId: "artifact", kind: "playground-artifact" },
		title: "Test diagram",
		updatedAt: "2026-12-24",
	};
	const client = HttpClient.make((request, url) =>
		Effect.sync(() => {
			if (request.method === "PUT" && request.body._tag === "Uint8Array") {
				const drawing: unknown = JSON.parse(new TextDecoder().decode(request.body.body));
				saves.push({ drawing, openedRevision: url.searchParams.get("openedRevision") });
			}
			const isDrawing = request.method === "GET" && url.pathname.endsWith("/drawing");
			return HttpClientResponse.fromWeb(
				request,
				Response.json({
					...answers,
					...(isDrawing ? { drawing: stored.drawing } : { diagram: diagram(), project }),
				}),
			);
		}),
	).pipe(HttpClient.mapRequestInput(HttpClientRequest.prependUrl("http://studio.test")));
	return { layer: Layer.succeed(HttpClient.HttpClient, client), saves, stored };
}

it.effect("opens the newest saved drawing on Back, and saves over that one", () => {
	// jsdom has no fonts to register.
	Object.assign(document, { fonts: new Set() });
	vi.stubGlobal(
		"FontFace",
		class {
			constructor(readonly family: string) {}
		},
	);
	const api = fakeApi();
	return Effect.gen(function* () {
		const play = yield* HtmlPlay.make(StudioApp, Router.props(PageRoute));
		const router = yield* Router.Router;
		const canvas = Locator.attr("class", /sketchi-editor-surface/u);
		yield* Effect.andThen(router.navigate("/diagrams/dia_test"), TestHost.settle);
		Object.assign(api.stored, { drawing: drawingOf("Second"), revision: "rev_second" });
		yield* Effect.andThen(router.back, TestHost.settle);

		yield* play.keydown(canvas, "a", { ctrl: true });
		yield* play.keydown(canvas, "ArrowRight");
		yield* play.press("s", { ctrl: true });

		expect(api.saves).toMatchObject([
			{
				drawing: { elements: [{ text: "Second", x: 5 }] },
				openedRevision: "rev_second",
			},
		]);
	}).pipe(
		Effect.provide(
			Layer.mergeAll(
				Router.memory({ ...routerOptions, url: "/diagrams/dia_test/edit" }),
				TestMediaQueries.layer,
				api.layer,
			).pipe(Layer.provideMerge(TestHost.layer())),
		),
	);
});
