"use client"

import * as React from "react"
import { MessageScroller as MessageScrollerPrimitive } from "@shadcn/react/message-scroller"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"

function MessageScrollerProvider({
  ...props
}: React.ComponentProps<typeof MessageScrollerPrimitive.Provider>) {
  return <MessageScrollerPrimitive.Provider {...props} />
}

function MessageScroller({
  className,
  ...props
}: React.ComponentProps<typeof MessageScrollerPrimitive.Root>) {
  return (
    <MessageScrollerPrimitive.Root
      className={cn("group/message-scroller relative flex min-h-0 flex-1 flex-col", className)}
      {...props}
    />
  )
}

function MessageScrollerViewport({
  className,
  ...props
}: React.ComponentProps<typeof MessageScrollerPrimitive.Viewport>) {
  return (
    <MessageScrollerPrimitive.Viewport
      className={cn("flex min-h-0 flex-1 flex-col overflow-y-auto outline-none", className)}
      {...props}
    />
  )
}

function MessageScrollerContent({
  className,
  ...props
}: React.ComponentProps<typeof MessageScrollerPrimitive.Content>) {
  return (
    <MessageScrollerPrimitive.Content
      className={cn("flex flex-col gap-4", className)}
      {...props}
    />
  )
}

function MessageScrollerItem({
  className,
  ...props
}: React.ComponentProps<typeof MessageScrollerPrimitive.Item>) {
  return (
    <MessageScrollerPrimitive.Item
      className={cn("[content-visibility:auto] [contain-intrinsic-size:auto_5rem]", className)}
      {...props}
    />
  )
}

function MessageScrollerButton({
  className,
  ...props
}: React.ComponentProps<typeof MessageScrollerPrimitive.Button>) {
  return (
    <MessageScrollerPrimitive.Button
      className={className}
      render={
        <Button
          variant="outline"
          size="sm"
          className={cn(
            // Fades up when you scroll away from the newest message.
            "absolute inset-x-0 bottom-2 z-10 mx-auto h-[30px] w-fit gap-1.5 rounded-none bg-parsel-surface px-3 text-xs shadow-[0_6px_18px_-10px_rgb(0_0_0/0.4)]",
            "translate-y-1.5 opacity-0 group-data-[scrollable=end]/message-scroller:translate-y-0 group-data-[scrollable=end]/message-scroller:opacity-100",
            "data-[active=false]:pointer-events-none data-[active=false]:translate-y-1.5 data-[active=false]:opacity-0",
            className
          )}
          aria-label="Jump to latest message"
        >
          <span aria-hidden="true">↓</span> Latest
        </Button>
      }
      {...props}
    />
  )
}

export {
  MessageScrollerProvider,
  MessageScroller,
  MessageScrollerViewport,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerButton,
}
