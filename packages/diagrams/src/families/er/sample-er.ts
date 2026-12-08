import { Result } from "effect";
import { parseErDiagram, erDiagramType } from "./document";

export const erFixture = parseErDiagram({
	id: "shop-schema",
	title: "Shop schema",
	type: erDiagramType,
	entities: [
		{
			id: "customers",
			fields: [
				{ name: "id", type: "uuid", pk: true },
				{ name: "email", type: "text", unique: true },
				{ name: "name", type: "text" },
			],
		},
		{
			id: "orders",
			fields: [
				{ name: "id", type: "uuid", pk: true },
				{ name: "customer_id", type: "uuid", fk: true },
				{ name: "placed_at", type: "timestamptz" },
				{ name: "shipped_at", type: "timestamptz", nullable: true },
			],
		},
		{
			id: "order_items",
			fields: [
				{ name: "order_id", type: "uuid", pk: true, fk: true },
				{ name: "product_id", type: "uuid", pk: true, fk: true },
				{ name: "quantity", type: "int" },
			],
		},
		{
			id: "products",
			fields: [
				{ name: "id", type: "uuid", pk: true },
				{ name: "sku", type: "text", unique: true },
				{ name: "price", type: "numeric(10,2)" },
			],
		},
	],
	relationships: [
		{
			id: "places",
			from: "orders.customer_id",
			to: "customers.id",
			fromCardinality: "zero-or-many",
			toCardinality: "one",
			label: "places",
		},
		{
			id: "contains",
			from: "order_items.order_id",
			to: "orders.id",
			fromCardinality: "one-or-many",
			toCardinality: "one",
		},
		{
			id: "ordered-as",
			from: "order_items.product_id",
			to: "products.id",
			fromCardinality: "zero-or-many",
			toCardinality: "one",
		},
	],
}).pipe(Result.getOrThrow);
