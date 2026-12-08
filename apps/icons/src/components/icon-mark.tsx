import { useAtomValue } from "@effect/atom-react";
import type { SketchiIcon } from "@sketchi/icon-catalog";

import { previewMode } from "../features/browser/preview-mode";

export interface IconMarkProps {
	readonly alt?: string;
	readonly icon: Pick<SketchiIcon, "onDark" | "onLight" | "svgPath">;
	readonly lazy?: boolean;
}

export function IconMark({ alt = "", icon, lazy = false }: IconMarkProps) {
	const surface = useAtomValue(previewMode);
	const treatment = surface === "dark" ? icon.onDark : icon.onLight;
	return (
		<span className="icon-mark" data-surface={surface} data-treatment={treatment}>
			<img alt={alt} loading={lazy ? "lazy" : undefined} src={icon.svgPath} />
		</span>
	);
}
