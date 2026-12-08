import { ROUTE_APPROACH, ROUTE_LEAD, routeApproach } from "../../../orthogonal-routes/search-grid";
import { routeHead } from "../../../orthogonal-routes/route-orthogonal";
import type { RoutePoint, RoutePort, RouteSegment } from "../../../orthogonal-routes/route-types";
import type { Box } from "../chart-plan";
import { HEAD_CLEARANCE, conflictHead, segmentEnters } from "./route-conflicts";
import { between, type Placement, type Routing } from "./routing-state";
import {
	ENTRY_INSETS,
	RIGHT_EXIT_WIDTH,
	SIDE_ENTRY_OFFSET,
	besideBar,
	center,
	outlinePorts,
	sourcePorts,
	targetPorts,
} from "./task-ports";

/** Arrivals through a bar's top or bottom stay this far from where its own dependencies leave. */
const EXIT_SPACING = 8;
/** Entry points into one task stay this far apart, so arrowheads never stack. */
const ENTRY_SPACING = 11;
/** Arrow shafts and heads keep this far from the Today line. */
export const TODAY_CLEARANCE = 5;

/**
 * A task keeps as many of its side entries free as it still awaits dependencies: no other
 * route, its own departing ones included, runs through where those arrowheads will land.
 */
export function reservedEntries(routing: Routing, id: string): Box[] {
	const count = routing.pending.get(id) ?? 0;
	if (count <= 0) return [];
	const box = routing.markBoxes.get(id)!;
	const middle = (box.top + box.bottom) / 2;
	const quarter = (box.right - box.left) / 4;
	const milestone = routing.chart.schedules.get(id)!.milestone;
	const sides = milestone
		? [
				{ x: box.left, y: middle },
				{ x: box.left + quarter, y: middle - quarter },
				{ x: box.left + quarter, y: middle + quarter },
			]
		: [0, -SIDE_ENTRY_OFFSET, SIDE_ENTRY_OFFSET].map((offset) => ({
				x: box.left,
				y: middle + offset,
			}));
	const taken = routing.entries.get(id) ?? [];
	// With more than one arrival, the entries above and below the middle come first.
	const [middleSide, ...besides] = sides;
	return (count + taken.length > 1 ? [...besides, middleSide!] : sides)
		.filter((side) => taken.every((point) => Math.hypot(point.x - side.x, point.y - side.y) >= 3))
		.slice(0, count)
		.map((side) => ({
			left: side.x - ROUTE_APPROACH - HEAD_CLEARANCE,
			// Into a diamond too, so its own departures cannot leave through an awaited entry.
			right: side.x + (milestone ? HEAD_CLEARANCE : 0),
			top: side.y - HEAD_CLEARANCE,
			bottom: side.y + HEAD_CLEARANCE,
		}));
}

function clearOfToday(todayX: number | undefined, port: RoutePort): boolean {
	return (
		todayX === undefined ||
		(port.direction % 2 === 0
			? todayX < port.x - ROUTE_APPROACH - TODAY_CLEARANCE || todayX > port.x + TODAY_CLEARANCE
			: Math.abs(port.x - todayX) >= TODAY_CLEARANCE)
	);
}

function apart(taken: readonly RoutePoint[], port: RoutePort, distance: number): boolean {
	return taken.every((point) => Math.hypot(point.x - port.x, point.y - port.y) >= distance);
}

/** Whether a new arrowhead keeps clear of every earlier route. */
function headClear(routed: readonly RouteSegment[], port: RoutePort): boolean {
	const approach = routeApproach(port.direction);
	const head = routeHead(
		[
			{
				x: port.x - (port.direction === 0 ? approach : 0),
				y: port.y - (port.direction === 1 ? approach : port.direction === 3 ? -approach : 0),
			},
			port,
		],
		approach,
		HEAD_CLEARANCE,
	);
	return !routed.some((segment) => segmentEnters(segment, head));
}

/** Whether an arrival leaves room for the successor's first exits through its top or bottom. */
function clearOfExits(exits: readonly RoutePort[], port: RoutePort): boolean {
	// A side entry's arrowhead keeps clear of where the successor's exits leave it, which on a
	// short bar sit close to its start.
	if (port.direction % 2 === 0) {
		const head = conflictHead([{ x: port.x - ROUTE_APPROACH, y: port.y }, port]);
		return exits.every(
			(exit) =>
				!segmentEnters(
					{
						from: exit,
						to: { x: exit.x, y: exit.y + (exit.direction === 1 ? 1 : -1) * ROUTE_LEAD },
					},
					head,
				),
		);
	}
	// An exit down through the bottom meets an arrival up into it, and likewise at the top.
	return exits.every(
		(exit) =>
			exit.direction !== (port.direction + 2) % 4 || Math.abs(exit.x - port.x) >= EXIT_SPACING,
	);
}

/** Where the successor may be entered, each dependency at its own point clear of the others and of Today. */
export function entryPorts(placement: Placement): RoutePort[] {
	const { routing, dependency, source, target, sourceMilestone, targetMilestone, below } =
		placement;
	return targetPorts(
		target,
		targetMilestone,
		below,
		// Straight below or above the predecessor's diamond, or, near the successor's start, below
		// or above where a route out of its bar's right end turns, so a successor starting at the
		// bar's end takes one elbow. A diamond is also entered on its edge beside a bar in the rows
		// between that a route drops past, however near that bar ends to its vertex.
		targetMilestone
			? [
					...(sourceMilestone ? [center(source)] : []),
					...[...routing.markBoxes].flatMap(([id, box]) =>
						routing.chart.forward && between(placement, id)
							? besideBar(box, routing.chart.forward)
							: [],
					),
				]
			: sourceMilestone
				? [center(source)]
				: source.right - source.left >= RIGHT_EXIT_WIDTH &&
					  source.right + ROUTE_LEAD <= target.left + ENTRY_INSETS.at(-1)!
					? [source.right + ROUTE_LEAD]
					: [],
		(routing.pending.get(dependency.to)! > 1 || placement.taken.length > 0) &&
			(!targetMilestone || routing.split.has(dependency.to)),
	);
}

/**
 * The entries a route may take, from the first tier that has any. When every usual entry is
 * taken, a successor is entered anywhere along its outline that keeps clear; then arrowheads may
 * crowd one another, before any lands on a route.
 */
export function openEntries(
	placement: Placement,
	ports: readonly RoutePort[],
): readonly RoutePort[] {
	const { routing, dependency, target, targetMilestone, below, taken } = placement;
	const { todayX } = routing.chart;
	const { routed } = routing;
	// Arrivals through the top or bottom leave room for the successor's first exit there.
	const exits = [...(routing.exitSides.get(dependency.to) ?? [])].flatMap(
		(direction) =>
			sourcePorts(target, targetMilestone, direction === 1).find(
				(port) => port.direction === direction,
			) ?? [],
	);
	const outline = outlinePorts(target, targetMilestone, below);
	const tiers: [readonly RoutePort[], (port: RoutePort) => boolean][] = [
		[
			ports,
			(port) =>
				clearOfToday(todayX, port) &&
				apart(taken, port, ENTRY_SPACING) &&
				headClear(routed, port) &&
				clearOfExits(exits, port),
		],
		[
			ports,
			(port) =>
				clearOfToday(todayX, port) &&
				apart(taken, port, SIDE_ENTRY_OFFSET - 1) &&
				headClear(routed, port) &&
				clearOfExits(exits, port),
		],
		[
			outline,
			(port) =>
				clearOfToday(todayX, port) &&
				apart(taken, port, 3) &&
				headClear(routed, port) &&
				clearOfExits(exits, port),
		],
		[
			ports,
			(port) => clearOfToday(todayX, port) && apart(taken, port, 1) && headClear(routed, port),
		],
		[ports, (port) => apart(taken, port, 1) && headClear(routed, port)],
		[outline, (port) => apart(taken, port, 1) && headClear(routed, port)],
	];
	return (
		tiers
			.map(([candidates, usable]) => candidates.filter(usable))
			.find((usable) => usable.length > 0) ?? ports
	);
}
