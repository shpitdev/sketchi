import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";

import { labelOf } from "../src/drawing/canvas-edits";
import { FIRST_SAMPLE_ID, sampleCanvas } from "../src/samples/sample-diagrams";
import { AttachCanvas } from "../src/workspace/attach-canvas";
import { Workspace } from "../src/workspace/workspace";
import { WorkspaceMessage } from "../src/workspace/workspace-messages";

const surface = HtmlLocator.role("application");
const samples = HtmlLocator.role("combobox", { name: "Sample diagram" });
const undo = HtmlLocator.role("button", { name: "Undo" });

function connectedShape() {
	const canvas = sampleCanvas(FIRST_SAMPLE_ID);
	const connector = canvas.elements.find((element) => element.type === "arrow")!;
	const shape = canvas.elements.find(
		(element) => element.type === "node" && element.nodeId === connector.sourceNodeId,
	);
	if (shape?.type !== "node") throw new Error("The sample has no connected shape.");
	return { connector, label: labelOf(canvas, shape.id)!, shape };
}

it.effect("keeps a drag and its connector through a sample switch, then undoes it", () =>
	Effect.gen(function* () {
		const { connector, label, shape } = connectedShape();
		const scene = (yield* HtmlScene.make(Workspace, {})).mounted(
			AttachCanvas,
			WorkspaceMessage.MeasuredCanvas({
				isWide: true,
				viewport: { x: 0, y: 0, width: 1200, height: 800 },
			}),
		);
		const placeOf = (id: string) =>
			scene.get(Locator.attr("data-element", id)).attrs?.["transform"];
		const places = () => [shape.id, label.id, connector.id].map(placeOf);
		const camera = scene.get(Locator.attr("transform", /^scale/u)).attrs?.["transform"];
		const [zoom, left, top] = camera!.match(/-?[\d.]+/gu)!.map(Number) as [number, number, number];
		const at = (dx: number, dy: number) => ({
			button: 0,
			pointerId: 1,
			pointerType: "mouse",
			shift: false,
			x: (shape.x + shape.width / 2 + left) * zoom + dx,
			y: (shape.y + 6 + top) * zoom + dy,
		});

		const before = places();
		scene
			.fire(surface, "pointerdown", at(0, 0))
			.fire(surface, "pointermove", at(-60, -40))
			.fire(surface, "pointerup", at(-60, -40));
		const dragged = places();
		for (const [index, place] of dragged.entries()) expect(place).not.toBe(before[index]);

		scene.change(samples, "mobile-login");
		expect(scene.query(Locator.attr("data-element", shape.id))).toBeUndefined();
		scene.change(samples, FIRST_SAMPLE_ID);
		expect(places()).toEqual(dragged);

		scene.click(undo);
		expect(places()).toEqual(before);
	}),
);
