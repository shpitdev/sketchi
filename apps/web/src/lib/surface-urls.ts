export interface WebSurfaceUrls {
	icons: string;
	playground: string;
}

export interface WebSurfaceEnv {
	SKETCHI_ICONS_URL?: string;
	SKETCHI_PLAYGROUND_URL?: string;
}

export const PRODUCT_SURFACE_HOSTS = {
	docs: "sketchi.app/docs",
	icons: "icons.sketchi.app",
	playground: "playground.sketchi.app",
} as const;

// Worker hostnames are an implementation detail and must never reach a user.
// The defaults are the public product hosts; a PR preview is the one place a
// Worker hostname is the correct link target, and it only ever arrives through
// the SKETCHI_*_URL vars infra/src/apps.ts sets on a PR preview.
export const DEFAULT_WEB_SURFACE_URLS: WebSurfaceUrls = {
	icons: `https://${PRODUCT_SURFACE_HOSTS.icons}`,
	playground: `https://${PRODUCT_SURFACE_HOSTS.playground}`,
};

function cleanHttpUrl(value: unknown, fallback: string): string {
	if (typeof value !== "string") {
		return fallback;
	}

	const trimmed = value.trim();
	if (!trimmed) {
		return fallback;
	}

	try {
		const url = new URL(trimmed);
		return url.protocol === "https:" || url.protocol === "http:"
			? url.toString().replace(/\/$/, "")
			: fallback;
	} catch {
		return fallback;
	}
}

export function resolveWebSurfaceUrls(env: WebSurfaceEnv = {}): WebSurfaceUrls {
	return {
		icons: cleanHttpUrl(env.SKETCHI_ICONS_URL, DEFAULT_WEB_SURFACE_URLS.icons),
		playground: cleanHttpUrl(env.SKETCHI_PLAYGROUND_URL, DEFAULT_WEB_SURFACE_URLS.playground),
	};
}
