import { Schema } from "effect";
import { HttpApiEndpoint } from "effect/http-api";

import { failures } from "../http-failures";
import { GetArtifactAccepted, GetArtifactRejected } from "./get-artifact-schemas";

export const getArtifactEndpoint = HttpApiEndpoint.get(
	"getArtifact",
	"/api/v1/artifacts/:artifactId",
	{
		params: { artifactId: Schema.String },
		query: {
			format: Schema.optionalKey(Schema.String),
			inline: Schema.optionalKey(Schema.String),
			raw: Schema.optionalKey(Schema.String),
		},
		success: GetArtifactAccepted,
		error: failures(GetArtifactRejected),
	},
);
