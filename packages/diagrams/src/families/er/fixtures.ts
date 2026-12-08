// Maintained fixture literals/factories are trusted: invalid fixture data is a startup defect, not user input.
import { Result } from "effect";
import { parseErDiagram } from "./document";

/** Employees who report to a manager, the same table, and may lead one department. */
export const orgChartEr = parseErDiagram({
	id: "org-schema",
	title: "Org schema",
	type: "er",
	entities: [
		{
			id: "employees",
			fields: [
				{ name: "id", type: "int", pk: true },
				{ name: "manager_id", type: "int", fk: true, nullable: true },
				{ name: "department_id", type: "int", fk: true },
				{ name: "name", type: "text" },
			],
		},
		{
			id: "departments",
			fields: [
				{ name: "id", type: "int", pk: true },
				{ name: "head_id", type: "int", fk: true, unique: true, nullable: true },
				{ name: "name", type: "text", unique: true },
			],
		},
	],
	relationships: [
		{
			id: "reports-to",
			from: "employees.id",
			to: "employees.manager_id",
			fromCardinality: "zero-or-one",
			toCardinality: "zero-or-many",
			label: "manages",
		},
		{
			id: "works-in",
			from: "departments.id",
			to: "employees.department_id",
			fromCardinality: "one",
			toCardinality: "one-or-many",
		},
		{
			id: "heads",
			from: "employees.id",
			to: "departments.head_id",
			fromCardinality: "zero-or-one",
			toCardinality: "zero-or-one",
			label: "heads",
		},
	],
}).pipe(Result.getOrThrow);
