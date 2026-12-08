import { String as Str } from "effect";
import { Icon } from "@sketchi/ui/components/icon";

import type { PackExcalidrawState, PackPullRequest } from "./publication";
import { packLibraryFileName, packLibraryPath, type PackSummary } from "./packs";
import { ExcalidrawGlyph, GitHubGlyph } from "./brand-glyphs";

const STATE_LABELS = { open: "Open", merged: "Merged", closed: "Closed" } as const;

export function AddToExcalidrawLink({
	className,
	compact = false,
	describedBy,
	href,
}: {
	readonly className?: string;
	readonly compact?: boolean;
	readonly describedBy?: string | undefined;
	readonly href: string;
}) {
	return (
		<a
			aria-describedby={describedBy}
			aria-label={compact ? "Add to Excalidraw" : undefined}
			className={className}
			href={href}
			rel="noopener noreferrer"
			target="_blank"
			title={compact ? "Add to Excalidraw" : undefined}
		>
			<ExcalidrawGlyph />
			<span>{compact ? "Add" : "Add to Excalidraw"}</span>
		</a>
	);
}

export function PullRequestLink({
	compact = false,
	describedBy,
	pullRequest,
}: {
	readonly compact?: boolean;
	readonly describedBy?: string | undefined;
	readonly pullRequest: PackPullRequest;
}) {
	const state = pullRequest.state ? STATE_LABELS[pullRequest.state] : undefined;
	const name = state ? `Pull request, ${Str.toLowerCase(state)}` : "Pull request";
	return (
		<a
			aria-describedby={describedBy}
			aria-label={name}
			className="pack-actions__pull-request"
			data-compact={compact ? "true" : undefined}
			data-state={pullRequest.state}
			href={pullRequest.url}
			rel="noopener noreferrer"
			target="_blank"
			title={compact ? name : undefined}
		>
			<GitHubGlyph />
			{compact ? (
				state ? (
					<span aria-hidden="true" className="pack-actions__state-dot" />
				) : null
			) : (
				<>
					<span>Pull request</span>
					{state ? <span className="pack-actions__state">{state}</span> : null}
				</>
			)}
		</a>
	);
}

export function PackActions({
	describedBy,
	excalidraw,
	named = false,
	onPublish,
	pack,
	size = "compact",
}: {
	readonly describedBy?: string;
	readonly excalidraw?: PackExcalidrawState | undefined;
	readonly named?: boolean;
	readonly onPublish?: () => void;
	readonly pack: Pick<PackSummary, "id">;
	readonly size?: "compact" | "large";
}) {
	return (
		<div className="pack-actions" data-size={size}>
			<a
				aria-describedby={describedBy}
				className="pack-actions__primary"
				download={packLibraryFileName(pack.id, { named })}
				href={packLibraryPath(pack.id, { named })}
			>
				<Icon name="download" aria-hidden="true" />
				<span>{named ? "Download with names" : "Download"}</span>
			</a>
			{excalidraw?.installUrl ? (
				<AddToExcalidrawLink
					compact={size === "compact"}
					describedBy={describedBy}
					href={excalidraw.installUrl}
				/>
			) : null}
			{excalidraw?.pullRequest ? (
				<PullRequestLink
					compact={size === "compact"}
					describedBy={describedBy}
					pullRequest={excalidraw.pullRequest}
				/>
			) : null}
			{excalidraw?.publishable && onPublish ? (
				<button aria-describedby={describedBy} onClick={onPublish} type="button">
					<Icon name="upload" aria-hidden="true" />
					<span>Publish to Excalidraw</span>
				</button>
			) : null}
		</div>
	);
}
