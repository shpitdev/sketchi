import { Atom } from "effect/reactivity";

export type PreviewMode = "dark" | "light";

/** The background behind every icon preview, shared by every page for the rest of the visit. */
export const previewMode = Atom.make<PreviewMode>("light").pipe(Atom.keepAlive);
