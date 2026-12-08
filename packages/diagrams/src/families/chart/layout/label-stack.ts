export function stackLabels(
	entries: readonly { readonly preferred: number; readonly size: number }[],
	min: number,
	max: number,
	gap: number,
): number[] {
	const order = entries
		.map((_, index) => index)
		.toSorted((a, b) => entries[a]!.preferred - entries[b]!.preferred);
	const starts: number[] = Array.from({ length: entries.length }, () => 0);
	let floor = min;
	for (const index of order) {
		const entry = entries[index]!;
		const start = Math.max(entry.preferred - entry.size / 2, floor);
		starts[index] = start;
		floor = start + entry.size + gap;
	}
	let limit = max;
	for (const index of order.toReversed()) {
		const entry = entries[index]!;
		const start = Math.min(starts[index]!, limit - entry.size);
		starts[index] = start;
		limit = start - gap;
	}
	return starts;
}
