import { Result, Schema } from "effect";
import { Markdown, MarkdownParser } from "effect/ui/html";

const JsonDocument = Schema.fromJsonString(Markdown.Document);
const encodeDocument = Schema.encodeResult(JsonDocument);
const decodeDocument = Schema.decodeResult(JsonDocument);

const LETTERS = "\uFDD0\uFDD1\uFDD2\uFDD3";
const TILDES = "\uFDD4\uFDD5\uFDD6\uFDD7";
// These end a bare link but may sit inside the address of `[…](…)` and `<…>`, which an ordinary space would break.
const SPACES = "\u2000\u2001\u2006\u1680";

const CJK = String.raw`[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Hangul}\uff00-\uffef]`;
const MARKS_BESIDE_CJK = new RegExp(
	String.raw`(?<=${CJK})(?:\*+|~~)(?=[^\s*~])|(?<=[^\s\\*~])(?:\*+|~~)(?=${CJK})`,
	"gu",
);
const TILDE_IN_RANGE = /(?<=[\p{L}\p{N}])~(?=[\p{L}\p{N}])/gu;
const URL_STOPS = `。｡．，、､？！：；（）【】「」｢｣『』〈〉《》${LETTERS}`;
const END_OF_URL = new RegExp(
	String.raw`(?=[${URL_STOPS}])(?<=(?:https?://|www\.)[^\s<${URL_STOPS}]*)`,
	"giu",
);

const parse = (text: string) => MarkdownParser.parseMarkdownLenient(text, { islands: {} }).document;

const unusedIn = (text: string, characters: string) =>
	[...characters].find((character) => !text.includes(character));

/**
 * CommonMark leaves `**注意：**保存` unbold, strikes out `2~3 … 6~9`, and runs `www.example.org。次に` into the link.
 * Stand-ins, picked from characters the reply does not hold, make the parser read these as written, then come out of
 * the finished document.
 */
export function parseChatMarkdown(text: string): Markdown.Document {
	const letter = unusedIn(text, LETTERS);
	const tilde = unusedIn(text, TILDES);
	const space = unusedIn(text, SPACES);
	if (!letter || !tilde || !space) return parse(text);
	const marked = text
		.replace(MARKS_BESIDE_CJK, `${letter}$&${letter}`)
		.replace(TILDE_IN_RANGE, tilde)
		.replace(END_OF_URL, space);
	if (marked === text) return parse(text);
	return encodeDocument(parse(marked)).pipe(
		Result.map((json) => json.replaceAll(tilde, "~").replaceAll(letter, "").replaceAll(space, "")),
		// Decoding checks every address again, now without the stand-ins.
		Result.flatMap(decodeDocument),
		Result.getOrElse(() => parse(text)),
	);
}
