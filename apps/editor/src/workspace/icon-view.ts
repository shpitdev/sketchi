import type { Html } from "effect/ui/html";

const ICONS = {
	select: ["M6 4.2L18.6 11.4L12.9 13L10.2 18.9Z"],
	hand: [
		"M8 12.4V6.7Q8.1 5.4 9.3 5.4T10.6 6.7V11M10.6 10.6V5Q10.7 3.8 11.9 3.8T13.2 5V10.8M13.2 10.9V6.1Q13.3 5 14.5 5T15.8 6.2V11.6M15.8 11.6V8.2Q16 7.1 17.1 7.2T18.3 8.4V14.2C18.3 18 16.2 20.2 12.9 20.2C10.2 20.2 9 19 7.7 17L5 12.9Q4.5 11.7 5.5 11.1T7.3 11.5L8 12.4",
	],
	rectangle: [
		"M6.8 6Q4.6 6 4.6 8L4.7 16Q4.7 18 6.8 18L17.4 17.9Q19.4 17.9 19.4 15.9L19.3 7.9Q19.3 6 17.3 6Z",
	],
	ellipse: [
		"M12.1 5.4C16.9 5.3 20.5 8.2 20.4 12.1S16.7 18.7 11.9 18.6C7.1 18.6 3.5 15.8 3.6 12S7.2 5.5 12.1 5.4Z",
	],
	diamond: ["M12 3.9L20.2 11.9L12.1 20.1L3.9 12.1Z"],
	connector: ["M4.4 18.4C9.6 18.2 12.6 15.8 18.6 6.6M12.7 7.7L18.9 6L19.5 12.3"],
	undo: ["M8.4 5.2L4.3 9.3L8.6 13.2M4.6 9.3H14.2Q19.5 9.5 19.5 14.1T14.4 18.8H10.6"],
	redo: ["M15.6 5.2L19.7 9.3L15.4 13.2M19.4 9.3H9.8Q4.5 9.5 4.5 14.1T9.6 18.8H13.4"],
	reset: [
		"M4.4 9.4C7.2 3.9 14.2 3.3 17.7 7.5C22 12.4 18.4 20.2 12.2 20C8.3 20 5.6 17.8 4.8 14.9M5.1 4.1L4.2 9.7L9.6 10.1",
	],
	zoomIn: ["M12 5.4L12.1 18.6M5.4 12.1L18.6 12"],
	zoomOut: ["M5.4 12.1L18.6 12"],
	fit: [
		"M4.6 9V6.4Q4.6 4.7 6.4 4.7H9M15 4.7H17.6Q19.4 4.7 19.4 6.4V9M19.4 15V17.6Q19.4 19.3 17.6 19.3H15M9 19.3H6.4Q4.6 19.3 4.6 17.6V15",
	],
	copy: [
		"M8 7.5L8.1 5.3Q8.1 3.7 9.9 3.7L18.2 3.9Q20 3.9 20 5.7L19.9 15Q20 16.6 18.4 16.7L16.1 16.7M5.7 7.6Q4.1 7.6 4.1 9.4L4 18.4Q4 20.3 5.9 20.3L14.3 20.1Q16.1 20.1 16.1 18.5L16 9.1Q16 7.5 14.1 7.5Z",
	],
	download: [
		"M12 4.3v9.4",
		"m8.2 10.4 3.8 3.7 3.8-3.7",
		"M5.2 15.4v3c0 .8.6 1.4 1.4 1.4h10.8c.8 0 1.4-.6 1.4-1.4v-3",
	],
	rename: [
		"M14.4 5.2c.6-.6 1.4-.6 2 0l2.3 2.3c.6.6.6 1.5 0 2L9.3 20.8l-4.4 1 1.1-4.3 8.4-8.3z",
		"m12.9 6.7 3.7 3.7",
	],
	duplicate: [
		"M5.9 4.2Q4.2 4.2 4.2 6L4.3 13.6Q4.3 15.4 6 15.4H13.6Q15.4 15.4 15.4 13.6L15.3 5.9Q15.3 4.2 13.6 4.2Z",
		"M18.2 8.8Q19.8 8.9 19.8 10.6V18Q19.8 19.8 18 19.8H10.6Q8.9 19.8 8.8 18.2M9.8 7.2V12.4M7.2 9.8H12.4",
	],
	remove: [
		"M4.9 7L19.2 6.9M9.2 6.7L9.4 4.7Q9.5 4 10.3 4H13.7Q14.5 4 14.6 4.7L14.8 6.7M6.6 7.2L7.4 18.4Q7.5 20 9.1 20H14.9Q16.5 20 16.6 18.4L17.4 7.2M10.3 10.6L10.6 16.4M13.7 10.6L13.4 16.4",
	],
	inspector: [
		"M6.4 4.8Q4.4 4.8 4.4 6.8V17.2Q4.4 19.2 6.4 19.2H17.6Q19.6 19.2 19.6 17.2V6.8Q19.6 4.8 17.6 4.8ZM14.4 5V19",
	],
	close: ["M5.8 5.9Q11.8 11.4 18.1 18.3M18.2 5.8Q12.3 11.8 5.9 18.2"],
} as const satisfies Record<string, readonly string[]>;
export type IconName = keyof typeof ICONS;

export const Icon = <M>(h: Html.H<M>, name: IconName) =>
	h.svg
		.class("editor-icon")
		.attrs({ "aria-hidden": "true", viewBox: "0 0 24 24" })
		.children(ICONS[name].map((d) => h.path.attr("d", d)));

/** A button whose name shows as a tooltip; `keys` is what presses it from the keyboard. */
export const IconButton = <M>(
	h: Html.H<M>,
	icon: IconName,
	label: string,
	keys?: { readonly aria: string; readonly shown: string },
) =>
	h.button
		.class("editor-icon-button")
		.attrs({
			"aria-label": label,
			title: keys ? `${label} (${keys.shown})` : label,
			type: "button",
			...(keys ? { "aria-keyshortcuts": keys.aria } : {}),
		})
		.children(Icon(h, icon));
