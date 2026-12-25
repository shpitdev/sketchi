import { Effect, Schema } from "effect";
import { Command, Component, UiSchema } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";

import { PageRoute } from "@/app/page-route";
import { SvgIcon } from "@/components/svg-icon";
import { artifactFileUrls } from "../artifacts/artifact-review";
import { DownloadSvg } from "../artifacts/download-svg";

const MENU_ID = "drawing-downloads";
const TRIGGER_ID = "drawing-downloads-trigger";
const SvgItem = Html.ref("SvgItem", "button");
const FileItem = Html.ref("FileItem", "a");
const FILE_NAMES = ["SVG image", "Excalidraw file", "JSON"] as const;

const DrawingActionsMessage = UiSchema.TaggedEnum({
	ClickedShare: {},
	ClickedSvg: {},
	CopiedLink: { artifactId: Schema.String },
	FailedCopy: { artifactId: Schema.String, url: Schema.String },
	FailedSvg: { artifactId: Schema.String, problem: Schema.String },
	LeftMenu: {},
	MovedInMenu: { index: Schema.Number },
	ToggledMenu: { isOpen: Schema.Boolean },
});

/** What a key does in the menu from the item at `index`: the arrows, and the first letter of a name. */
function menuKey(index: number, key: string) {
	if (key === "Tab") return DrawingActionsMessage.LeftMenu();
	const last = FILE_NAMES.length - 1;
	const target =
		{
			ArrowDown: Math.min(index + 1, last),
			ArrowUp: Math.max(index - 1, 0),
			End: last,
			Home: 0,
		}[key] ?? FILE_NAMES.findIndex((name) => name[0]?.toLowerCase() === key.toLowerCase());
	return target === -1 ? undefined : DrawingActionsMessage.MovedInMenu({ index: target });
}

const CopyLink = Command.make(
	"CopyLink",
	{ args: { artifactId: Schema.String } },
	({ artifactId }) => {
		const url = new URL(PageRoute.Artifact.href({ params: { artifactId } }), location.origin).href;
		return Effect.tryPromise(() => navigator.clipboard.writeText(url)).pipe(
			Effect.match({
				onFailure: () => DrawingActionsMessage.FailedCopy({ artifactId, url }),
				onSuccess: () => DrawingActionsMessage.CopiedLink({ artifactId }),
			}),
		);
	},
);

/** Opens, shares and downloads the version on the canvas. */
export const DrawingActions = Html.component({
	name: "DrawingActions",
	props: Schema.Struct({ artifactId: Schema.String }),
	model: Schema.Struct({
		/** The artifact whose link was copied last. */
		copiedId: Schema.NullOr(Schema.String),
		isMenuOpen: Schema.Boolean,
		/** What went wrong last, and for which artifact. */
		problem: Schema.NullOr(Schema.Struct({ artifactId: Schema.String, text: Schema.String })),
	}),
	message: DrawingActionsMessage,
}).make({
	init: () => ({ copiedId: null, isMenuOpen: false, problem: null }),
	update: {
		ClickedShare: ($) =>
			$.evolve({ problem: null }).run(CopyLink.make({ artifactId: $.props.artifactId })),
		CopiedLink: ($, { artifactId }) => $.evolve({ copiedId: artifactId }),
		FailedCopy: ($, { artifactId, url }) =>
			$.evolve({ problem: { artifactId, text: `Copy this link: ${url}` } }),
		ClickedSvg: ($) => {
			const { artifactId } = $.props;
			return $.evolve({ isMenuOpen: false, problem: null }).run(
				DownloadSvg.make({ artifactId }).pipe(
					Command.match({
						onFailure: ({ message }) =>
							DrawingActionsMessage.FailedSvg({ artifactId, problem: message }),
						onSuccess: () => Component.noop,
					}),
				),
			);
		},
		FailedSvg: ($, { artifactId, problem }) => $.evolve({ problem: { artifactId, text: problem } }),
		LeftMenu: ($) => $.evolve({ isMenuOpen: false }),
		MovedInMenu: ($, { index }) =>
			$.run(
				index === 0
					? HtmlCommand.focus(SvgItem, () => Component.noop)
					: HtmlCommand.focus(FileItem.at(index), () => Component.noop),
			),
		ToggledMenu: ($, { isOpen }) => $.evolve({ isMenuOpen: isOpen }),
	},
	view: (h, { copiedId, isMenuOpen, problem }) => {
		const { artifactId } = h.props;
		const files = artifactFileUrls(artifactId);
		const onKey =
			(index: number) =>
			({ alt, ctrl, key, meta }: Html.KeyPayload) =>
				alt || ctrl || meta ? undefined : menuKey(index, key);
		return h.div.class("studio__actions").children(
			h.p
				.class("studio__actions-note")
				.attr("role", "status")
				.children(
					problem?.artifactId === artifactId
						? problem.text
						: copiedId === artifactId && "Link copied. Anyone with it can view this version.",
				),
			h.a
				.class("studio__button studio__button--primary")
				.attr("href", PageRoute.ArtifactEdit.href({ params: { artifactId } }))
				.children(SvgIcon(h, "edit"), "Edit"),
			h.button
				.class("studio__button studio__button--outline")
				.attr("type", "button")
				.on("click", DrawingActionsMessage.ClickedShare())
				.children(SvgIcon(h, "copy"), "Share"),
			h.button
				.id(TRIGGER_ID)
				.class("studio__button studio__button--outline")
				.attrs({ "aria-haspopup": "menu", popovertarget: MENU_ID, type: "button" })
				.disabled(h.isRunning(DownloadSvg))
				.children(SvgIcon(h, "download"), "Download", SvgIcon(h, "chevron-down")),
			h.div
				.id(MENU_ID)
				.class("studio__menu")
				.attrs({ "aria-labelledby": TRIGGER_ID, role: "menu" })
				.popover("auto", isMenuOpen)
				.on("toggle", ({ open }) => DrawingActionsMessage.ToggledMenu({ isOpen: open }))
				.children(
					h.button
						.ref(SvgItem)
						.attrs({ autofocus: "", role: "menuitem", tabindex: "-1", type: "button" })
						.on("click", DrawingActionsMessage.ClickedSvg())
						.on("keydown", onKey(0), { preventDefault: true })
						.children(FILE_NAMES[0]),
					h.a
						.ref(FileItem.at(1))
						.attrs({
							download: `${artifactId}.excalidraw`,
							href: files.drawing,
							role: "menuitem",
							tabindex: "-1",
						})
						.on("click", DrawingActionsMessage.LeftMenu())
						.on("keydown", onKey(1), { preventDefault: true })
						.children(FILE_NAMES[1]),
					h.a
						.ref(FileItem.at(2))
						.attrs({
							download: `${artifactId}.json`,
							href: files.scene,
							role: "menuitem",
							tabindex: "-1",
						})
						.on("click", DrawingActionsMessage.LeftMenu())
						.on("keydown", onKey(2), { preventDefault: true })
						.children(FILE_NAMES[2]),
				),
		);
	},
});
