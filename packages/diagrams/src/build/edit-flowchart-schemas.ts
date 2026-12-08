import { flowchartBuild, FlowchartRequestText } from "../families/flowchart/build";
import { FlowchartEditsSchema } from "../families/flowchart/edits";
import { BuildOptions } from "./artifact-delivery";

import { Schema } from "effect";

import {
	literals,
	NonEmptyString,
	optionalContract,
	requiredObject,
	RequiredNonEmptyString,
} from "./request-fields";

export const EditFlowchartRequest = Schema.Struct({
	requestId: optionalContract(NonEmptyString),
	artifactId: RequiredNonEmptyString,
	edits: requiredObject(FlowchartEditsSchema),
	request: optionalContract(FlowchartRequestText),
	options: optionalContract(BuildOptions),
}).annotate({ identifier: undefined });

export interface EditFlowchartRequest extends Schema.Schema.Type<typeof EditFlowchartRequest> {}

export const EditFlowchartAccepted = Schema.Struct({
	...flowchartBuild.contracts.accepted.fields,
	edits: FlowchartEditsSchema,
}).annotate({ identifier: undefined });

export interface EditFlowchartAccepted extends Schema.Schema.Type<typeof EditFlowchartAccepted> {}
export const EditFlowchartRejected = Schema.Struct({
	...flowchartBuild.contracts.rejected.fields,
	status: literals([
		...flowchartBuild.contracts.rejected.fields.status.literals,
		"not_found",
		"invalid_edit",
	]),
}).annotate({ identifier: undefined });

export interface EditFlowchartRejected extends Schema.Schema.Type<typeof EditFlowchartRejected> {}
export const EditFlowchartResultSchema = Schema.Union([
	EditFlowchartAccepted,
	EditFlowchartRejected,
]);
export type EditFlowchartResult = typeof EditFlowchartResultSchema.Type;
