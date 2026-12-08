import { Array as Arr } from "effect";

import { SKETCHI_DIAGRAM_STYLE } from "@sketchi/drawing";

import { cleanToolString } from "../../../tool-text";
import { slug } from "../../../ids";
import { type ClassDiagram, type ClassDocument, classDiagramType } from "./class-schemas";
import {
	parseClassAttributeShorthand,
	parseClassMethodShorthand,
	parseClassParameterShorthand,
} from "./resolve-shorthand";

/** Clean authored text and reserve explicit relationship ids before filling omissions. */
export function normalizeClass(spec: ClassDocument): ClassDiagram {
	const title = cleanToolString(spec.title);
	const cleaned = (value: string | undefined) => (value && cleanToolString(value)) || undefined;
	const optional = (key: string, value: string | undefined) =>
		value && cleanToolString(value) ? { [key]: cleanToolString(value) } : {};
	const flag = (key: string, value: boolean | undefined) => (value ? { [key]: true } : {});
	// An omitted id takes the next `relationship-<n>` no relationship claims explicitly.
	const used = new Set(
		Arr.flatMap(spec.relationships, (relationship) => {
			const id = cleaned(relationship.id);
			return id === undefined ? [] : [id];
		}),
	);
	const relationshipId = (index: number) => {
		let number = index + 1;
		while (used.has(`relationship-${number}`)) number += 1;
		used.add(`relationship-${number}`);
		return `relationship-${number}`;
	};
	return {
		id: cleaned(spec.id) ?? (slug(title) || "sketchi-class-diagram"),
		title,
		type: classDiagramType,
		classes: Arr.map(spec.classes, (node) => ({
			id: cleanToolString(node.id),
			...optional("name", node.name),
			...(node.kind ? { kind: node.kind } : {}),
			...optional("stereotype", node.stereotype),
			attributes: Arr.map(node.attributes, (input) => {
				const attribute =
					typeof input === "string" ? parseClassAttributeShorthand(cleanToolString(input)) : input;
				return {
					name: cleanToolString(attribute.name),
					...optional("type", attribute.type),
					...(attribute.visibility ? { visibility: attribute.visibility } : {}),
					...flag("static", attribute.static),
				};
			}),
			methods: Arr.map(node.methods, (input) => {
				const method =
					typeof input === "string" ? parseClassMethodShorthand(cleanToolString(input)) : input;
				return {
					name: cleanToolString(method.name),
					params: Arr.map(method.params, (param) => {
						const read =
							typeof param === "string"
								? parseClassParameterShorthand(cleanToolString(param))
								: param;
						return { name: cleanToolString(read.name), ...optional("type", read.type) };
					}),
					...optional("returns", method.returns),
					...(method.visibility ? { visibility: method.visibility } : {}),
					...flag("static", method.static),
					...flag("abstract", method.abstract),
				};
			}),
		})),
		relationships: Arr.map(spec.relationships, (relationship, index) => ({
			id: cleaned(relationship.id) ?? relationshipId(index),
			kind: relationship.kind,
			from: cleanToolString(relationship.from),
			to: cleanToolString(relationship.to),
			...optional("fromMultiplicity", relationship.fromMultiplicity),
			...optional("toMultiplicity", relationship.toMultiplicity),
			...optional("fromRole", relationship.fromRole),
			...optional("toRole", relationship.toRole),
			...(relationship.navigable === undefined ? {} : { navigable: relationship.navigable }),
			...optional("label", relationship.label),
		})),
		style: { ...SKETCHI_DIAGRAM_STYLE },
	};
}
