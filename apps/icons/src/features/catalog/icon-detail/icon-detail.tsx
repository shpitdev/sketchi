import { Array as Arr } from "effect";
import { type IconRecipe } from "@sketchi/drawing";
import { Icon } from "@sketchi/ui/components/icon";
import { useRef } from "react";
import { Dialog as Modal } from "radix-ui";

import { formatCollectionLabel, type SketchiIcon } from "@sketchi/icon-catalog";

import { IconMark } from "../../../components/icon-mark/icon-mark";
import { DrawnIcon } from "../../../components/drawn-icon/drawn-icon";
import { NamesToggle } from "../../../components/names-toggle/names-toggle";
import { PreviewToggle } from "../../../components/preview-toggle/preview-toggle";

function formatBytes(bytes: number): string {
	if (bytes < 1024) {
		return `${bytes} B`;
	}
	return `${(bytes / 1024).toFixed(1)} KB`;
}

export type IconDetailAction =
	| "copy-data-uri"
	| "copy-excalidraw"
	| "copy-jsx"
	| "copy-svg"
	| "copy-url"
	| "download";

export interface IconDetailProps {
	readonly busyAction?: IconDetailAction;
	/** The mark's hand-drawn version, shown beside the SVG when it has one. */
	readonly drawing?: IconRecipe;
	readonly icon: SketchiIcon;
	/** Write the name under the drawing, and copy it that way. */
	readonly named?: boolean;
	readonly onAction?: (action: IconDetailAction, icon: SketchiIcon) => void;
	readonly onClose?: () => void;
	readonly onNamedChange?: (named: boolean) => void;
	readonly onPreviewModeChange?: (mode: "dark" | "light") => void;
	readonly permanentUrl: string;
	readonly previewMode?: "dark" | "light";
	readonly returnFocusTo?: HTMLElement | null;
}

const actionLabels: Readonly<Record<IconDetailAction, string>> = {
	"copy-data-uri": "Copy data URI",
	"copy-excalidraw": "Copy for Excalidraw",
	"copy-jsx": "Copy JSX",
	"copy-svg": "Copy SVG",
	"copy-url": "Copy URL",
	download: "Download SVG",
};

const detailActions: readonly IconDetailAction[] = [
	"copy-svg",
	"copy-url",
	"copy-jsx",
	"copy-data-uri",
	"download",
];

export function IconDetail({
	busyAction,
	drawing,
	icon,
	named = false,
	onAction,
	onClose,
	onNamedChange,
	onPreviewModeChange,
	permanentUrl,
	previewMode = "light",
	returnFocusTo,
}: IconDetailProps) {
	const closeButtonRef = useRef<HTMLButtonElement>(null);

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
							<p className="icon-detail__collection">{formatCollectionLabel(icon.collection)}</p>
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

					{drawing ? (
						<div className="icon-detail__previews">
							<figure className="icon-detail__figure">
								<div className="icon-detail__preview" data-preview={previewMode}>
									<IconMark alt={`${icon.name} SVG`} icon={icon} surface={previewMode} />
								</div>
								<figcaption>SVG</figcaption>
							</figure>
							<figure className="icon-detail__figure">
								<div className="icon-detail__preview" data-preview={previewMode}>
									<DrawnIcon
										className="icon-detail__drawing"
										label={`${icon.name} hand-drawn`}
										name={named ? icon.name : undefined}
										previewMode={previewMode}
										recipe={drawing}
									/>
								</div>
								<figcaption>Hand-drawn</figcaption>
							</figure>
						</div>
					) : (
						<div className="icon-detail__preview" data-preview={previewMode}>
							<IconMark alt={`${icon.name} preview`} icon={icon} surface={previewMode} />
						</div>
					)}

					<div className="icon-detail__preview-row">
						{drawing ? (
							<NamesToggle onChange={(next) => onNamedChange?.(next)} value={named} />
						) : null}
						<PreviewToggle onChange={(mode) => onPreviewModeChange?.(mode)} value={previewMode} />
					</div>

					<dl className="icon-detail__meta">
						<div>
							<dt>Dimensions</dt>
							<dd>
								{icon.viewBox.width} × {icon.viewBox.height}
							</dd>
						</div>
						<div>
							<dt>File size</dt>
							<dd>{formatBytes(icon.bytes)}</dd>
						</div>
						{icon.variant ? (
							<div>
								<dt>Style</dt>
								<dd>{icon.variant === "text" ? "Wordmark" : icon.variant}</dd>
							</div>
						) : null}
					</dl>

					<div className="icon-detail__url">
						<span>Permanent SVG URL</span>
						<code>{permanentUrl}</code>
					</div>

					<div className="icon-detail__actions">
						{Arr.map(
							drawing ? [...detailActions, "copy-excalidraw" as const] : detailActions,
							(action) => (
								<button
									className={action === "copy-svg" ? "is-primary" : undefined}
									disabled={busyAction !== undefined}
									key={action}
									onClick={() => onAction?.(action, icon)}
									type="button"
								>
									{busyAction === action ? "Working" : actionLabels[action]}
								</button>
							),
						)}
					</div>

					{icon.aliases.length ? (
						<p className="icon-detail__aliases">Also found by: {Arr.join(icon.aliases, ", ")}</p>
					) : null}
				</aside>
			</Modal.Content>
		</Modal.Root>
	);
}
