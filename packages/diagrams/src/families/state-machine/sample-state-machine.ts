import { Result } from "effect";
import { parseStateMachineDiagram, stateMachineDiagramType } from "./document";

export const stateMachineFixture = parseStateMachineDiagram({
	id: "order-lifecycle",
	title: "Order lifecycle",
	type: stateMachineDiagramType,
	initial: "pending",
	states: [
		{ id: "pending", label: "Pending payment" },
		{ id: "paid", label: "Paid" },
		{ id: "shipped", label: "Shipped" },
		{ id: "cancelled", label: "Cancelled" },
		{ id: "done", kind: "final" },
	],
	transitions: [
		{
			id: "pay",
			source: "pending",
			target: "paid",
			event: "pay",
			guard: "card valid",
			action: "charge",
		},
		{ id: "remind", source: "pending", target: "pending", event: "after 24h", action: "email" },
		{ id: "cancel", source: "pending", target: "cancelled", event: "cancel" },
		{ id: "ship", source: "paid", target: "shipped", event: "ship" },
		{ id: "reject", source: "shipped", target: "paid", event: "reject shipment" },
		{ id: "deliver", source: "shipped", target: "done", event: "deliver" },
		{ id: "close", source: "cancelled", target: "done" },
	],
}).pipe(Result.getOrThrow);
