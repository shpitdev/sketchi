import { RegExp, Schema } from "effect";
import { Command, UiSchema } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { Autocomplete } from "effect/ui/kit";

import { SvgIcon } from "../../components/svg-icon";

export const PaletteEntry = Schema.Struct({
	group: Schema.Literals(["Actions", "Collections", "Links"]),
	/** Shown at the end of the row: the entry's shortcut, or a collection's icon count. */
	hint: Schema.optionalKey(Schema.String),
	id: Schema.String,
	/** Only collections have a check mark. */
	isChecked: Schema.optionalKey(Schema.Boolean),
	name: Schema.String,
	/** What typing matches. Unique, because the autocomplete reports the picked entry by it. */
	searchText: Schema.String,
});
export type PaletteEntry = typeof PaletteEntry.Type;

const CommandPaletteMessage = UiSchema.TaggedEnum({
	ChangedQuery: { query: Schema.String },
	PickedEntry: { searchText: Schema.String },
});

const CommandPaletteEvents = UiSchema.TaggedEnum({ Chose: { id: Schema.String } });

const QueryField = Html.ref("PaletteQuery", "input");

/** As "gcld" matches "Google Cloud": the first letter starts a word and the rest follow in order. */
const looseMatch = (word: string) =>
	new globalThis.RegExp(`\\b${Array.from(word, RegExp.escape).join(".*")}`, "iu");

/** Entries that contain every typed word or, when none does, whose name matches each one loosely. */
function matchingEntries(entries: readonly PaletteEntry[], query: string) {
	const words = query.toLowerCase().split(/\s+/u).filter(Boolean);
	const containing = entries.filter(({ searchText }) =>
		words.every((word) => searchText.toLowerCase().includes(word)),
	);
	if (containing.length > 0) return containing;
	const patterns = words.map(looseMatch);
	return entries.filter(({ name }) => patterns.every((pattern) => pattern.test(name)));
}

const GRID_KEYS = [
	{ does: "move", keys: ["↑", "↓", "←", "→"] },
	{ does: "copy SVG", keys: ["Enter"] },
	{ does: "clear search", keys: ["Esc"] },
];

export const CommandPalette = Html.component({
	name: "CommandPalette",
	props: Schema.Struct({ entries: Schema.Array(PaletteEntry) }),
	model: Schema.Struct({ query: Schema.String }),
	message: CommandPaletteMessage,
	events: CommandPaletteEvents,
	restore: false,
}).make({
	init: ($) =>
		$.set({ query: "" }).run(HtmlCommand.Focus.make({ ref: QueryField }).pipe(Command.asNoop)),
	update: {
		ChangedQuery: (_, { query }) => ({ query }),
		PickedEntry: ($, { searchText }) => {
			const entry = $.props.entries.find((candidate) => candidate.searchText === searchText);
			return entry ? $.emit(CommandPaletteEvents.Chose({ id: entry.id })) : $.model;
		},
	},
	view: (h, { query }) => {
		const { entries } = h.props;
		const byId = new Map(entries.map((entry) => [entry.id, entry]));
		const toItem = ({ group, id, searchText }: PaletteEntry) => ({
			group,
			label: searchText,
			value: id,
		});
		return Autocomplete(h, {
			props: {
				autoHighlight: "always",
				filteredItems: matchingEntries(entries, query).map(toItem),
				inline: true,
				items: entries.map(toItem),
				loopFocus: true,
				open: false,
				value: query,
			},
			onEmit: {
				Highlighted: () => undefined,
				RequestedClose: () => undefined,
				RequestedOpen: () => undefined,
				Settled: () => undefined,
				Updated: ({ reason, value }) =>
					reason === "item-press"
						? CommandPaletteMessage.PickedEntry({ searchText: value })
						: CommandPaletteMessage.ChangedQuery({ query: value }),
			},
			view: (palette) =>
				h.div.class("icons-palette").children(
					h.div.class("icons-palette__query").children(
						SvgIcon(h, "search"),
						palette.input(
							h.input.ref(QueryField).attrs({
								"aria-label": "Type a command or collection",
								placeholder: "Type a command or collection",
							}),
						),
					),
					palette.empty(h.div.class("icons-palette__empty")).children("No matching command."),
					palette.list(h.div.class("icons-palette__list").attr("aria-label", "Commands")).children(
						palette.groups.map(({ items, key: group = "" }) =>
							palette
								.group({ element: h.div.class("icons-palette__group"), group })
								.key(group)
								.children(
									palette
										.groupLabel({ element: h.div.class("icons-palette__heading"), group })
										.children(group),
									items.map(({ value: id }) => {
										const { hint, isChecked, name } = byId.get(id)!;
										return palette
											.item({ element: h.div.class("icons-palette__entry"), value: id })
											.children(
												isChecked !== undefined &&
													SvgIcon(h, "check", "icons-palette__check").attr(
														"data-checked",
														`${isChecked}`,
													),
												name,
												isChecked && h.span.class("sr-only").children(", active filter"),
												hint && h.span.class("icons-palette__hint").children(hint),
											);
									}),
								),
						),
					),
					h.p.class("icons-palette__keys").children(
						h.span.class("icons-palette__keys-label").children("In the icon grid"),
						GRID_KEYS.map(({ does, keys }) => h.span(...keys.map((key) => h.kbd(key)), ` ${does}`)),
					),
				),
		});
	},
});
