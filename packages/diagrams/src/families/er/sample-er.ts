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
			from: "customers.id",
			to: "orders.customer_id",
			fromCardinality: "one",
			toCardinality: "zero-or-many",
			label: "places",
		},
		{
			id: "contains",
			from: "orders.id",
			to: "order_items.order_id",
			fromCardinality: "one",
			toCardinality: "one-or-many",
		},
		{
			id: "ordered-as",
			from: "products.id",
			to: "order_items.product_id",
			fromCardinality: "one",
			toCardinality: "zero-or-many",
		},
	],
}).pipe(Result.getOrThrow);
