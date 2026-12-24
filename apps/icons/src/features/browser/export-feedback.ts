import { Effect, Schema } from "effect";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

const REPORTS = {
	Announced: { notice: Schema.String },
	Copied: { notice: Schema.String, slug: Schema.String },
};

/** What an export tells the reader. */
export const ExportReport = UiSchema.TaggedEnum(REPORTS);
export type ExportReport = typeof ExportReport.Type;

const ExportFeedbackMessage = UiSchema.TaggedEnum({
	...REPORTS,
	ExpiredNotice: {},
	ExpiredCopied: {},
});

const ExpireNotice = Command.make("ExpireNotice", { mode: "switch" }, () =>
	Effect.sleep("3200 millis").pipe(Effect.as(ExportFeedbackMessage.ExpiredNotice())),
);
const ExpireCopied = Command.make("ExpireCopied", { mode: "switch" }, () =>
	Effect.sleep("1800 millis").pipe(Effect.as(ExportFeedbackMessage.ExpiredCopied())),
);

export const ExportFeedback = Component.define({
	name: "ExportFeedback",
	model: Schema.Struct({ copiedSlug: Schema.NullOr(Schema.String), notice: Schema.String }),
	message: ExportFeedbackMessage,
	shares: { value: ({ model }) => model, receives: ["Announced", "Copied"] },
	restore: false,
}).make({
	init: () => ({ copiedSlug: null, notice: "" }),
	update: {
		Announced: ($, { notice }) => $.evolve({ notice }).run(ExpireNotice.make()),
		Copied: ($, { notice, slug }) =>
			$.set({ copiedSlug: slug, notice }).run(ExpireNotice.make()).run(ExpireCopied.make()),
		ExpiredNotice: ($) => $.evolve({ notice: "" }),
		ExpiredCopied: ($) => $.evolve({ copiedSlug: null }),
	},
});

/** An open dialog hides the page behind it from screen readers, so each dialog needs its own toast. */
export const ExportToast = Html.component({
	name: "ExportToast",
	model: Schema.Null,
	message: Schema.Never,
	reads: { feedback: ExportFeedback },
}).make({
	init: () => null,
	update: ($) => $.model,
	view: (h) =>
		h.div
			.class("icons-toast")
			.attrs({ "aria-atomic": "true", "aria-live": "polite", role: "status" })
			.children(h.reads.feedback.notice),
});
