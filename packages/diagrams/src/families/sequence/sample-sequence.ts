import { Result } from "effect";
import { parseSequenceDiagram, sequenceDiagramType } from "./document";

export const sequenceFixture = parseSequenceDiagram({
	id: "checkout-sequence",
	title: "Checkout sequence",
	type: sequenceDiagramType,
	participants: [
		{ id: "customer", label: "Customer" },
		{ id: "store", label: "Store" },
		{ id: "payments", label: "Payments" },
	],
	messages: [
		{ id: "checkout", source: "customer", target: "store", label: "Submit checkout" },
		{ id: "charge", source: "store", target: "payments", label: "Charge card" },
		{
			id: "charged",
			source: "payments",
			target: "store",
			label: "Payment approved",
			type: "return",
		},
		{
			id: "receipt",
			source: "store",
			target: "customer",
			label: "Order receipt",
			type: "return",
		},
	],
}).pipe(Result.getOrThrow);
