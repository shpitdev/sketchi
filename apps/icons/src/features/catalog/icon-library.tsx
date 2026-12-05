import { Array as Arr, Record as Rec, String as Str } from "effect";
import { TooltipProvider } from "@sketchi/ui/components/tooltip";
import { useHotkeys, type UseHotkeyDefinition } from "@tanstack/react-hotkeys";
import { useNavigate } from "@tanstack/react-router";
import { useCallback, useContext, useRef } from "react";

import type { SketchiIcon } from "@sketchi/icon-catalog";
import { DRAWINGS_LIBRARY_PATH } from "./drawings";
import { PLAYGROUND_URL, REPO_URL, SKETCHI_WEB_HOME_URL } from "../../shared/site";
import type { PackShelfData } from "../packs/shelf";
import { permanentSvgUrl } from "./permanent-svg-url";
import { RegistryContext, useAtom, useAtomRefresh, useAtomValue } from "@effect/atom-react";
import { previewMode } from "../browser/preview-mode";
import { useLoadOnScroll } from "../browser/use-load-on-scroll";
import { useModifierLabel } from "../browser/use-modifier-label";
import {
	activeIndex as activeIndexAtom,
	allCollections,
	catalog,
	collectionMenuOpen,
	criteria,
	detail as detailAtom,
	detailIcon as detailIconAtom,
	filtered as filteredAtom,
	NO_ACTIVE_INDEX,
	PAGE_SIZE,
	paletteOpen,
	position,
	results as resultsAtom,
	selected,
	selection,
	view as viewAtom,
} from "./catalog-state";
import { manifestQuery } from "./queries";
import {
	applySelectionEvent,
	describeSelectionNotice,
	SELECTION_LIMIT,
	selectResultsLabel,
	type SelectionEvent,
} from "./selection";
import { IconCard } from "./icon-card";
import { IconDetail } from "./icon-detail";
import { NamesToggle } from "../../components/names-toggle";
import { PackShelf } from "../packs/pack-shelf";
import { CommandPalette, type IconCommand, type PaletteLink } from "./command-palette";
import { IconsChrome } from "../../components/icons-chrome";
import { IconToolbar } from "./icon-toolbar";
import { SelectionBar } from "./selection-bar";
import { useIconSources } from "./use-icon-sources";
import { ViewSwitch } from "./view-switch";

/**
 * Links, buttons and form controls, which keep their own arrow and Enter keys.
 * Hotkeys only leaves a checkbox its Space key, so the grid checks this itself.
 */
function isActionTarget(target: EventTarget | null): boolean {
	return (
		target instanceof HTMLElement &&
		target.closest("a, button, input, select, textarea, [contenteditable]") !== null
	);
}

const nonTextInputTypes = new Set(["button", "checkbox", "radio", "reset", "submit"]);

/**
 * Fields where Mod+A means "select this text". The selection checkboxes are
 * inputs too, but have no text, so selection shortcuts still apply there.
 */
function isTextEntry(target: EventTarget | null): boolean {
	if (!(target instanceof HTMLElement)) return false;
	if (target instanceof HTMLInputElement) return !nonTextInputTypes.has(target.type);
	return (
		target instanceof HTMLTextAreaElement ||
		target instanceof HTMLSelectElement ||
		target.isContentEditable
	);
}

/** The commands, if they currently apply. */
function commandsWhen(applies: boolean, ...commands: IconCommand[]): readonly IconCommand[] {
	return applies ? commands : [];
}

function plural(count: number, one: string, many: string): string {
	return `${count.toLocaleString()} ${count === 1 ? one : many}`;
}

/** The catalog page: its parts read the catalog atoms; this lays them out and owns the keyboard. */
export function IconLibrary({ packs }: { readonly packs?: PackShelfData }) {
	const registry = useContext(RegistryContext);
	const navigate = useNavigate();
	const { drawings, errorMessage, status } = useAtomValue(catalog);
	const retry = useAtomRefresh(manifestQuery);
	const [{ collections, query }, setCriteria] = useAtom(criteria);
	const view = useAtomValue(viewAtom);
	const hasDrawings = Rec.keys(drawings).length > 0;
	const results = useAtomValue(resultsAtom);
	const filtered = useAtomValue(filteredAtom);
	const [{ visibleCount }, setPosition] = useAtom(position);
	const activeIndex = useAtomValue(activeIndexAtom);
	const [paletteIsOpen, setPaletteOpen] = useAtom(paletteOpen);
	const menuOpen = useAtomValue(collectionMenuOpen);
	const detailIcon = useAtomValue(detailIconAtom);
	const [detail, setDetail] = useAtom(detailAtom);
	const [preview, setPreview] = useAtom(previewMode);
	const { capacityLeft, count: selectedCount, inResults } = useAtomValue(selection);
	const searchRef = useRef<HTMLInputElement>(null);
	const pendingCount = results.length - inResults;
	const allResultsSelected = results.length > 0 && pendingCount === 0;
	// Selecting the whole unfiltered library is never the point, so the
	// checkbox, its shortcut, and its command only appear once a search or
	// filter has narrowed things down, or when everything fits under the cap.
	const showSelectResults =
		status === "ready" && results.length > 0 && (filtered || results.length <= SELECTION_LIMIT);
	const canSelectResults = showSelectResults && pendingCount > 0 && capacityLeft > 0;
	// The grid's keys stand down whenever a dialog or menu owns the keyboard.
	const gridKeysActive = !detailIcon && !paletteIsOpen && !menuOpen;
	const closeDetail = () => setDetail(undefined);
	// Hydration-safe: the server renders "Ctrl", and Mac clients switch after.
	const modifierLabel = useModifierLabel();
	const showMoreResults = useCallback(
		() =>
			setPosition((current) => ({ ...current, visibleCount: current.visibleCount + PAGE_SIZE })),
		[setPosition],
	);
	const sentinel = useLoadOnScroll<HTMLDivElement>(
		status === "ready" && visibleCount < results.length ? visibleCount : undefined,
		showMoreResults,
	);

	const {
		busyDetailAction,
		busySelectionAction,
		copiedSlug,
		copyingSlug,
		copySvg,
		notice,
		runDetailAction,
		runSelectionAction,
		selectionProgress,
		showNotice,
	} = useIconSources();

	const clearCollections = () => setCriteria(allCollections);
	const clearFilters = () =>
		setCriteria((current) => ({ ...current, collections: new Set(), query: "" }));

	function moveActive(direction: -1 | 1) {
		if (!results.length) return;
		const next =
			activeIndex === NO_ACTIVE_INDEX
				? direction === 1
					? 0
					: results.length - 1
				: (activeIndex + direction + results.length) % results.length;
		setPosition((current) => ({
			highlightedIndex: next,
			visibleCount: Math.max(current.visibleCount, next + 1),
		}));
		const slug = results[next]?.slug;
		if (!slug) return;
		requestAnimationFrame(() => {
			document.getElementById(`icon-result-${slug}`)?.scrollIntoView?.({ block: "nearest" });
		});
	}

	// The store reports what an event did as data; the handler that caused it
	// announces it, so no selection update fires a side effect mid-update.
	const dispatchSelection = useCallback(
		(event: SelectionEvent) => {
			const next = applySelectionEvent(registry.get(selected), event);
			registry.set(selected, next.slugs);
			if (next.notice) showNotice(describeSelectionNotice(next.notice));
		},
		[registry, showNotice],
	);

	// Stable per-card handlers keep the memoized cards from re-rendering on every page.
	const toggleSelected = useCallback(
		(icon: SketchiIcon) => dispatchSelection({ slug: icon.slug, type: "toggle" }),
		[dispatchSelection],
	);
	const selectAllResults = () =>
		dispatchSelection({ slugs: Arr.map(results, (icon) => icon.slug), type: "select-all" });
	const deselectResults = () =>
		dispatchSelection({ slugs: Arr.map(results, (icon) => icon.slug), type: "deselect" });
	const clearSelection = () => dispatchSelection({ type: "clear" });
	const focusSearch = () => searchRef.current?.focus();

	function clearSearch() {
		setPosition((current) => ({ ...current, highlightedIndex: NO_ACTIVE_INDEX }));
		if (!query) return;
		setCriteria((current) => ({ ...current, query: "" }));
		searchRef.current?.focus();
	}

	/**
	 * Copies the keyboard-highlighted icon. With nothing highlighted, Enter from
	 * the search field falls back to the top result so "type, Enter" still works.
	 */
	function copyKeyboardTarget(event: KeyboardEvent, allowTopResult: boolean) {
		if (event.defaultPrevented) return;
		const icon =
			activeIndex === NO_ACTIVE_INDEX
				? allowTopResult
					? results[0]
					: undefined
				: results[activeIndex];
		if (!icon) return;
		event.preventDefault();
		copySvg(icon);
	}

	const changeView = (view: "drawn" | "svg") => setCriteria((current) => ({ ...current, view }));

	/**
	 * Buttons and links are not "inputs", so the hotkey manager would happily
	 * steal their arrow keys. Leave them alone, and only swallow the default
	 * scroll when the highlight actually moves.
	 */
	function moveFromKey(event: KeyboardEvent, direction: -1 | 1, fromSearch: boolean) {
		if (event.defaultPrevented) return;
		if (!fromSearch && isActionTarget(event.target)) return;
		if (!results.length) return;
		event.preventDefault();
		moveActive(direction);
	}

	const selectionBusy = busySelectionAction !== undefined;
	const selectedLabel = plural(selectedCount, "selected SVG", "selected SVGs");

	// One list of commands feeds both the palette and the keyboard shortcuts
	// registered below, so every name and key is defined once.
	const commands: readonly IconCommand[] = [
		{ hotkey: "/", id: "search", name: "Search icons", run: focusSearch, takesFocus: true },
		...commandsWhen(canSelectResults, {
			hotkey: "Mod+A",
			id: "select-results",
			name:
				pendingCount > capacityLeft
					? `Select ${capacityLeft.toLocaleString()} of these results`
					: `Select all ${plural(results.length, "result", "results")}`,
			run: selectAllResults,
		}),
		...commandsWhen(
			selectedCount > 0 && !selectionBusy,
			{
				id: "copy-selected",
				name: `Copy ${selectedLabel}`,
				run: () => runSelectionAction("copy"),
			},
			{
				id: "download-selected",
				name: `Download ${selectedLabel} as zip`,
				run: () => runSelectionAction("zip"),
			},
		),
		...commandsWhen(selectedCount > 0, {
			hotkey: "Mod+D",
			id: "clear-selection",
			name: "Clear selection",
			run: clearSelection,
		}),
		...commandsWhen(filtered, {
			id: "clear-filters",
			name: "Clear search and filters",
			run: clearFilters,
		}),
		...commandsWhen(hasDrawings, {
			id: "view",
			name: view === "svg" ? "Show hand-drawn icons" : "Show SVG icons",
			run: () => changeView(view === "svg" ? "drawn" : "svg"),
		}),
		...commandsWhen(hasDrawings, {
			id: "download-drawings",
			name: "Download the hand-drawn Excalidraw library",
			run: () => window.location.assign(DRAWINGS_LIBRARY_PATH),
		}),
		{
			id: "preview",
			name: preview === "light" ? "Use dark preview" : "Use light preview",
			run: () => setPreview(preview === "light" ? "dark" : "light"),
		},
	];

	const links: readonly PaletteLink[] = [
		{ name: "Community icons", to: "/community" },
		{ href: `${SKETCHI_WEB_HOME_URL}/docs`, name: "Docs" },
		{ external: true, href: REPO_URL, name: "GitHub" },
		{ href: "/llms.txt", name: "llms.txt" },
		{ href: PLAYGROUND_URL, name: "Playground" },
		{ href: SKETCHI_WEB_HOME_URL, name: "Sketchi home" },
	];

	// Arrow and Enter shortcuts have to work both from the search field and from
	// the page at large, but must leave every other input alone — notably the
	// selection checkboxes, whose own keys we do not want to hijack. One
	// registration targets the search field (`ignoreInputs: false`), the other
	// the document, where the default input handling skips form controls.
	const gridHotkeys: UseHotkeyDefinition[] = Arr.flatMap(
		[
			["ArrowDown", 1],
			["ArrowUp", -1],
			["ArrowRight", 1],
			["ArrowLeft", -1],
		] as const,
		([hotkey, direction]) => [
			{
				callback: (event: KeyboardEvent) => moveFromKey(event, direction, true),
				hotkey,
				options: {
					enabled: gridKeysActive,
					ignoreInputs: false,
					meta: { group: "Icon grid", name: "Move highlight" },
					preventDefault: false,
					target: searchRef,
				},
			},
			{
				callback: (event: KeyboardEvent) => moveFromKey(event, direction, false),
				hotkey,
				options: {
					enabled: gridKeysActive,
					meta: { group: "Icon grid", name: "Move highlight" },
					preventDefault: false,
				},
			},
		],
	);

	useHotkeys([
		// The palette shortcut works from anywhere, the search field included,
		// and closes the palette again from inside it.
		{
			callback: () => setPaletteOpen((open) => !open),
			hotkey: "Mod+K",
			options: {
				enabled: !detailIcon,
				ignoreInputs: false,
				meta: { name: "Commands" },
			},
		},
		...gridHotkeys,
		{
			callback: focusSearch,
			hotkey: "/",
			options: { enabled: gridKeysActive, meta: { name: "Search icons" } },
		},
		// On layouts where slash is a shifted key — Shift+7 on German QWERTZ —
		// the event still reads `key: "/"` but carries Shift, which the plain
		// "/" registration rejects. This also picks up "?" on US layouts.
		{
			callback: focusSearch,
			hotkey: { key: "/", shift: true },
			options: { enabled: gridKeysActive, meta: { name: "Search icons" } },
		},
		{
			callback: (event) => copyKeyboardTarget(event, true),
			hotkey: "Enter",
			// Enter must still activate whatever button has focus, so the default
			// action is only suppressed when we actually copy something.
			options: {
				enabled: gridKeysActive,
				ignoreInputs: false,
				meta: { group: "Icon grid", name: "Copy SVG" },
				preventDefault: false,
				target: searchRef,
			},
		},
		{
			callback: (event) => {
				if (isActionTarget(event.target)) return;
				copyKeyboardTarget(event, false);
			},
			hotkey: "Enter",
			options: {
				enabled: gridKeysActive,
				meta: { group: "Icon grid", name: "Copy SVG" },
				preventDefault: false,
			},
		},
		// These stay disabled when they would do nothing: an enabled hotkey
		// suppresses the browser's own Escape, Select All and Bookmark Page even
		// when our callback bails out.
		// Radix handles Escape first and dismisses the palette, menu, or tooltip;
		// React re-renders before this listener sees the same event, so the
		// registration is already re-enabled. An Escape that was already used
		// (`defaultPrevented`) is not ours to clear the search with.
		{
			callback: (event) => {
				if (event.defaultPrevented) return;
				event.preventDefault();
				clearSearch();
			},
			hotkey: "Escape",
			options: {
				enabled: gridKeysActive && (query !== "" || activeIndex !== NO_ACTIVE_INDEX),
				meta: { group: "Icon grid", name: "Clear search" },
				preventDefault: false,
			},
		},
		// Mod+A and Mod+D have to work from the selection checkboxes, where focus
		// lands after ticking an icon, so neither skips inputs wholesale. Mod+A
		// still yields to text fields, where it selects the text; Mod+D has no
		// in-field meaning, so it clears from the search field too.
		{
			callback: (event) => {
				if (isTextEntry(event.target)) return;
				event.preventDefault();
				selectAllResults();
			},
			hotkey: "Mod+A",
			options: {
				// Mirrors the select-results checkbox: enabled only when it would
				// actually add something, so the browser keeps Select All otherwise.
				enabled: gridKeysActive && canSelectResults,
				ignoreInputs: false,
				meta: { name: "Select results" },
				preventDefault: false,
			},
		},
		{
			callback: clearSelection,
			hotkey: "Mod+D",
			options: {
				enabled: gridKeysActive && selectedCount > 0,
				ignoreInputs: false,
				meta: { name: "Clear selection" },
			},
		},
	]);

	function openLink(link: PaletteLink) {
		if ("to" in link) void navigate({ to: link.to });
		else if (link.external) window.open(link.href, "_blank", "noopener,noreferrer");
		else window.location.assign(link.href);
	}

	return (
		<TooltipProvider>
			<div className="icons-product">
				<IconsChrome
					commandShortcut={modifierLabel === "⌘" ? "⌘K" : "Ctrl K"}
					detailOpen={Boolean(detailIcon)}
					onOpenCommands={() => setPaletteOpen(true)}
				>
					<main
						aria-hidden={detailIcon ? "true" : undefined}
						className="icons-main"
						inert={detailIcon ? true : undefined}
					>
						<div className="icons-shell">
							<h1 className="sr-only">Sketchi Icons</h1>
							{packs ? <PackShelf excalidraw={packs.excalidraw} packs={packs.packs} /> : null}
							<IconToolbar searchRef={searchRef} />

							<div className="icons-results-bar">
								{/* "No icons found" below says what a zero count would. */}
								<p
									aria-live="polite"
									className={
										status === "ready" && !results.length ? "sr-only" : "icons-results-bar__count"
									}
									role="status"
								>
									{status !== "ready"
										? ""
										: results.length
											? plural(results.length, "icon", "icons")
											: "No icons found"}
								</p>
								{hasDrawings ? (
									<div className="icons-results-bar__view">
										<ViewSwitch />
										{view === "drawn" ? <NamesToggle /> : null}
									</div>
								) : null}
								{showSelectResults ? (
									<label className="icons-select-results">
										<input
											aria-label={
												pendingCount > capacityLeft && capacityLeft > 0
													? `Select ${capacityLeft.toLocaleString()} of ${plural(results.length, "result", "results")}`
													: "Select all results"
											}
											checked={allResultsSelected}
											disabled={!allResultsSelected && capacityLeft === 0}
											onChange={allResultsSelected ? deselectResults : selectAllResults}
											ref={(element) => {
												if (element) {
													element.indeterminate = inResults > 0 && !allResultsSelected;
												}
											}}
											type="checkbox"
										/>
										<span aria-hidden="true">{selectResultsLabel(pendingCount, capacityLeft)}</span>
									</label>
								) : null}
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
									<h2>Could not load the icon library</h2>
									<p>{errorMessage}</p>
									<button onClick={retry} type="button">
										Try again
									</button>
								</section>
							) : null}

							{status === "ready" && !results.length ? (
								<section className="icons-state">
									<h2>No icons found</h2>
									<p>
										{collections.size && Str.trim(query)
											? "Nothing in the chosen collections matches. Try all collections or another name."
											: "Try a brand name or a common alias, such as k8s or psql."}
									</p>
									<div className="icons-state__actions">
										{collections.size && Str.trim(query) ? (
											<button onClick={clearCollections} type="button">
												Search all collections
											</button>
										) : null}
										<button onClick={clearFilters} type="button">
											Clear search and filters
										</button>
									</div>
								</section>
							) : null}

							{status === "ready" && results.length ? (
								<section aria-label="Icon results" className="icons-grid" id="icon-results">
									{Arr.map(results.slice(0, visibleCount), (icon) => (
										<IconCard
											copied={copiedSlug === icon.slug}
											copying={copyingSlug === icon.slug}
											icon={icon}
											key={icon.slug}
											onCopy={copySvg}
											onToggleSelected={toggleSelected}
										/>
									))}
								</section>
							) : null}
							<div aria-hidden="true" className="icons-scroll-sentinel" ref={sentinel} />
						</div>
					</main>
				</IconsChrome>

				{detailIcon ? (
					<div className="icon-detail-layer">
						<button
							aria-label="Close icon details"
							className="icon-detail-layer__scrim"
							onClick={closeDetail}
							tabIndex={-1}
							type="button"
						/>
						<IconDetail
							{...(busyDetailAction ? { busyAction: busyDetailAction } : {})}
							{...(drawings[detailIcon.slug] ? { drawing: drawings[detailIcon.slug] } : {})}
							icon={detailIcon}
							onAction={runDetailAction}
							onClose={closeDetail}
							permanentUrl={permanentSvgUrl(detailIcon.slug)}
							returnFocusTo={detail?.opener ?? null}
						/>
					</div>
				) : null}

				<CommandPalette commands={commands} links={links} onNavigate={openLink} />

				<SelectionBar
					busySelectionAction={busySelectionAction}
					onAction={runSelectionAction}
					onClear={clearSelection}
					selectionProgress={selectionProgress}
				/>

				<div aria-live="polite" aria-atomic="true" className="icons-toast" role="status">
					{notice}
				</div>
			</div>
		</TooltipProvider>
	);
}
