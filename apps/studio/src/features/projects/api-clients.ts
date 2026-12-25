import { getArtifactEndpoint } from "@sketchi/diagrams/artifacts/get-artifact-endpoint";
import { Cause, Context, Effect, Layer, Schema } from "effect";
import { HttpApiClient, HttpApiGroup } from "effect/http-api";

import { StudioHttpApi, StudioHttpFailure } from "./http-api";

export class StudioApi extends Context.Service<StudioApi>()("studio/StudioApi", {
	make: HttpApiClient.make(StudioHttpApi),
}) {
	static readonly layer = Layer.effect(this, this.make);
}

export class ArtifactsApi extends Context.Service<ArtifactsApi>()("studio/ArtifactsApi", {
	make: HttpApiClient.fromGroup(HttpApiGroup.make("canvas").add(getArtifactEndpoint)),
}) {
	static readonly layer = Layer.effect(this, this.make);
}

/** A request that failed, in words for the user. */
export class StudioRequestError extends Schema.TaggedError<
	StudioRequestError,
	{ readonly brand: unique symbol }
>()("StudioRequestError", { message: Schema.String }) {}

/** Says what the server said, or `fallback` when no answer came or it made no sense. */
export const orRequestError = (fallback: string) =>
	Effect.mapError((error: unknown) => {
		if (Schema.is(StudioRequestError)(error)) return error;
		const message = Schema.is(StudioHttpFailure)(error) ? error.body.message : fallback;
		return new StudioRequestError({ message });
	});

/** Why a read failed, in words for the user. */
export function failureText({ cause }: { readonly cause: Cause.Cause<StudioRequestError> }) {
	const error = Cause.squash(cause);
	return error instanceof Error ? error.message : "Something went wrong. Reload the page.";
}

/** A page always opens with what is stored now, and keeps it for as long as it is open. */
export const readOnceWhileOpen = {
	idleTimeToLive: 0,
	refetchOnConnectivity: false,
	refetchOnVisibility: false,
	server: false,
	staleTime: 0,
} as const;
