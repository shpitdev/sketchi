import { type WireframeComponentType, type WireframeDevice } from "../document/wireframe-schemas";

/** Every gap between siblings, and every container's padding, comes from this scale. */
export const WIREFRAME_SPACING = [4, 8, 12, 16, 24, 32] as const;

export interface DeviceMetrics {
	readonly width: number;
	/** A screen grows past this with its content, never below it. */
	readonly minHeight: number;
	/** Padding around the content area. */
	readonly pad: number;
	/** Between blocks of the content area. */
	readonly gap: number;
	readonly rowGap: number;
	readonly gridGap: number;
	/** Between the items of a header or footer. */
	readonly barGap: number;
	readonly barHeight: number;
	/** Height of a button, input, select or search bar. */
	readonly control: number;
	/** The least height of anything a finger or pointer hits: 44 on a phone. */
	readonly touch: number;
	/** A sidebar's width; on a phone a sidebar stacks into the content instead. */
	readonly sidebar: number;
	readonly modal: number;
	/** Heading sizes for levels 1, 2 and 3. */
	readonly headings: readonly [number, number, number];
}

export const WIREFRAME_DEVICE_METRICS: Readonly<Record<WireframeDevice, DeviceMetrics>> = {
	desktop: {
		width: 1280,
		minHeight: 800,
		pad: 32,
		gap: 24,
		rowGap: 16,
		gridGap: 24,
		barGap: 24,
		barHeight: 64,
		control: 40,
		touch: 24,
		sidebar: 240,
		modal: 480,
		headings: [28, 22, 18],
	},
	tablet: {
		width: 768,
		minHeight: 1024,
		pad: 24,
		gap: 16,
		rowGap: 12,
		gridGap: 16,
		barGap: 16,
		barHeight: 56,
		control: 40,
		touch: 32,
		sidebar: 200,
		modal: 440,
		headings: [26, 20, 18],
	},
	mobile: {
		width: 390,
		minHeight: 844,
		pad: 16,
		gap: 16,
		rowGap: 12,
		gridGap: 12,
		barGap: 12,
		barHeight: 56,
		control: 44,
		touch: 44,
		sidebar: 0,
		modal: 358,
		headings: [24, 20, 17],
	},
};

export const LINE_HEIGHT = 1.25;

export const BODY = 14;

export const LABEL = 13;

export const SMALL = 12;

export const CARD_TITLE = 15;

export const CARD_PAD = 16;

export const MODAL_PAD = 24;

export const STACK_GAP = 12;

/** Paragraph lines stop at a readable measure. */
export const MEASURE = 640;

export const PLACEHOLDER_MEASURE = 560;

export const PLACEHOLDER_PITCH = 20;

export const FIELD_PAD = 12;

export const LABEL_GAP = 6;

export const BOX = 18;

export const TRACK_WIDTH = 36;

export const TRACK_HEIGHT = 20;

export const KNOB = 14;

export const AVATAR = 40;

export const ICON = 22;

export const BADGE_HEIGHT = 22;

export const BULLET = 6;

export const TAB_PAD = 12;

export const SCREEN_GAP_X = 80;

export const SCREEN_GAP_Y = 96;

/** Wider than this, a sheet of screens wraps onto another row. */
export const MAX_ASPECT = 2.45;

/** Interactive components keep a touch target's height on a phone. */
const INTERACTIVE: ReadonlySet<string> = new Set([
	"button",
	"link",
	"input",
	"textarea",
	"select",
	"checkbox",
	"radio",
	"toggle",
	"search",
	"tabs",
	"nav",
	"icon",
]);

export function isWireframeInteractive(type: WireframeComponentType): boolean {
	return INTERACTIVE.has(type);
}
