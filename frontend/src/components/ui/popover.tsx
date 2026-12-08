import * as React from "react"
import * as PopoverPrimitive from "@radix-ui/react-popover"

import { usePointerCloseFocus } from "@/hooks/usePointerCloseFocus"
import { cn } from "@/lib/utils"

const Popover = PopoverPrimitive.Root

const PopoverTrigger = PopoverPrimitive.Trigger

const PopoverAnchor = PopoverPrimitive.Anchor

const PopoverContent = React.forwardRef<
  React.ElementRef<typeof PopoverPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof PopoverPrimitive.Content>
>(({ className, align = "center", sideOffset = 4, onPointerDown, onPointerDownOutside, onKeyDown, onCloseAutoFocus, ...props }, ref) => {
  const closeFocus = usePointerCloseFocus({ onPointerDown, onPointerDownOutside, onKeyDown, onCloseAutoFocus })

  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        ref={ref}
        align={align}
        sideOffset={sideOffset}
        className={cn(
          "pop-motion z-50 w-72 origin-[--radix-popover-content-transform-origin] rounded-none border bg-popover p-4 text-popover-foreground shadow-[0_10px_30px_-12px_rgb(0_0_0/0.3)] outline-none",
          className
        )}
        {...closeFocus}
        {...props}
      />
    </PopoverPrimitive.Portal>
  )
})
PopoverContent.displayName = PopoverPrimitive.Content.displayName

export { Popover, PopoverTrigger, PopoverContent, PopoverAnchor }
