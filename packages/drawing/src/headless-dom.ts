/**
 * The browser globals Excalidraw reads, from linkedom, so its export and editor run in plain Node.
 * The canvas context only answers Excalidraw's import-time probes: measuring text throws, because
 * a headless export must keep the scene's stored text sizes.
 */
import * as Linkedom from "linkedom";

export function installHeadlessDom(location = "https://offline.sketchi.invalid/"): void {
	const { document: headlessDocument, window: headlessWindow } = Linkedom.parseHTML(
		"<!doctype html><html><body></body></html>",
	);

	Object.defineProperty(globalThis, "window", {
		configurable: true,
		value: headlessWindow,
	});
	Object.defineProperty(globalThis, "document", {
		configurable: true,
		value: headlessDocument,
	});
	Object.defineProperty(globalThis, "navigator", {
		configurable: true,
		value: headlessWindow.navigator,
	});
	Object.defineProperty(headlessWindow, "location", {
		configurable: true,
		value: new URL(location),
	});
	Object.defineProperty(globalThis, "devicePixelRatio", {
		configurable: true,
		value: 1,
	});
	for (const [property, value] of Object.entries(Linkedom)) {
		if (property in globalThis) continue;
		Object.defineProperty(globalThis, property, { configurable: true, value });
	}

	class ResizeObserverStub implements ResizeObserver {
		disconnect(): void {}
		observe(): void {}
		unobserve(): void {}
	}

	class FontFaceStub {
		readonly display: FontDisplay;
		readonly family: string;
		readonly stretch: string;
		readonly style: string;
		readonly unicodeRange: string;
		readonly weight: string;

		constructor(
			family: string,
			_source: string | BufferSource,
			descriptors: FontFaceDescriptors = {},
		) {
			this.display = descriptors.display ?? "auto";
			this.family = family;
			this.stretch = descriptors.stretch ?? "normal";
			this.style = descriptors.style ?? "normal";
			this.unicodeRange = descriptors.unicodeRange ?? "U+0-10FFFF";
			this.weight = descriptors.weight ?? "normal";
		}
	}

	class FileReaderStub extends EventTarget {
		static readonly DONE = 2;
		static readonly EMPTY = 0;
		static readonly LOADING = 1;

		error: DOMException | null = null;
		onabort: ((this: FileReader, event: ProgressEvent<FileReader>) => unknown) | null = null;
		onerror: ((this: FileReader, event: ProgressEvent<FileReader>) => unknown) | null = null;
		onload: ((this: FileReader, event: ProgressEvent<FileReader>) => unknown) | null = null;
		onloadend: ((this: FileReader, event: ProgressEvent<FileReader>) => unknown) | null = null;
		onloadstart: ((this: FileReader, event: ProgressEvent<FileReader>) => unknown) | null = null;
		onprogress: ((this: FileReader, event: ProgressEvent<FileReader>) => unknown) | null = null;
		readyState = 0;
		result: string | ArrayBuffer | null = null;

		abort(): void {}

		readAsArrayBuffer(blob: Blob): void {
			this.read(blob, () => blob.arrayBuffer());
		}

		readAsBinaryString(blob: Blob): void {
			this.read(blob, async () => Buffer.from(await blob.arrayBuffer()).toString("binary"));
		}

		readAsDataURL(blob: Blob): void {
			this.read(blob, async () => {
				const base64 = Buffer.from(await blob.arrayBuffer()).toString("base64");
				return `data:${blob.type};base64,${base64}`;
			});
		}

		readAsText(blob: Blob): void {
			this.read(blob, () => blob.text());
		}

		private read(blob: Blob, load: () => Promise<string | ArrayBuffer>): void {
			this.readyState = 1;
			void load().then(
				(result) => {
					this.result = result;
					this.readyState = 2;
					const event = new Event("load") as unknown as ProgressEvent<FileReader>;
					this.dispatchEvent(event);
					this.onload?.call(this as unknown as FileReader, event);
					this.onloadend?.call(this as unknown as FileReader, event);
					this.dispatchEvent(new Event("loadend"));
				},
				(cause: unknown) => {
					this.error = new DOMException(String(cause));
					this.readyState = 2;
					const event = new Event("error") as unknown as ProgressEvent<FileReader>;
					this.dispatchEvent(event);
					this.onerror?.call(this as unknown as FileReader, event);
					this.onloadend?.call(this as unknown as FileReader, event);
					this.dispatchEvent(new Event("loadend"));
				},
			);
		}
	}

	Object.defineProperty(globalThis, "ResizeObserver", {
		configurable: true,
		value: ResizeObserverStub,
	});
	Object.defineProperty(globalThis, "FontFace", {
		configurable: true,
		value: FontFaceStub,
	});
	Object.defineProperty(globalThis, "FileReader", {
		configurable: true,
		value: FileReaderStub,
	});
	Object.defineProperty(headlessWindow, "matchMedia", {
		configurable: true,
		value: (query: string): MediaQueryList => ({
			matches: false,
			media: query,
			onchange: null,
			addEventListener: () => undefined,
			removeEventListener: () => undefined,
			addListener: () => undefined,
			removeListener: () => undefined,
			dispatchEvent: () => false,
		}),
	});

	const canvasContext = new Proxy(
		{
			canvas: headlessDocument.createElement("canvas"),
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
	Object.defineProperty(Linkedom.HTMLCanvasElement.prototype, "getContext", {
		configurable: true,
		value: () => canvasContext,
	});
}
