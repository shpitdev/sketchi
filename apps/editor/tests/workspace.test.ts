import { it } from "@effect/vitest";
import {
	type DrawingScene,
	EditorEvents,
	excalidrawFileText,
	SceneEditor,
} from "@sketchi/editor-surface/scene-editor";
import { Effect } from "effect";
import { Component } from "effect/ui";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";

import { DownloadFile } from "../src/workspace/workspace-commands";
import { Workspace } from "../src/workspace/workspace";
import { FIRST_SAMPLE } from "../src/workspace/workspace-model";

const drawings = HtmlLocator.role("combobox", { name: "Drawing" });
const download = HtmlLocator.role("button", { name: "Download .excalidraw" });

it.effect("keeps each drawing's edits when another one or a file is opened", () =>
	Effect.gen(function* () {
		const { diagram, scene } = FIRST_SAMPLE;
		const edited: DrawingScene = { ...scene, elements: scene.elements.slice(0, 3) };
		const file: DrawingScene = { ...scene, elements: scene.elements.slice(0, 1) };
		const workspace = yield* HtmlScene.make(Workspace, {});
		const expectDownload = (name: string, shown: DrawingScene) =>
			workspace
				.click(download)
				.expectHas(
					DownloadFile.make({ name: `${name}.excalidraw`, text: excalidrawFileText(shown) }),
				)
				.resolve(DownloadFile, Component.noop);

		workspace.childEmit(
			SceneEditor,
			diagram.id,
			EditorEvents.Changed({
				camera: { x: 0, y: 0, zoom: 1 },
				isEdited: true,
				scene: edited,
				selection: [],
			}),
		);
		workspace.childEmit(
			SceneEditor,
			diagram.id,
			EditorEvents.OpenedDrawing({ name: "plan.excalidraw", problems: null, scene: file }),
		);
		expectDownload("plan", file);

		workspace.change(drawings, "mobile-login");
		workspace.change(drawings, diagram.id);
		expectDownload(diagram.id, edited);
	}),
);
