export interface CanvasRect {
	readonly bottom: number;
	readonly left: number;
	readonly right: number;
	readonly top: number;
}

interface CanvasOffsets {
	readonly bottom: number;
	readonly left: number;
	readonly right: number;
	readonly top: number;
}

export interface CanvasFit {
	readonly canvasOffsets: CanvasOffsets;
	readonly zoom: number;
}

const EDGE_PADDING = 16;
const CONTROL_GAP = 8;
const EXCALIDRAW_MIN_ZOOM = 0.1;
const EXCALIDRAW_MAX_ZOOM = 30;

// The toolbar moves to the bottom in the mobile layout, so measure the actual rectangles.
const CONTROL_SELECTORS = [
	".main-menu-trigger",
	".zoom-actions",
	".App-toolbar",
	".HintViewer",
	".default-sidebar-trigger",
	".help-icon",
];

export function measureCanvasControls(
	root: ParentNode,
	canvas: { readonly offsetLeft: number; readonly offsetTop: number },
): CanvasRect[] {
	return CONTROL_SELECTORS.flatMap((selector) =>
		[...root.querySelectorAll(selector)].flatMap((element) => {
			const rect = element.getBoundingClientRect();
			if (rect.width === 0 || rect.height === 0) return [];
			return [
				{
					bottom: rect.bottom - canvas.offsetTop,
					left: rect.left - canvas.offsetLeft,
					right: rect.right - canvas.offsetLeft,
					top: rect.top - canvas.offsetTop,
				},
			];
		}),
	);
}

interface Placement extends CanvasFit {
	readonly rect: CanvasRect;
}

function place(
	viewport: { readonly height: number; readonly width: number },
	content: { readonly height: number; readonly width: number },
	canvasOffsets: CanvasOffsets,
): Placement {
	const width = viewport.width - canvasOffsets.left - canvasOffsets.right;
	const height = viewport.height - canvasOffsets.top - canvasOffsets.bottom;
	const zoom = Math.min(
		EXCALIDRAW_MAX_ZOOM,
		Math.max(EXCALIDRAW_MIN_ZOOM, Math.min(width / content.width, height / content.height)),
	);
	const drawnWidth = content.width * zoom;
	const drawnHeight = content.height * zoom;
	const x = canvasOffsets.left + (width - drawnWidth) / 2;
	const y = canvasOffsets.top + (height - drawnHeight) / 2;
	return {
		canvasOffsets,
		zoom,
		rect: { bottom: y + drawnHeight, left: x, right: x + drawnWidth, top: y },
	};
}

// A fitted edge can land a fraction of a pixel below its intended gap after division.
const isShortOfGap = (start: number, end: number) => start - end < CONTROL_GAP - 1e-6;

const overlapsHorizontally = (a: CanvasRect, b: CanvasRect) =>
	isShortOfGap(a.left, b.right) && isShortOfGap(b.left, a.right);

const overlaps = (a: CanvasRect, b: CanvasRect) =>
	overlapsHorizontally(a, b) && isShortOfGap(a.top, b.bottom) && isShortOfGap(b.top, a.bottom);

const padded = (offsets: Partial<CanvasOffsets>): CanvasOffsets => ({
	bottom: Math.max(EDGE_PADDING, offsets.bottom ?? 0),
	left: Math.max(EDGE_PADDING, offsets.left ?? 0),
	right: Math.max(EDGE_PADDING, offsets.right ?? 0),
	top: Math.max(EDGE_PADDING, offsets.top ?? 0),
});

export function canvasFit(
	viewport: { readonly height: number; readonly width: number },
	content: { readonly height: number; readonly width: number },
	controls: readonly CanvasRect[],
): CanvasFit | undefined {
	if (content.width <= 0 || content.height <= 0) return undefined;
	if (viewport.width <= 0 || viewport.height <= 0) return undefined;
	const clear = (placement: Placement) =>
		controls.every((control) => !overlaps(placement.rect, control));
	const plain = place(viewport, content, padded({}));
	if (clear(plain)) return { canvasOffsets: plain.canvasOffsets, zoom: plain.zoom };

	const middleX = viewport.width / 2;
	const middleY = viewport.height / 2;
	const reach = (values: number[]) => (values.length > 0 ? Math.max(...values) + CONTROL_GAP : 0);
	const sides = {
		left: reach(controls.filter((c) => c.right <= middleX).map((c) => c.right)),
		right: reach(controls.filter((c) => c.left >= middleX).map((c) => viewport.width - c.left)),
	};
	const bandsFor = (blockers: readonly CanvasRect[]) => ({
		top: reach(blockers.filter((c) => c.top < middleY).map((c) => c.bottom)),
		bottom: reach(blockers.filter((c) => c.top >= middleY).map((c) => viewport.height - c.top)),
	});
	// A centred fit only gets narrower as it insets vertically. Corner controls
	// outside the plain fit's horizontal span cannot cover it.
	const centredBands = bandsFor(controls.filter((c) => overlapsHorizontally(plain.rect, c)));
	// The sort is stable, so at equal zoom the centred bands win and keep the diagram centred across.
	const [best] = [centredBands, sides, { ...sides, ...bandsFor(controls) }]
		.map((offsets) => place(viewport, content, padded(offsets)))
		.filter(clear)
		.sort((a, b) => b.zoom - a.zoom);
	const chosen = best ?? plain;
	return { canvasOffsets: chosen.canvasOffsets, zoom: chosen.zoom };
}
