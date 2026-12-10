import "@tanstack/react-start/server-only";

import {
	type CodeModeOperation,
	describeCodeMode,
	sharedDeclarations,
} from "@sketchi/diagrams/code-mode";
import { everyOperation } from "@sketchi/diagrams/code-mode/every-operation";
import { type ArtifactStorage, type BuildRuntimeEnvironment } from "@sketchi/diagrams/build";
import { type IconRecipe } from "@sketchi/drawing";
import { IconDrawRequestSchema } from "@sketchi/icon-draw";
import { type Effect } from "effect";
import { drawIconForAgent } from "../icons/draw.server";

export type StudioOperationServices =
	| ArtifactStorage
	| BuildRuntimeEnvironment
	| Effect.Services<ReturnType<typeof drawIconForAgent>>;

// DrawIconResult as the declarations below word it: `run` fails typechecking once a draw returns
// anything else.
type DeclaredDrawIconResult =
	| {
			ok: true;
			status: "drawn";
			name: string;
			recipe: IconRecipe;
			judge: { recognizable: boolean; picked?: string };
			palette: ReadonlyArray<readonly [string, number]>;
			author: { model: string; rounds: number };
			usage: { calls: number; ms: number };
	  }
	| {
			ok: false;
			status: string;
			issues: ReadonlyArray<{ code: string; message: string; hint: string }>;
			retryAfterSeconds?: number;
	  };

// The agent's view of a draw: the HTTP API's previews and library are left out.
const drawIconOperation: CodeModeOperation<
	"lookup",
	"drawIcon",
	typeof IconDrawRequestSchema,
	DeclaredDrawIconResult,
	StudioOperationServices
> = {
	name: "drawIcon",
	kind: "lookup",
	docs: () => ({
		index: {
			role: "helper",
			rank: 20,
			summary:
				"drawIcon({ name, svg }) hand-draws a logo the catalog lacks as an icon recipe, with a judge's verdict; about 15 s",
		},
		codeParameter: {
			kind: "note",
			line: "- drawIcon({ name, svg }) hand-draws a logo; any icon takes it",
		},
	}),
	declarations: {
		signature: "  drawIcon(input: DrawIconRequest): Promise<DrawIconResult>;",
		own: [
			"type DrawIconRequest = { name: string; svg?: string; image?: string; model?: string; };",
			'type DrawIconResult = { ok: true; status: "drawn"; name: string; recipe: IconRecipe; judge: { recognizable: boolean; picked?: string; }; palette: Array<[string, number]>; author: { model: string; rounds: number; }; usage: { calls: number; ms: number; }; } | { ok: false; status: string; issues: Array<{ code: string; message: string; hint: string; }>; retryAfterSeconds?: number; };',
		],
		shared: [sharedDeclarations.IconRecipe],
	},
	request: IconDrawRequestSchema,
	run: drawIconForAgent,
};

export const studioOperations = [...everyOperation, drawIconOperation] as const;
export const studioCodeMode = describeCodeMode({ operations: studioOperations });
