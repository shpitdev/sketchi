import type { CSSProperties } from "react";

export interface BrandIconProps {
	src: string;
	label: string;
	size?: number;
	tile?: boolean;
	/** Use "eager" for off-screen marquees. */
	loading?: "eager" | "lazy";
	className?: string;
}

export function BrandIcon({
	src,
	label,
	size = 40,
	tile = false,
	loading = "lazy",
	className,
}: BrandIconProps) {
	const image = (
		<img
			alt={label}
			className="brand-icon__img"
			decoding="async"
			height={size}
			loading={loading}
			src={src}
			width={size}
		/>
	);

	if (!tile) {
		return image;
	}

	return (
		<span
			className={`brand-tile${className ? ` ${className}` : ""}`}
			style={{ "--brand-size": `${size}px` } as CSSProperties}
		>
			{image}
		</span>
	);
}
