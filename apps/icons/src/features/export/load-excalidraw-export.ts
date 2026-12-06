/** The Excalidraw export code, loaded when a page first needs it. */
export const loadExcalidrawExport = () => import("./excalidraw-export");

/**
 * Fetches the export code on a page's first pointer or focus, so a copy never
 * waits on it. A failed prefetch is retried by the action that needs the code,
 * which reports it.
 */
export const preloadExcalidrawExport = () => {
	loadExcalidrawExport().catch(() => undefined);
};
