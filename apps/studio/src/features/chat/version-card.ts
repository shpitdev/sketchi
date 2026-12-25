import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import type { DiagramChange } from "./diagram-changes";

const CHANGES_SHOWN = 6;

const CHANGE_MARKS = {
	added: { mark: "+", name: "Added" },
	removed: { mark: "−", name: "Removed" },
	changed: { mark: "~", name: "Changed" },
} as const satisfies Record<DiagramChange["kind"], { mark: string; name: string }>;

const VersionCardMessage = UiSchema.TaggedEnum({ ClickedMore: {}, ClickedShow: {} });

const VersionCardEvents = UiSchema.TaggedEnum({ Picked: {} });

export const VersionCard = Html.component({
	name: "VersionCard",
	props: Schema.Struct({
		/** What differs from the version it was made from. */
		changes: Schema.Array(
			Schema.Struct({
				kind: Schema.Literals(["added", "removed", "changed"]),
				text: Schema.String,
			}),
		),
		isShown: Schema.Boolean,
		number: Schema.Number,
		title: Schema.String,
	}),
	model: Schema.Struct({ showsAll: Schema.Boolean }),
	message: VersionCardMessage,
	events: VersionCardEvents,
}).make({
	init: () => ({ showsAll: false }),
	update: {
		ClickedMore: () => ({ showsAll: true }),
		ClickedShow: ($) => $.emit(VersionCardEvents.Picked()),
	},
	view: (h, { showsAll }) => {
		const { changes, isShown, number, title } = h.props;
		const listed = showsAll ? changes : changes.slice(0, CHANGES_SHOWN);
		return h.div
			.class("studio__version")
			.attr("data-shown", isShown ? "" : undefined)
			.children(
				h.button
					.class("studio__version-show")
					.attrs({ "aria-pressed": `${isShown}`, type: "button" })
					.on("click", VersionCardMessage.ClickedShow())
					.children(
						`Version ${number}`,
						h.span.class("studio__version-state").children(isShown ? "On canvas" : "Show"),
					),
				changes.length === 0
					? h.p.class("studio__version-title").children(title)
					: h.ul
							.class("studio__changes")
							.children(
								listed.map(({ kind, text }) =>
									h.li
										.attr("data-kind", kind)
										.children(
											h.span.attr("aria-hidden", "true").children(CHANGE_MARKS[kind].mark),
											h.span.class("sr-only").children(CHANGE_MARKS[kind].name),
											h.span(text),
										),
								),
							),
				changes.length > listed.length &&
					h.button
						.class("studio__changes-more")
						.attr("type", "button")
						.on("click", VersionCardMessage.ClickedMore())
						.children(`${changes.length - listed.length} more`),
			);
	},
});
