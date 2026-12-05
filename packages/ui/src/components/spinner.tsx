import { cn } from "../lib/utils"
import { Icon, type IconProps } from "./icon"

function Spinner({ className, ...props }: Omit<IconProps, "name">) {
  return (
    <Icon
      name="loader"
      role="status"
      aria-label="Loading"
      className={cn("size-4 animate-spin", className)}
      {...props}
    />
  )
}

export { Spinner }
