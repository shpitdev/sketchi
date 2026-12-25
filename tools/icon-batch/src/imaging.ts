import { inkBox, markFeatures, squareAround } from "@sketchi/icon-catalog";
import { sanitizeSvg, type SvgViewBox } from "@sketchi/icon-catalog/svg-input";
import {
	IconImaging,
	IconImagingError,
	type IconImagePrepare,
	type IconImagingJob,
	type IconImagingResult,
	type PreparedIconImage,
} from "@sketchi/icon-draw";
import { Resvg } from "@resvg/resvg-wasm";
import { Effect, Layer } from "effect";

import { exportScenePng, initializeResvg } from "./scene-png";

/**
 * The draw service's raster work in Node: the steps of Studio's harness page
 * (apps/studio/src/features/icons/icon-job.ts) with resvg in place of a
 * browser canvas. resvg is also what measured the catalog's look-alike
 * features, so a mark's features here match its look-alike entry.
 */

/** Must match the catalog's look-alike render size. */
const MEASURE_SIZE = 256;
const MARGIN_OF_LONGER_SIDE = 0.08;
const PAPER = "#ffffff";

const ROOT_TAG = /<svg\b[^>]*>/u;
const SIZING_ATTRIBUTES = /\s(?:viewBox|width|height|preserveAspectRatio)\s*=\s*(["'])[^"']*\1/gu;

function reframeSvg(svg: string, box: SvgViewBox, size: number): string {
	return svg.replace(ROOT_TAG, (tag) => {
		const stripped = tag.replace(SIZING_ATTRIBUTES, "");
		const attributes = ` viewBox="${box.minX} ${box.minY} ${box.width} ${box.height}" width="${size}" height="${size}" preserveAspectRatio="xMidYMid meet"`;
		return `${stripped.slice(0, -1).replace(/\/$/u, "")}${attributes}>`;
	});
}

function render(svg: string, fit: { readonly mode: "width" | "height"; readonly value: number }) {
	const rasterizer = new Resvg(svg, { background: PAPER, fitTo: fit });
	try {
		const image = rasterizer.render();
		try {
			return {
				pixels: Uint8Array.from(image.pixels),
				width: image.width,
				height: image.height,
				png: Uint8Array.from(image.asPng()),
			};
		} finally {
			image.free();
		}
	} finally {
		rasterizer.free();
	}
}

function base64(bytes: Uint8Array): string {
	return Buffer.from(bytes).toString("base64");
}

export function prepareSvg(item: IconImagePrepare): Record<string, PreparedIconImage> {
	if (item.source.kind !== "svg") {
		throw new Error("The batch draws catalog SVGs only.");
	}
	const sanitized = sanitizeSvg(item.source.svg);
	if (!sanitized.ok) throw new Error(sanitized.message);
	const { svg, viewBox } = sanitized.value;
	const measured = render(svg, {
		mode: viewBox.width >= viewBox.height ? "width" : "height",
		value: MEASURE_SIZE,
	});
	const pixels = { data: measured.pixels, width: measured.width, height: measured.height };
	const features = markFeatures(pixels);
	const box = inkBox(pixels);
	if (!features || !box) return {};
	const square = squareAround(box, MARGIN_OF_LONGER_SIDE);
	const unitsPerPixel = viewBox.width / measured.width;
	const frame = {
		minX: viewBox.minX + square.x * unitsPerPixel,
		minY: viewBox.minY + square.y * unitsPerPixel,
		width: square.width * unitsPerPixel,
		height: square.height * unitsPerPixel,
	};
	const prepared: Record<string, PreparedIconImage> = {};
	for (const [id, size] of Object.entries(item.sizes)) {
		const out = render(reframeSvg(svg, frame, size), { mode: "width", value: size });
		prepared[id] = { png: base64(out.png), features };
	}
	return prepared;
}

const imagingError = (stage: "prepare" | "export") => (cause: unknown) =>
	IconImagingError.make({
		cause,
		message: cause instanceof Error ? cause.message : "Imaging failed.",
		stage,
	});

export const NodeIconImaging = Layer.succeed(IconImaging, {
	run: Effect.fn("sketchi.iconBatch.imaging")(function* (job: IconImagingJob) {
		yield* Effect.promise(initializeResvg);
		const prepared: Record<string, PreparedIconImage> = {};
		for (const item of job.prepare) {
			const images = yield* Effect.try({
				try: () => prepareSvg(item),
				catch: imagingError("prepare"),
			});
			Object.assign(prepared, images);
		}
		const exported: Record<string, string> = {};
		for (const item of job.exports) {
			const png = yield* Effect.tryPromise({
				try: () =>
					exportScenePng(item.scene, {
						backgroundColor: PAPER,
						padding: item.padding,
						scale: item.scale,
					}),
				catch: imagingError("export"),
			});
			exported[item.id] = base64(png);
		}
		return { prepared, exported } satisfies IconImagingResult;
	}),
});
