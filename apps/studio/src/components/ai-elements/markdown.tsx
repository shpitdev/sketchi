"use client";

import { useAtom, useAtomValue } from "@effect/atom-react";
import { Effect } from "effect";
import { AsyncResult, Atom } from "effect/reactivity";

const renderer = Atom.fn(() =>
  Effect.tryPromise(() => import("./markdown-renderer"))
).pipe(Atom.keepAlive);

export function usePreloadMarkdown() {
  const [current, load] = useAtom(renderer);
  return () => {
    if (!current.waiting && !AsyncResult.isSuccess(current)) load();
  };
}

export function Markdown({ children }: { children: string }) {
  const current = useAtomValue(renderer);
  if (AsyncResult.isSuccess(current)) {
    return <current.value.MarkdownRenderer>{children}</current.value.MarkdownRenderer>;
  }

  return <div className="whitespace-pre-wrap wrap-anywhere">{children}</div>;
}
