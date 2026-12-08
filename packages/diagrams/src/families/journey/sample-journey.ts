import { Result } from "effect";
import { parseJourneyDiagram, journeyDiagramType } from "./document";

export const journeyFixture = parseJourneyDiagram({
	id: "online-purchase-journey",
	title: "Online purchase journey",
	type: journeyDiagramType,
	persona: "Maya, a first-time buyer",
	stages: [
		{
			name: "Discover",
			steps: [
				{ label: "Sees an ad for running shoes", score: 4, touchpoint: "Instagram" },
				{ label: "Reads reviews", score: 3, touchpoint: "Website" },
			],
			painPoints: ["Reviews are hard to filter"],
			opportunities: ["Highlight reviews by runners"],
		},
		{
			name: "Purchase",
			steps: [
				{ label: "Adds shoes to cart", score: 4, touchpoint: "Website" },
				{ label: "Creates an account to pay", score: 2, touchpoint: "Website" },
				{ label: "Pays by card", score: 3, touchpoint: "Website" },
			],
			painPoints: ["Forced account creation", "Shipping cost shown late"],
			opportunities: ["Offer guest checkout"],
		},
		{
			name: "Delivery",
			steps: [
				{ label: "Waits for the parcel", score: 2, touchpoint: "Email" },
				{ label: "Unboxes the shoes", score: 5 },
			],
			opportunities: ["Send live tracking updates"],
		},
	],
}).pipe(Result.getOrThrow);
