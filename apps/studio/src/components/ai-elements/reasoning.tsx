// @effect-diagnostics globalDate:off -- The UI measures elapsed wall time only for the native reasoning disclosure label.
"use client";

import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@sketchi/ui/components/collapsible";
import { cn } from "@sketchi/ui/lib/utils";
import { Icon } from "@sketchi/ui/components/icon";
import type { ComponentProps, ReactNode } from "react";
import { createContext, memo, useCallback, useContext, useMemo, useState } from "react";
import { Streamdown } from "streamdown";

import { studioStreamdownIcons } from "./streamdown-icons";
import { studioStreamdownPlugins } from "./streamdown-plugins";

interface ReasoningContextValue {
  isStreaming: boolean;
  duration: number | undefined;
}

const ReasoningContext = createContext<ReasoningContextValue | null>(null);

export const useReasoning = () => {
  const context = useContext(ReasoningContext);
  if (!context) {
    throw new Error("Reasoning components must be used within Reasoning");
  }
  return context;
};

export type ReasoningProps = Omit<ComponentProps<typeof Collapsible>, "ref"> & {
  isStreaming?: boolean;
};

const MS_IN_S = 1000;

export const Reasoning = memo(
  ({
    className,
    isStreaming = false,
    children,
    ...props
  }: ReasoningProps) => {
    const [duration, setDuration] = useState<number>();

    const measureWhileAttached = useCallback(() => {
      const startedAt = Date.now();
      return () =>
        setDuration(
          Math.max(1, Math.ceil((Date.now() - startedAt) / MS_IN_S))
        );
    }, []);

    const contextValue = useMemo(
      () => ({ duration, isStreaming }),
      [duration, isStreaming]
    );

    return (
      <ReasoningContext.Provider value={contextValue}>
        <Collapsible
          className={cn("not-prose mb-4", className)}
          ref={isStreaming ? measureWhileAttached : undefined}
          {...props}
        >
          {children}
        </Collapsible>
      </ReasoningContext.Provider>
    );
  }
);

export type ReasoningTriggerProps = ComponentProps<
  typeof CollapsibleTrigger
> & {
  getThinkingMessage?: (isStreaming: boolean, duration?: number) => ReactNode;
};

const defaultGetThinkingMessage = (isStreaming: boolean, duration?: number) => {
  if (isStreaming) {
    return <p className="studio__shimmer">Thinking...</p>;
  }
  if (duration === undefined) {
    return <p>Thought for a few seconds</p>;
  }
  return (
    <p>
      Thought for {duration} {duration === 1 ? "second" : "seconds"}
    </p>
  );
};

export const ReasoningTrigger = memo(
  ({
    className,
    children,
    getThinkingMessage = defaultGetThinkingMessage,
    ...props
  }: ReasoningTriggerProps) => {
    const { isStreaming, duration } = useReasoning();

    return (
      <CollapsibleTrigger
        className={cn(
          "group flex w-full items-center gap-2 text-muted-foreground text-sm transition-colors hover:text-foreground",
          className
        )}
        {...props}
      >
        {children ?? (
          <>
            <Icon name="brain" className="size-4" />
            {getThinkingMessage(isStreaming, duration)}
            <Icon name="chevron-down"
              className="size-4 transition-transform group-data-[state=open]:rotate-180"
            />
          </>
        )}
      </CollapsibleTrigger>
    );
  }
);

export type ReasoningContentProps = ComponentProps<
  typeof CollapsibleContent
> & {
  children: string;
};

export const ReasoningContent = memo(
  ({ className, children, ...props }: ReasoningContentProps) => (
    <CollapsibleContent
      className={cn(
        "mt-4 text-sm",
        "data-[state=closed]:fade-out-0 data-[state=closed]:slide-out-to-top-2 data-[state=open]:slide-in-from-top-2 text-muted-foreground outline-none data-[state=closed]:animate-out data-[state=open]:animate-in",
        className
      )}
      {...props}
    >
      <Streamdown icons={studioStreamdownIcons} plugins={studioStreamdownPlugins}>
        {children}
      </Streamdown>
    </CollapsibleContent>
  )
);

Reasoning.displayName = "Reasoning";
ReasoningTrigger.displayName = "ReasoningTrigger";
ReasoningContent.displayName = "ReasoningContent";
