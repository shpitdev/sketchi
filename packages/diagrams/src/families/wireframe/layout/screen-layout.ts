import {
	isWireframeContainer,
	type WireframeComponent,
	type WireframeComponentType,
	type WireframeDevice,
	type WireframeScreen,
} from "../document/wireframe-schemas";
import { layoutComponent } from "./tree-layout";
import { MAX_ASPECT, SCREEN_GAP_X, SCREEN_GAP_Y, WIREFRAME_DEVICE_METRICS } from "./device-metrics";
import { type Box, type Laid, type WireframeFlow } from "./laid-component";
import { type Context } from "./layout-context";
import { placeTexts, type PlacedText } from "./mark-placement";
import { columnWidth, measure } from "./measure";

/** Containers drawn with an outline or band, which group everything inside them. */
const GROUPING: ReadonlySet<string> = new Set([
	"header",
	"footer",
	"sidebar",
	"section",
	"card",
	"modal",
]);

/** A component box in screen coordinates, for checks that read a layout back. */
export interface WireframeLayoutComponent {
	readonly path: string;
	readonly type: WireframeComponentType;
	readonly box: Box;
	/** The path of the component that holds it; undefined at the top of its screen. */
	readonly parent: string | undefined;
	readonly flow?: WireframeFlow;
	/** Drawn over the rest of its screen: a modal and everything in it. */
	readonly overlay: boolean;
	readonly group: string;
}

interface WireframeLayoutScreen {
	readonly id: string;
	readonly device: WireframeDevice;
	readonly frame: Box;
	/** The screen's own frame width grew past its device to fit a word. */
	readonly widened: boolean;
	readonly components: readonly WireframeLayoutComponent[];
}

/** A control that opens another screen, and whether its arrow found a route. */
interface WireframeLayoutNavigation {
	readonly screen: string;
	readonly path: string;
	readonly target: string;
	readonly routed: boolean;
}

export interface WireframeLayout {
	readonly screens: readonly WireframeLayoutScreen[];
	readonly navigations: readonly WireframeLayoutNavigation[];
}

export interface PlacedScreen {
	readonly screen: WireframeScreen;
	readonly width: number;
	readonly height: number;
	readonly widened: boolean;
	/** Top-level components, positioned relative to the screen. */
	readonly laid: Laid[];
	readonly scrim: boolean;
	readonly modals: ReadonlySet<string>;
}

interface IndexedComponent {
	readonly component: WireframeComponent;
	readonly index: number;
}

interface ScreenRegions {
	readonly headers: readonly IndexedComponent[];
	readonly footers: readonly IndexedComponent[];
	readonly sidebars: readonly IndexedComponent[];
	readonly modals: readonly IndexedComponent[];
	readonly body: readonly IndexedComponent[];
}

function screenRegions(screen: WireframeScreen, mobile: boolean): ScreenRegions {
	const indexed = screen.children.map((component, index) => ({ component, index }));
	const isBar = (type: string) => type === "header" || type === "footer";
	return {
		headers: indexed.filter(({ component }) => component.type === "header"),
		footers: indexed.filter(({ component }) => component.type === "footer"),
		sidebars: mobile ? [] : indexed.filter(({ component }) => component.type === "sidebar"),
		modals: indexed.filter(({ component }) => component.type === "modal"),
		body: indexed.filter(
			({ component }) =>
				!isBar(component.type) &&
				component.type !== "modal" &&
				(mobile || component.type !== "sidebar"),
		),
	};
}

function sidebarWidth(
	sidebars: readonly IndexedComponent[],
	side: "left" | "right",
	context: Context,
): number {
	return sidebars
		.filter(({ component }) => (component.side ?? "left") === side)
		.reduce((sum, { component }) => sum + measure(component, context).min, 0);
}

function screenWidth(regions: ScreenRegions, context: Context): number {
	const { device } = context;
	const { headers, footers, sidebars, modals, body } = regions;
	const bodyMin = Math.max(0, ...body.map(({ component }) => measure(component, context).min));
	const barMin = Math.max(
		0,
		...[...headers, ...footers, ...modals].map(({ component }) => measure(component, context).min),
	);
	return Math.max(
		device.width,
		sidebarWidth(sidebars, "left", context) +
			sidebarWidth(sidebars, "right", context) +
			bodyMin +
			2 * device.pad,
		barMin + (modals.length ? 2 * device.pad : 0),
	);
}

export function layoutScreen(screen: WireframeScreen): PlacedScreen {
	const device = WIREFRAME_DEVICE_METRICS[screen.device];
	const mobile = screen.device === "mobile";
	const context: Context = {
		device,
		mobile,
		inSidebar: false,
		headingLevel: 1,
		textAlign: screen.align === "center" ? "center" : "left",
	};
	const regions = screenRegions(screen, mobile);
	const { headers, footers, sidebars, modals, body } = regions;
	const align = screen.align ?? "start";
	const width = screenWidth(regions, context);
	const at = (index: number) => String(index);
	const laid: Laid[] = [];
	let top = 0;
	for (const { component, index } of headers) {
		const item = layoutComponent(component, context, width, at(index));
		item.x = 0;
		item.y = top;
		top += item.height;
		laid.push(item);
	}
	const left = sidebarWidth(sidebars, "left", context);
	const right = sidebarWidth(sidebars, "right", context);
	const contentWidth = width - left - right - 2 * device.pad;
	const bodyItems: Laid[] = [];
	let y = device.pad;
	body.forEach(({ component, index }) => {
		const own = columnWidth(measure(component, context), contentWidth, align);
		const item = layoutComponent(component, context, own, at(index));
		item.x =
			left +
			device.pad +
			(align === "center"
				? Math.floor((contentWidth - item.width) / 2)
				: align === "end"
					? contentWidth - item.width
					: 0);
		item.y = top + y;
		y += item.height + device.gap;
		bodyItems.push(item);
	});
	const contentHeight = body.length ? y - device.gap + device.pad : 0;
	const sideItems = sidebars.map(({ component, index }) => {
		const size = measure(component, context);
		return layoutComponent(component, context, size.min, at(index));
	});
	const footerItems = footers.map(({ component, index }) =>
		layoutComponent(component, context, width, at(index)),
	);
	const footerHeight = footerItems.reduce((sum, item) => sum + item.height, 0);
	const modalItems = modals.map(({ component, index }) => {
		const size = measure(component, context);
		return layoutComponent(
			component,
			context,
			Math.max(size.min, Math.min(size.pref, width - 2 * device.pad)),
			at(index),
		);
	});
	const modalHeight =
		modalItems.reduce((sum, item) => sum + item.height, 0) +
		device.gap * Math.max(0, modalItems.length - 1);
	let bodyHeight = Math.max(contentHeight, ...sideItems.map((item) => item.height));
	let height = Math.max(
		device.minHeight,
		top + bodyHeight + footerHeight,
		modalHeight + 2 * device.pad,
	);
	bodyHeight = height - top - footerHeight;
	let sideX = { left: 0, right: width };
	for (const item of sideItems) {
		const side = item.component.side ?? "left";
		item.x = side === "left" ? sideX.left : sideX.right - item.width;
		if (side === "left") sideX = { ...sideX, left: sideX.left + item.width };
		else sideX = { ...sideX, right: sideX.right - item.width };
		item.y = top;
		item.height = bodyHeight;
	}
	let footerTop = height - footerHeight;
	for (const item of footerItems) {
		item.x = 0;
		item.y = footerTop;
		footerTop += item.height;
	}
	let modalTop = Math.max(device.pad, Math.round((height - modalHeight) / 2));
	for (const item of modalItems) {
		item.x = Math.round((width - item.width) / 2);
		item.y = modalTop;
		modalTop += item.height + device.gap;
	}
	height = Math.max(height, modalTop - device.gap + device.pad);
	// Screen order: header, body, sidebars, footer, then modals over all of them.
	laid.push(...bodyItems, ...sideItems, ...footerItems, ...modalItems);
	const backdrop = headers.length + footers.length + body.length + sidebars.length > 0;
	return {
		screen,
		width,
		height,
		widened: width > device.width,
		laid,
		scrim: modalItems.length > 0 && backdrop,
		modals: new Set(modalItems.map((item) => item.path)),
	};
}

/**
 * Screens in rows that read left to right, as many to a row as keeps the
 * sheet within MAX_ASPECT, then balanced over those rows: four desktop
 * screens sit two by two rather than three over one.
 */
export function arrangeScreens(placed: readonly PlacedScreen[]): { x: number; y: number }[] {
	const arrangement = (perRow: number) => {
		const origins: { x: number; y: number }[] = [];
		let y = 0;
		let widest = 0;
		for (let start = 0; start < placed.length; start += perRow) {
			const row = placed.slice(start, start + perRow);
			let x = 0;
			for (const screen of row) {
				origins.push({ x, y });
				x += screen.width + SCREEN_GAP_X;
			}
			widest = Math.max(widest, x - SCREEN_GAP_X);
			y += Math.max(...row.map((screen) => screen.height)) + SCREEN_GAP_Y;
		}
		return { origins, aspect: widest / Math.max(1, y - SCREEN_GAP_Y) };
	};
	let perRow = placed.length;
	while (perRow > 1 && arrangement(perRow).aspect > MAX_ASPECT) perRow -= 1;
	const rows = Math.ceil(placed.length / perRow);
	return arrangement(Math.ceil(placed.length / rows)).origins;
}

export interface ScreenComponent {
	readonly item: Laid;
	readonly box: Box;
	readonly texts: readonly PlacedText[];
	readonly groupIds: string[];
	readonly opacity: number | undefined;
	readonly overlay: boolean;
	readonly ancestors: readonly string[];
	readonly readback: WireframeLayoutComponent;
}

export function screenComponents(
	placed: PlacedScreen,
	origin: { x: number; y: number },
): ScreenComponent[] {
	const { screen } = placed;
	const entries: ScreenComponent[] = [];
	const visit = (
		item: Laid,
		parentX: number,
		parentY: number,
		groups: string[],
		parent: string | undefined,
		overlay: boolean,
		opacity: number | undefined,
		ancestors: readonly string[] = [],
	) => {
		const box: Box = {
			x: parentX + item.x,
			y: parentY + item.y,
			width: item.width,
			height: item.height,
		};
		const group = `group:${screen.id}:${item.path}`;
		const container = isWireframeContainer(item.component);
		const own = !container || GROUPING.has(item.component.type) ? [group, ...groups] : groups;
		const faded = item.component.disabled === true ? 50 : opacity;
		entries.push({
			item,
			box,
			texts: placeTexts(item, box),
			groupIds: own,
			opacity: faded,
			overlay,
			ancestors,
			readback: {
				path: item.path,
				type: item.component.type,
				box,
				parent,
				...(item.flow ? { flow: item.flow } : {}),
				overlay,
				group,
			},
		});
		for (const child of item.children)
			visit(
				child,
				box.x,
				box.y,
				container && GROUPING.has(item.component.type) ? own : groups,
				item.path,
				overlay,
				faded,
				[...ancestors, item.path],
			);
	};
	for (const item of placed.laid)
		visit(item, origin.x, origin.y, [], undefined, placed.modals.has(item.path), undefined);
	return entries;
}

/** A frame's name runs on one line, so an authored line break there reads as a space. */
export function wireframeFrameName(name: string): string {
	return name.replace(/\s*\n\s*/gu, " ");
}
