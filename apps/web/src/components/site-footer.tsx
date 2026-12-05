import { SketchiWordmark } from "@sketchi/ui/components/sketchi-wordmark";
import { Link } from "@tanstack/react-router";

import { CLI_NPM_URL, REPO_URL } from "../lib/cli-package";
import { DEFAULT_WEB_SURFACE_URLS, type WebSurfaceUrls } from "../lib/surface-urls";

export interface SiteFooterProps {
	// Every surface that renders this footer must actually serve the file it
	// points at; pass an absolute URL when the surface has no llms.txt of its own.
	llmsTxtUrl?: string;
	npmUrl?: string;
	repoUrl?: string;
	surfaceUrls?: WebSurfaceUrls;
}

const DEFAULT_LLMS_TXT_URL = "/llms.txt";

export function SiteFooter({
	llmsTxtUrl = DEFAULT_LLMS_TXT_URL,
	npmUrl = CLI_NPM_URL,
	repoUrl = REPO_URL,
	surfaceUrls = DEFAULT_WEB_SURFACE_URLS,
}: SiteFooterProps) {
	return (
		<footer className="site-footer">
			<div className="sk-shell site-footer__inner">
				<div className="site-footer__about">
					<span className="site-footer__brand">
						<img alt="" className="sk-icon" height="30" src="/icon.svg" width="30" />
						<SketchiWordmark title="Sketchi" />
					</span>
					<a
						aria-label="Sketchi on GitHub"
						className="site-footer__gh"
						href={repoUrl}
						rel="noreferrer"
						target="_blank"
					>
						<span aria-hidden="true" className="gh-mark" />
						<span>Open source on GitHub</span>
					</a>
				</div>

				<nav aria-label="Product" className="site-footer__col">
					<ul>
						<li>
							<a href={surfaceUrls.playground}>Playground</a>
						</li>
						<li>
							<a href={surfaceUrls.icons}>Icons</a>
						</li>
						<li>
							<Link hash="cli" to="/">
								CLI
							</Link>
						</li>
						<li>
							<Link to="/agents">Agents</Link>
						</li>
						<li>
							<Link to="/docs">Docs</Link>
						</li>
					</ul>
				</nav>

				<nav aria-label="Agents" className="site-footer__col">
					<ul>
						<li>
							<Link to="/agents/claude-code">Claude Code</Link>
						</li>
						<li>
							<Link to="/agents/codex">Codex</Link>
						</li>
						<li>
							<Link to="/agents/opencode">OpenCode</Link>
						</li>
						<li>
							<Link to="/agents/antigravity">Antigravity</Link>
						</li>
					</ul>
				</nav>

				<nav aria-label="More" className="site-footer__col">
					<ul>
						<li>
							<a aria-label="sketchi on npm" className="site-footer__npm" href={npmUrl}>
								<span aria-hidden="true" className="npm-mark npm-mark--sm" />
							</a>
						</li>
						<li>
							<a href={llmsTxtUrl}>llms.txt</a>
						</li>
					</ul>
				</nav>
			</div>

			<div className="site-footer__base">
				<div className="sk-shell site-footer__base-inner">
					<span>© Sketchi</span>
				</div>
			</div>
		</footer>
	);
}
