import { Effect, Schema, Stream } from "effect";
import { Command, Component, Subscription, UiSchema } from "effect/ui";

const DRAWN_NAMES_KEY = "sketchi-icons:drawn-names";

export const PreviewMode = Schema.Literals(["light", "dark"]);
export type PreviewMode = typeof PreviewMode.Type;

export const DrawingDisplayMessage = UiSchema.TaggedEnum({
	ChosePreview: { preview: PreviewMode },
	ToggledNames: {},
	ChangedStoredNames: {},
	ReadStoredNames: { isNamed: Schema.Boolean },
});

const ReadNames = Command.make("ReadNames", {}, () =>
	Effect.try(() => localStorage.getItem(DRAWN_NAMES_KEY) === "on").pipe(
		Effect.orElseSucceed(() => false),
		Effect.map((isNamed) => DrawingDisplayMessage.ReadStoredNames({ isNamed })),
	),
);

const StoreNames = Command.make(
	"StoreNames",
	{ args: { isNamed: Schema.Boolean } },
	({ isNamed }) =>
		Effect.try(() => localStorage.setItem(DRAWN_NAMES_KEY, isNamed ? "on" : "off")).pipe(
			Effect.ignore,
			Effect.as(Component.noop),
		),
);

/** How every page draws icons: the preview background, and names under hand-drawn icons. */
export const DrawingDisplay = Component.define({
	name: "DrawingDisplay",
	model: Schema.Struct({ isNamed: Schema.Boolean, preview: PreviewMode }),
	message: DrawingDisplayMessage,
	shares: { value: ({ model }) => model, receives: ["ChosePreview", "ToggledNames"] },
	restore: false,
}).make({
	init: ($) => $.set({ isNamed: false, preview: "light" }).run(ReadNames.make()),
	update: {
		ChosePreview: ($, { preview }) => $.evolve({ preview }),
		ToggledNames: ($) => {
			const isNamed = !$.model.isNamed;
			return $.evolve({ isNamed }).run(StoreNames.make({ isNamed }));
		},
		ChangedStoredNames: ($) => $.run(ReadNames.make()),
		ReadStoredNames: ($, { isNamed }) => $.evolve({ isNamed }),
	},
	subscriptions: () => [
		Subscription.make(
			"StoredNames",
			Stream.suspend(() => Stream.fromEventListener<StorageEvent>(window, "storage")).pipe(
				Stream.filter(({ key }) => key === null || key === DRAWN_NAMES_KEY),
				Stream.map(() => DrawingDisplayMessage.ChangedStoredNames()),
			),
		),
	],
});
export type DrawingDisplayState = Component.Model<typeof DrawingDisplay>;
