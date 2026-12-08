import { type ClassDiagram } from "../document/class-schemas";
import { LABEL_HEIGHT, LABEL_OFFSET, endLabels, labelWidth } from "./relationship-labels";
import { type ClassPlacement } from "./place-classes";

export const LABEL_ROOM_PREFIX = "label-room:";

export function labelRooms(
	diagram: ClassDiagram,
	placement: ClassPlacement,
): Map<string, { x: number; y: number; width: number; height: number }> {
	const rooms = new Map<string, { x: number; y: number; width: number; height: number }>();
	for (const relationship of diagram.relationships) {
		for (const end of ["from", "to"] as const) {
			const anchor = placement.anchors.get(
				`${relationship.id}:${end === "from" ? "source" : "target"}`,
			);
			const box = placement.boxes.get(relationship[end].trim());
			const labels = endLabels(relationship, end);
			if (!anchor || !box || labels.length === 0) continue;
			if (anchor.side !== "left" && anchor.side !== "right") continue;
			const width = Math.max(...labels.map(labelWidth)) + 8;
			const y = box.y + box.height / 2 + anchor.offset;
			const x = anchor.side === "right" ? box.x + box.width + 2 : box.x - 2 - width;
			for (const [band, top] of [
				["above", y - LABEL_OFFSET + 4 - LABEL_HEIGHT],
				["below", y + LABEL_OFFSET - 4],
			] as const)
				rooms.set(`${LABEL_ROOM_PREFIX}${relationship.id}:${end}:${band}`, {
					x,
					y: top,
					width,
					height: LABEL_HEIGHT,
				});
		}
	}
	return rooms;
}
