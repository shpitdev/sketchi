import { Result, Schema } from "effect";
import { Markdown, MarkdownParser } from "effect/ui/html";

const JsonDocument = Schema.fromJsonString(Markdown.Document);
const encodeDocument = Schema.encodeResult(JsonDocument);
const decodeDocument = Schema.decodeResult(JsonDocument);

const CJK = String.raw`[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Hangul}\uff00-\uffef]`;
const MARKS_BESIDE_CJK = new RegExp(
	String.raw`(?<=${CJK})(?:\*+|~~)(?=[^\s*~])|(?<=[^\s\\*~])(?:\*+|~~)(?=${CJK})`,
	"gu",
);
const TILDE_IN_RANGE = /(?<=[\p{L}\p{N}])~(?=[\p{L}\p{N}])/gu;
const CJK_STOPS = "。．，、？！：；（）【】「」『』〈〉《》";
const URL_BEFORE_CJK_STOP = new RegExp(
	String.raw`(?<![(<])https?://[^\s<${CJK_STOPS}]+(?=[${CJK_STOPS}])`,
	"gu",
);

// Unicode keeps the first two out of real text; the third is a space with no width.
const LETTER = "\uFDD0";
const TILDE = "\uFDD1";
const SPACE = "\uFEFF";
const STAND_INS = /[\uFDD0\uFDD1\uFEFF]/gu;

/**
 * CommonMark leaves `**注意：**保存` unbold, strikes out `2~3 … 6~9`, and runs `https://example.com。次に` into the
 * link. Stand-ins make the parser read these as written, then come out of the finished document.
 */
export function parseChatMarkdown(text: string): Markdown.Document {
	// Text that brought its own stand-ins could hide `javascript:` from the parser's link check.
	const clean = text.replace(STAND_INS, "");
	const marked = clean
		.replace(MARKS_BESIDE_CJK, `${LETTER}$&${LETTER}`)
		.replace(TILDE_IN_RANGE, TILDE)
		.replace(URL_BEFORE_CJK_STOP, `$&${SPACE}`);
	const { document } = MarkdownParser.parseMarkdownLenient(marked, { islands: {} });
	if (marked === clean) return document;
	return encodeDocument(document).pipe(
		Result.map((json) => json.replaceAll(TILDE, "~").replace(STAND_INS, "")),
		Result.flatMap(decodeDocument),
		Result.getOrElse(() => document),
	);
}
