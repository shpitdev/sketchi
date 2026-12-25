import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Tooltip } from "effect/ui/kit";

import { GitHubMark, SketchiWordmark } from "@sketchi/ui/components/brand-marks";
import { SvgIcon } from "../components/svg-icon";
import { shortcutLabel } from "../features/browser/modifier-key";
import { REPO_URL, SKETCHI_WEB_HOME_URL } from "../shared/site";
import { PageRoute } from "./page-route";

const COMMANDS_ID = "header-commands";
const DOCS_ID = "header-docs";
const GITHUB_ID = "header-github";

const SiteHeaderMessage = UiSchema.TaggedEnum({
	ClickedCommands: {},
	RequestedTip: { triggerId: Schema.NullOr(Schema.String) },
	RequestedTipClose: {},
});
type SiteHeaderMessage = typeof SiteHeaderMessage.Type;

const SiteHeaderEvents = UiSchema.TaggedEnum({ RequestedCommands: {} });

const tipContent = (h: Html.H<SiteHeaderMessage>, triggerId: string | null) => {
	if (triggerId === COMMANDS_ID)
		return ["Commands ", h.kbd.class("icons-command-trigger__keys").children(shortcutLabel("K"))];
	if (triggerId === DOCS_ID) return "Docs";
	if (triggerId === GITHUB_ID) return "GitHub";
	return null;
};

export const SiteHeader = Html.component({
	name: "SiteHeader",
	props: Schema.Struct({
		section: Schema.NullOr(Schema.Literals(["catalog", "community"])),
		hasCommands: Schema.Boolean,
	}),
	model: Schema.Struct({ isTipOpen: Schema.Boolean, tipTriggerId: Schema.NullOr(Schema.String) }),
	message: SiteHeaderMessage,
	events: SiteHeaderEvents,
	restore: false,
}).make({
	init: () => ({ isTipOpen: false, tipTriggerId: null }),
	update: {
		ClickedCommands: ($) =>
			$.evolve({ isTipOpen: false }).emit(SiteHeaderEvents.RequestedCommands()),
		RequestedTip: (_, { triggerId }) => ({ isTipOpen: true, tipTriggerId: triggerId }),
		RequestedTipClose: ($) => $.evolve({ isTipOpen: false }),
	},
	view: (h, model) => {
		const { hasCommands, section } = h.props;
		const currentPage = (isCurrent: boolean) => (isCurrent ? "page" : undefined);
		return Tooltip(h, {
			props: { delay: 0, open: model.isTipOpen, sideOffset: 16, triggerId: model.tipTriggerId },
			onEmit: {
				RequestedOpen: ({ triggerId }) => SiteHeaderMessage.RequestedTip({ triggerId }),
				RequestedClose: () => SiteHeaderMessage.RequestedTipClose(),
			},
			view: (tooltip) =>
				h.header.class("icons-header").children(
					h.div.class("icons-shell icons-header__inner").children(
						h.a
							.class("icons-brand")
							.attrs({ "aria-label": "Sketchi home", href: SKETCHI_WEB_HOME_URL })
							.children(
								h.span
									.class("icons-brand__tile")
									.children(h.img.attrs({ alt: "", height: "30", src: "/icon.svg", width: "30" })),
								SketchiWordmark(h),
							),
						h.nav
							.class("icons-sets")
							.attr("aria-label", "Icon sets")
							.children(
								h.a
									.attrs({
										"aria-current": currentPage(section === "catalog"),
										href: PageRoute.Catalog.href(),
									})
									.children("Catalog"),
								h.a
									.attrs({
										"aria-current": currentPage(section === "community"),
										href: PageRoute.Community.href(),
									})
									.children("Community"),
							),
						h.div.class("icons-header__actions").children(
							hasCommands &&
								tooltip
									.trigger(
										h.button
											.id(COMMANDS_ID)
											.class("icons-command-trigger")
											.attrs({
												"aria-haspopup": "dialog",
												"aria-keyshortcuts": "Control+K Meta+K",
												"aria-label": "Commands",
												type: "button",
											})
											.on("click", SiteHeaderMessage.ClickedCommands()),
									)
									.children(SvgIcon(h, "command", "icons-command-trigger__icon")),
							tooltip
								.trigger(
									h.a
										.id(DOCS_ID)
										.class("icons-header__link")
										.attrs({ "aria-label": "Docs", href: `${SKETCHI_WEB_HOME_URL}/docs` }),
								)
								.children(SvgIcon(h, "book-open")),
							tooltip
								.trigger(
									h.a.id(GITHUB_ID).class("icons-header__link").attrs({
										"aria-label": "Sketchi on GitHub",
										href: REPO_URL,
										rel: "noreferrer",
										target: "_blank",
									}),
								)
								.children(GitHubMark(h)),
							tooltip
								.positioner(h.div.class("icons-tooltip-positioner"))
								.children(
									tooltip
										.popup(h.div.class("icons-tooltip"))
										.children(
											tooltip.arrow(h.div.class("icons-tooltip__arrow")),
											tipContent(h, model.tipTriggerId),
										),
								),
						),
					),
				),
		});
	},
});
