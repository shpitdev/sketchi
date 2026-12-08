export const loadExcalidrawExport = () => import("./excalidraw-export");

export const preloadExcalidrawExport = () => {
	loadExcalidrawExport().catch(() => undefined);
};
