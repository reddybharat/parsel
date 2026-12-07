import * as React from "react";
import * as CheckboxPrimitive from "@radix-ui/react-checkbox";

import { cn } from "@/lib/utils";

const Checkbox = React.forwardRef<
  React.ElementRef<typeof CheckboxPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof CheckboxPrimitive.Root>
>(({ className, ...props }, ref) => (
  <CheckboxPrimitive.Root
    ref={ref}
    className={cn(
      "press peer size-4 shrink-0 rounded-none border border-input bg-background shadow-none [--press:0.9]",
      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
      "disabled:cursor-not-allowed disabled:opacity-50",
      "data-[state=checked]:border-parsel-primary data-[state=checked]:bg-parsel-primary data-[state=checked]:text-primary-foreground",
      "data-[state=indeterminate]:border-parsel-primary data-[state=indeterminate]:bg-parsel-primary data-[state=indeterminate]:text-primary-foreground",
      className,
    )}
    {...props}
  >
    <CheckboxPrimitive.Indicator className="flex items-center justify-center text-current">
      <svg viewBox="0 0 12 12" className="size-[11px]" fill="none" stroke="currentColor" strokeWidth={3} aria-hidden="true">
        {props.checked === "indeterminate" ? (
          <path d="M2.5 6h7" />
        ) : (
          <path className="tick-draw" d="M2 6.5l2.5 2.5L10 3.5" />
        )}
      </svg>
    </CheckboxPrimitive.Indicator>
  </CheckboxPrimitive.Root>
));
Checkbox.displayName = CheckboxPrimitive.Root.displayName;

export { Checkbox };
