import { Clock, Effect, Schema } from "effect";
import { Command, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { SvgIcon } from "@/components/svg-icon";
import { ReplyText } from "./lazy-reply-markdown";

const ReasoningMessage = UiSchema.TaggedEnum({
	FinishedThinking: {},
	ReadClock: { at: Schema.Number },
});

const ReadClock = Command.make("ReadClock", {}, () =>
	Effect.map(Clock.currentTimeMillis, (at) => ReasoningMessage.ReadClock({ at })),
);

const ReasoningModel = Schema.Struct({
	endedAt: Schema.NullOr(Schema.Number),
	startedAt: Schema.NullOr(Schema.Number),
});

function thinkingTime({ endedAt, startedAt }: typeof ReasoningModel.Type): string {
	if (endedAt === null || startedAt === null) return "a few seconds";
	const seconds = Math.max(1, Math.ceil((endedAt - startedAt) / 1000));
	return `${seconds} ${seconds === 1 ? "second" : "seconds"}`;
}

export const Reasoning = Html.component({
	name: "Reasoning",
	props: Schema.Struct({ isThinking: Schema.Boolean, text: Schema.String }),
	model: ReasoningModel,
	message: ReasoningMessage,
}).make({
	init: ($) => {
		const untimed = $.set({ endedAt: null, startedAt: null });
		return $.props.isThinking ? untimed.run(ReadClock.make()) : untimed;
	},
	onPropsChange: (props, before) =>
		before.isThinking && !props.isThinking ? ReasoningMessage.FinishedThinking() : undefined,
	update: {
		FinishedThinking: ($) => $.run(ReadClock.make()),
		ReadClock: ($, { at }) =>
			$.evolve($.model.startedAt === null ? { startedAt: at } : { endedAt: at }),
	},
	view: (h, model) =>
		h.details
			.class("studio__reasoning")
			.children(
				h.summary(
					SvgIcon(h, "brain"),
					h.props.isThinking
						? h.span.class("studio__shimmer").children("Thinking...")
						: h.span(`Thought for ${thinkingTime(model)}`),
					SvgIcon(h, "chevron-down"),
				),
				ReplyText(h, { text: h.props.text }),
			),
});
