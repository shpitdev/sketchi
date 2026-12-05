export function downloadBlob(blob: Blob, fileName: string): void {
	const url = URL.createObjectURL(blob);
	const anchor = document.createElement("a");
	anchor.download = fileName;
	anchor.href = url;
	anchor.click();
	URL.revokeObjectURL(url);
}

/**
 * Copy text, possibly still being prepared. A pending value is written as a
 * promise-backed ClipboardItem started inside the click, so the browser keeps
 * the click's permission while the text resolves.
 */
// @effect-diagnostics-next-line asyncFunction:off -- ClipboardItem consumes a native Promise during user activation; the caller atom owns completion and interruption.
export async function copyText(pending: string | Promise<string>): Promise<void> {
	if (
		typeof pending !== "string" &&
		navigator.clipboard?.write &&
		typeof ClipboardItem === "function"
	) {
		await navigator.clipboard.write([
			new ClipboardItem({
				"text/plain": pending.then((text) => new Blob([text], { type: "text/plain" })),
			}),
		]);
		return;
	}
	const value = await pending;
	if (navigator.clipboard?.writeText) {
		await navigator.clipboard.writeText(value);
		return;
	}
	const field = document.createElement("textarea");
	field.value = value;
	field.style.position = "fixed";
	field.style.opacity = "0";
	document.body.append(field);
	field.select();
	const copied = document.execCommand("copy");
	field.remove();
	if (!copied) throw new Error("Clipboard copy failed.");
}
