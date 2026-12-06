import {
	type CoverageIssue,
	keepsLabels,
	keepsLinks,
	keepsMembers,
	linkLabel,
	listed,
	normalized,
} from "../../request-coverage";
import type { ErDiagram, ErEntity, ErRelationship } from "./document";

/** What an ER diagram can miss of the tables its request creates as SQL. */
export type ErCoverageCode =
	| "er_table_missing"
	| "er_column_missing"
	| "er_marker_mismatch"
	| "er_reference_missing";

interface ColumnMarkers {
	readonly pk: boolean;
	readonly fk: boolean;
	readonly unique: boolean;
	readonly nullable: boolean;
}

interface DeclaredColumn extends ColumnMarkers {
	readonly name: string;
}

interface DeclaredTable {
	readonly name: string;
	readonly columns: readonly DeclaredColumn[];
	readonly references: readonly string[];
}

const CREATE_TABLE =
	/create\s+table\s+(?:if\s+not\s+exists\s+)?(?:\w+\.)?[`"[]?(\w+)[`"\]]?\s*\(/giu;

function parenBody(source: string, open: number): string {
	let depth = 0;
	for (let index = open; index < source.length; index += 1) {
		if (source[index] === "(") depth += 1;
		else if (source[index] === ")") {
			depth -= 1;
			if (depth === 0) return source.slice(open + 1, index);
		}
	}
	return source.slice(open + 1);
}

function splitTopLevel(body: string): string[] {
	const parts: string[] = [];
	let depth = 0;
	let current = "";
	for (const character of body) {
		if (character === "(") depth += 1;
		else if (character === ")") depth -= 1;
		if (character === "," && depth === 0) {
			parts.push(current);
			current = "";
		} else current += character;
	}
	parts.push(current);
	return parts.map((part) => part.trim()).filter(Boolean);
}

const columnNames = (list: string) =>
	[...list.matchAll(/[`"[]?(\w+)[`"\]]?/gu)].map((entry) => (entry[1] ?? "").toLowerCase());

function declaredTables(request: string): DeclaredTable[] {
	return [...request.matchAll(CREATE_TABLE)].flatMap((match) => {
		const name = match[1];
		if (!name) return [];
		const items = splitTopLevel(parenBody(request, (match.index ?? 0) + match[0].length - 1));
		const references: string[] = [];
		const tablePk = new Set<string>();
		const tableUnique = new Set<string>();
		const tableFk = new Set<string>();
		const inline: { name: string; item: string }[] = [];
		for (const item of items) {
			const reference = /\breferences\s+(?:\w+\.)?[`"[]?(\w+)/iu.exec(item)?.[1];
			if (reference) references.push(reference);
			const constraint =
				/^(?:constraint\s+\w+\s+)?(primary\s+key|unique|foreign\s+key)\s*(?:\w+\s*)?\(([^)]*)\)/iu.exec(
					item,
				);
			if (constraint) {
				const kind = (constraint[1] ?? "").toLowerCase();
				const target = kind.startsWith("primary")
					? tablePk
					: kind === "unique"
						? tableUnique
						: tableFk;
				for (const column of columnNames(constraint[2] ?? "")) target.add(column);
				continue;
			}
			if (/^(?:primary|foreign|constraint|unique|check|index|key|exclude)\b/iu.test(item)) continue;
			const column = /^[`"[]?(\w+)/u.exec(item)?.[1];
			if (column) inline.push({ name: column, item });
		}
		const columns = inline.map(({ name: column, item }) => {
			const key = column.toLowerCase();
			const pk = /\bprimary\s+key\b/iu.test(item) || tablePk.has(key);
			return {
				name: column,
				pk,
				fk: /\breferences\b/iu.test(item) || tableFk.has(key),
				unique: !pk && (/\bunique\b/iu.test(item) || tableUnique.has(key)),
				nullable: !pk && !/\bnot\s+null\b/iu.test(item),
			};
		});
		return [{ name, columns, references }];
	});
}

function erIssues(request: string, diagram: ErDiagram): CoverageIssue<ErCoverageCode>[] {
	const tables = declaredTables(request);
	if (tables.length === 0) return [];
	const byName = new Map<string, ErEntity>();
	for (const entity of diagram.entities) {
		for (const key of [entity.id, entity.name ?? ""])
			if (key) byName.set(key.toLowerCase(), entity);
	}
	const relationships = diagram.relationships;
	const issues: CoverageIssue<ErCoverageCode>[] = [];
	const missingTables = tables.filter((table) => !byName.has(table.name.toLowerCase()));
	if (missingTables.length > 0) {
		issues.push({
			code: "er_table_missing",
			message: `The request creates ${listed(missingTables.map((table) => table.name))}, but the diagram has no such entity. Draw every table with all its columns.`,
		});
	}
	for (const table of tables) {
		const entity = byName.get(table.name.toLowerCase());
		if (!entity) continue;
		const id = entity.id;
		const fields = new Map(
			entity.fields.map((field) => [field.name.toLowerCase(), field] as const),
		);
		const missing = table.columns.filter((column) => !fields.has(column.name.toLowerCase()));
		if (missing.length > 0) {
			issues.push({
				code: "er_column_missing",
				message: `${table.name} has the columns ${listed(missing.map((column) => column.name))} in the request, but its entity lists ${missing.length === 1 ? "no such field" : "none of them"}. Keep every column.`,
			});
		}
		const wrong = table.columns.flatMap((column) => {
			const shown = fields.get(column.name.toLowerCase());
			if (!shown) return [];
			const fixes = [
				column.pk && !shown.pk ? "PK" : "",
				column.fk && !shown.fk ? "FK" : "",
				column.unique && !shown.unique ? "UK" : "",
				column.nullable && !shown.nullable ? "nullable (?)" : "",
				!column.nullable && shown.nullable ? "not nullable (no ?)" : "",
			].filter(Boolean);
			return fixes.length > 0 ? [`${column.name} ${fixes.join(" ")}`] : [];
		});
		if (wrong.length > 0) {
			issues.push({
				code: "er_marker_mismatch",
				message: `In ${table.name}, the SQL makes ${listed(wrong)}, but the entity shows otherwise. Mark every key PK, FK or UK and every column without NOT NULL with ?, as the SQL states.`,
			});
		}
		for (const reference of table.references) {
			const other = byName.get(reference.toLowerCase());
			if (!other || other === entity) continue;
			const otherId = other.id;
			const drawn = relationships.some((relationship) => {
				const from = relationship.from.split(".")[0];
				const to = relationship.to.split(".")[0];
				return (from === id && to === otherId) || (from === otherId && to === id);
			});
			if (!drawn) {
				issues.push({
					code: "er_reference_missing",
					message: `${table.name} references ${reference}, but no relationship joins them. Draw it from ${table.name} to ${reference}.`,
				});
			}
		}
	}
	return issues;
}

const entityLabel = (entity: ErEntity) => normalized(entity.name || entity.id);

function relationshipLinks(diagram: ErDiagram): string[] {
	const names = new Map(diagram.entities.map((entity) => [entity.id, entityLabel(entity)]));
	return diagram.relationships.map((relationship: ErRelationship) =>
		linkLabel(names, relationship.from, relationship.to),
	);
}

/** Whether a repair keeps every table with its columns, and every relationship. */
function keepsErStructure(_request: string, original: ErDiagram, repaired: ErDiagram): boolean {
	return (
		keepsLabels(original.entities, repaired.entities, entityLabel) &&
		keepsMembers(original.entities, repaired.entities, entityLabel, (entity) => entity.fields) &&
		keepsLinks(relationshipLinks(original), relationshipLinks(repaired))
	);
}

export const erCoverage = { check: erIssues, keeps: keepsErStructure };
