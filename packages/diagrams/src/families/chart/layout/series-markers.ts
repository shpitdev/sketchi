import { type MarkSheet } from "./placed-marks";

/** Six marker shapes, so series stay apart without color. */
export function placeMarker(
	sheet: MarkSheet,
	nodeId: string,
	series: number,
	x: number,
	y: number,
	label: string,
	groupId: string,
): void {
	const shape = series % 6;
	if (shape === 3 || shape === 5) {
		const half = 6.5;
		const up = shape === 3;
		const points = up
			? [
					{ x, y: y - half },
					{ x: x + half, y: y + half * 0.8 },
					{ x: x - half, y: y + half * 0.8 },
				]
			: [
					{ x: x - half, y: y - half * 0.8 },
					{ x: x + half, y: y - half * 0.8 },
					{ x, y: y + half },
				];
		sheet.polygon(nodeId, points, label, { role: "marker", series, groupId });
		return;
	}
	const size = shape === 2 ? 13 : shape === 1 ? 10 : 11;
	sheet.shape(
		nodeId,
		shape === 1 ? "rectangle" : shape === 2 ? "diamond" : "ellipse",
		{ x: x - size / 2, y: y - size / 2, width: size, height: size },
		label,
		{ role: shape === 4 ? "hollow-marker" : "marker", series, groupId },
	);
}
