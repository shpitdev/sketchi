import { copyText, downloadBlob } from "@sketchi/ui/lib/browser-actions";

export const codeActions = { copy: "Copy code", download: "Download code" };
export const tableActions = {
	copy: "Copy table",
	download: "Download table",
	expand: "Expand table",
};

const EXTENSIONS = new Map([
	["bash", "sh"],
	["css", "css"],
	["html", "html"],
	["javascript", "js"],
	["js", "js"],
	["json", "json"],
	["markdown", "md"],
	["md", "md"],
	["mermaid", "mmd"],
	["py", "py"],
	["python", "py"],
	["sh", "sh"],
	["shell", "sh"],
	["sql", "sql"],
	["ts", "ts"],
	["typescript", "ts"],
	["yaml", "yaml"],
	["yml", "yml"],
]);

/** Each row is one line that starts with `|` and holds no tab, so a spreadsheet cannot read a cell as a formula. */
function tableMarkdown({ rows }: HTMLTableElement): string {
	const lines = Array.from(rows, ({ cells }) => {
		const texts = Array.from(cells, (cell) =>
			cell.textContent.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " ").replace(/[\\|]/gu, "\\$&"),
		);
		return `| ${texts.join(" | ")} |`;
	});
	lines.splice(1, 0, `|${" --- |".repeat(rows[0]?.cells.length ?? 0)}`);
	return lines.join("\n");
}

function blockFile(block: Element): { name: string; text: string } {
	const table = block.querySelector("table");
	if (table) return { name: "table.md", text: tableMarkdown(table) };
	const language = block.querySelector("span")?.textContent.toLowerCase() ?? "";
	return {
		name: `code.${EXTENSIONS.get(language) ?? "txt"}`,
		text: block.querySelector("code")?.textContent ?? "",
	};
}

let clearCopied: (() => void) | undefined;

function showCopied(button: HTMLButtonElement): void {
	clearCopied?.();
	const label = button.ariaLabel;
	button.ariaLabel = "Copied";
	button.toggleAttribute("data-copied", true);
	// @effect-diagnostics-next-line globalTimers:off -- The browser clears transient clipboard feedback, replacing the previous reset on another copy.
	const resetting = setTimeout(() => clearCopied?.(), 2000);
	clearCopied = () => {
		clearTimeout(resetting);
		button.ariaLabel = label;
		button.toggleAttribute("data-copied", false);
		clearCopied = undefined;
	};
}

function expand(block: Element): HTMLDialogElement {
	// The clone would otherwise say "Copied" for good.
	clearCopied?.();
	const dialog = document.createElement("dialog");
	dialog.ariaLabel = "Table";
	dialog.className = "studio__markdown studio__expanded";
	dialog.closedBy = "any";
	dialog.append(block.cloneNode(true));
	const button = dialog.querySelector<HTMLButtonElement>("[data-action=expand]");
	if (button) {
		button.ariaLabel = "Close";
		button.title = "Close";
		button.autofocus = true;
		button.dataset["action"] = "close";
		button.addEventListener("click", () => dialog.close());
	}
	connectMarkdownActions(dialog);
	dialog.addEventListener("close", () => dialog.remove());
	document.body.append(dialog);
	dialog.showModal();
	return dialog;
}

export function connectMarkdownActions(reply: HTMLElement): () => void {
	let expanded: HTMLDialogElement | undefined;
	const act = ({ target }: MouseEvent) => {
		const button =
			target instanceof Element ? target.closest<HTMLButtonElement>("[data-action]") : null;
		const block = button?.parentElement;
		if (!block) return;
		const { action } = button.dataset;
		const { name, text } = blockFile(block);
		if (action === "copy") {
			copyText(text).then(
				() => showCopied(button),
				() => undefined,
			);
		}
		if (action === "download") downloadBlob(new Blob([text], { type: "text/plain" }), name);
		if (action === "expand") expanded = expand(block);
	};
	reply.addEventListener("click", act);
	return () => {
		reply.removeEventListener("click", act);
		expanded?.close();
	};
}
