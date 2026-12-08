import { Result } from "effect";
import { parseStateMachineDiagram, stateMachineDiagramType } from "./document";

export const mediaPlayerStateMachine = parseStateMachineDiagram({
	id: "media-player",
	title: "Media player",
	type: stateMachineDiagramType,
	initial: "stopped",
	states: [
		{ id: "stopped", label: "Stopped" },
		{ id: "active", label: "Active", initial: "playing" },
		{ id: "playing", label: "Playing", parent: "active" },
		{ id: "paused", label: "Paused", parent: "active" },
	],
	transitions: [
		{ id: "play", source: "stopped", target: "active", event: "play" },
		{ id: "pause", source: "playing", target: "paused", event: "pause" },
		{ id: "resume", source: "paused", target: "playing", event: "resume" },
		{ id: "seek", source: "playing", target: "playing", event: "seek", action: "jump" },
		{ id: "stop", source: "active", target: "stopped", event: "stop" },
	],
}).pipe(Result.getOrThrow);
