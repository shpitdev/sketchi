import {
	balancedWrapToWidth,
	canvasFrameNameWidth,
	CHART_SERIES_COLORS,
	estimateTextWidth,
} from "@sketchi/drawing";
import {
	type OrgChartDiagram,
	type OrgPerson,
	orgChartReports,
	orgChartRoots,
	orgPersonInitials,
} from "../document";
import type { OrgRect, OrgTreeNode } from "./tree";

const NAME_FONT_SIZE = 16;
const DETAIL_FONT_SIZE = 13;
export const ORG_LINE_HEIGHT = 1.25;
/** A card's text keeps this far from its sides; Excalidraw's bound-text rules need 12. */
const CARD_PAD_X = 12;
/** Room above a card's content; below it, Excalidraw's own 5 px inset for bottom-aligned text. */
const CARD_PAD_TOP = 9;
const CARD_PAD_BOTTOM = 5;
const NAME_GAP = 3;
/** Cards of a level share one width within these bounds; longer names and titles wrap. */
const CARD_MIN_WIDTH = 148;
const CARD_MAX_WIDTH = 232;
/** An avatar placeholder: a circle wide enough for Excalidraw's 16 px initials. */
const AVATAR_SIZE = 44;
const AVATAR_GAP = 5;

/** A person's card before placement: its text, size and colors. */
interface Card {
	readonly person: OrgPerson;
	readonly depth: number;
	readonly name: string;
	/** Title and department lines, bound to the card at its bottom. */
	readonly details: string | undefined;
	readonly color: string;
	readonly avatar: boolean;
	width: number;
	height: number;
}

export interface PlacedText {
	readonly x: number;
	readonly y: number;
	readonly text: string;
	readonly fontSize: number;
	readonly lineHeight: number;
	readonly maxWidth: number;
}

interface PlacedBoundText extends PlacedText {
	readonly role: "details" | "name";
	readonly verticalAlign: "bottom" | undefined;
}

export interface PlacedCard {
	readonly person: OrgPerson;
	readonly color: string;
	readonly box: OrgRect;
	readonly frameId: string | undefined;
	readonly avatar: { readonly box: OrgRect; readonly initials: string } | undefined;
	readonly bound: PlacedBoundText;
	readonly nameAbove: PlacedText | undefined;
}

export const textLineCount = (text: string | undefined) =>
	text === undefined ? 0 : text.split("\n").length;
const textHeight = (text: string | undefined, fontSize: number) =>
	Math.ceil(textLineCount(text) * fontSize * ORG_LINE_HEIGHT);

/**
 * Department regions: below the top, a person with reports whose department
 * differs from their manager's starts one around their whole subtree, unless
 * they already sit in one. Regions never nest.
 */
export function regionRoots(diagram: OrgChartDiagram): Map<string, string> {
	const roots = new Map<string, string>();
	if (diagram.groupByDepartment !== true) return roots;
	const reports = orgChartReports(diagram);
	const byId = new Map(diagram.people.map((person) => [person.id, person]));
	const visit = (person: OrgPerson, inRegion: boolean) => {
		const manager = person.manager === undefined ? undefined : byId.get(person.manager);
		const starts =
			!inRegion &&
			manager !== undefined &&
			person.department !== undefined &&
			person.department !== manager.department &&
			(reports.get(person.id)?.length ?? 0) > 0;
		if (starts) roots.set(person.id, person.department);
		for (const report of reports.get(person.id) ?? []) visit(report, inRegion || starts);
	};
	for (const root of orgChartRoots(diagram)) visit(root, false);
	return roots;
}

export function measureCards(
	diagram: OrgChartDiagram,
	regions: ReadonlyMap<string, string>,
): Map<string, Card> {
	const cards = wrapCardText(diagram, regions);
	shareLevelWidths(cards);
	shareTeamHeights(cards);
	return cards;
}

function cardColor(diagram: OrgChartDiagram): (person: OrgPerson) => string {
	const reports = orgChartReports(diagram);
	const departments = [...new Set(diagram.people.flatMap((person) => person.department ?? []))];
	// People of one department share a color. A chart that names no department
	// colors each branch below the top instead, so its teams still read apart.
	const byId = new Map(diagram.people.map((person) => [person.id, person]));
	const branchOf = (person: OrgPerson): OrgPerson | undefined => {
		let current = person;
		for (let depth = 0; depth <= diagram.people.length; depth += 1) {
			const manager = current.manager === undefined ? undefined : byId.get(current.manager);
			if (!manager) return undefined;
			if (manager.manager === undefined) return current;
			current = manager;
		}
		return undefined;
	};
	const branches = orgChartRoots(diagram).flatMap((root) =>
		(reports.get(root.id) ?? []).filter((report) => report.assistant !== true),
	);
	const series = (index: number) => CHART_SERIES_COLORS[index % CHART_SERIES_COLORS.length]!;
	return (person) => {
		if (departments.length > 0)
			return person.department === undefined
				? diagram.style.accentColor
				: series(departments.indexOf(person.department));
		// The top person and their assistants keep the accent.
		const branch = branchOf(person);
		const index = branch === undefined ? -1 : branches.indexOf(branch);
		return index < 0 ? diagram.style.accentColor : series(index);
	};
}

function wrapCardText(
	diagram: OrgChartDiagram,
	regions: ReadonlyMap<string, string>,
): Map<string, Card> {
	const reports = orgChartReports(diagram);
	const byId = new Map(diagram.people.map((person) => [person.id, person]));
	const colorOf = cardColor(diagram);
	// A card in a region of its own department leaves the department to the region's name.
	const regionOf = new Map<string, string>();
	const depthOf = new Map<string, number>();
	const visit = (person: OrgPerson, depth: number, region: string | undefined) => {
		const own = regions.get(person.id) ?? region;
		depthOf.set(person.id, depth);
		if (own !== undefined) regionOf.set(person.id, own);
		for (const report of reports.get(person.id) ?? []) visit(report, depth + 1, own);
	};
	for (const root of orgChartRoots(diagram)) visit(root, 0, undefined);
	const textWidth = CARD_MAX_WIDTH - 2 * CARD_PAD_X;
	const cards = new Map<string, Card>();
	for (const person of diagram.people) {
		// A department shows where it starts: on a top person, or below a manager of
		// another department, and never inside a region of its own name. Below that,
		// the card's color carries it.
		const manager = person.manager === undefined ? undefined : byId.get(person.manager);
		const department =
			person.department !== undefined &&
			manager?.department !== person.department &&
			regionOf.get(person.id) !== person.department
				? person.department
				: undefined;
		const detailLines = [person.title, department]
			.filter((line): line is string => line !== undefined)
			.map((line) => balancedWrapToWidth(line.trim(), textWidth, DETAIL_FONT_SIZE));
		cards.set(person.id, {
			person,
			depth: depthOf.get(person.id) ?? 0,
			name: balancedWrapToWidth(person.name.trim(), textWidth, NAME_FONT_SIZE),
			details: detailLines.length > 0 ? detailLines.join("\n") : undefined,
			color: colorOf(person),
			avatar: person.avatar === true,
			width: 0,
			height: 0,
		});
	}
	return cards;
}

function shareLevelWidths(cards: ReadonlyMap<string, Card>): void {
	// One width per level, so a rank of cards reads as one.
	const levels = new Map<number, Card[]>();
	for (const card of cards.values()) {
		const list = levels.get(card.depth) ?? [];
		list.push(card);
		levels.set(card.depth, list);
	}
	for (const level of levels.values()) {
		const needed = Math.max(
			...level.map(
				(card) =>
					Math.max(
						estimateTextWidth(card.name, NAME_FONT_SIZE),
						card.details ? estimateTextWidth(card.details, DETAIL_FONT_SIZE) : 0,
						card.avatar ? AVATAR_SIZE : 0,
					) +
					2 * CARD_PAD_X,
			),
		);
		const width = Math.ceil(Math.min(CARD_MAX_WIDTH, Math.max(CARD_MIN_WIDTH, needed)));
		for (const card of level) card.width = width;
	}
}

function shareTeamHeights(cards: ReadonlyMap<string, Card>): void {
	// One height per set of reports of one manager, so a row or stack of them lines up
	// without cards of other teams making them taller.
	const natural = (card: Card) =>
		CARD_PAD_TOP +
		(card.avatar ? AVATAR_SIZE + AVATAR_GAP : 0) +
		textHeight(card.name, NAME_FONT_SIZE) +
		(card.details ? NAME_GAP + textHeight(card.details, DETAIL_FONT_SIZE) : 0) +
		CARD_PAD_BOTTOM +
		// A name alone sits centered, with room for Excalidraw's bound-text check.
		(card.details ? 0 : 4);
	// The canvas checks a bound label at 1.35 lines per font size, 18 px of padding included.
	const boundCheck = (card: Card) =>
		card.details
			? Math.ceil(textLineCount(card.details) * DETAIL_FONT_SIZE * 1.35) + 18
			: Math.ceil(textLineCount(card.name) * NAME_FONT_SIZE * 1.35) +
				18 +
				(card.avatar ? AVATAR_SIZE + AVATAR_GAP : 0);
	const teams = new Map<string, Card[]>();
	for (const card of cards.values()) {
		const team = `${card.person.manager ?? `top:${card.person.id}`}:${card.person.assistant === true}`;
		teams.set(team, [...(teams.get(team) ?? []), card]);
	}
	for (const team of teams.values()) {
		const height = Math.ceil(
			Math.max(40, ...team.map((card) => Math.max(natural(card), boundCheck(card)))),
		);
		for (const card of team) card.height = height;
	}
}

export function buildTrees(
	diagram: OrgChartDiagram,
	cards: ReadonlyMap<string, Card>,
	regions: ReadonlyMap<string, string>,
): OrgTreeNode[] {
	const reports = orgChartReports(diagram);
	const build = (person: OrgPerson): OrgTreeNode => {
		const card = cards.get(person.id)!;
		const region = regions.get(person.id);
		const own = reports.get(person.id) ?? [];
		return {
			id: person.id,
			width: card.width,
			height: card.height,
			reports: own.filter((report) => report.assistant !== true).map(build),
			assistants: own.filter((report) => report.assistant === true).map(build),
			...(region === undefined
				? {}
				: { region: { label: region, nameWidth: canvasFrameNameWidth(region) } }),
		};
	};
	return orgChartRoots(diagram).map(build);
}

export function placeCard(card: Card, rect: OrgRect, frameId: string | undefined): PlacedCard {
	const centerX = rect.x + rect.width / 2;
	const textMax = rect.width - 2 * CARD_PAD_X;
	const avatar = card.avatar
		? {
				box: {
					x: centerX - AVATAR_SIZE / 2,
					y: rect.y + CARD_PAD_TOP,
					width: AVATAR_SIZE,
					height: AVATAR_SIZE,
				},
				initials: orgPersonInitials(card.person.name),
			}
		: undefined;
	const placed = { person: card.person, color: card.color, box: rect, frameId, avatar };
	if (card.details) {
		// The details sit where Excalidraw puts bottom-aligned bound text; the name stands above them.
		const detailsHeight = textHeight(card.details, DETAIL_FONT_SIZE);
		const detailsTop = rect.y + rect.height - CARD_PAD_BOTTOM - detailsHeight;
		const nameHeight = textHeight(card.name, NAME_FONT_SIZE);
		return {
			...placed,
			bound: {
				role: "details",
				x: centerX,
				y: detailsTop + detailsHeight / 2,
				text: card.details,
				fontSize: DETAIL_FONT_SIZE,
				lineHeight: ORG_LINE_HEIGHT,
				maxWidth: textMax,
				verticalAlign: "bottom",
			},
			nameAbove: {
				x: centerX,
				y: detailsTop - NAME_GAP - nameHeight / 2,
				text: card.name,
				fontSize: NAME_FONT_SIZE,
				lineHeight: ORG_LINE_HEIGHT,
				maxWidth: Math.ceil(estimateTextWidth(card.name, NAME_FONT_SIZE)),
			},
		};
	}
	const nameHeight = textHeight(card.name, NAME_FONT_SIZE);
	return {
		...placed,
		bound: {
			role: "name",
			x: centerX,
			y: card.avatar
				? rect.y + rect.height - CARD_PAD_BOTTOM - nameHeight / 2
				: rect.y + rect.height / 2,
			text: card.name,
			fontSize: NAME_FONT_SIZE,
			lineHeight: ORG_LINE_HEIGHT,
			maxWidth: textMax,
			verticalAlign: card.avatar ? "bottom" : undefined,
		},
		nameAbove: undefined,
	};
}
