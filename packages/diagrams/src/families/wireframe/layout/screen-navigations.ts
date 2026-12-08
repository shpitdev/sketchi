import { canvasFrameNameBox } from "@sketchi/drawing";
import { type Box } from "./laid-component";
import { textBounds } from "./mark-placement";
import { type NavigationPoint, routeNavigations } from "./navigation-routes";
import { type PlacedScreen, type ScreenComponent, wireframeFrameName } from "./screen-layout";

/** A control that opens another screen, and the route its arrow takes when one reaches. */
export interface ScreenNavigation {
	readonly screen: string;
	readonly path: string;
	readonly target: string;
	readonly control: "button" | "link";
	readonly route: readonly NavigationPoint[] | undefined;
}

interface NavigationSource {
	readonly screen: string;
	readonly path: string;
	readonly target: string;
	readonly control: "button" | "link";
	readonly box: Box;
	/** The containers around it, which its arrow may cross on the way out. */
	readonly ancestors: ReadonlySet<string>;
}

function navigationSources(
	entries: readonly ScreenComponent[],
	screen: string,
): NavigationSource[] {
	return entries.flatMap(({ item, box, ancestors }) => {
		const { type, target } = item.component;
		return target !== undefined && (type === "button" || type === "link")
			? [{ screen, path: item.path, target, control: type, box, ancestors: new Set(ancestors) }]
			: [];
	});
}

/**
 * Where a screen's control may route: clear of every other screen and name and
 * of everything on its own screen but the containers around it.
 */
function obstacles(
	source: NavigationSource,
	screen: PlacedScreen,
	entries: readonly ScreenComponent[],
): Box[] {
	const { path, ancestors } = source;
	// A control on a modal runs over what the modal's backdrop dims.
	const overlay = entries.find((entry) => entry.item.path === path)?.overlay === true;
	const scrimAt = screen.scrim ? entries.findIndex((entry) => entry.overlay) : -1;
	return [
		...entries
			.filter(
				(entry) =>
					entry.item.path !== path &&
					!ancestors.has(entry.item.path) &&
					!entry.item.path.startsWith(`${path}.`) &&
					(!overlay || entry.overlay),
			)
			.map((entry) => entry.box),
		...entries.flatMap((entry, index) =>
			entry.item.path !== path && (!overlay || scrimAt === -1 || index >= scrimAt)
				? entry.texts.map(textBounds)
				: [],
		),
	];
}

/** One route per control that opens a screen, from its side to the screen's frame. */
export function screenNavigations(
	placed: readonly PlacedScreen[],
	origins: readonly { x: number; y: number }[],
	walks: readonly (readonly ScreenComponent[])[],
): ScreenNavigation[] {
	const sources = placed.flatMap((screen, index) =>
		navigationSources(walks[index]!, screen.screen.id),
	);
	if (sources.length === 0) return [];
	const frames = placed.map((screen, index) => ({
		x: origins[index]!.x,
		y: origins[index]!.y,
		width: screen.width,
		height: screen.height,
		name: wireframeFrameName(screen.screen.name),
	}));
	const frameOf = new Map(placed.map((screen, index) => [screen.screen.id, frames[index]!]));
	const screenOf = new Map(placed.map((screen, index) => [screen.screen.id, index]));
	const nameBoxes = frames.map((frame) => canvasFrameNameBox(frame));
	const all = [...frames, ...nameBoxes];
	const area = {
		x: Math.min(...all.map((box) => box.x)) - 64,
		y: Math.min(...all.map((box) => box.y)) - 64,
		width:
			Math.max(...all.map((box) => box.x + box.width)) - Math.min(...all.map((box) => box.x)) + 128,
		height:
			Math.max(...all.map((box) => box.y + box.height)) -
			Math.min(...all.map((box) => box.y)) +
			128,
	};
	const requests = sources.map((source) => {
		const from = frameOf.get(source.screen)!;
		const target = frameOf.get(source.target)!;
		const own = screenOf.get(source.screen)!;
		return {
			source: source.box,
			target,
			obstacles: [
				...frames.filter((frame) => frame !== from && frame !== target),
				...nameBoxes,
				...obstacles(source, placed[own]!, walks[own]!),
			],
		};
	});
	const routes = routeNavigations(requests, area);
	return sources.map(({ screen, path, target, control }, index) => {
		const route = routes[index];
		return {
			screen,
			path,
			target,
			control,
			route: route && route.length >= 2 ? route : undefined,
		};
	});
}
