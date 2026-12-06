/** A count with its noun: "1 icon", "1,024 icons". */
export function plural(count: number, one: string, many: string): string {
	return `${count.toLocaleString()} ${count === 1 ? one : many}`;
}
