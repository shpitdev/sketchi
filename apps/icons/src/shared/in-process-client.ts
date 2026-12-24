import { Effect, Layer } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";

// The address goes nowhere, but Vite's development server refuses asset requests for other hosts.
const OWN_ORIGIN = "http://localhost";

/** Answers the site's own relative addresses inside the Worker, without a network request. */
export const inProcessClient = (answer: (request: Request) => Promise<Response>) =>
	Layer.effect(
		HttpClient.HttpClient,
		Effect.map(HttpClient.HttpClient, (client) =>
			client.pipe(
				HttpClient.mapRequest(HttpClientRequest.prependUrl(OWN_ORIGIN)),
				HttpClient.transformResponse(
					Effect.provideService(FetchHttpClient.Fetch, (input, init) =>
						answer(new Request(input, { headers: new Headers(init?.headers) })),
					),
				),
			),
		),
	).pipe(Layer.provide(FetchHttpClient.layer));
