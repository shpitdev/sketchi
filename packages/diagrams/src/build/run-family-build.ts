import { type ArtifactBuildCapabilities, type BuildDelivery } from "./artifact-delivery";
import { flowchartDescriptor } from "../families/flowchart/family";

import { Effect } from "effect";

import { type ArtifactStorage } from "../artifacts/artifact-storage";
import { observeCodeModeBoundary, type ObservableCodeModeResult } from "./operation-metrics";
import { artifactBuildCapabilities } from "../artifacts/store-scene-exports";
import { BuildIconSource, catalogForRequest } from "../icons/node-logos";
import { type BuildRejection } from "./family-build-pipeline";
import { BuildRuntimeEnvironment } from "./host-environment";

export interface HostedBuild<A, E> {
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

export function buildFamily<
	F extends {
		readonly operation: string;
		readonly type: string;
		readonly contracts: { readonly output: { readonly Type: ObservableCodeModeResult } };
	},
>(
	family: F & {
		readonly build: HostedBuild<
			F["contracts"]["output"]["Type"],
			BuildRejection<F["contracts"]["output"]["Type"]>
		>;
	},
) {
	type Result = F["contracts"]["output"]["Type"];
	return (input: unknown) =>
		observeCodeModeBoundary(
			family.operation,
			input,
			runFamilyBuild<Result, BuildRejection<Result>>(family.build, input),
			{ artifactKind: family.type },
		);
}

export const buildFlowchart = buildFamily(flowchartDescriptor);
