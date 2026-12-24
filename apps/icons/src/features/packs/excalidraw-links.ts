import type { Html } from "effect/ui/html";

import { ExcalidrawGlyph, GitHubGlyph } from "./brand-glyphs";
import type { PackPullRequest } from "./publication";

const STATE_LABELS = { closed: "Closed", merged: "Merged", open: "Open" } as const;

interface LinkContext {
	/** The pack's heading. A compact link shows little more than its glyph. */
	readonly describedBy?: string;
	readonly isCompact: boolean;
}

export const AddToExcalidrawLink = <M>(
	h: Html.H<M>,
	{ describedBy, href, isCompact }: LinkContext & { readonly href: string },
) =>
	h.a
		.attrs({
			"aria-describedby": describedBy,
			"aria-label": isCompact ? "Add to Excalidraw" : undefined,
			href,
			rel: "noopener noreferrer",
			target: "_blank",
			title: isCompact ? "Add to Excalidraw" : undefined,
		})
		.children(ExcalidrawGlyph(h), h.span(isCompact ? "Add" : "Add to Excalidraw"));

export const PullRequestLink = <M>(
	h: Html.H<M>,
	{
		describedBy,
		isCompact,
		pullRequest: { state, url },
	}: LinkContext & { readonly pullRequest: PackPullRequest },
) => {
	const label = state && STATE_LABELS[state];
	const name = label ? `Pull request, ${label.toLowerCase()}` : "Pull request";
	return h.a
		.class("pack-actions__pull-request")
		.attrs({
			"aria-describedby": describedBy,
			"aria-label": name,
			"data-compact": isCompact ? "true" : undefined,
			"data-state": state,
			href: url,
			rel: "noopener noreferrer",
			target: "_blank",
			title: isCompact ? name : undefined,
		})
		.children(
			GitHubGlyph(h),
			isCompact
				? label && h.span.class("pack-actions__state-dot").attr("aria-hidden", "true")
				: [h.span("Pull request"), label && h.span.class("pack-actions__state").children(label)],
		);
};
