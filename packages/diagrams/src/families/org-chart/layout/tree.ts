import { clearanceLeft, clearanceRight, type EdgeBox } from "@sketchi/drawing";

export interface OrgPoint {
	readonly x: number;
	readonly y: number;
}

export interface OrgRect {
	readonly x: number;
	readonly y: number;
	readonly width: number;
	readonly height: number;
}

export interface OrgTreeNode {
	readonly id: string;
	readonly width: number;
	readonly height: number;
	readonly reports: readonly OrgTreeNode[];
	readonly assistants: readonly OrgTreeNode[];
	readonly region?: { readonly label: string; readonly nameWidth: number };
}

interface OrgLink {
	readonly manager: string;
	readonly report: string;
	readonly points: readonly OrgPoint[];
}

interface OrgRegion {
	readonly root: string;
	readonly label: string;
	readonly frame: OrgRect;
	readonly members: readonly string[];
}

interface RowInfo {
	readonly width: number;
	readonly widestItem: number;
	readonly widest: string | undefined;
	readonly items: number;
	readonly rows: number;
}

export interface OrgTreeLayout {
	readonly cards: ReadonlyMap<string, OrgRect>;
	readonly links: readonly OrgLink[];
	readonly regions: readonly OrgRegion[];
	readonly width: number;
	readonly height: number;
	readonly attempts: number;
}

interface Policy {
	readonly stackMin: number;
	readonly twoColumns: number;
	readonly outline: ReadonlyMap<string, 1 | 2>;
	readonly rows: ReadonlyMap<string, number>;
}

const ORG_LEVEL_GAP = 56;
const SIBLING_GAP = 24;
const ROW_SLACK = 8;
const STACK_GAP = 14;
const STACK_TOP = 18;
const ORG_STUB = 18;
const STACK_SPINE_INDENT = 20;
const ASSIST_GAP = 16;
const ASSIST_STUB = 22;
const ROOT_GAP = 64;
const REGION_PAD = 20;
const REGION_SIDE_ROOM = 10;
const REGION_NAME_HEIGHT = 21;
const REGION_NAME_CLEARANCE = 4;
const REGION_LINE_CLEARANCE = 10;
const HARD_STACK_MIN = 5;
const MIN_STACK = 2;
const TWO_COLUMNS = 5;
const ONE_COLUMN_MOST = 8;
const MAX_STACK = 20;
/** Hosted PNGs frame the drawing this tightly, so aspect is measured there. */
const EXPORT_PADDING = 20;
const ORG_MAX_ASPECT = 2.4;
const MIN_ASPECT = 0.45;
/** The export must stay inside the CLI's PNG ceiling (6.29M square units) with room to spare. */
const AREA_BUDGET = 5_600_000;
const PNG_PADDING = 40;
const TITLE_BAND = 64;
const DOMINANT_ITEM_SHARE = 0.6;
const MAX_STEPS = 30;
const WRAP_CANDIDATES = 3;

interface Block {
	boxes: EdgeBox[];
	cards: Map<string, OrgRect>;
	links: OrgLink[];
	regions: OrgRegion[];
	rows: Map<string, RowInfo>;
	attach: number;
	tails: { report: string; points: OrgPoint[] }[];
	top: number;
}

const shiftPoint = (point: OrgPoint, dx: number, dy: number): OrgPoint => ({
	x: point.x + dx,
	y: point.y + dy,
});
const shiftRect = (rect: OrgRect, dx: number, dy: number): OrgRect => ({
	...rect,
	x: rect.x + dx,
	y: rect.y + dy,
});
const shiftBox = (box: EdgeBox, dx: number, dy: number): EdgeBox => ({
	x0: box.x0 + dx,
	x1: box.x1 + dx,
	y0: box.y0 + dy,
	y1: box.y1 + dy,
});
const rectBox = (rect: OrgRect): EdgeBox => ({
	x0: rect.x,
	x1: rect.x + rect.width,
	y0: rect.y,
	y1: rect.y + rect.height,
});

export function simplifyPolyline(points: readonly OrgPoint[]): OrgPoint[] {
	const distinct = points.filter(
		(point, index) =>
			index === 0 ||
			Math.abs(point.x - points[index - 1]!.x) > 0.01 ||
			Math.abs(point.y - points[index - 1]!.y) > 0.01,
	);
	return distinct.filter((point, index) => {
		if (index === 0 || index === distinct.length - 1) return true;
		const before = distinct[index - 1]!;
		const after = distinct[index + 1]!;
		const vertical = Math.abs(before.x - point.x) < 0.01 && Math.abs(point.x - after.x) < 0.01;
		const horizontal = Math.abs(before.y - point.y) < 0.01 && Math.abs(point.y - after.y) < 0.01;
		return !vertical && !horizontal;
	});
}

function lineBoxes(points: readonly OrgPoint[]): EdgeBox[] {
	return points.slice(1).map((point, index) => {
		const from = points[index]!;
		return {
			x0: Math.min(from.x, point.x) - 1,
			x1: Math.max(from.x, point.x) + 1,
			y0: Math.min(from.y, point.y) - 1,
			y1: Math.max(from.y, point.y) + 1,
		};
	});
}

function emptyBlock(): Block {
	return {
		boxes: [],
		cards: new Map(),
		links: [],
		regions: [],
		rows: new Map(),
		attach: 0,
		tails: [],
		top: 0,
	};
}

function addCard(block: Block, id: string, rect: OrgRect): void {
	block.cards.set(id, rect);
	block.boxes.push(rectBox(rect));
}

function addLink(block: Block, manager: string, report: string, points: readonly OrgPoint[]): void {
	const simple = simplifyPolyline(points);
	block.links.push({ manager, report, points: simple });
	block.boxes.push(...lineBoxes(simple));
}

function merge(into: Block, from: Block, dx: number, dy: number): void {
	for (const [id, rect] of from.cards) into.cards.set(id, shiftRect(rect, dx, dy));
	into.boxes.push(...from.boxes.map((box) => shiftBox(box, dx, dy)));
	into.links.push(
		...from.links.map((link) => ({
			...link,
			points: link.points.map((point) => shiftPoint(point, dx, dy)),
		})),
	);
	into.regions.push(
		...from.regions.map((region) => ({ ...region, frame: shiftRect(region.frame, dx, dy) })),
	);
	for (const [id, info] of from.rows) into.rows.set(id, info);
}

function extent(boxes: readonly EdgeBox[]): EdgeBox {
	return {
		x0: Math.min(...boxes.map((box) => box.x0)),
		x1: Math.max(...boxes.map((box) => box.x1)),
		y0: Math.min(...boxes.map((box) => box.y0)),
		y1: Math.max(...boxes.map((box) => box.y1)),
	};
}

const isLeaf = (node: OrgTreeNode) => node.reports.length === 0 && node.assistants.length === 0;
const leadsLeaves = (node: OrgTreeNode) =>
	node.assistants.length === 0 && node.reports.length > 0 && node.reports.every(isLeaf);
const canOutline = (node: OrgTreeNode) =>
	node.reports.length >= 2 &&
	node.reports.some(leadsLeaves) &&
	node.reports.every((report) => isLeaf(report) || leadsLeaves(report)) &&
	node.reports.every((report) => report.region === undefined);

function stackBlock(
	leaves: readonly OrgTreeNode[],
	column?: 1 | -1,
	twoColumnsFrom = TWO_COLUMNS,
): Block {
	const block = emptyBlock();
	const twoColumns = column === undefined && leaves.length >= twoColumnsFrom;
	let y = 0;
	leaves.forEach((leaf, index) => {
		const side = column ?? (twoColumns && index % 2 === 0 ? -1 : 1);
		const x = side === 1 ? ORG_STUB : -ORG_STUB - leaf.width;
		addCard(block, leaf.id, { x, y, width: leaf.width, height: leaf.height });
		const middle = y + leaf.height / 2;
		block.tails.push({
			report: leaf.id,
			points: [
				{ x: 0, y: middle },
				{ x: side === 1 ? x : x + leaf.width, y: middle },
			],
		});
		if (!twoColumns || side === 1 || index === leaves.length - 1) y += leaf.height + STACK_GAP;
	});
	const lastMiddle = Math.max(...block.tails.map((tail) => tail.points[0]!.y));
	block.boxes.push({ x0: -1, x1: 1, y0: -ORG_LEVEL_GAP / 2, y1: lastMiddle });
	return block;
}

function hang(
	into: Block,
	manager: string,
	from: OrgPoint,
	via: readonly OrgPoint[],
	tails: Block["tails"],
	dx: number,
	dy: number,
): void {
	for (const tail of tails)
		addLink(into, manager, tail.report, [
			from,
			...via,
			...tail.points.map((point) => shiftPoint(point, dx, dy)),
		]);
}

function span(widths: readonly number[], from: number, to: number): number {
	let sum = 0;
	for (let index = from; index < to; index += 1) sum += widths[index]!;
	return sum + SIBLING_GAP * Math.max(0, to - from - 1);
}

function splitAtTrunk(widths: readonly number[], from: number, to: number) {
	let best = { split: from, half: span(widths, from, to), imbalance: span(widths, from, to) };
	for (let split = from + 1; split < to; split += 1) {
		const left = span(widths, from, split);
		const right = span(widths, split, to);
		const half = Math.max(left, right);
		const imbalance = Math.abs(left - right);
		if (half < best.half - 1e-9 || (half < best.half + 1e-9 && imbalance < best.imbalance - 1e-9))
			best = { split, half, imbalance };
	}
	return best;
}

function partition<T>(items: readonly T[], widths: readonly number[], count: number): T[][] {
	const n = items.length;
	type Cost = { half: number; imbalance: number; cut: number };
	const better = (a: Cost, b: Cost | undefined) =>
		!b || a.half < b.half - 1e-9 || (a.half < b.half + 1e-9 && a.imbalance < b.imbalance - 1e-9);
	// best[k][i]: rows k of the first i items, none of them the last row.
	const best: (Cost | undefined)[][] = Array.from({ length: count + 1 }, () =>
		Array.from({ length: n + 1 }, () => undefined),
	);
	best[0]![0] = { half: 0, imbalance: 0, cut: 0 };
	for (let k = 1; k < count; k += 1)
		for (let i = k; i <= n - (count - k); i += 1)
			for (let j = k - 1; j < i; j += 1) {
				const before = best[k - 1]![j];
				if (!before) continue;
				const row = splitAtTrunk(widths, j, i);
				const cost = {
					half: Math.max(before.half, row.half),
					imbalance: before.imbalance + row.imbalance,
					cut: j,
				};
				if (better(cost, best[k]![i])) best[k]![i] = cost;
			}
	let last: Cost | undefined;
	for (let j = count - 1; j < n; j += 1) {
		const before = best[count - 1]![j];
		if (!before) continue;
		const cost = {
			half: Math.max(before.half, span(widths, j, n) / 2),
			imbalance: before.imbalance,
			cut: j,
		};
		if (better(cost, last)) last = cost;
	}
	const groups: T[][] = [items.slice(last!.cut)];
	let end = last!.cut;
	for (let k = count - 1; k >= 1; k -= 1) {
		const start = best[k]![end]!.cut;
		groups.unshift(items.slice(start, end));
		end = start;
	}
	return groups;
}

interface Item {
	readonly block: Block;
	readonly width: number;
	readonly root?: string;
}

function packRow(items: readonly Item[], placed: EdgeBox[] = []): number[] {
	const offsets: number[] = [];
	for (const item of items) {
		const clearance = clearanceRight(placed, item.block.boxes, SIBLING_GAP, ROW_SLACK);
		const dx = Number.isFinite(clearance) ? clearance : offsets.length === 0 ? 0 : -Infinity;
		const offset = Number.isFinite(dx)
			? dx
			: Math.max(...placed.map((box) => box.x1)) + SIBLING_GAP - extent(item.block.boxes).x0;
		offsets.push(offset);
		placed.push(...item.block.boxes.map((box) => shiftBox(box, offset, 0)));
	}
	return offsets;
}

function packLeft(items: readonly Item[], placed: EdgeBox[]): number[] {
	const offsets: number[] = Array.from({ length: items.length }, () => 0);
	for (let index = items.length - 1; index >= 0; index -= 1) {
		const item = items[index]!;
		const clearance = clearanceLeft(placed, item.block.boxes, SIBLING_GAP, ROW_SLACK);
		const offset = Number.isFinite(clearance)
			? clearance
			: Math.min(...placed.map((box) => box.x0)) - SIBLING_GAP - extent(item.block.boxes).x1;
		offsets[index] = offset;
		placed.push(...item.block.boxes.map((box) => shiftBox(box, offset, 0)));
	}
	return offsets;
}

function wrapRegion(block: Block, node: OrgTreeNode): Block {
	if (!node.region) return block;
	const inner = extent(block.boxes);
	const frame: EdgeBox = {
		x0: Math.min(
			inner.x0 - REGION_PAD,
			block.attach - REGION_LINE_CLEARANCE - node.region.nameWidth - 2 * REGION_NAME_CLEARANCE,
		),
		x1: inner.x1 + REGION_PAD,
		y0: inner.y0 - REGION_PAD,
		y1: inner.y1 + REGION_PAD,
	};
	const top = frame.y0 - REGION_NAME_HEIGHT - REGION_NAME_CLEARANCE;
	return {
		...block,
		boxes: [
			{ ...frame, x0: frame.x0 - REGION_SIDE_ROOM, x1: frame.x1 + REGION_SIDE_ROOM, y0: top },
		],
		regions: [
			...block.regions,
			{
				root: node.id,
				label: node.region.label,
				frame: {
					x: frame.x0,
					y: frame.y0,
					width: frame.x1 - frame.x0,
					height: frame.y1 - frame.y0,
				},
				members: [...block.cards.keys()],
			},
		],
		top,
	};
}

function layoutNode(node: OrgTreeNode, policy: Policy, inRegion: boolean, column?: 1 | -1): Block {
	const block = emptyBlock();
	const { width, height } = node;
	addCard(block, node.id, { x: -width / 2, y: 0, width, height });
	block.tails.push({ report: node.id, points: [{ x: 0, y: 0 }] });
	const allLeaves = node.reports.length > 0 && node.reports.every(isLeaf);
	const stacked =
		allLeaves &&
		(column !== undefined ||
			(node.reports.length >= policy.stackMin && node.reports.length <= MAX_STACK));
	const oneColumn = stacked && (column !== undefined || node.reports.length < policy.twoColumns);
	const outline = canOutline(node) ? policy.outline.get(node.id) : undefined;
	const rightOnly = oneColumn || outline === 1 || (outline === 2 && node.reports.length < 3);
	const base = hangAssistants(block, node, rightOnly);
	if (node.reports.length === 0) return block;
	const regions = inRegion || node.region !== undefined;
	if (stacked) hangStack(block, node, policy, base, oneColumn ? (column ?? 1) : undefined);
	else if (outline !== undefined) listAlongStem(block, node, policy, base, outline, regions);
	else hangRows(block, node, policy, base, regions);
	return block;
}

function hangAssistants(block: Block, node: OrgTreeNode, rightOnly: boolean): number {
	const { height } = node;
	const stem: OrgPoint = { x: 0, y: height };
	let base = height;
	node.assistants.forEach((assistant, index) => {
		const side = rightOnly || index % 2 === 0 ? 1 : -1;
		const row = rightOnly ? index : Math.floor(index / 2);
		const y = height + ASSIST_GAP + row * (assistant.height + STACK_GAP);
		const x = side === 1 ? ASSIST_STUB : -ASSIST_STUB - assistant.width;
		addCard(block, assistant.id, { x, y, width: assistant.width, height: assistant.height });
		const middle = y + assistant.height / 2;
		addLink(block, node.id, assistant.id, [
			stem,
			{ x: 0, y: middle },
			{ x: side === 1 ? x : x + assistant.width, y: middle },
		]);
		base = Math.max(base, y + assistant.height);
	});
	return base;
}

function hangStack(
	block: Block,
	node: OrgTreeNode,
	policy: Policy,
	base: number,
	oneColumn: 1 | -1 | undefined,
): void {
	const stack = stackBlock(node.reports, oneColumn, policy.twoColumns);
	const spine = oneColumn === undefined ? 0 : oneColumn * (-node.width / 2 + STACK_SPINE_INDENT);
	const top = base + STACK_TOP;
	merge(block, { ...stack, links: [], regions: [], rows: new Map(), tails: [] }, spine, top);
	hang(block, node.id, { x: spine, y: node.height }, [], stack.tails, spine, top);
}

function listAlongStem(
	block: Block,
	node: OrgTreeNode,
	policy: Policy,
	base: number,
	outline: 1 | 2,
	regions: boolean,
): void {
	const twoColumns = outline === 2 && node.reports.length >= 3;
	const spine = twoColumns ? 0 : -node.width / 2 + STACK_SPINE_INDENT;
	const next = new Map<1 | -1, number>([
		[1, base + STACK_TOP],
		[-1, base + STACK_TOP],
	]);
	node.reports.forEach((report, index) => {
		const side: 1 | -1 = twoColumns && index % 2 === 0 ? -1 : 1;
		const top = next.get(side)!;
		const child = layoutNode(report, policy, regions, side);
		const dx = spine + side * (ORG_STUB + report.width / 2);
		merge(block, child, dx, top);
		const middle = top + report.height / 2;
		addLink(block, node.id, report.id, [
			{ x: spine, y: node.height },
			{ x: spine, y: middle },
			{ x: dx - (side * report.width) / 2, y: middle },
		]);
		next.set(side, top + extent(child.boxes).y1 + STACK_GAP);
	});
}

function hangRows(
	block: Block,
	node: OrgTreeNode,
	policy: Policy,
	base: number,
	regions: boolean,
): void {
	const items = rowItems(node, policy, regions);
	const rowCount = Math.max(1, Math.min(policy.rows.get(node.id) ?? 1, items.length));
	const rows = partition(
		items,
		items.map((item) => item.width),
		rowCount,
	);
	let busTop = base;
	let rowWidth = 0;
	rows.forEach((row, rowIndex) => {
		const span = placeRow(block, node, row, rowIndex === rows.length - 1, busTop);
		rowWidth = Math.max(rowWidth, span.x1 - span.x0);
		busTop = span.y1;
	});
	const widest = items.reduce((best, item) => (item.width > best.width ? item : best));
	block.rows.set(node.id, {
		width: rowWidth,
		widestItem: widest.width,
		widest: widest.root,
		items: items.length,
		rows: rows.length,
	});
}

function rowItems(node: OrgTreeNode, policy: Policy, regions: boolean): Item[] {
	const leaves = node.reports.filter(isLeaf);
	const groupLeaves = leaves.length >= policy.stackMin;
	const stacks = Math.ceil(leaves.length / MAX_STACK);
	const items: Item[] = [];
	for (const report of node.reports) {
		if (groupLeaves && isLeaf(report)) {
			if (report === leaves[0])
				for (let index = 0; index < stacks; index += 1) {
					const stack = stackBlock(
						leaves.slice(
							Math.round((index * leaves.length) / stacks),
							Math.round(((index + 1) * leaves.length) / stacks),
						),
						undefined,
						policy.twoColumns,
					);
					items.push({ block: stack, width: widthOf(stack) });
				}
			continue;
		}
		const child = layoutNode(report, policy, regions);
		const wrapped = regions ? child : wrapRegion(child, report);
		items.push({ block: wrapped, width: widthOf(wrapped), root: report.id });
	}
	return items;
}

function placeRow(
	block: Block,
	node: OrgTreeNode,
	row: readonly Item[],
	last: boolean,
	busTop: number,
): EdgeBox {
	const offsets = last ? centeredRowOffsets(row) : trunkRowOffsets(row);
	const overhang = Math.max(0, ...row.map((item) => -item.block.top));
	const bus = busTop + ORG_LEVEL_GAP / 2;
	const rootTop = busTop + ORG_LEVEL_GAP + overhang;
	const stem: OrgPoint = { x: 0, y: node.height };
	const placed: EdgeBox[] = [];
	row.forEach((item, index) => {
		const dx = offsets[index]!;
		merge(block, item.block, dx, rootTop);
		hang(
			block,
			node.id,
			stem,
			[
				{ x: 0, y: bus },
				{ x: dx + item.block.attach, y: bus },
			],
			item.block.tails,
			dx,
			rootTop,
		);
		placed.push(...item.block.boxes.map((box) => shiftBox(box, dx, rootTop)));
	});
	return extent(placed);
}

function centeredRowOffsets(row: readonly Item[]): number[] {
	const offsets = packRow(row);
	const attaches = row.map((item, index) => offsets[index]! + item.block.attach);
	const center = (Math.min(...attaches) + Math.max(...attaches)) / 2;
	return offsets.map((offset) => offset - center);
}

function trunkRowOffsets(row: readonly Item[]): number[] {
	const widths = row.map((item) => item.width);
	const { split } = splitAtTrunk(widths, 0, row.length);
	const trunk: EdgeBox = { x0: -1, x1: 1, y0: -1e6, y1: 1e6 };
	return [...packLeft(row.slice(0, split), [trunk]), ...packRow(row.slice(split), [trunk])];
}

function widthOf(block: Block): number {
	const box = extent(block.boxes);
	return box.x1 - box.x0;
}

function place(roots: readonly OrgTreeNode[], policy: Policy): Block {
	const blocks = roots.map((root) => layoutNode(root, policy, false));
	const forest = emptyBlock();
	const placed: EdgeBox[] = [];
	for (const block of blocks) {
		const clearance = clearanceRight(placed, block.boxes, ROOT_GAP, ROW_SLACK);
		const dx = Number.isFinite(clearance) ? clearance : 0;
		merge(forest, block, dx, 0);
		placed.push(...block.boxes.map((box) => shiftBox(box, dx, 0)));
	}
	const all = extent(drawnBoxes(forest));
	const moved = emptyBlock();
	merge(moved, forest, -all.x0, -all.y0);
	return moved;
}

function drawnBoxes(block: Block): EdgeBox[] {
	return [
		...[...block.cards.values()].map(rectBox),
		...block.links.flatMap((link) => lineBoxes(link.points)),
		...block.regions.map((region) => ({
			...rectBox(region.frame),
			y0: region.frame.y - REGION_NAME_HEIGHT - REGION_NAME_CLEARANCE,
		})),
	];
}

function aspectOf(block: Block): number {
	const box = extent(drawnBoxes(block));
	return (box.x1 - box.x0 + 2 * EXPORT_PADDING) / (box.y1 - box.y0 + 2 * EXPORT_PADDING);
}

function aspectPenalty(block: Block): number {
	const aspect = aspectOf(block);
	return Math.max(aspect / ORG_MAX_ASPECT, MIN_ASPECT / aspect);
}

function areaOf(block: Block): number {
	const box = extent(drawnBoxes(block));
	return (box.x1 - box.x0 + 2 * PNG_PADDING) * (box.y1 - box.y0 + 2 * PNG_PADDING + TITLE_BAND);
}

function excess(block: Block): number {
	return Math.max(1, aspectPenalty(block)) * Math.max(1, areaOf(block) / AREA_BUDGET);
}

export function layoutOrgTrees(roots: readonly OrgTreeNode[]): OrgTreeLayout {
	const search = startSearch(roots);
	for (let step = 0; step < MAX_STEPS && excess(search.best) > 1; step += 1) {
		const next = narrowerStacks(search) ?? outlinedTeams(search) ?? wrappedRows(search);
		if (!next) break;
		[search.policy, search.best] = [next.policy, next.block];
	}
	unwrapRows(search);
	const box = extent(drawnBoxes(search.best));
	return {
		cards: search.best.cards,
		links: search.best.links,
		regions: search.best.regions,
		width: box.x1 - box.x0,
		height: box.y1 - box.y0,
		attempts: search.attempts,
	};
}

interface TreeSearch {
	readonly roots: readonly OrgTreeNode[];
	readonly depthOf: ReadonlyMap<string, number>;
	readonly outlinable: readonly string[];
	policy: Policy;
	best: Block;
	attempts: number;
}

interface PolicyCandidate {
	readonly policy: Policy;
	readonly preference: number;
}

interface PlacedPolicy extends PolicyCandidate {
	readonly block: Block;
	readonly excess: number;
}

function startSearch(roots: readonly OrgTreeNode[]): TreeSearch {
	let policy: Policy = {
		stackMin: HARD_STACK_MIN,
		twoColumns: TWO_COLUMNS,
		outline: new Map(),
		rows: new Map(),
	};
	let best = place(roots, policy);
	let attempts = 1;
	if (excess(best) > 1) {
		const compact = { ...policy, stackMin: MIN_STACK };
		const stacked = place(roots, compact);
		attempts += 1;
		if (excess(stacked) < excess(best) - 1e-9) [policy, best] = [compact, stacked];
	}
	const depthOf = new Map<string, number>();
	const outlinable: string[] = [];
	const visit = (node: OrgTreeNode, depth: number) => {
		depthOf.set(node.id, depth);
		if (depth >= 1 && canOutline(node)) outlinable.push(node.id);
		for (const report of node.reports) visit(report, depth + 1);
	};
	for (const root of roots) visit(root, 0);
	return { roots, depthOf, outlinable, policy, best, attempts };
}

function tryPolicies(
	search: TreeSearch,
	candidates: readonly PolicyCandidate[],
): PlacedPolicy | undefined {
	let next: PlacedPolicy | undefined;
	for (const { policy: candidate, preference } of candidates) {
		const block = place(search.roots, candidate);
		search.attempts += 1;
		const entry = { policy: candidate, block, excess: excess(block), preference };
		const better =
			!next ||
			(entry.excess <= 1 && next.excess <= 1
				? entry.preference < next.preference - 1e-9
				: entry.excess < next.excess - 1e-9);
		if (better) next = entry;
	}
	return next && next.excess < excess(search.best) - 1e-6 ? next : undefined;
}

function narrowerStacks(search: TreeSearch): PlacedPolicy | undefined {
	const { policy } = search;
	return policy.twoColumns <= ONE_COLUMN_MOST
		? tryPolicies(search, [
				{ policy: { ...policy, twoColumns: ONE_COLUMN_MOST + 1 }, preference: 0 },
			])
		: undefined;
}

function outlinedTeams(search: TreeSearch): PlacedPolicy | undefined {
	const { policy, depthOf } = search;
	const rows = search.best.rows;
	const widestFirst = (left: string, right: string) =>
		(rows.get(right)?.width ?? 0) - (rows.get(left)?.width ?? 0) || left.localeCompare(right);
	return tryPolicies(search, [
		...search.outlinable
			.filter((id) => !policy.outline.has(id) && rows.has(id))
			.toSorted(widestFirst)
			.slice(0, WRAP_CANDIDATES)
			.map((id) => ({
				policy: { ...policy, outline: new Map(policy.outline).set(id, 2 as const) },
				preference: -depthOf.get(id)!,
			})),
		...[...policy.outline]
			.filter(([, columns]) => columns === 2)
			.map(([id]) => id)
			.slice(0, WRAP_CANDIDATES)
			.map((id) => ({
				policy: { ...policy, outline: new Map(policy.outline).set(id, 1 as const) },
				preference: 1 - depthOf.get(id)!,
			})),
	]);
}

function wrappedRows(search: TreeSearch): PlacedPolicy | undefined {
	const { policy, depthOf } = search;
	const rows = search.best.rows;
	const open = ([, info]: [string, RowInfo]) => info.items > info.rows;
	const narrowing = [...rows]
		.filter((entry) => open(entry) && entry[1].widestItem < DOMINANT_ITEM_SHARE * entry[1].width)
		.toSorted(
			([leftId, left], [rightId, right]) =>
				right.width - right.widestItem - (left.width - left.widestItem) ||
				leftId.localeCompare(rightId),
		)
		.slice(0, WRAP_CANDIDATES);
	const chain: [string, RowInfo][] = [];
	for (const root of search.roots) {
		let id: string | undefined = root.id;
		while (id !== undefined && rows.has(id)) {
			chain.push([id, rows.get(id)!]);
			id = rows.get(id)!.widest;
		}
	}
	const wrappable = [
		...narrowing,
		...chain
			.filter(open)
			.filter(([id]) => !narrowing.some(([other]) => other === id))
			.slice(0, WRAP_CANDIDATES),
	];
	const wrap = (entries: readonly [string, RowInfo][]) =>
		tryPolicies(
			search,
			entries.map(([id, info]) => ({
				policy: { ...policy, rows: new Map(policy.rows).set(id, info.rows + 1) },
				preference: info.widestItem,
			})),
		);
	return (
		wrap(wrappable.filter(([id]) => depthOf.get(id)! >= 1)) ??
		wrap(wrappable.filter(([id]) => depthOf.get(id) === 0))
	);
}

function unwrapRows(search: TreeSearch): void {
	for (const id of [...search.policy.rows.keys()].toReversed()) {
		for (let rows = search.policy.rows.get(id)! - 1; rows >= 1; rows -= 1) {
			const candidate = { ...search.policy, rows: new Map(search.policy.rows).set(id, rows) };
			const block = place(search.roots, candidate);
			search.attempts += 1;
			if (excess(block) > Math.max(1, excess(search.best)) + 1e-9) break;
			search.policy = candidate;
			search.best = block;
		}
	}
}
