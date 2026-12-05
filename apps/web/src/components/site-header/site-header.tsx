import { Button } from "@sketchi/ui/components/button";
import { GitHubMark, HeaderIconLink } from "@sketchi/ui/components/header-icon-link";
import { SketchiWordmark } from "@sketchi/ui/components/sketchi-wordmark";
import { TooltipProvider } from "@sketchi/ui/components/tooltip";
import { Icon } from "@sketchi/ui/components/icon";
import { useState } from "react";

import { CLI_NPM_URL, REPO_URL } from "../../lib/cli-package";
import { DEFAULT_WEB_SURFACE_URLS, type WebSurfaceUrls } from "../../lib/surface-urls";
import { IconsGlyph } from "./icons-glyph";

export interface SiteHeaderNavItem {
	href: string;
	label: string;
}

export interface SiteHeaderProps {
	activePath?: string;
	docsHref?: string;
	/** Extra text links beside the brand. The default header has none. */
	navItems?: readonly SiteHeaderNavItem[];
	npmUrl?: string;
	repoUrl?: string;
	surfaceUrls?: WebSurfaceUrls;
}

const defaultNavItems: readonly SiteHeaderNavItem[] = [];

export function SiteHeader({
	activePath,
	docsHref = "/docs",
	navItems = defaultNavItems,
	npmUrl = CLI_NPM_URL,
	repoUrl = REPO_URL,
	surfaceUrls = DEFAULT_WEB_SURFACE_URLS,
}: SiteHeaderProps) {
	const [open, setOpen] = useState(false);

	return (
		<header className="site-header">
			<div className="sk-shell site-header__bar">
				<a aria-label="Sketchi home" className="site-header__brand" href="/">
					<img
						alt=""
						className="sk-icon site-header__brand-icon"
						height="30"
						src="/icon.svg"
						width="30"
					/>
					<SketchiWordmark />
				</a>

				{navItems.length > 0 ? (
					<nav aria-label="Primary" className="site-header__nav">
						{navItems.map((item) => (
							<a
								aria-current={activePath === item.href ? "page" : undefined}
								className="site-header__link"
								href={item.href}
								key={item.href}
							>
								{item.label}
							</a>
						))}
					</nav>
				) : null}

				<div className="site-header__actions">
					<TooltipProvider>
						<HeaderIconLink href={surfaceUrls.icons} label="Icons">
							<IconsGlyph />
						</HeaderIconLink>
						<HeaderIconLink current={activePath === docsHref} href={docsHref} label="Docs">
							<Icon name="book-open" aria-hidden="true" />
						</HeaderIconLink>
						<HeaderIconLink external href={repoUrl} label="Sketchi on GitHub" tooltip="GitHub">
							<GitHubMark />
						</HeaderIconLink>
						<HeaderIconLink external href={npmUrl} label="sketchi on npm" tooltip="npm">
							<span aria-hidden="true" className="npm-mark" />
						</HeaderIconLink>
					</TooltipProvider>
					<Button asChild size="lg" variant="brand">
						<a href={surfaceUrls.playground}>Playground</a>
					</Button>
				</div>

				<Button
					aria-controls="site-menu"
					aria-expanded={open}
					aria-label="Toggle menu"
					className="nav:hidden"
					onClick={() => setOpen((value) => !value)}
					size="icon-lg"
					type="button"
					variant="outline"
				>
					{open ? <Icon name="x" aria-hidden="true" /> : <Icon name="menu" aria-hidden="true" />}
				</Button>
			</div>

			{open ? (
				<div className="sk-shell site-header__sheet" id="site-menu">
					{navItems.map((item) => (
						<a
							aria-current={activePath === item.href ? "page" : undefined}
							className="site-header__link"
							href={item.href}
							key={item.href}
							onClick={() => setOpen(false)}
						>
							{item.label}
						</a>
					))}
					<div className="site-header__sheet-actions">
						<Button asChild className="w-full" size="xl" variant="outline">
							<a aria-current={activePath === docsHref ? "page" : undefined} href={docsHref}>
								<Icon name="book-open" aria-hidden="true" />
								Docs
							</a>
						</Button>
						<Button asChild className="w-full" size="xl" variant="outline">
							<a href={surfaceUrls.icons}>
								<IconsGlyph />
								Icons
							</a>
						</Button>
						<Button asChild className="w-full" size="xl" variant="outline">
							<a href={repoUrl} rel="noreferrer" target="_blank">
								<span aria-hidden="true" className="gh-mark" />
								GitHub
							</a>
						</Button>
						<Button asChild className="w-full" size="xl" variant="outline">
							<a aria-label="sketchi on npm" href={npmUrl} rel="noreferrer" target="_blank">
								<span aria-hidden="true" className="npm-mark" />
							</a>
						</Button>
						<Button asChild className="w-full" size="xl" variant="brand">
							<a href={surfaceUrls.playground}>Playground</a>
						</Button>
					</div>
				</div>
			) : null}
		</header>
	);
}
