import { Cause, Effect, Result } from "effect";
import { HtmlServer } from "effect/ui/html";

import { SiteShell } from "./components/site-shell";
import { CLI_INSTALL_SCRIPT_SOURCE_URL } from "./lib/cli-package";
import { PORTABLE_SKILL_SOURCE_URL } from "./lib/portable-skill";
import { resolveWebSurfaceUrls, type WebSurfaceEnv } from "./lib/surface-urls";
import { sitePages } from "./site-pages";

// Temporary redirects, so either file can move without breaking pasted commands.
const pastedFiles: Readonly<Record<string, string>> = {
	"/install.sh": CLI_INSTALL_SCRIPT_SOURCE_URL,
	"/skill.md": PORTABLE_SKILL_SOURCE_URL,
};

const decodedPath = (pathname: string) =>
	Result.getOrElse(
		Result.try(() => decodeURI(pathname)),
		() => pathname,
	);

const clientScript = import.meta.env.DEV ? "/src/client.ts" : "/assets/client.js";

const pageResponse = Effect.fn("web.pageResponse")(function* (path: string, env: WebSurfaceEnv) {
	const page = yield* HtmlServer.renderToHtml(SiteShell, { path, ...resolveWebSurfaceUrls(env) });
	const [failure] = page.failures;
	if (failure) return yield* Effect.die(Cause.squash(failure.cause));
	return new Response(
		`<!doctype html>
<html ${page.htmlAttributes}>
<head><meta charset="utf-8">${page.head}<script type="module" src="${clientScript}"></script></head>
<body>${page.html}</body>
</html>`,
		{
			headers: { "content-type": "text/html; charset=utf-8" },
			status: sitePages[path] ? 200 : 404,
		},
	);
});

export default {
	fetch(request: Request, env: WebSurfaceEnv): Response | Promise<Response> {
		const { pathname, search } = new URL(request.url);
		const address = decodedPath(pathname);
		const path = `/${address.toLowerCase().split("/").filter(Boolean).join("/")}`;
		const source = pastedFiles[path];
		if (source) {
			return request.method === "GET" || request.method === "HEAD"
				? Response.redirect(source, 302)
				: new Response(null, { headers: { allow: "GET, HEAD" }, status: 405 });
		}
		if (sitePages[path] && path !== address) {
			return new Response(null, { headers: { location: `${path}${search}` }, status: 307 });
		}
		return Effect.runPromise(pageResponse(path, env));
	},
};
