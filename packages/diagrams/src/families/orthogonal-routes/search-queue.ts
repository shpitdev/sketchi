/**
 * A binary min-heap keyed by cost, then insertion order, so ties resolve deterministically. It
 * keeps its entries in parallel typed arrays, so queueing allocates nothing.
 */
export class Queue {
	private costs = new Float64Array(1024);
	private reachedAt = new Float64Array(1024);
	private orders = new Float64Array(1024);
	private states = new Int32Array(1024);
	private length = 0;
	private order = 0;
	/** The cost and reached cost of the state last popped. */
	cost = 0;
	reached = 0;

	get size(): number {
		return this.length;
	}

	/** Queue a state by its estimated total cost, noting the cost it was reached at. */
	push(cost: number, reached: number, state: number): void {
		if (this.length === this.costs.length) this.grow();
		const order = this.order++;
		let index = this.length++;
		while (index > 0) {
			const parent = (index - 1) >> 1;
			if (!before(cost, order, this.costs[parent]!, this.orders[parent]!)) break;
			this.move(parent, index);
			index = parent;
		}
		this.place(index, cost, reached, order, state);
	}

	/** The state with the lowest cost; its costs are left in `cost` and `reached`. */
	pop(): number {
		const state = this.states[0]!;
		this.cost = this.costs[0]!;
		this.reached = this.reachedAt[0]!;
		const last = --this.length;
		if (last > 0) {
			const cost = this.costs[last]!;
			const reached = this.reachedAt[last]!;
			const order = this.orders[last]!;
			const moved = this.states[last]!;
			let index = 0;
			for (;;) {
				const left = index * 2 + 1;
				if (left >= last) break;
				const right = left + 1;
				const child =
					right < last &&
					before(this.costs[right]!, this.orders[right]!, this.costs[left]!, this.orders[left]!)
						? right
						: left;
				if (!before(this.costs[child]!, this.orders[child]!, cost, order)) break;
				this.move(child, index);
				index = child;
			}
			this.place(index, cost, reached, order, moved);
		}
		return state;
	}

	private move(from: number, to: number): void {
		this.costs[to] = this.costs[from]!;
		this.reachedAt[to] = this.reachedAt[from]!;
		this.orders[to] = this.orders[from]!;
		this.states[to] = this.states[from]!;
	}

	private place(index: number, cost: number, reached: number, order: number, state: number): void {
		this.costs[index] = cost;
		this.reachedAt[index] = reached;
		this.orders[index] = order;
		this.states[index] = state;
	}

	private grow(): void {
		const size = this.costs.length * 2;
		const grown = <T extends Float64Array | Int32Array>(array: T, make: (size: number) => T) => {
			const next = make(size);
			next.set(array);
			return next;
		};
		this.costs = grown(this.costs, (size) => new Float64Array(size));
		this.reachedAt = grown(this.reachedAt, (size) => new Float64Array(size));
		this.orders = grown(this.orders, (size) => new Float64Array(size));
		this.states = grown(this.states, (size) => new Int32Array(size));
	}
}

/** Whether an entry comes out of the queue before another: lower cost, then queued earlier. */
function before(cost: number, order: number, otherCost: number, otherOrder: number): boolean {
	return cost < otherCost - 1e-9 || (Math.abs(cost - otherCost) <= 1e-9 && order < otherOrder);
}
