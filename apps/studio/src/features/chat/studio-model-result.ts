import { FlowchartNodeKindSchema } from "@sketchi/diagrams/families/flowchart/document/diagram-schemas";
import { Predicate, Schema } from "effect";

export const EDIT_FLOWCHART_TOOL = "edit_flowchart";

const StudioModelRef = Schema.Struct({
	kind: Schema.optionalKey(Schema.String),
	id: Schema.optionalKey(Schema.String),
	path: Schema.optionalKey(Schema.String),
});
interface StudioModelRef extends Schema.Schema.Type<typeof StudioModelRef> {}

export const StudioModelResult = Schema.Struct({
	ok: Schema.Boolean,
	status: Schema.optionalKey(Schema.String),
	buildId: Schema.optionalKey(Schema.String),
	artifactId: Schema.optionalKey(Schema.String),
	shapes: Schema.optionalKey(Schema.Record(Schema.String, Schema.Array(Schema.String))),
	issues: Schema.Array(
		Schema.Struct({
			code: Schema.String,
			severity: Schema.optionalKey(Schema.String),
			stage: Schema.optionalKey(Schema.String),
			ref: Schema.optionalKey(StudioModelRef),
			message: Schema.String,
			hint: Schema.optionalKey(Schema.String),
		}),
	),
	quality: Schema.optionalKey(
		Schema.Struct({
			accepted: Schema.Boolean,
			score: Schema.optionalKey(Schema.Finite),
			threshold: Schema.optionalKey(Schema.Finite),
			failed: Schema.Array(
				Schema.Struct({
					code: Schema.String,
					severity: Schema.optionalKey(Schema.String),
					message: Schema.String,
					refs: Schema.Array(StudioModelRef),
				}),
			),
		}),
	),
});
export interface StudioModelResult extends Schema.Schema.Type<typeof StudioModelResult> {}

export const StudioRequestResult = Schema.Struct({
	...StudioModelResult.fields,
	logos: Schema.optionalKey(Schema.Array(Schema.String)),
});
export interface StudioRequestResult extends Schema.Schema.Type<typeof StudioRequestResult> {}

function field(value: unknown, key: string): unknown {
	return Predicate.isObject(value) ? value[key] : undefined;
}

function text(value: unknown): string | undefined {
	return typeof value === "string" && value !== "" ? value : undefined;
}

function number(value: unknown): number | undefined {
	return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function compactRef(ref: unknown): StudioModelRef | undefined {
	const kind = text(field(ref, "kind"));
	const id = text(field(ref, "id"));
	const path = text(field(ref, "path"));
	return kind || id || path
		? { ...(kind ? { kind } : {}), ...(id ? { id } : {}), ...(path ? { path } : {}) }
		: undefined;
}

function compactQuality(quality: unknown): StudioModelResult["quality"] {
	if (typeof field(quality, "accepted") !== "boolean") return undefined;
	const score = number(field(quality, "score"));
	const threshold = number(field(quality, "threshold"));
	const checks = field(quality, "checks");
	return {
		accepted: field(quality, "accepted") === true,
		...(score === undefined ? {} : { score }),
		...(threshold === undefined ? {} : { threshold }),
		failed: (Array.isArray(checks) ? checks : [])
			.filter((check: unknown) => field(check, "passed") === false)
			.map((check: unknown) => {
				const severity = text(field(check, "severity"));
				const refs = field(check, "refs");
				return {
					code: text(field(check, "code")) ?? "check",
					...(severity ? { severity } : {}),
					message: text(field(check, "message")) ?? "",
					refs: (Array.isArray(refs) ? refs : []).flatMap((ref: unknown) => {
						const compact = compactRef(ref);
						return compact ? [compact] : [];
					}),
				};
			}),
	};
}

const isFlowchartNodeKind = Schema.is(FlowchartNodeKindSchema);
const SHAPE_NAMES = new Map([
	["ellipse", "oval"],
	["cylinder", "database"],
	["pipe", "queue"],
	["bucket", "storage"],
]);

function drawnFlowchartShapes(result: unknown): StudioModelResult["shapes"] {
	const formats = field(field(result, "artifact"), "formats");
	const scene = (Array.isArray(formats) ? formats : []).find(
		(format: unknown) => field(format, "format") === "scene",
	);
	const elements = field(field(scene, "inline"), "elements");
	const shapes = new Map<string, string[]>();
	for (const element of Array.isArray(elements) ? elements : []) {
		const id = text(field(element, "nodeId"));
		const shape = text(field(element, "shape"));
		if (!id || !shape || !isFlowchartNodeKind(field(element, "kind"))) continue;
		const name = SHAPE_NAMES.get(shape) ?? shape;
		shapes.set(name, [...(shapes.get(name) ?? []), id]);
	}
	return shapes.size > 0 ? Object.fromEntries(shapes) : undefined;
}

export const UNREQUESTED_DIAMOND = "unrequested_diamond";

/** Whether an accepted drawing's issue leaves the model or the user something to do. */
const isWorthTelling = (issue: unknown): boolean =>
	(field(issue, "severity") !== "info" && field(issue, "code") !== "label_too_long") ||
	field(issue, "code") === UNREQUESTED_DIAMOND ||
	reportsCorrection(issue);

/** An accepted drawing's failed quality checks are left out: replies repeat them to the user as faults. */
export function studioModelResult(result: unknown): StudioModelResult {
	const ok = field(result, "ok") === true;
	const status = text(field(result, "status"));
	const buildId = text(field(result, "buildId"));
	const artifactId = text(field(field(result, "artifact"), "artifactId"));
	const issues = field(result, "issues");
	const quality = ok ? undefined : compactQuality(field(result, "quality"));
	const shapes = drawnFlowchartShapes(result);
	return {
		ok,
		...(status ? { status } : {}),
		...(buildId ? { buildId } : {}),
		...(artifactId ? { artifactId } : {}),
		...(shapes ? { shapes } : {}),
		issues: (Array.isArray(issues) ? issues : [])
			.filter((issue) => !ok || isWorthTelling(issue))
			.map((issue: unknown) => {
				const severity = text(field(issue, "severity"));
				const stage = text(field(issue, "stage"));
				const ref = compactRef(field(issue, "ref"));
				const hint = text(field(issue, "hint"));
				return {
					code: text(field(issue, "code")) ?? "issue",
					...(severity ? { severity } : {}),
					...(stage ? { stage } : {}),
					...(ref ? { ref } : {}),
					message: text(field(issue, "message")) ?? "",
					...(hint ? { hint } : {}),
				};
			}),
		...(quality ? { quality } : {}),
	};
}

/** The accepted spec of a saved ER diagram, which Studio may have corrected after the model's call. */
export const acceptedErSpec = (tool: string, output: unknown): object | undefined => {
	const spec = field(output, "normalizedSpec");
	return tool === "build_er_diagram" && field(output, "ok") === true && Predicate.isObject(spec)
		? spec
		: undefined;
};

/** Whether an issue reports that Studio changed the call before it built the diagram. */
export const reportsCorrection = (issue: unknown): boolean =>
	field(issue, "code") === "reference_resolved" &&
	(text(field(field(issue, "ref"), "path")) ?? "").startsWith("spec.");

export const MAX_BUILD_LOGOS = 32;

function collectIconSlugs(value: unknown, slugs: Set<string>): void {
	if (slugs.size >= MAX_BUILD_LOGOS) return;
	if (Array.isArray(value)) {
		for (const item of value) collectIconSlugs(item, slugs);
		return;
	}
	if (!Predicate.isObject(value)) return;
	for (const [key, item] of Object.entries(value)) {
		if (key === "icon") {
			const slug = typeof item === "string" ? item : field(item, "slug");
			if (typeof slug === "string" && slug !== "" && slugs.size < MAX_BUILD_LOGOS) slugs.add(slug);
		} else collectIconSlugs(item, slugs);
	}
}

export function studioRequestResult(result: unknown): StudioRequestResult {
	const compact = studioModelResult(result);
	if (!compact.ok) return compact;
	const logos = new Set<string>();
	collectIconSlugs(field(result, "normalizedSpec"), logos);
	return logos.size > 0 ? { ...compact, logos: [...logos] } : compact;
}
