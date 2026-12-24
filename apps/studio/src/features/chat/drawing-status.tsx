import { isFamilyInvalidStatus } from "@sketchi/diagrams/family-registry";
import { useState } from "react";

import type { DrawingVersion, FailedDrawing } from "./build-result";
import type { DiagramChange } from "./diagram-changes";

const CHANGES_SHOWN = 6;

const CHANGE_MARKS = {
	added: { mark: "+", name: "Added" },
	removed: { mark: "−", name: "Removed" },
	changed: { mark: "~", name: "Changed" },
} as const satisfies Record<DiagramChange["kind"], { mark: string; name: string }>;

function ChangeList({ changes }: { changes: readonly DiagramChange[] }) {
	const [showsAll, setShowsAll] = useState(false);
	const shown = showsAll ? changes : changes.slice(0, CHANGES_SHOWN);
	return (
		<>
			<ul className="studio__changes">
				{shown.map(({ kind, text }, index) => (
					<li data-kind={kind} key={`${kind}-${text}-${index}`}>
						<span aria-hidden="true">{CHANGE_MARKS[kind].mark}</span>
						<span className="sr-only">{CHANGE_MARKS[kind].name}</span>
						<span>{text}</span>
					</li>
				))}
			</ul>
			{changes.length > shown.length ? (
				<button className="studio__changes-more" onClick={() => setShowsAll(true)} type="button">
					{changes.length - shown.length} more
				</button>
			) : null}
		</>
	);
}

export function VersionCard({
	isShown,
	onShow,
	version,
}: {
	isShown: boolean;
	onShow: () => void;
	version: DrawingVersion;
}) {
	const { changes, number, title } = version;
	return (
		<div className="studio__version" data-shown={isShown || undefined}>
			<button
				aria-pressed={isShown}
				className="studio__version-show"
				onClick={onShow}
				type="button"
			>
				Version {number}
				<span className="studio__version-state">{isShown ? "On canvas" : "Show"}</span>
			</button>
			{changes === undefined ? (
				<p className="studio__version-title">{title}</p>
			) : changes.length > 0 ? (
				<ChangeList changes={changes} />
			) : (
				<p className="studio__version-title">Nothing visible changed.</p>
			)}
		</div>
	);
}

export function DrawingProgress({
	incomingParts,
	isChange,
	noun,
}: {
	incomingParts: readonly string[];
	isChange: boolean;
	noun: string;
}) {
	const latest = incomingParts.at(-1);
	return (
		<p className="studio__progress">
			<span className="studio__progress-verb">
				{isChange ? `Changing your ${noun}` : `Drawing your ${noun}`}
			</span>
			{latest ? <span className="studio__progress-part">{latest}</span> : null}
		</p>
	);
}

export function FailedDrawingNote({ failure }: { failure: FailedDrawing }) {
	const { hint, message } = failureCopy(failure);
	return (
		<div className="studio__failure">
			<p>{message}</p>
			<small>{hint}</small>
		</div>
	);
}

function failureCopy(status: FailedDrawing): { hint: string; message: string } {
	if (isFamilyInvalidStatus(status)) {
		return {
			message: "This draft needs a clearer structure before it can be drawn.",
			hint: "Clarify the steps or simplify the connections, then try again.",
		};
	}
	switch (status) {
		case "stopped":
			return {
				message: "Stopped before the drawing was finished.",
				hint: "Ask again whenever you're ready.",
			};
		case "invalid_input":
			return {
				message: "I couldn’t understand part of that diagram request.",
				hint: "Describe the main steps and how they connect, then try again.",
			};
		case "quality_failed":
			return {
				message: "This draft needs another pass before it is ready.",
				hint: "Ask Sketchi to simplify the flow or try a shorter description.",
			};
		case "limit_exceeded":
			return {
				message: "This diagram is too large to draw on one canvas.",
				hint: "Split it into smaller diagrams.",
			};
		case "render_failed":
			return {
				message: "The diagram could not be drawn this time.",
				hint: "Try again, or ask for a simpler version.",
			};
		case "export_failed":
			return {
				message: "The diagram was drawn, but its downloads are not ready.",
				hint: "Try generating the diagram again.",
			};
		case "storage_failed":
			return {
				message: "The diagram could not be saved this time.",
				hint: "Try again in a moment.",
			};
	}
}
