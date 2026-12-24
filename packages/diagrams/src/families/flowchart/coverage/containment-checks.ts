import {
	type CoverageIssue,
	holds,
	listed,
	quoteList,
	STOP_WORDS,
	stem,
	stemWord,
	stems,
	words,
} from "../../request-coverage";
import type { FlowchartDiagram, FlowchartGroup, FlowchartNode } from "../document/diagram-schemas";
import type { FlowchartCoverageCode } from "./coverage-codes";
import { NEGATED_ACTION } from "./request-phrases";

const NEGATED_PLACEMENT = new RegExp(
	`${NEGATED_ACTION.source}|\\b(?:not|no|nor|none|outside|except|instead)\\b`,
	"iu",
);

interface ZoneLookup {
	readonly groups: readonly FlowchartGroup[];
	readonly groupStems: readonly Set<string>[];
	readonly parentOf: ReadonlyMap<string, string>;
	readonly matchNode: (item: string) => number | undefined;
}

interface StatedPlacements {
	readonly outside: string[];
	readonly merged: string[];
	readonly zonesOf: Map<number, { readonly container: number; readonly zone: string }[]>;
	readonly withMembers: Set<number>;
}

function zoneAncestors(lookup: ZoneLookup, id: string): Set<string> {
	const chain = new Set<string>();
	for (
		let current = id;
		current && !chain.has(current);
		current = lookup.parentOf.get(current) ?? ""
	)
		chain.add(current);
	return chain;
}

function soleZoneGroup(lookup: ZoneLookup, phrase: string): number | undefined {
	const named = zoneName(phrase);
	if (!named) return undefined;
	const hits = lookup.groupStems.flatMap((shown, index) =>
		named.heads.every((head) => holds(shown, head)) &&
		(named.modifiers.length === 0 || named.modifiers.some((word) => holds(shown, word)))
			? [index]
			: [],
	);
	return hits.length === 1 ? hits[0] : undefined;
}

function resolveItem(lookup: ZoneLookup, item: string): { groups: number[]; node?: number } {
	const plural =
		/^(?:the\s+|our\s+|all\s+|both\s+)*(subnets|vpcs|namespaces|clusters|regions|zones|networks)$/iu.exec(
			item.trim(),
		);
	if (plural) {
		const head = stem((plural[1] ?? "").toLowerCase());
		return {
			groups: lookup.groupStems.flatMap((shown, index) => (holds(shown, head) ? [index] : [])),
		};
	}
	const group = soleZoneGroup(lookup, item);
	if (group !== undefined) return { groups: [group] };
	const node = lookup.matchNode(item);
	return node === undefined ? { groups: [] } : { groups: [], node };
}

function longestNamingTail(lookup: ZoneLookup, phrase: string): string {
	const parts = phrase.trim().split(/\s+/u);
	for (let start = 0; start < parts.length; start += 1) {
		const tail = parts.slice(start).join(" ");
		const resolved = resolveItem(lookup, tail);
		if (resolved.node !== undefined || resolved.groups.length > 0) return tail;
	}
	return phrase;
}

function readPlacements(
	lookup: ZoneLookup,
	nodes: readonly FlowchartNode[],
	stated: readonly Placement[],
): StatedPlacements {
	const { groups } = lookup;
	const outside: string[] = [];
	const merged: string[] = [];
	const statedFacts = new Set<string>();
	const zonesOf = new Map<number, { readonly container: number; readonly zone: string }[]>();
	const withMembers = new Set<number>();
	for (const { item, zone, node } of stated) {
		const container = soleZoneGroup(lookup, zone);
		if (container === undefined || stems(item).length === 0) continue;
		const zoneId = groups[container]?.id ?? "";
		const resolved = node === undefined ? resolveItem(lookup, item) : { groups: [], node };
		const statement = `${item.trim()} in ${zone.trim()}`;
		if (resolved.node !== undefined || resolved.groups.some((index) => index !== container))
			withMembers.add(container);
		if (resolved.node !== undefined) {
			if (statedFacts.has(`node ${resolved.node} ${container}`)) continue;
			statedFacts.add(`node ${resolved.node} ${container}`);
			zonesOf.set(resolved.node, [...(zonesOf.get(resolved.node) ?? []), { container, zone }]);
			if (!zoneAncestors(lookup, nodes[resolved.node]?.group ?? "").has(zoneId))
				outside.push(statement);
			continue;
		}
		for (const index of resolved.groups) {
			if (statedFacts.has(`group ${index} ${container}`)) continue;
			statedFacts.add(`group ${index} ${container}`);
			if (index === container) {
				if (!sameZone(item, zone)) merged.push(statement);
			} else if (!zoneAncestors(lookup, groups[index]?.parent ?? "").has(zoneId))
				outside.push(statement);
		}
	}
	return { outside, merged, zonesOf, withMembers };
}

function unstatedPlacements(
	lookup: ZoneLookup,
	nodes: readonly FlowchartNode[],
	placements: StatedPlacements,
): string[] {
	const { groups } = lookup;
	const groupIndex = new Map(groups.map((group, index) => [group.id, index]));
	const inside = (inner: number, outer: number) =>
		zoneAncestors(lookup, groups[inner]?.id ?? "").has(groups[outer]?.id ?? "");
	const added: string[] = [];
	for (const [node, placed] of placements.zonesOf) {
		const drawn = [...zoneAncestors(lookup, nodes[node]?.group ?? "")].flatMap((id) => {
			const index = groupIndex.get(id);
			return index === undefined ? [] : [index];
		});
		for (const { container, zone } of placed) {
			if (!drawn.includes(container)) continue;
			const extra = drawn.find(
				(index) =>
					index !== container &&
					inside(index, container) &&
					placements.withMembers.has(index) &&
					!placed.some((other) => inside(other.container, index)),
			);
			if (extra !== undefined)
				added.push(
					`${nodes[node]?.label ?? ""} in ${zone.trim()}, not in ${groups[extra]?.label ?? ""}`,
				);
		}
	}
	return added;
}

export function checkContainment(
	request: string,
	nodes: readonly FlowchartNode[],
	groups: readonly FlowchartGroup[],
	matchNode: (item: string) => number | undefined,
	issues: CoverageIssue<FlowchartCoverageCode>[],
): void {
	if (groups.length === 0) return;
	const lookup: ZoneLookup = {
		groups,
		groupStems: groups.map((group) => new Set(stems(`${group.label} ${group.id}`))),
		parentOf: new Map(groups.map((group) => [group.id, group.parent ?? ""])),
		matchNode,
	};
	const stated = placementStatements(request, nodes, (phrase) => longestNamingTail(lookup, phrase));
	const placements = readPlacements(lookup, nodes, stated);
	const added = unstatedPlacements(lookup, nodes, placements);
	const { outside, merged } = placements;
	if (added.length > 0)
		issues.push({
			code: "flowchart_containment_unstated",
			message: `The request puts ${quoteList([...new Set(added)])}, but the diagram draws ${added.length === 1 ? "it" : "them"} inside that inner zone too, which the request gives other members. Move each to the zone the request puts it in.`,
		});
	if (outside.length > 0)
		issues.push({
			code: "flowchart_containment_wrong",
			message: `The request puts ${quoteList([...new Set(outside)])}, but the diagram draws ${outside.length === 1 ? "it" : "them"} outside. Set each node's group, and each group's parent, to the zone the request puts it in.`,
		});
	if (merged.length > 0)
		issues.push({
			code: "flowchart_zone_merged",
			message: `The request puts ${quoteList([...new Set(merged)])}, but one group stands for both zones. Draw each as its own group, the inner zone's parent set to the outer one.`,
		});
}

export function checkNamedZones(
	request: string,
	diagram: FlowchartDiagram,
	match: (item: string) => number | undefined,
	issues: CoverageIssue<FlowchartCoverageCode>[],
): void {
	const { nodes } = diagram;
	const containers = [...(diagram.groups ?? []), ...(diagram.lanes ?? [])].map(
		(group) =>
			new Set(
				stems(
					`${group.label} ${group.id}${AVAILABILITY_ZONE.test(group.label) ? " availability zone" : ""}`,
				),
			),
	);
	const labels = nodes.map((node) => new Set(stems(node.label)));
	const missingContainers: string[] = [];
	const placements = placementStatements(request, nodes);
	const zones = namedContainers(
		PLACED_BY_DRAWING.test(request) ? request : request.replace(WHOLE_DRAWING, " "),
	);
	for (const named of zones) {
		// "the VPC" after "our production VPC" is that zone, checked and described under its name.
		if (named.modifiers.length === 0 && qualifiedZone(zones, named.heads)) continue;
		const found = containers.some(
			(container) =>
				named.heads.every((head) => holds(container, head)) &&
				(named.modifiers.length === 0 || named.modifiers.some((word) => holds(container, word))),
		);
		const isPart =
			named.heads.join(" ") === "cluster" &&
			labels.some((label) => isCluster(label, named.modifiers)) &&
			!placements.some(({ zone }) => sameZoneName(zoneName(zone), named));
		if (!found && !isPart)
			missingContainers.push(missingZone(named, zones, placements, nodes, match));
	}
	if (missingContainers.length > 0) {
		const unique = [...new Set(missingContainers)];
		issues.push({
			code: "flowchart_container_missing",
			message: `The request names ${listed(unique)}, but no group carries ${unique.length === 1 ? "that name" : "those names"}. Make every named zone a group holding what the request puts in it, nested in the zone that holds it.`,
		});
	}
}

function missingZone(
	named: NamedZone,
	zones: readonly NamedZone[],
	placements: readonly Placement[],
	nodes: readonly FlowchartNode[],
	matchNode: (item: string) => number | undefined,
): string {
	const resolved = (phrase: string) => {
		const zone = zoneName(phrase);
		if (!zone || zone.modifiers.length > 0) return zone;
		const qualified = qualifiedZone(zones, zone.heads);
		return qualified ?? zone;
	};
	const names = (phrase: string) => {
		const zone = resolved(phrase);
		return (
			zone !== undefined &&
			zone.heads.join(" ") === named.heads.join(" ") &&
			(named.modifiers.length === 0 ||
				zone.modifiers.some((word) => named.modifiers.includes(word)))
		);
	};
	const shown = (phrase: string) => {
		const zone = zoneName(phrase);
		const qualified = zone?.modifiers.length === 0 ? qualifiedZone(zones, zone.heads) : undefined;
		return qualified?.phrase ?? phrase.trim().replace(/^(?:the|our|a|an)\s+/iu, "");
	};
	const outer = placements.flatMap(({ item, zone }) =>
		names(item) && !names(zone) ? [shown(zone)] : [],
	);
	const members = placements.flatMap(({ item, zone, node }) => {
		if (!names(zone) || zoneName(item)) return [];
		const index = node ?? matchNode(item);
		return index === undefined ? [] : [nodes[index]?.label ?? ""];
	});
	const details = [
		...(outer[0] ? [`inside "${outer[0]}"`] : []),
		...(members.length > 0 ? [`holding ${quoteList([...new Set(members)])}`] : []),
	];
	return `"${named.phrase}"${details.length > 0 ? ` (${details.join(", ")})` : ""}`;
}

interface NamedZone {
	readonly phrase: string;
	readonly heads: readonly string[];
	readonly modifiers: readonly string[];
}

function qualifiedZone(
	zones: readonly NamedZone[],
	heads: readonly string[],
): NamedZone | undefined {
	const qualified = new Map(
		zones
			.filter((zone) => zone.modifiers.length > 0 && zone.heads.join(" ") === heads.join(" "))
			.map((zone) => [zone.modifiers.join(" "), zone]),
	);
	return qualified.size === 1 ? [...qualified.values()][0] : undefined;
}

interface Placement {
	readonly item: string;
	readonly zone: string;
	readonly node?: number;
}

function placementStatements(
	request: string,
	nodes: readonly FlowchartNode[],
	tail: (phrase: string) => string = (phrase) => phrase,
): Placement[] {
	const mentioned = (phrase: string) => {
		const said = new Set(stems(phrase));
		return nodes.flatMap((node, index) => {
			const wanted = stems(node.label);
			return wanted.length > 0 && wanted.every((word) => holds(said, word)) ? [index] : [];
		});
	};
	const stated: Placement[] = [];
	for (const match of request.matchAll(/([^()→\n,.;:]+?)\s*\(([^()]+)\)/gu)) {
		if (namedContainers(match[2] ?? "").length === 0 || NEGATED_PLACEMENT.test(match[0])) continue;
		for (const item of (match[1] ?? "").split(/\s*\+\s*|\s*&\s*/u))
			stated.push({ item, zone: match[2] ?? "" });
	}
	for (const sentence of request.split(/[.;\n]/u).map((part) => part.trim())) {
		if (NEGATED_PLACEMENT.test(sentence)) continue;
		const located =
			/^(.*?)\s+(?:are|is|sit|sits|live|lives|run|runs|stay|stays)\s+(?:all\s+|both\s+)?(?:in|inside|within|on)\s+([^,]+)(?:,\s*(?:all\s+)?(?:in|inside|within|on)\s+([^,]+))?/iu.exec(
				sentence,
			);
		if (located && zoneName(located[2] ?? "")) {
			for (const item of (located[1] ?? "").split(/\s*\+\s*|\s*&\s*|\s*,\s*|\s+and\s+/u))
				stated.push({ item, zone: located[2] ?? "" });
			if (zoneName(located[3] ?? ""))
				stated.push({ item: located[2] ?? "", zone: located[3] ?? "" });
		}
		const both = /^(.*),\s*both\s+(?:are\s+)?(?:in|inside|within|on)\s+([^,]+)$/iu.exec(sentence);
		const pair = both ? mentioned(both[1] ?? "") : [];
		if (both && pair.length === 2 && zoneName(both[2] ?? "")) {
			for (const node of pair)
				stated.push({ item: nodes[node]?.label ?? "", zone: both[2] ?? "", node });
		}
	}
	for (const segment of request.split(/→|->|=>|[\n.;:(),]/u)) {
		if (NEGATED_PLACEMENT.test(segment)) continue;
		const pieces = segment.split(/\s+(?:in|inside|within)\s+/iu);
		for (let index = 1; index < pieces.length; index += 1) {
			const possessive = /^(.*?)['’]s\s+(.+)$/u.exec(pieces[index] ?? "");
			const zone = possessive?.[2] ?? pieces[index] ?? "";
			if (!zoneName(zone)) continue;
			const items = (pieces[index - 1] ?? "")
				.replace(/\s+(?:are|is|sit|sits|live|lives|run|runs|stay|stays)(?:\s+(?:all|both))?$/iu, "")
				.split(/\s*\+\s*|\s*&\s*|\s+and\s+/u);
			for (const item of items) stated.push({ item: tail(item), zone });
			if (possessive && zoneName(possessive[1] ?? ""))
				stated.push({ item: zone, zone: possessive[1] ?? "" });
		}
	}
	for (const line of request.split("\n")) {
		const heading = /^\s*([^:\n]{1,60}?)\s*:\s*(.+)$/u.exec(line);
		const head = heading?.[1] ?? "";
		const named = zoneName(head);
		if (
			!heading ||
			!named ||
			!stems(head).every((word) => [...named.heads, ...named.modifiers].includes(word))
		)
			continue;
		for (const clause of (heading[2] ?? "").split(/[,.;]/u)) {
			if (NEGATED_PLACEMENT.test(clause)) continue;
			for (const place of clause.matchAll(/\b(?:in|inside|within|on)\s+([^,.;:()→]+)/giu)) {
				const zone = place[1] ?? "";
				if (zoneName(zone) && !sameZone(zone, head)) stated.push({ item: zone, zone: head });
			}
		}
	}
	return stated;
}

/** "Aurora cluster" and "Amazon Aurora" are the Aurora cluster itself; "EKS API" is a part of the EKS one. */
const isCluster = (label: ReadonlySet<string>, name: readonly string[]) =>
	name.every((word) => holds(label, word)) &&
	(holds(label, "cluster") ||
		[...label].every((word) => CLOUD_VENDORS.has(word) || holds(new Set(name), word)));

const sameZoneName = (zone: ReturnType<typeof zoneName>, named: NamedZone) =>
	zone !== undefined &&
	zone.heads.join(" ") === named.heads.join(" ") &&
	(zone.modifiers.length === 0 || zone.modifiers.some((word) => named.modifiers.includes(word)));

function zoneName(
	phrase: string,
): { readonly heads: readonly string[]; readonly modifiers: readonly string[] } | undefined {
	const named = namedContainers(phrase)[0];
	if (named) return named;
	const cloud = /\b((?:[\w-]+\s+){1,2})clouds?\b/iu.exec(phrase);
	const modifiers = words(zoneNameWords(cloud?.[1] ?? "").join(" "))
		.filter((word) => !NOT_A_NAME.has(word))
		.map(stemWord);
	return modifiers.length > 0 ? { heads: ["cloud"], modifiers } : undefined;
}

function sameZone(a: string, b: string): boolean {
	const left = zoneName(a);
	const right = zoneName(b);
	return (
		left !== undefined && right !== undefined && left.heads.join(" ") === right.heads.join(" ")
	);
}

const STANDALONE_CONTAINER_HEADS = /^(?:subnet|vpc|vnet|namespac|dmz|data ?cent(?:er|re))$/u;
const QUALIFIED_HEADS = /^(?:network|zon|region|cluster)$/u;
const CONTAINER_PHRASE =
	/\b((?:[\w-]+\s+){0,2}?)(subnets?|vpcs?|vnets?|namespaces?|dmz|data\s?cent(?:er|re)s?|networks?|zones?|regions?|clusters?)\b|\b((?:us|eu|ap|sa|ca|me|af)-(?:north|south|east|west|central|northeast|southeast|northwest|southwest)-\d)\b/giu;
/** "Draw a multi-VPC network: …" and "Our Kubernetes cluster: …" name the drawing, not a zone in it. */
const WHOLE_DRAWING =
	/^\s*(?:(?:please\s+)?(?:draw|show|sketch|map|diagram)\s+(?:me\s+)?)?(?:an?|the|our|my)\s+(?:[\w-]+\s+){0,4}?(?:networks?|clusters?)\s*(?=:)/iu;
const PLACED_BY_DRAWING =
	/\b(?:inside|outside|within)\s+(?:it|(?:the|our|that|this)\s+(?:[\w-]+\s+)?(?:network|cluster))\b/iu;
const CLOUD_VENDORS = new Set(["amazon", "aws", "azure", "google"].map(stemWord));
const AVAILABILITY_ZONE = /\bAZ(?:\d|\b)|\b[a-z]{2}-[a-z]+-\d[a-f]\b/iu;
const NOT_A_NAME = new Set(
	"a an the our your their its this that each every all both same other one two three 3 2 4 first second third fourth own new separate s".split(
		" ",
	),
);
const DETERMINERS = new Set("a an the our your their its this that each every all both".split(" "));
const LOCATIVE = new Set(
	"in on at for with by from into onto of to inside within across outside throughout behind under over between among beyond through via near beside around toward towards against past upon below above beneath alongside".split(
		" ",
	),
);

// A capitalized preposition before another capitalized word starts a name ("Inside Sales network").
function zoneNameWords(lead: string): string[] {
	const tokens = lead.trim().split(/\s+/u).filter(Boolean);
	const capitalized = (word: string | undefined) => word !== undefined && /^[A-Z]/u.test(word);
	let start = 0;
	tokens.forEach((token, index) => {
		const word = token.toLowerCase();
		const next = tokens[index + 1];
		const titled =
			capitalized(token) && capitalized(next) && !NOT_A_NAME.has(next?.toLowerCase() ?? "");
		if (DETERMINERS.has(word) || (LOCATIVE.has(word) && !titled)) start = index + 1;
	});
	return tokens
		.slice(start)
		.filter(
			(word) =>
				/^\d+$/u.test(word) ||
				(!NOT_A_NAME.has(word.toLowerCase()) && !STOP_WORDS.has(word.toLowerCase())),
		);
}

function namedContainers(
	request: string,
): { readonly phrase: string; readonly heads: string[]; readonly modifiers: string[] }[] {
	return [...request.matchAll(CONTAINER_PHRASE)].flatMap((match) => {
		if (match[3]) {
			const phrase = match[3];
			return [{ phrase, heads: stems(phrase), modifiers: [] }];
		}
		const head = match[2] ?? "";
		// "two subnets" or "the zones" speak of several, not a zone's name.
		if (/s$/iu.test(head) && !/^(?:dmz|vpc)$/iu.test(head)) return [];
		const headStems = stems(head);
		const joinedHead = headStems.join(" ");
		const named = zoneNameWords(match[1] ?? "");
		const modifiers = words(named.join(" "))
			.filter((word) => !NOT_A_NAME.has(word))
			.map(stemWord);
		const specific = STANDALONE_CONTAINER_HEADS.test(joinedHead);
		if (!specific && (!QUALIFIED_HEADS.test(joinedHead) || modifiers.length === 0)) return [];
		const phrase = [...named, head].join(" ");
		return [{ phrase, heads: headStems, modifiers }];
	});
}
