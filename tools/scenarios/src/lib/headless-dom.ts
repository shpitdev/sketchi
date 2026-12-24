export async function installHeadlessDom(): Promise<void> {
	if (globalThis.document !== undefined) return;
	const { JSDOM } = await import("jsdom");
	const { window } = new JSDOM("<!doctype html>", { url: "https://editability.sketchi.invalid/" });
	Object.defineProperties(globalThis, {
		window: { configurable: true, value: window },
		document: { configurable: true, value: window.document },
		navigator: { configurable: true, value: window.navigator },
		devicePixelRatio: { configurable: true, value: window.devicePixelRatio },
	});

	const canvasContext = new Proxy(
		{
			canvas: window.document.createElement("canvas"),
			filter: "none",
			getImageData: () => ({ data: new Uint8ClampedArray(4) }),
			getLineDash: () => [],
			measureText: () => {
				throw new Error("Headless export must keep the scene's stored text sizes.");
			},
		},
		{
			get(target, property) {
				if (property in target) return Reflect.get(target, property);
				return () => undefined;
			},
		},
	);
	Object.defineProperty(window.HTMLCanvasElement.prototype, "getContext", {
		configurable: true,
		value: () => canvasContext,
	});
}
