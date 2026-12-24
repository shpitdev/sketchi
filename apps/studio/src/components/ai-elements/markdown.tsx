"use client";

import { lazyRouteComponent } from "@tanstack/react-router";
import { Suspense } from "react";
import type { StreamdownProps } from "streamdown";

function UnformattedMessage({ children }: StreamdownProps) {
  return (
    <details>
      <summary>Formatting unavailable. Show plain text</summary>
      <div className="whitespace-pre-wrap wrap-anywhere">{children}</div>
    </details>
  );
}

const Renderer = lazyRouteComponent(
  () => import("./markdown-renderer").catch(() => ({ MarkdownRenderer: UnformattedMessage })),
  "MarkdownRenderer"
);

export function preloadMarkdown() {
  void Renderer.preload?.();
}

export function Markdown(props: StreamdownProps) {
  return (
    <Suspense fallback={<span className="studio__thinking">Sketching…</span>}>
      <Renderer {...props} />
    </Suspense>
  );
}
