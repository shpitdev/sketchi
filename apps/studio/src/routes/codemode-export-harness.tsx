import { createFileRoute } from "@tanstack/react-router";
import { useEffect } from "react";

import type { ExcalidrawScene } from "@sketchi/drawing/excalidraw";
import { type IconImagingJob, type IconImagingResult } from "@sketchi/icon-draw";

import { type PngExportOptions, scenePngBase64 } from "@sketchi/editor-surface/scene-image";
import { runIconImagingJob } from "@/features/icons/icon-job";

export const Route = createFileRoute("/codemode-export-harness")({
	component: CodeModeExportHarnessRoute,
});

declare global {
	var sketchiExportPng:
		| ((scene: ExcalidrawScene, options: PngExportOptions) => Promise<string>)
		| undefined;
	var sketchiExportReady: boolean | undefined;
	var sketchiIconJob: ((job: IconImagingJob) => Promise<IconImagingResult>) | undefined;
}

function CodeModeExportHarnessRoute() {
	// oxlint-disable-next-line sketchi/no-react-effects -- installs the window export bridge that Browser Rendering polls; it is the page's external-system boundary
	useEffect(() => {
		globalThis.sketchiExportPng = scenePngBase64;
		globalThis.sketchiIconJob = (job) => runIconImagingJob(job, scenePngBase64);
		globalThis.sketchiExportReady = true;
	}, []);

	return <main aria-hidden="true" hidden />;
}
