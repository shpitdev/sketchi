import { BenefitStrip } from "./benefit-strip";
import { CliBand } from "./cli-band";
import { HomeHero } from "./home-hero";
import { IconWall } from "./icon-wall";
import { SiteShell } from "./site-shell";
import { DEFAULT_WEB_SURFACE_URLS, type WebSurfaceUrls } from "../lib/surface-urls";

export interface MarketingHomeProps {
	surfaceUrls?: WebSurfaceUrls;
}

export function MarketingHome({ surfaceUrls = DEFAULT_WEB_SURFACE_URLS }: MarketingHomeProps) {
	return (
		<SiteShell activePath="/" surfaceUrls={surfaceUrls}>
			<HomeHero primaryHref={surfaceUrls.playground} />
			<BenefitStrip />
			<CliBand />
			<IconWall iconsHref={surfaceUrls.icons} />
		</SiteShell>
	);
}
