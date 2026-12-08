import {
	type ClassAttribute,
	type ClassKind,
	type ClassMethod,
	type ClassNode,
	type ClassVisibility,
	classNodeKind,
} from "./class-schemas";

const CLASS_VISIBILITY_SYMBOLS: Readonly<Record<ClassVisibility, string>> = {
	public: "+",
	private: "-",
	protected: "#",
	package: "~",
};

const KIND_KEYWORDS: Readonly<Record<ClassKind, string | undefined>> = {
	class: undefined,
	abstract: "abstract",
	interface: "interface",
	enum: "enumeration",
};

/** The keyword line over a class's name, `«interface»`, or undefined for a plain class. */
export function classKeywordLine(node: Pick<ClassNode, "kind" | "stereotype">): string | undefined {
	const words = [KIND_KEYWORDS[classNodeKind(node)], node.stereotype?.trim()].filter(
		(word): word is string => typeof word === "string" && word.length > 0,
	);
	return words.length > 0 ? `«${words.join(", ")}»` : undefined;
}

function visibilityPrefix(visibility: ClassVisibility | undefined): string {
	return visibility ? `${CLASS_VISIBILITY_SYMBOLS[visibility]} ` : "";
}

/** An attribute as drawn: `- radius: double`, `+ count: int {static}`. */
export function classAttributeText(attribute: ClassAttribute): string {
	return `${visibilityPrefix(attribute.visibility)}${attribute.name.trim()}${
		attribute.type ? `: ${attribute.type.trim()}` : ""
	}${attribute.static ? " {static}" : ""}`;
}

/** A method as drawn: `+ area(): double {abstract}`, `+ of(x: int, y: int): Point {static}`. */
export function classMethodText(method: ClassMethod): string {
	const params = method.params
		.map((param) => `${param.name.trim()}${param.type ? `: ${param.type.trim()}` : ""}`)
		.join(", ");
	const marks = [method.abstract && "{abstract}", method.static && "{static}"].filter(Boolean);
	return `${visibilityPrefix(method.visibility)}${method.name.trim()}(${params})${
		method.returns ? `: ${method.returns.trim()}` : ""
	}${marks.length > 0 ? ` ${marks.join(" ")}` : ""}`;
}
