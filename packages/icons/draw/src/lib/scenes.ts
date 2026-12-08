import { fnv1a32, type IconRecipe } from "@sketchi/drawing";
import { type ExcalidrawElement, iconRecipeElements } from "@sketchi/drawing/excalidraw";

import type { IconLibrary } from "../contract";

export interface IconScene {
	readonly type: "excalidraw";
	readonly version: 2;
	readonly source: string;
	readonly elements: readonly ExcalidrawElement[];
	readonly appState: { readonly viewBackgroundColor: string; readonly gridSize: null };
	readonly files: Readonly<Record<string, unknown>>;
}

export const ICON_INK = "#1e1e1e";
export const ICON_PAPER = "#ffffff";
export const NODE_ICON_SIZE = 28;
export const LARGE_ICON_SIZE = 112;
export const LIBRARY_ICON_SIZE = 64;
/** Matches Studio's PNG export. */
export const ICON_EXPORT_SCALE = 2;

const SOURCE = "https://sketchi.app";

function base(id: string): { readonly id: string } & Record<string, unknown> {
	const seed = fnv1a32(id, "seed");
	return {
		id,
		angle: 0,
		strokeStyle: "solid",
		opacity: 100,
		groupIds: [],
		frameId: null,
		index: null,
		roundness: null,
		seed,
		version: 1,
		versionNonce: seed + 1,
		isDeleted: false,
		boundElements: null,
		updated: 1,
		link: null,
		locked: false,
	};
}

function boundsSquare(id: string, x: number, y: number, size: number): ExcalidrawElement {
	return {
		...base(id),
		type: "rectangle",
		x,
		y,
		width: size,
		height: size,
		strokeColor: "transparent",
		backgroundColor: "transparent",
		fillStyle: "solid",
		strokeWidth: 1,
		roughness: 0,
	};
}

function pngImage(id: string, png: string, x: number, y: number, size: number) {
	const fileId = `source-${fnv1a32(png, "hex", "utf16")}`;
	return {
		element: {
			...base(id),
			type: "image",
			x,
			y,
			width: size,
			height: size,
			strokeColor: "transparent",
			backgroundColor: "transparent",
			fillStyle: "solid",
			strokeWidth: 1,
			roughness: 0,
			status: "saved",
			fileId,
			scale: [1, 1],
			crop: null,
		} satisfies ExcalidrawElement,
		file: {
			id: fileId,
			mimeType: "image/png",
			dataURL: `data:image/png;base64,${png}`,
			created: 1,
			lastRetrieved: 1,
		},
	};
}

export function drawnIcon(
	recipe: IconRecipe,
	box: { readonly x: number; readonly y: number; readonly size: number },
	id: string,
): ExcalidrawElement[] {
	return iconRecipeElements(recipe, { box, id, ink: ICON_INK, paper: ICON_PAPER });
}

function scene(
	elements: readonly ExcalidrawElement[],
	files: Record<string, unknown> = {},
): IconScene {
	return {
		type: "excalidraw",
		version: 2,
		source: SOURCE,
		elements,
		appState: { viewBackgroundColor: ICON_PAPER, gridSize: null },
		files,
	};
}

export function roundSheet(recipe: IconRecipe, sourcePng: string): IconScene {
	const gap = 24;
	const source = pngImage("sheet-source", sourcePng, 0, 0, LARGE_ICON_SIZE);
	const largeX = LARGE_ICON_SIZE + gap;
	const smallX = largeX + LARGE_ICON_SIZE + gap;
	const smallY = (LARGE_ICON_SIZE - NODE_ICON_SIZE) / 2;
	return scene(
		[
			source.element,
			boundsSquare("sheet-large-slot", largeX, 0, LARGE_ICON_SIZE),
			...drawnIcon(recipe, { x: largeX, y: 0, size: LARGE_ICON_SIZE }, "sheet-large"),
			boundsSquare("sheet-small-slot", smallX, smallY, NODE_ICON_SIZE),
			...drawnIcon(recipe, { x: smallX, y: smallY, size: NODE_ICON_SIZE }, "sheet-small"),
		],
		{ [source.file.id]: source.file },
	);
}

export function previewScene(recipe: IconRecipe, size: number): IconScene {
	return scene([
		boundsSquare("preview-slot", 0, 0, size),
		...drawnIcon(recipe, { x: 0, y: 0, size }, "icon"),
	]);
}

export function iconLibrary(name: string, recipe: IconRecipe): IconLibrary {
	const id = `sketchi-icon-${fnv1a32(`${name}\n${JSON.stringify(recipe)}`, "hex", "utf16")}`;
	const elements = drawnIcon(recipe, { x: 0, y: 0, size: LIBRARY_ICON_SIZE }, id);
	return {
		type: "excalidrawlib",
		version: 2,
		source: SOURCE,
		libraryItems: [{ id, status: "published", created: 1, name, elements }],
	};
}
