import type { DiagramFamily } from "@sketchi/diagrams/family-registry";
import { Predicate } from "effect";

/** A spec the model may still be writing, so any field can be missing or cut short. */
type WrittenSpec = Readonly<Record<string, unknown>>;

export interface NamedPart {
	readonly name: string;
	readonly part: unknown;
}

export interface WrittenDiagram {
	readonly noun: string;
	/** The named parts in a call's input, also while the model is still writing it. */
	readonly namedParts: (input: unknown) => readonly NamedPart[];
}

/** The entries written so far of a field that holds parts, as a list or by id. */
function writtenParts(field: unknown): readonly unknown[] {
	if (Array.isArray(field)) return field;
	return Predicate.isObject(field) ? Object.values(field) : [];
}

export const writtenField = (part: unknown, name: string): unknown =>
	Predicate.isObject(part) ? part[name] : undefined;

/** A part is written as its name, or as an object that carries one. */
function writtenName(part: unknown): string | undefined {
	const name = Predicate.isObject(part) ? (part["label"] ?? part["name"] ?? part["id"]) : part;
	return typeof name === "string" && name.trim() !== "" ? name : undefined;
}

const writtenDiagram = (
	noun: string,
	partsOf: (spec: WrittenSpec) => readonly unknown[],
): WrittenDiagram => ({
	noun,
	namedParts: (input) => {
		const spec = writtenField(input, "spec");
		if (!Predicate.isObject(spec)) return [];
		return partsOf(spec).flatMap((part) => {
			const name = writtenName(part);
			return name === undefined ? [] : [{ name, part }];
		});
	},
});

const topicsUnder = (topic: unknown): readonly unknown[] => [
	topic,
	...writtenParts(writtenField(topic, "children")).flatMap(topicsUnder),
];

const stepsOf = (stage: unknown) => writtenParts(writtenField(stage, "steps"));

/** A start, end or choice marker is drawn without a name unless it was given one. */
const isNamedState = (state: unknown) =>
	writtenField(state, "kind") === undefined || writtenField(state, "label") !== undefined;

export const WRITTEN_DIAGRAMS: Readonly<Record<DiagramFamily["docs"]["toolName"], WrittenDiagram>> =
	{
		build_flowchart: writtenDiagram("flowchart", (spec) => writtenParts(spec["nodes"])),
		build_mindmap: writtenDiagram("mindmap", (spec) => topicsUnder(spec["root"])),
		build_sequence_diagram: writtenDiagram("sequence diagram", (spec) =>
			writtenParts(spec["participants"]),
		),
		build_timeline: writtenDiagram("timeline", (spec) => writtenParts(spec["events"])),
		build_chart: writtenDiagram("chart", (spec) => writtenParts(spec["categories"])),
		build_state_machine: writtenDiagram("state machine", (spec) =>
			writtenParts(spec["states"]).filter(isNamedState),
		),
		build_gantt: writtenDiagram("Gantt chart", (spec) => writtenParts(spec["tasks"])),
		build_er_diagram: writtenDiagram("ER diagram", (spec) => writtenParts(spec["entities"])),
		build_class_diagram: writtenDiagram("class diagram", (spec) => writtenParts(spec["classes"])),
		build_org_chart: writtenDiagram("org chart", (spec) => writtenParts(spec["people"])),
		build_venn_diagram: writtenDiagram("Venn diagram", (spec) => writtenParts(spec["sets"])),
		build_journey_map: writtenDiagram("journey map", (spec) =>
			writtenParts(spec["stages"]).flatMap(stepsOf),
		),
		build_sankey: writtenDiagram("Sankey diagram", (spec) => writtenParts(spec["nodes"])),
		build_wireframe: writtenDiagram("wireframe", (spec) => writtenParts(spec["screens"])),
		build_quadrant_chart: writtenDiagram("quadrant chart", (spec) => writtenParts(spec["points"])),
	};
