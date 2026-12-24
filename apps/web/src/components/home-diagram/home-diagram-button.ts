import { HOME_DIAGRAM } from "./home-diagram-data";
import type { StoredScene } from "./home-diagram-editor";

const loadScene = () =>
	// @effect-diagnostics-next-line globalFetch:off -- The browser loads a public static scene alongside the lazy editor import and shares the in-flight preload.
	fetch(HOME_DIAGRAM.scene).then((response) => {
		if (!response.ok) throw new Error(`${HOME_DIAGRAM.scene} returned ${response.status}`);
		return response.json() as Promise<StoredScene>;
	});

const loadParts = () =>
	Promise.all([
		import("./home-diagram-editor"),
		loadScene(),
		// The picture carries its own font; without the page's copy the words would flash in another one.
		document.fonts.load("16px Excalifont").catch(() => []),
	]).then(([{ openHomeDiagramEditor, readScene }, stored]) => ({
		openHomeDiagramEditor,
		scene: readScene(stored),
	}));

let loading: ReturnType<typeof loadParts> | undefined;

/** Loads everything once. A failed load is forgotten so a retry starts over. */
function loadOnce() {
	loading ??= loadParts();
	loading.catch(() => {
		loading = undefined;
	});
	return loading;
}

/** Lets the button put a live editor in the picture's place, then reset it to the original. */
export function connectHomeDiagram(diagram: HTMLElement): void {
	const button = diagram.querySelector("button")!;
	const action = diagram.querySelector(".home-diagram__action")!;
	const paper = diagram.querySelector<HTMLElement>(".home-diagram__paper")!;
	const picture = diagram.querySelector("img")!;
	const error = diagram.querySelector(".home-diagram__error")!;
	let closeEditor: (() => void) | undefined;

	const show = (state: "loading" | "editing" | "failed") => {
		diagram.dataset["state"] = state;
		diagram.setAttribute("aria-busy", `${state === "loading"}`);
		error.textContent =
			state === "failed" ? "The editor didn’t load. Check your connection and try again." : "";
	};
	const openFresh = () => {
		if (diagram.dataset["state"] === "loading") return;
		if (!closeEditor) show("loading");
		loadOnce()
			.then(({ openHomeDiagramEditor, scene }) => {
				closeEditor?.();
				closeEditor = openHomeDiagramEditor(paper, scene);
				picture.ariaHidden = "true";
				action.textContent = "Reset";
				show("editing");
			})
			.catch(() => show("failed"));
	};
	const preload = () => void loadOnce();

	button.addEventListener("click", openFresh);
	button.addEventListener("focus", preload);
	button.addEventListener("pointerenter", preload);
}
