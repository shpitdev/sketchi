import { Atom } from "effect/reactivity";

export type PreviewMode = "dark" | "light";

export const previewMode = Atom.make<PreviewMode>("light").pipe(Atom.keepAlive);
