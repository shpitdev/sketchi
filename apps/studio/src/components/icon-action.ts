import type { Html } from "effect/ui/html";

import { SvgIcon, type SvgIconName } from "./svg-icon";

interface IconActionLook {
	readonly icon: SvgIconName;
	readonly isPrimary?: boolean;
	readonly label: string;
}

const actionClass = (isPrimary = false) =>
	`studio__icon-action${isPrimary ? " studio__icon-action--primary" : ""}`;

export const IconLink = <M>(
	h: Html.H<M>,
	{ href, icon, isPrimary, label }: IconActionLook & { readonly href: string },
) =>
	h.a
		.class(actionClass(isPrimary))
		.attrs({ "aria-label": label, "data-tooltip": label, href })
		.children(SvgIcon(h, icon, 20));

export const IconButton = <M>(h: Html.H<M>, { icon, isPrimary, label }: IconActionLook) =>
	h.button
		.class(actionClass(isPrimary))
		.attrs({ "aria-label": label, "data-tooltip": label, type: "button" })
		.children(SvgIcon(h, icon, 20));

/** An icon button that also shows its name. */
export const LabelledIconButton = <M>(h: Html.H<M>, { icon, isPrimary, label }: IconActionLook) =>
	h.button
		.class(actionClass(isPrimary), "studio__icon-action--labelled")
		.attr("type", "button")
		.children(SvgIcon(h, icon, 20), h.span.class("studio__icon-action-label").children(label));
