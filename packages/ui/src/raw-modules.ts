// Vite ?raw imports (the Icon component reads its SVG sources as text).
declare module "*.svg?raw" {
	const source: string;
	export default source;
}
