import * as React from "react"

import { cn } from "@/lib/utils"

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        // Field surface: --well (recessed) + --line-strong border, which is the
        // measured 3:1 control boundary. Focus is a 2px copper --ring ring that
        // sits flush on that boundary: InputGroupInput neutralises the indicator
        // with ring-0/border-0 (see input-group.tsx), so a ring-offset halo would
        // survive that override and paint inside every grouped field.
        "h-8 w-full min-w-0 rounded-md border border-input bg-well px-2.5 py-1 text-base transition-colors duration-(--duration-1) file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-small file:font-medium file:text-foreground placeholder:text-text-3 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-well/60 disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 md:text-body",
        className
      )}
      {...props}
    />
  )
}

export { Input }
