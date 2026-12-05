import { GitHubMark, HeaderIconLink } from "@sketchi/ui/components/header-icon-link";
import { SketchiWordmark } from "@sketchi/ui/components/sketchi-wordmark";
import { Tooltip, TooltipContent, TooltipTrigger } from "@sketchi/ui/components/tooltip";
import { Icon } from "@sketchi/ui/components/icon";
import type { ReactNode } from "react";

import { PLAYGROUND_URL, REPO_URL, SKETCHI_WEB_HOME_URL } from "../shared/site";

export function IconsChrome({
	children,
	commandShortcut,
	detailOpen,
	onOpenCommands,
	section = "catalog",
}: {
	children: ReactNode;
	/** Platform label for the palette shortcut, e.g. "⌘K" or "Ctrl K", shown in the tooltip. */
	commandShortcut?: string;
	detailOpen: boolean;
	/** Opens the command palette; a page without one shows no trigger. */
	onOpenCommands?: () => void;
	/** Which icon set the page shows; a pack's page is neither. */
	section?: "catalog" | "community" | "pack";
}) {
	return (
		<>
			<header
				aria-hidden={detailOpen ? "true" : undefined}
				className="icons-header"
				inert={detailOpen ? true : undefined}
			>
				<div className="icons-shell icons-header__inner">
					<a aria-label="Sketchi home" className="icons-brand" href={SKETCHI_WEB_HOME_URL}>
						<span className="icons-brand__tile">
							<img alt="" height="30" src="/icon.svg" width="30" />
						</span>
						<SketchiWordmark />
					</a>
					<nav aria-label="Icon sets" className="icons-sets">
						<a aria-current={section === "catalog" ? "page" : undefined} href="/">
							Catalog
						</a>
						<a aria-current={section === "community" ? "page" : undefined} href="/community">
							Community
						</a>
					</nav>
					<div className="icons-header__actions">
						{onOpenCommands ? (
							<Tooltip>
								<TooltipTrigger asChild>
									<button
										aria-haspopup="dialog"
										aria-keyshortcuts="Control+K Meta+K"
										aria-label="Commands"
										className="icons-command-trigger"
										onClick={onOpenCommands}
										type="button"
									>
										<Icon
											name="command"
											aria-hidden="true"
											className="icons-command-trigger__icon"
										/>
									</button>
								</TooltipTrigger>
								<TooltipContent sideOffset={6}>
									Commands <kbd className="icons-command-trigger__keys">{commandShortcut}</kbd>
								</TooltipContent>
							</Tooltip>
						) : null}
						<HeaderIconLink href={`${SKETCHI_WEB_HOME_URL}/docs`} label="Docs">
							<Icon name="book-open" aria-hidden="true" />
						</HeaderIconLink>
						<HeaderIconLink external href={REPO_URL} label="Sketchi on GitHub" tooltip="GitHub">
							<GitHubMark />
						</HeaderIconLink>
					</div>
				</div>
			</header>
			{children}
			<footer
				aria-hidden={detailOpen ? "true" : undefined}
				className="icons-footer"
				inert={detailOpen ? true : undefined}
			>
				<div className="icons-shell icons-footer__inner">
					<a className="icons-footer__brand" href={SKETCHI_WEB_HOME_URL}>
						<img alt="" height="24" src="/icon.svg" width="24" />
						<SketchiWordmark title="Sketchi" />
					</a>
					<nav aria-label="Footer">
						<a href={`${SKETCHI_WEB_HOME_URL}/docs`}>Docs</a>
						<a href={PLAYGROUND_URL}>Playground</a>
						<a href="/llms.txt">llms.txt</a>
					</nav>
				</div>
			</footer>
		</>
	);
}
