import { Array as Arr } from "effect";
import { cleanToolString } from "../../../tool-text";
import { slug, uniqueId } from "../../../ids";
import { SKETCHI_DIAGRAM_STYLE } from "@sketchi/drawing";
import {
	type WireframeComponent,
	WireframeDiagram,
	wireframeDiagramType,
	WireframeDocument,
} from "./wireframe-schemas";

/** Clean authored words once; placement consumes this same recursive tree. */
export function normalizeWireframe(spec: WireframeDocument): WireframeDiagram {
	const optional = (key: string, value: string | undefined) =>
		value && cleanToolString(value) ? { [key]: cleanToolString(value) } : {};
	const component = (input: WireframeComponent): WireframeComponent => {
		const {
			text,
			label,
			title,
			placeholder,
			value,
			active,
			target,
			items,
			columns,
			children,
			...rest
		} = input;
		return {
			...rest,
			...optional("text", text),
			...optional("label", label),
			...optional("title", title),
			...optional("placeholder", placeholder),
			...optional("value", value),
			...optional("active", active),
			...optional("target", target),
			...(items ? { items: Arr.map(items, cleanToolString) } : {}),
			...(columns === undefined
				? {}
				: { columns: typeof columns === "number" ? columns : Arr.map(columns, cleanToolString) }),
			...(children ? { children: Arr.map(children, component) } : {}),
		};
	};
	const title = cleanToolString(spec.title);
	const used = new Set(
		Arr.flatMap(spec.screens, (screen) => {
			const id = screen.id && cleanToolString(screen.id);
			return id ? [id] : [];
		}),
	);
	const screenId = (name: string, index: number) =>
		uniqueId(slug(name, { maxLength: 48 }) || `screen-${index + 1}`, used);
	return {
		id: (spec.id && cleanToolString(spec.id)) || slug(title) || "sketchi-wireframe",
		title,
		type: wireframeDiagramType,
		style: { ...SKETCHI_DIAGRAM_STYLE },
		screens: Arr.map(spec.screens, (screen, index) => ({
			...screen,
			id:
				(screen.id && cleanToolString(screen.id)) || screenId(cleanToolString(screen.name), index),
			name: cleanToolString(screen.name),
			children: Arr.map(screen.children, component),
		})),
	};
}
