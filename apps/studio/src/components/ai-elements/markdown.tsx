"use client";

import { useAtom, useAtomValue } from "@effect/atom-react";
import { cn } from "@sketchi/ui/lib/utils";
import { Effect } from "effect";
import { AsyncResult, Atom } from "effect/reactivity";
import type { StreamdownProps } from "streamdown";

const renderer = Atom.fn(() =>
  Effect.tryPromise(() => import("./markdown-renderer"))
).pipe(Atom.keepAlive);

export function usePreloadMarkdown() {
  const [current, load] = useAtom(renderer);
  return () => {
    if (!current.waiting && !AsyncResult.isSuccess(current)) load();
  };
}

export function Markdown(props: StreamdownProps) {
  const current = useAtomValue(renderer);
  if (AsyncResult.isSuccess(current)) {
    return <current.value.MarkdownRenderer {...props} />;
  }

  return (
    <div className={cn("whitespace-pre-wrap wrap-anywhere", props.className)}>
      {props.children}
    </div>
  );
}
