import { Context, type Effect } from "effect";

import type {
	DiagramGenerationCandidate,
	DiagramGenerationProviderId,
	DiagramGenerationRequest,
} from "./generation-request";
import type { DiagramGenerationError } from "./generation-errors";

export class DiagramGenerationClient extends Context.Service<
	DiagramGenerationClient,
	{
		readonly generate: (
			request: DiagramGenerationRequest,
		) => Effect.Effect<DiagramGenerationCandidate, DiagramGenerationError>;
		readonly provider: DiagramGenerationProviderId;
	}
>()("@sketchi/diagram-generation/DiagramGenerationClient") {}
