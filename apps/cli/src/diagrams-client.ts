import { DiagramsHttpApi } from "@sketchi/diagrams/http-endpoints";
import { Effect } from "effect";
import { HttpClient } from "effect/http";
import { HttpApiClient } from "effect/http-api";

import { oneShotJsonClient } from "./one-shot-json-client";

export const diagramsClient = (endpoint: string) =>
	Effect.flatMap(HttpClient.HttpClient, (http) =>
		HttpApiClient.makeWith(DiagramsHttpApi, { httpClient: oneShotJsonClient(http, endpoint) }),
	);

export const decodeCreateCanvas = HttpApiClient.decodeResponse(DiagramsHttpApi, {
	group: "canvas",
	endpoint: "createCanvas",
});

export const decodeGenerate = HttpApiClient.decodeResponse(DiagramsHttpApi, {
	group: "generate",
	endpoint: "generate",
});
