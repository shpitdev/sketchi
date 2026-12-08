import { type ArtifactBuildCapabilities, type BuildDelivery } from "./artifact-delivery";
import { familyForType, type DiagramFamily } from "../family-registry";

import { Effect } from "effect";

import { type ArtifactStorage } from "../artifacts/artifact-storage";
import { observeCodeModeBoundary } from "./operation-metrics";
import { artifactBuildCapabilities } from "../artifacts/store-scene-exports";
import { BuildIconSource, catalogForRequest } from "../icons/node-logos";
import { type BuildRejection } from "./define-family-build";
import { BuildRuntimeEnvironment } from "./host-environment";

/** The host supplies one catalog and artifact boundary to both builds and edits. */
interface HostedBuild<A, E> {
	readonly run: (
		input: unknown,
		capabilities: ArtifactBuildCapabilities<BuildRuntimeEnvironment | ArtifactStorage>,
		delivery?: Pick<BuildDelivery, "provenance">,
	) => Effect.Effect<A, E, BuildRuntimeEnvironment | ArtifactStorage | BuildIconSource>;
}
export function runFamilyBuild<A, E>(
	build: HostedBuild<A, E>,
	input: unknown,
	delivery?: Pick<BuildDelivery, "provenance">,
) {
	return Effect.gen(function* () {
		const environment = yield* BuildRuntimeEnvironment;
		return yield* build.run(input, yield* artifactBuildCapabilities, delivery).pipe(
			Effect.provideService(BuildIconSource, {
				catalog: (document) =>
					catalogForRequest(environment.icons, environment.communityIcons, document),
				fillNamedLogos: environment.fillNamedLogos === true,
			}),
		);
	});
}

/** A family's build bound at the host, observed at the Code Mode boundary with typed errors kept. */
export function buildFamily<F extends DiagramFamily>(family: F) {
	type Result = F["contracts"]["output"]["Type"];
	return (input: unknown) =>
		observeCodeModeBoundary(
			family.operation,
			input,
			runFamilyBuild<Result, BuildRejection<Result>>(family.build, input),
		);
}

export const buildFlowchart = buildFamily(familyForType("flowchart"));
