export function compactRanks(ranks: readonly number[]): number[] {
	const used = [...new Set(ranks)].sort((a, b) => a - b);
	const rank = new Map(used.map((value, at) => [value, at]));
	return ranks.map((value) => rank.get(value)!);
}

export function isotonic(values: readonly number[], weights: readonly number[]): number[] {
	const blocks: { count: number; weight: number; sum: number }[] = [];
	for (const [index, value] of values.entries()) {
		const weight = weights[index]!;
		blocks.push({ count: 1, weight, sum: value * weight });
		while (blocks.length > 1) {
			const last = blocks.at(-1)!;
			const previous = blocks.at(-2)!;
			if (previous.sum / previous.weight <= last.sum / last.weight) break;
			blocks.pop();
			previous.count += last.count;
			previous.weight += last.weight;
			previous.sum += last.sum;
		}
	}
	return blocks.flatMap((block) => Array<number>(block.count).fill(block.sum / block.weight));
}
