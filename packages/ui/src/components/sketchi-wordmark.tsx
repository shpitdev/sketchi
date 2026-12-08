import * as React from "react"

import { cn } from "../lib/utils"
import {
  WORDMARK_HEIGHT,
  WORDMARK_PATH,
  WORDMARK_WIDTH,
} from "./sketchi-wordmark-ink"

function SketchiWordmark({
  className,
  title,
  ...props
}: Omit<React.ComponentProps<"svg">, "children"> & {
  // Omit it when the surrounding link already names the mark.
  title?: string
}) {
  return (
    <svg
      aria-hidden={title ? undefined : true}
      className={cn(
        "block h-[var(--sketchi-wordmark-height,30px)] w-auto shrink-0",
        className
      )}
      data-slot="sketchi-wordmark"
      fill="currentColor"
      height={30}
      role={title ? "img" : undefined}
      viewBox={`0 0 ${WORDMARK_WIDTH} ${WORDMARK_HEIGHT}`}
      width={Math.round((30 * WORDMARK_WIDTH) / WORDMARK_HEIGHT)}
      xmlns="http://www.w3.org/2000/svg"
      {...props}
    >
      {title ? <title>{title}</title> : null}
      <path d={WORDMARK_PATH} />
    </svg>
  )
}

export { SketchiWordmark }
