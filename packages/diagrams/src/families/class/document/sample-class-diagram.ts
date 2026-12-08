// Maintained fixture literals/factories are trusted: invalid fixture data is a startup defect, not user input.
import { Result } from "effect";

import { classDiagramType } from "./class-schemas";
import { parseClassDiagram } from "./validation";

/**
 * Shapes on a canvas: an interface every shape implements, an abstract base,
 * three concrete shapes and a square that refines the rectangle, held by a
 * canvas that aggregates them.
 */
export const classFixture = parseClassDiagram({
	id: "shapes",
	title: "Shapes",
	type: classDiagramType,
	classes: [
		{
			id: "Drawable",
			kind: "interface",
			methods: [{ name: "draw", params: [{ name: "ctx", type: "Canvas" }], returns: "void" }],
		},
		{
			id: "Shape",
			kind: "abstract",
			attributes: [
				{ name: "x", type: "double", visibility: "protected" },
				{ name: "y", type: "double", visibility: "protected" },
			],
			methods: [
				{ name: "area", returns: "double", visibility: "public", abstract: true },
				{
					name: "moveTo",
					params: [
						{ name: "x", type: "double" },
						{ name: "y", type: "double" },
					],
					returns: "void",
					visibility: "public",
				},
			],
		},
		{
			id: "Circle",
			attributes: [{ name: "radius", type: "double", visibility: "private" }],
			methods: [{ name: "area", returns: "double", visibility: "public" }],
		},
		{
			id: "Rectangle",
			attributes: [
				{ name: "width", type: "double", visibility: "private" },
				{ name: "height", type: "double", visibility: "private" },
			],
			methods: [{ name: "area", returns: "double", visibility: "public" }],
		},
		{
			id: "Square",
			methods: [
				{
					name: "of",
					params: [{ name: "side", type: "double" }],
					returns: "Square",
					visibility: "public",
					static: true,
				},
			],
		},
		{
			id: "Canvas",
			attributes: [{ name: "MAX_SHAPES", type: "int", visibility: "public", static: true }],
			methods: [
				{
					name: "add",
					params: [{ name: "shape", type: "Shape" }],
					returns: "void",
					visibility: "public",
				},
			],
		},
	],
	relationships: [
		{ id: "shape-draws", kind: "realization", from: "Shape", to: "Drawable" },
		{ id: "circle-is-shape", kind: "inheritance", from: "Circle", to: "Shape" },
		{ id: "rectangle-is-shape", kind: "inheritance", from: "Rectangle", to: "Shape" },
		{ id: "square-is-rectangle", kind: "inheritance", from: "Square", to: "Rectangle" },
		{
			id: "canvas-holds",
			kind: "aggregation",
			from: "Canvas",
			to: "Shape",
			fromMultiplicity: "1",
			toMultiplicity: "0..*",
			toRole: "shapes",
		},
	],
}).pipe(Result.getOrThrow);
