import arrowDown from "@sketchi/ui/icons/arrow-down.svg?raw";
import bookOpen from "@sketchi/ui/icons/book-open.svg?raw";
import brain from "@sketchi/ui/icons/brain.svg?raw";
import check from "@sketchi/ui/icons/check.svg?raw";
import chevronDown from "@sketchi/ui/icons/chevron-down.svg?raw";
import copy from "@sketchi/ui/icons/copy.svg?raw";
import cornerDownLeft from "@sketchi/ui/icons/corner-down-left.svg?raw";
import download from "@sketchi/ui/icons/download.svg?raw";
import drawing from "@sketchi/ui/icons/drawing.svg?raw";
import edit from "@sketchi/ui/icons/edit.svg?raw";
import loader from "@sketchi/ui/icons/loader.svg?raw";
import messageSquare from "@sketchi/ui/icons/message-square.svg?raw";
import panelsTopLeft from "@sketchi/ui/icons/panels-top-left.svg?raw";
import project from "@sketchi/ui/icons/project.svg?raw";
import review from "@sketchi/ui/icons/review.svg?raw";
import save from "@sketchi/ui/icons/save.svg?raw";
import scene from "@sketchi/ui/icons/scene.svg?raw";
import square from "@sketchi/ui/icons/square.svg?raw";
import { Record } from "effect";
import type { Html } from "effect/ui/html";

const PATHS = Record.map(
	{
		"arrow-down": arrowDown,
		"book-open": bookOpen,
		brain,
		check,
		"chevron-down": chevronDown,
		copy,
		"corner-down-left": cornerDownLeft,
		download,
		drawing,
		edit,
		loader,
		"message-square": messageSquare,
		"panels-top-left": panelsTopLeft,
		project,
		review,
		save,
		scene,
		square,
	},
	// Every file holds paths only, so these are the whole drawing.
	(file) => file.match(/(?<= d=")[^"]+/gu) ?? [],
);

export type SvgIconName = keyof typeof PATHS;

export const SvgIcon = <M>(h: Html.H<M>, name: SvgIconName, size = 16) =>
	h.svg
		.attrs({
			"aria-hidden": "true",
			fill: "none",
			height: `${size}`,
			stroke: "currentColor",
			"stroke-linecap": "round",
			"stroke-linejoin": "round",
			"stroke-width": "1.6",
			viewBox: "0 0 24 24",
			width: `${size}`,
		})
		.children(PATHS[name].map((d) => h.path.attr("d", d)));
