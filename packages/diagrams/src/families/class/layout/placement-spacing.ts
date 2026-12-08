/**
 * Straight run every line keeps at each end: Excalidraw draws an open arrow
 * (25 units), a triangle (15) or a diamond (24) at full size on a last run of
 * 50 or more.
 */
export const CLASS_END_RUN = 50;
export const BOX_GAP = 64;
export const CORRIDOR_WIDTH = 4;
export const CLASS_TRACK_STEP = 28;
export const CLEAR_LABEL_ROOM = 30;
export const PORT_MARGIN = 18;

/**
 * Each stays at least the gap a reader tells two parallel lines apart by at the export's
 * size.
 */
export interface Spacing {
	readonly port: number;
	readonly track: number;
	readonly lane: number;
	readonly clearLabels: boolean;
}
