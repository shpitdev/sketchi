import { Predicate, Schema } from "effect";

/** Which element an issue is about: "spec.nodes.blank" says which node to fix. */
const StudioModelRef = Schema.Struct({
	kind: Schema.optionalKey(Schema.String),
	id: Schema.optionalKey(Schema.String),
	path: Schema.optionalKey(Schema.String),
});
export interface StudioModelRef extends Schema.Schema.Type<typeof StudioModelRef> {}

/**
 * What the model reads of a build: whether it was accepted, the saved artifact, and what to fix,
 * each issue and failed quality check with the element it names. The scene, its files and the
 * normalized spec stay with the client; the model already has the spec it sent in its own tool
 * call.
 */
export const StudioModelResult = Schema.Struct({
	ok: Schema.Boolean,
	status: Schema.optionalKey(Schema.String),
	buildId: Schema.optionalKey(Schema.String),
	artifactId: Schema.optionalKey(Schema.String),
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
	/** The quality gate's verdict and the checks it failed, each with the elements it names. */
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

/**
 * What a chat request carries of an earlier build: what the model reads, and the logos an
 * accepted build drew, which later edits may keep.
 */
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

/** A build tool's full result, compacted to what the model reads. */
export function studioModelResult(result: unknown): StudioModelResult {
	const status = text(field(result, "status"));
	const buildId = text(field(result, "buildId"));
	const artifactId = text(field(field(result, "artifact"), "artifactId"));
	const issues = field(result, "issues");
	const quality = compactQuality(field(result, "quality"));
	return {
		ok: field(result, "ok") === true,
		...(status ? { status } : {}),
		...(buildId ? { buildId } : {}),
		...(artifactId ? { artifactId } : {}),
		issues: (Array.isArray(issues) ? issues : []).map((issue: unknown) => {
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

/** The most logo slugs one build result carries forward. */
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

/**
 * A build tool's full result, compacted for a later chat request: what the model reads, and the
 * logos an accepted build's normalized spec places. Each was grounded in what the user named
 * when the build ran.
 */
export function studioRequestResult(result: unknown): StudioRequestResult {
	const compact = studioModelResult(result);
	if (!compact.ok) return compact;
	const logos = new Set<string>();
	collectIconSlugs(field(result, "normalizedSpec"), logos);
	return logos.size > 0 ? { ...compact, logos: [...logos] } : compact;
}
