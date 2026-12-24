import type { CanvasPoint } from "@sketchi/drawing";
import { Option, Predicate, Schema } from "effect";

import { type Route, routeLength } from "./connector-routes";
import {
	changed,
	customDataOf,
	type LocalPoint,
	localPointsOf,
	numberOr,
	type SceneElement,
} from "./scene-elements";

const DETOUR_KEY = "sketchiDetour";
const SAME_PLACE = 0.5;

const LocalPlace = Schema.Tuple([Schema.Finite, Schema.Finite]);

const LocalRoute = Schema.Array(LocalPlace).check(Schema.isMinLength(2));

/** Both routes and label places from the arrow's own `x` and `y`, so they move with it. */
const RouteDetour = Schema.Struct({
	drawn: Schema.Struct({ label: Schema.optionalKey(LocalPlace), points: LocalRoute }),
	insteadOf: Schema.Struct({
		elbowed: Schema.Boolean,
		label: Schema.optionalKey(LocalPlace),
		points: LocalRoute,
	}),
});

export interface EarlierRoute {
	readonly elbowed: boolean;
	/** Where the arrow's own label was, unless it has been moved since. */
	readonly label?: CanvasPoint;
	readonly points: Route;
}

const readDetour = Schema.decodeUnknownOption(RouteDetour);

export const customFieldsOf = ({ customData }: SceneElement): Readonly<Record<string, unknown>> =>
	Predicate.isObject(customData) ? { ...customData } : {};

const originOf = (arrow: SceneElement): CanvasPoint => ({
	x: numberOr(arrow["x"], 0),
	y: numberOr(arrow["y"], 0),
});

const isAt = (place: LocalPoint | undefined, x: number, y: number) =>
	place !== undefined && Math.hypot(place[0] - x, place[1] - y) <= SAME_PLACE;

/** The route an arrow had before a shape was put on it, unless someone has bent the arrow since. */
export function routeBeforeDetour(
	arrow: SceneElement,
	label: SceneElement | undefined,
): EarlierRoute | undefined {
	const detour = Option.getOrUndefined(readDetour(customDataOf(arrow, DETOUR_KEY)));
	if (!detour) return undefined;
	const { drawn, insteadOf } = detour;
	const points = localPointsOf(arrow);
	if (
		points.length !== drawn.points.length ||
		!points.every(([x, y], index) => isAt(drawn.points[index], x, y))
	)
		return undefined;
	const origin = originOf(arrow);
	const placed = ([x, y]: LocalPoint) => ({ x: origin.x + x, y: origin.y + y });
	const route = insteadOf.points.map(placed);
	if (routeLength(route) < 1) return undefined;
	const at = label && originOf(label);
	return {
		elbowed: insteadOf.elbowed,
		points: route,
		...(insteadOf.label && at && isAt(drawn.label, at.x - origin.x, at.y - origin.y)
			? { label: placed(insteadOf.label) }
			: {}),
	};
}

export function withDetourFrom(
	arrow: SceneElement,
	label: SceneElement | undefined,
	earlier: EarlierRoute,
): SceneElement {
	const origin = originOf(arrow);
	const local = ({ x, y }: CanvasPoint): LocalPoint => [x - origin.x, y - origin.y];
	return changed(arrow, {
		customData: {
			...customFieldsOf(arrow),
			[DETOUR_KEY]: {
				drawn: {
					points: localPointsOf(arrow),
					...(label ? { label: local(originOf(label)) } : {}),
				},
				insteadOf: {
					elbowed: earlier.elbowed,
					points: earlier.points.map(local),
					...(earlier.label ? { label: local(earlier.label) } : {}),
				},
			},
		},
	});
}

export function withoutDetour(arrow: SceneElement): SceneElement {
	if (customDataOf(arrow, DETOUR_KEY) === undefined) return arrow;
	const { [DETOUR_KEY]: _, ...rest } = customFieldsOf(arrow);
	const { customData: __, ...plain } = arrow;
	return Object.keys(rest).length > 0
		? { ...arrow, customData: rest }
		: { ...plain, id: arrow.id, type: arrow.type };
}
