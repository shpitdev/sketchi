import { Head } from "effect/ui";
import { HtmlHead } from "effect/ui/html";

import { ICONS_SITE_URL } from "../shared/site";

export interface PageDescription {
	readonly title: string;
	readonly description: string;
	readonly path: string;
	readonly image?: { readonly path: string; readonly alt: string };
}

export function pageHead({
	title,
	description,
	path,
	image,
}: PageDescription): readonly HtmlHead.Entry[] {
	const imageUrl = image && `${ICONS_SITE_URL}${image.path}`;
	return [
		Head.title(title),
		HtmlHead.meta({ name: "description", content: description }),
		HtmlHead.meta({ property: "og:title", content: title }),
		HtmlHead.meta({ property: "og:description", content: description }),
		HtmlHead.meta({ property: "og:url", content: `${ICONS_SITE_URL}${path}` }),
		HtmlHead.meta({ name: "twitter:title", content: title }),
		HtmlHead.meta({ name: "twitter:description", content: description }),
		...(image && imageUrl
			? [
					HtmlHead.meta({ property: "og:image", content: imageUrl }),
					HtmlHead.meta({ property: "og:image:type", content: "image/png" }),
					HtmlHead.meta({ property: "og:image:width", content: "1200" }),
					HtmlHead.meta({ property: "og:image:height", content: "630" }),
					HtmlHead.meta({ property: "og:image:alt", content: image.alt }),
					HtmlHead.meta({ name: "twitter:card", content: "summary_large_image" }),
					HtmlHead.meta({ name: "twitter:image", content: imageUrl }),
					HtmlHead.meta({ name: "twitter:image:alt", content: image.alt }),
				]
			: []),
	];
}
