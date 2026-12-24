import { Effect, Queue, Schema, Stream } from "effect";
import { Mount } from "effect/ui";

import { EditorMessage } from "./editor-messages";
import { clearPageText, hasSelectedText, isInEditor, takesKeys, typesText } from "./page-focus";

const WHEEL_LINE = 16;

/**
 * Listens for what Effect UI has no events for: the canvas's size, the wheel, Space held to pan,
 * which must leave Space to a focused button, and keys pressed outside the canvas that would
 * otherwise act on the page's text.
 */
export const AttachCanvas = Mount.makeStream(
	"AttachCanvas",
	{
		args: {
			isEdited: Schema.Boolean,
			isReadOnly: Schema.Boolean,
			keys: Schema.Literals(["focused", "none", "page"]),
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
				let isSpaceHeld = false;
				const holdSpace = (isHeld: boolean) => {
					if (isHeld === isSpaceHeld) return;
					isSpaceHeld = isHeld;
					send(EditorMessage.HeldSpace({ isHeld }));
				};
				const onKeyDown = (event: KeyboardEvent) => {
					if (event.key !== " " || event.isComposing || event.defaultPrevented) return;
					if (event.altKey || event.ctrlKey || event.metaKey) return;
					if (!takesKeys(node, latest.keys) || latest.isReadOnly) return;
					if (typesText(event.target) || event.target instanceof HTMLSelectElement) return;
					if (event.target === document.body || event.target === node) event.preventDefault();
					holdSpace(true);
				};
				const onKeyUp = ({ key }: KeyboardEvent) => {
					if (key === " ") holdSpace(false);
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
					if (!button || !isInEditor(node, button) || button.hasAttribute("popovertarget")) return;
					if (typesText(document.activeElement)) return;
					clearPageText();
					node.focus({ preventScroll: true });
				};
				const keepFromMiddlePaste = (event: MouseEvent) => {
					// Linux pastes the last selected text wherever the middle button is released. Over a
					// disabled button only pointerup says so.
					if (event.button === 1 && takesKeys(node, latest.keys) && !typesText(event.target))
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
						document.addEventListener("keydown", onKeyDown, { signal });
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
