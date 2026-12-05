import { type ArtifactProvenance } from "@sketchi/drawing/artifacts";

import { IconRouteLink } from "@/components/icon-action";

export function ArtifactSourceLink({ provenance }: { provenance?: ArtifactProvenance }) {
	if (!provenance) {
		return null;
	}

	return (
		<IconRouteLink
			icon="review"
			label="Source artifact"
			params={{ artifactId: provenance.sourceArtifactId }}
			to="/artifacts/$artifactId"
		/>
	);
}
