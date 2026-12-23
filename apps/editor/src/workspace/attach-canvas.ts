import { Effect, Queue, Schema, Stream } from "effect";
import { Mount } from "effect/ui";

import { deletedWith } from "../drawing/canvas-edits";
import { EditableCanvas } from "../drawing/editable-canvas";
import { excalidrawClipboard } from "../drawing/excalidraw-export";
import { WorkspaceMessage } from "./workspace-messages";

const WHEEL_LINE = 16;
const WIDE_WINDOW = 900;

const typesText = (target: EventTarget | null) =>
	target instanceof HTMLInputElement ||
	target instanceof HTMLTextAreaElement ||
	(target instanceof HTMLElement && target.isContentEditable);

const hasSelectedText = () => {
	const selection = document.getSelection();
	return selection !== null && !selection.isCollapsed;
};

/**
 * Listens for what Effect UI has no events for: the canvas's size, the wheel and the clipboard.
 * The clipboard is written inside the browser's own copy event, so no permission is needed.
 */
export const AttachCanvas = Mount.makeStream(
	"AttachCanvas",
	{
		args: {
			canvas: EditableCanvas,
			isEdited: Schema.Boolean,
			selection: Schema.Array(Schema.String),
		},
	},
	(node: HTMLElement, first, changes) =>
		Stream.callback<WorkspaceMessage>(
			Effect.fnUntraced(function* (queue) {
				let latest = first;
				const send = (message: WorkspaceMessage) => Queue.offerUnsafe(queue, message);
				const measure = () => {
					const { height, width, x, y } = node.getBoundingClientRect();
					send(
						WorkspaceMessage.MeasuredCanvas({
							isWide: window.innerWidth > WIDE_WINDOW,
							viewport: { height, width, x, y },
						}),
					);
				};
				const onWheel = (event: WheelEvent) => {
					event.preventDefault();
					const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? WHEEL_LINE : 1;
					const [x, y] = [event.deltaX * unit, event.deltaY * unit];
					send(
						event.ctrlKey || event.metaKey
							? WorkspaceMessage.ZoomedCanvas({
									at: { x: event.clientX, y: event.clientY },
									factor: Math.exp(-Math.min(80, Math.max(-80, y)) / 200),
								})
							: WorkspaceMessage.ScrolledCanvas({
									by: event.shiftKey && x === 0 ? { x: y, y: 0 } : { x, y },
								}),
					);
				};
				const onCopy = (event: ClipboardEvent) => {
					const isCut = event.type === "cut";
					if (typesText(event.target) || hasSelectedText() || !event.clipboardData) return;
					if (isCut && latest.selection.length === 0) return;
					const selection = new Set(latest.selection);
					const { count, text } = excalidrawClipboard(
						latest.canvas,
						isCut ? deletedWith(latest.canvas, selection) : selection,
					);
					event.clipboardData.setData("text/plain", text);
					event.preventDefault();
					send(WorkspaceMessage.WroteClipboard({ count, isCut, text }));
				};
				const onPaste = (event: ClipboardEvent) => {
					if (typesText(event.target) || !event.clipboardData) return;
					event.preventDefault();
					send(WorkspaceMessage.PastedText({ text: event.clipboardData.getData("text/plain") }));
				};
				const onLeave = (event: BeforeUnloadEvent) => {
					if (latest.isEdited) event.preventDefault();
				};
				yield* Effect.acquireRelease(
					Effect.sync(() => {
						const listening = new AbortController();
						const { signal } = listening;
						const sizes = new ResizeObserver(measure);
						sizes.observe(node);
						node.addEventListener("wheel", onWheel, { passive: false, signal });
						document.addEventListener("copy", onCopy, { signal });
						document.addEventListener("cut", onCopy, { signal });
						document.addEventListener("paste", onPaste, { signal });
						window.addEventListener("beforeunload", onLeave, { signal });
						return { listening, sizes };
					}),
					({ listening, sizes }) =>
						Effect.sync(() => {
							listening.abort();
							sizes.disconnect();
						}),
				);
				yield* Stream.runForEach(changes, (args) =>
					Effect.sync(() => {
						latest = args;
					}),
				).pipe(Effect.forkScoped);
			}),
		),
);
