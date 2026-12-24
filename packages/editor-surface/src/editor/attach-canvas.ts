import { Effect, Queue, Schema, Stream } from "effect";
import { Mount } from "effect/ui";

import { clipboardDrawing } from "../scene/scene-clipboard";
import { deletedWith } from "../scene/scene-edits";
import { DrawingScene } from "../scene/scene-elements";
import { EditorMessage } from "./editor-messages";

const WHEEL_LINE = 16;

const typesText = (target: EventTarget | null) =>
	target instanceof HTMLInputElement ||
	target instanceof HTMLTextAreaElement ||
	(target instanceof HTMLElement && target.isContentEditable);

const hasSelectedText = () => {
	const selection = document.getSelection();
	return selection !== null && !selection.isCollapsed;
};

/**
 * Listens for what Effect UI has no events for: the canvas's size, the wheel, the clipboard, Space
 * held to pan, which must leave Space to a focused button, and keys pressed outside the canvas that
 * would otherwise act on the page's text.
 * The clipboard is written inside the browser's own copy event, so no permission is needed.
 */
export const AttachCanvas = Mount.makeStream(
	"AttachCanvas",
	{
		args: {
			isEdited: Schema.Boolean,
			isReadOnly: Schema.Boolean,
			keys: Schema.Literals(["focused", "none", "page"]),
			scene: DrawingScene,
			selection: Schema.Array(Schema.String),
		},
	},
	(node: HTMLElement, first, changes) =>
		Stream.callback<EditorMessage>(
			Effect.fnUntraced(function* (queue) {
				let latest = first;
				const send = (message: EditorMessage) => Queue.offerUnsafe(queue, message);
				let known = "";
				const measure = () => {
					const { height, width, x, y } = node.getBoundingClientRect();
					const box = [x, y, width, height].join(" ");
					if (box === known || width === 0 || height === 0) return;
					known = box;
					send(EditorMessage.MeasuredCanvas({ viewport: { height, width, x, y } }));
				};
				const onWheel = (event: WheelEvent) => {
					event.preventDefault();
					const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? WHEEL_LINE : 1;
					const [x, y] = [event.deltaX * unit, event.deltaY * unit];
					send(
						event.ctrlKey || event.metaKey
							? EditorMessage.ZoomedCanvas({
									at: { x: event.clientX, y: event.clientY },
									factor: Math.exp(-Math.min(80, Math.max(-80, y)) / 200),
								})
							: EditorMessage.ScrolledCanvas({
									by: event.shiftKey && x === 0 ? { x: y, y: 0 } : { x, y },
								}),
					);
				};
				const isOurs = ({ target }: Event) =>
					latest.keys === "page" ||
					(latest.keys === "focused" &&
						target instanceof Node &&
						node.parentElement !== null &&
						node.parentElement.contains(document.activeElement));
				const onCopy = (event: ClipboardEvent) => {
					const isCut = event.type === "cut";
					if (!isOurs(event) || latest.isReadOnly || !event.clipboardData) return;
					if (typesText(event.target) || hasSelectedText()) return;
					if (isCut && latest.selection.length === 0) return;
					const selection = new Set(latest.selection);
					const { count, text } = clipboardDrawing(
						latest.scene,
						isCut ? deletedWith(latest.scene, selection) : selection,
					);
					event.clipboardData.setData("text/plain", text);
					event.preventDefault();
					send(EditorMessage.WroteClipboard({ count, isCut, text }));
				};
				const onPaste = (event: ClipboardEvent) => {
					if (!isOurs(event) || latest.isReadOnly || !event.clipboardData) return;
					if (typesText(event.target)) return;
					event.preventDefault();
					const text = event.clipboardData.getData("text/plain");
					const files = [...event.clipboardData.files];
					const drawings = files.filter(({ name }) => name.endsWith(".excalidraw"));
					if (text !== "") send(EditorMessage.PastedText({ text }));
					else if (drawings.length > 0) send(EditorMessage.ChoseFiles({ files: drawings }));
					else if (files.length > 0) send(EditorMessage.PastedNothing());
				};
				let isSpaceHeld = false;
				const holdSpace = (isHeld: boolean) => {
					if (isHeld === isSpaceHeld) return;
					isSpaceHeld = isHeld;
					send(EditorMessage.HeldSpace({ isHeld }));
				};
				const onKeyDown = (event: KeyboardEvent) => {
					if (event.key !== " " || event.isComposing || event.defaultPrevented) return;
					if (event.altKey || event.ctrlKey || event.metaKey) return;
					if (!isOurs(event) || latest.isReadOnly) return;
					if (typesText(event.target) || event.target instanceof HTMLSelectElement) return;
					if (event.target === document.body || event.target === node) event.preventDefault();
					holdSpace(true);
				};
				const onKeyUp = ({ key }: KeyboardEvent) => {
					if (key === " ") holdSpace(false);
				};
				const isInEditor = (target: Node) => node.parentElement?.contains(target) === true;
				const clearPageText = () => document.getSelection()?.removeAllRanges();
				const onSelectAll = (event: KeyboardEvent) => {
					if (event.key.toLowerCase() !== "a" || event.ctrlKey === event.metaKey) return;
					if (event.target === node && !latest.isReadOnly && !event.isComposing) clearPageText();
					if (event.altKey || event.shiftKey || event.isComposing || event.defaultPrevented) return;
					if (latest.keys !== "page" || latest.isReadOnly || event.target !== document.body) return;
					const lastClicked = document.getSelection()?.anchorNode;
					if (lastClicked && !isInEditor(lastClicked)) return;
					event.preventDefault();
					clearPageText();
					node.focus({ preventScroll: true });
					send(EditorMessage.SelectedAll());
				};
				const onTab = (event: KeyboardEvent) => {
					const isStepToShape = event.target === node && event.defaultPrevented;
					if (event.key === "Tab" && isStepToShape) clearPageText();
				};
				const keepFromPageText = (event: KeyboardEvent) => {
					if (event.key !== "Delete" && event.key !== "Backspace") return;
					if (latest.keys !== "page" || event.target === node || typesText(event.target)) return;
					if (hasSelectedText()) event.preventDefault();
				};
				const focusAfterClick = ({ detail, target }: MouseEvent) => {
					const isFromKeyboard = detail === 0;
					if (isFromKeyboard || latest.isReadOnly || !(target instanceof Element)) return;
					const button = target.closest("button");
					if (!button || !isInEditor(button) || button.hasAttribute("popovertarget")) return;
					if (typesText(document.activeElement)) return;
					clearPageText();
					node.focus({ preventScroll: true });
				};
				const keepFromMiddlePaste = (event: MouseEvent) => {
					// Linux pastes the last selected text wherever the middle button is released. Over a
					// disabled button only pointerup says so.
					if (event.button === 1 && isOurs(event) && !typesText(event.target))
						event.preventDefault();
				};
				const onCanvasClick = () => {
					if (!latest.isReadOnly && latest.selection.length > 0 && hasSelectedText())
						clearPageText();
				};
				const onLeave = (event: BeforeUnloadEvent) => {
					if (latest.isEdited && latest.keys === "page") event.preventDefault();
				};
				yield* Effect.acquireRelease(
					Effect.sync(() => {
						const listening = new AbortController();
						const { signal } = listening;
						const sizes = new ResizeObserver(measure);
						sizes.observe(node);
						node.addEventListener("wheel", onWheel, { passive: false, signal });
						// Scrolling the page around the canvas moves it without resizing it.
						document.addEventListener("scroll", measure, { capture: true, passive: true, signal });
						node.addEventListener("pointerenter", measure, { signal });
						node.addEventListener("click", onCanvasClick, { signal });
						document.addEventListener("mouseup", keepFromMiddlePaste, { signal });
						document.addEventListener("pointerup", keepFromMiddlePaste, { signal });
						document.addEventListener("click", focusAfterClick, { signal });
						document.addEventListener("copy", onCopy, { signal });
						document.addEventListener("cut", onCopy, { signal });
						document.addEventListener("paste", onPaste, { signal });
						document.addEventListener("keydown", onKeyDown, { signal });
						document.addEventListener("keydown", onSelectAll, { signal });
						document.addEventListener("keydown", onTab, { signal });
						document.addEventListener("keydown", keepFromPageText, { capture: true, signal });
						document.addEventListener("keyup", onKeyUp, { signal });
						window.addEventListener("blur", () => holdSpace(false), { signal });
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
