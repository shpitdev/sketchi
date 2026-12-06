import { Array as Arr } from "effect";
import { TooltipProvider } from "@sketchi/ui/components/tooltip";
import { useCallback, useState } from "react";

import type { PackExcalidrawState } from "./publication";
import { iconCount, type PackIcon, type PackSummary } from "./packs";
import { useAtomValue } from "@effect/atom-react";
import { useExportFeedback } from "../browser/feedback";
import { loadExcalidrawExport, preloadExcalidrawExport } from "../export/load-excalidraw-export";
import { drawnNames } from "../browser/drawn-names";
import { previewMode } from "../browser/preview-mode";
import { useLoadOnScroll } from "../browser/use-load-on-scroll";
import { DrawnIcon } from "../../components/drawn-icon";
import { IconsChrome } from "../../components/icons-chrome";
import { NamesToggle } from "../../components/names-toggle";
import { PreviewToggle } from "../../components/preview-toggle";
import { PackActions } from "./pack-actions";
import { PackPublishDialog } from "./pack-publish-dialog";
import { usePackPublishing } from "./use-pack-publishing";

const PAGE_SIZE = 96;

type LoadStatus = "error" | "loading" | "ready";

export interface PackPageProps {
	readonly errorMessage?: string;
	readonly excalidraw?: PackExcalidrawState;
	/** The pack's drawn marks, once the catalog has loaded. */
	readonly icons?: readonly PackIcon[];
	readonly onRetry?: () => void;
	readonly pack: PackSummary;
	readonly status: LoadStatus;
}

/**
 * One pack: every drawing in it with its product name, and the pack's actions.
 * "Names" writes each name under its drawing in the tiles, the copies and the
 * download; Excalidraw's collection only has the plain library.
 */
export function PackPage({
	errorMessage,
	excalidraw,
	icons = [],
	onRetry,
	pack,
	status,
}: PackPageProps) {
	const preview = useAtomValue(previewMode);
	const named = useAtomValue(drawnNames);
	const publishing = usePackPublishing(excalidraw ? { [pack.id]: excalidraw } : {});
	const [shown, setShown] = useState(PAGE_SIZE);
	const { copiedSlug, notice, copy } = useExportFeedback();
	const showMore = useCallback(() => setShown((count) => count + PAGE_SIZE), []);
	const sentinel = useLoadOnScroll<HTMLDivElement>(
		status === "ready" && shown < icons.length ? shown : undefined,
		showMore,
	);

	// The clipboard write starts inside the click while the export code loads.
	const copyForExcalidraw = (icon: PackIcon) =>
		copy(
			loadExcalidrawExport().then(({ excalidrawClipboard }) =>
				excalidrawClipboard(icon, "catalog", { named }),
			),
			{
				slug: icon.slug,
				done: `${icon.name} copied. Paste it into Excalidraw.`,
				failed: `Could not copy ${icon.name}. Try again.`,
			},
		);

	return (
		<TooltipProvider>
			{/* The first pointer or focus on the page fetches the export code, so a copy never waits on it. */}
			<div
				className="icons-product"
				onFocus={preloadExcalidrawExport}
				onPointerOver={preloadExcalidrawExport}
			>
				<IconsChrome detailOpen={false}>
					<main className="icons-main">
						<div className="icons-shell">
							<div className="pack-hero">
								<div className="pack-hero__heading">
									<h1 className="pack-hero__title" id="pack-title">
										{pack.name}
									</h1>
									<p className="pack-hero__count">
										{iconCount(status === "ready" ? icons.length : pack.count)}
									</p>
								</div>
								<PackActions
									describedBy="pack-title"
									excalidraw={named ? undefined : publishing.states[pack.id]}
									named={named}
									onPublish={() => publishing.open(pack.id)}
									pack={pack}
									size="large"
								/>
								<div className="pack-hero__view">
									<NamesToggle />
									<PreviewToggle />
								</div>
							</div>

							{status === "loading" ? (
								<section className="icons-loading" aria-label="Loading icons" role="status">
									{Array.from({ length: 12 }, (_, index) => (
										<span className="icons-loading__tile" key={index} />
									))}
									<span className="sr-only">Loading icons</span>
								</section>
							) : null}

							{status === "error" ? (
								<section className="icons-state" role="alert">
									<h2>Could not load the icons</h2>
									<p>{errorMessage ?? "Check your connection and try again."}</p>
									{onRetry ? (
										<button onClick={onRetry} type="button">
											Try again
										</button>
									) : null}
								</section>
							) : null}

							{status === "ready" ? (
								<section aria-labelledby="pack-title" className="icons-grid">
									{Arr.map(icons.slice(0, shown), (icon) => (
										<article className="icon-card" key={icon.slug}>
											<button
												aria-label={`Copy ${icon.name} for Excalidraw`}
												className="icon-card__copy"
												onClick={() => copyForExcalidraw(icon)}
												type="button"
											>
												<span className="icon-card__preview" data-preview={preview}>
													<DrawnIcon
														className="icon-card__drawing"
														name={named ? icon.name : undefined}
														recipe={icon.recipe}
													/>
													<span className="icon-card__copy-cue">
														{copiedSlug === icon.slug ? "Copied" : "Copy"}
													</span>
												</span>
												{/* Named, the tile already writes the name. */}
												{named ? null : <span className="icon-card__name">{icon.name}</span>}
											</button>
										</article>
									))}
								</section>
							) : null}
							<div aria-hidden="true" className="icons-scroll-sentinel" ref={sentinel} />
						</div>
					</main>
				</IconsChrome>

				{publishing.publishing ? (
					<PackPublishDialog
						onClose={publishing.close}
						onPublished={(result) => publishing.published(pack.id, result)}
						pack={pack}
					/>
				) : null}

				<div aria-live="polite" aria-atomic="true" className="icons-toast" role="status">
					{notice}
				</div>
			</div>
		</TooltipProvider>
	);
}
