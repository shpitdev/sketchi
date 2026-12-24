import { useAtomValue } from "@effect/atom-react";
import { Array as Arr, DateTime, Option } from "effect";
import { Icon } from "@sketchi/ui/components/icon";
import { useRef } from "react";
import * as Modal from "@radix-ui/react-dialog";

import type { CommunityIconEntry } from "./entry";
import { drawnNames } from "../browser/drawn-names";
import { previewMode } from "../browser/preview-mode";
import { DrawnIcon } from "../../components/drawn-icon";
import { NamesToggle } from "../../components/names-toggle";
import { PreviewToggle } from "../../components/preview-toggle";

export type CommunityDetailAction = "copy-excalidraw" | "copy-slug" | "download";

const actions: readonly { readonly action: CommunityDetailAction; readonly label: string }[] = [
	{ action: "copy-excalidraw", label: "Copy for Excalidraw" },
	{ action: "copy-slug", label: "Copy slug" },
	{ action: "download", label: "Download .excalidrawlib" },
];

export function CommunityDetail({
	icon,
	onAction,
	onClose,
	returnFocusTo,
}: {
	readonly icon: CommunityIconEntry;
	readonly onAction: (action: CommunityDetailAction, icon: CommunityIconEntry) => void;
	readonly onClose: () => void;
	readonly returnFocusTo: HTMLElement | null;
}) {
	const named = useAtomValue(drawnNames);
	const preview = useAtomValue(previewMode);
	const closeButtonRef = useRef<HTMLButtonElement>(null);

	const published = DateTime.make(icon.createdAt);

	return (
		<Modal.Root
			open
			onOpenChange={(open) => {
				if (!open) onClose?.();
			}}
		>
			<Modal.Content
				asChild
				aria-describedby={undefined}
				aria-labelledby={undefined}
				onOpenAutoFocus={(event) => {
					event.preventDefault();
					closeButtonRef.current?.focus();
				}}
				onCloseAutoFocus={(event) => {
					event.preventDefault();
					if (returnFocusTo?.isConnected) returnFocusTo.focus();
				}}
			>
				<aside
					aria-label={`${icon.name} details`}
					aria-modal="true"
					className="icon-detail"
					role="dialog"
				>
					<header className="icon-detail__head">
						<div>
							<Modal.Title asChild>
								<h2>{icon.name}</h2>
							</Modal.Title>
							{Option.isNone(published) ? null : (
								<p className="icon-detail__collection">
									<time dateTime={icon.createdAt}>
										{DateTime.formatLocal(published.value, { dateStyle: "medium" })}
									</time>
								</p>
							)}
						</div>
						<button
							aria-label="Close icon details"
							className="icon-detail__close"
							onClick={onClose}
							ref={closeButtonRef}
							title="Close"
							type="button"
						>
							<Icon name="x" aria-hidden="true" />
						</button>
					</header>

					<div className="icon-detail__preview" data-preview={preview}>
						<DrawnIcon
							className="community-detail__drawing"
							accessibleName={`${icon.name} preview`}
							name={named ? icon.name : undefined}
							recipe={icon.recipe}
						/>
					</div>

					<div className="icon-detail__preview-row">
						<NamesToggle />
						<PreviewToggle />
					</div>

					<div className="icon-detail__url">
						<span>Diagram icon slug</span>
						<code>{icon.slug}</code>
					</div>

					<div className="icon-detail__actions">
						{Arr.map(actions, ({ action, label }) => (
							<button
								className={action === "copy-excalidraw" ? "is-primary" : undefined}
								key={action}
								onClick={() => onAction(action, icon)}
								type="button"
							>
								{label}
							</button>
						))}
					</div>
				</aside>
			</Modal.Content>
		</Modal.Root>
	);
}
