/**
 * Straight run every line keeps at each end: Excalidraw draws an open arrow
 * (25 units), a triangle (15) or a diamond (24) at full size on a last run of
 * 50 or more.
 */
export const CLASS_END_RUN = 50;
/** Room between neighboring boxes in a row. */
export const BOX_GAP = 64;
/** Room a long relationship's corridor takes in a row it passes, and beside it. */
export const CORRIDOR_WIDTH = 4;
/** Distance between tracks in a channel, and between ports on one side. */
export const CLASS_TRACK_STEP = 28;
/**
 * The room that instead leaves a neighbor's line clearly further from a label
 * than its own: past a label's width beside a vertical run, or its height
 * beside a horizontal one.
 */
export const CLEAR_LABEL_ROOM = 30;
/** Ports keep this far from a side's corners, past the router's own port padding. */
export const PORT_MARGIN = 18;

/**
 * How far apart neighboring lines stand: ports on one side, tracks in a
 * channel, and lines of two rows across their channel. Each is at least the
 * gap a reader tells two parallel lines apart by at the export's size.
 */
export interface Spacing {
	readonly port: number;
	readonly track: number;
	readonly lane: number;
	/** Keep the room that leaves each label clearly its own line's. */
	readonly clearLabels: boolean;
}
