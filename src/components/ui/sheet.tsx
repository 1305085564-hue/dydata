"use client"

import * as React from "react"
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog"
import { XIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

type SheetSide = "right" | "left" | "top" | "bottom"

const sideClasses: Record<SheetSide, string> = {
  right:
    "top-[var(--app-top-offset,64px)] bottom-0 right-0 h-[calc(100dvh-var(--app-top-offset,64px))] rounded-l-2xl data-open:animate-in data-open:fade-in-0 data-open:slide-in-from-right-16 data-closed:animate-out data-closed:fade-out-0 data-closed:slide-out-to-right-16",
  left:
    "top-[var(--app-top-offset,64px)] bottom-0 left-0 h-[calc(100dvh-var(--app-top-offset,64px))] rounded-r-2xl data-open:animate-in data-open:fade-in-0 data-open:slide-in-from-left-16 data-closed:animate-out data-closed:fade-out-0 data-closed:slide-out-to-left-16",
  top:
    "top-[var(--app-top-offset,64px)] inset-x-0 w-full rounded-b-2xl data-open:animate-in data-open:fade-in-0 data-open:slide-in-from-top-16 data-closed:animate-out data-closed:fade-out-0 data-closed:slide-out-to-top-16",
  bottom:
    "inset-x-0 bottom-0 w-full rounded-t-2xl data-open:animate-in data-open:fade-in-0 data-open:slide-in-from-bottom-16 data-closed:animate-out data-closed:fade-out-0 data-closed:slide-out-to-bottom-16",
}

function Sheet({ ...props }: DialogPrimitive.Root.Props) {
  return <DialogPrimitive.Root data-slot="sheet" {...props} />
}

function SheetTrigger({ ...props }: DialogPrimitive.Trigger.Props) {
  return <DialogPrimitive.Trigger data-slot="sheet-trigger" {...props} />
}

function SheetClose({ ...props }: DialogPrimitive.Close.Props) {
  return <DialogPrimitive.Close data-slot="sheet-close" {...props} />
}

function SheetPortal({ ...props }: DialogPrimitive.Portal.Props) {
  return <DialogPrimitive.Portal data-slot="sheet-portal" {...props} />
}

function SheetOverlay({ className, ...props }: DialogPrimitive.Backdrop.Props) {
  return (
    <DialogPrimitive.Backdrop
      data-slot="sheet-overlay"
      className={cn(
        "fixed top-[var(--app-top-offset,64px)] bottom-0 inset-x-0 isolate z-[70] bg-[#141413]/20 ease-smooth data-open:duration-240 data-closed:duration-180 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0",
        className,
      )}
      {...props}
    />
  )
}

interface SheetContentProps extends DialogPrimitive.Popup.Props {
  side?: SheetSide
  showCloseButton?: boolean
  overlayClassName?: string
}

function SheetContent({
  className,
  children,
  side = "right",
  showCloseButton = true,
  overlayClassName,
  ...props
}: SheetContentProps) {
  return (
    <SheetPortal>
      <SheetOverlay className={overlayClassName} />
      <DialogPrimitive.Popup
        data-slot="sheet-content"
        className={cn(
          "fixed z-[70] flex flex-col gap-4 overscroll-contain bg-white text-[14px] text-[#1F1E1D] shadow-claude-dialog outline-none ease-smooth data-open:duration-240 data-closed:duration-180",
          sideClasses[side],
          className,
        )}
        {...props}
      >
        {children}
        {showCloseButton && (
          <DialogPrimitive.Close
            data-slot="sheet-close"
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                className="absolute top-3 right-3"
              />
            }
          >
            <XIcon />
            <span className="sr-only">关闭</span>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Popup>
    </SheetPortal>
  )
}

function SheetHeader({
  className,
  orientation = "horizontal",
  ...props
}: React.ComponentProps<"div"> & {
  /** 默认横排两端对齐（标题左、操作右）；竖排为可选变体 */
  orientation?: "horizontal" | "vertical"
}) {
  return (
    <div
      data-slot="sheet-header"
      data-orientation={orientation}
      className={cn(
        "flex border-b border-[#E2E2DF]/60 px-6 py-4",
        orientation === "vertical"
          ? "flex-col gap-1"
          : "items-center justify-between gap-3 [&>*:only-child]:flex-1",
        className,
      )}
      {...props}
    />
  )
}

function SheetBody({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-body"
      className={cn("min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 py-4", className)}
      {...props}
    />
  )
}

function SheetFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-footer"
      className={cn(
        "flex flex-col-reverse gap-2 border-t border-[#E2E2DF] px-6 py-4 sm:flex-row sm:justify-end",
        className,
      )}
      {...props}
    />
  )
}

function SheetTitle({ className, ...props }: DialogPrimitive.Title.Props) {
  return (
    <DialogPrimitive.Title
      data-slot="sheet-title"
      className={cn(
        "font-serif text-[20px] leading-[1.30] tracking-tight text-[#141413]",
        className,
      )}
      {...props}
    />
  )
}

function SheetDescription({
  className,
  ...props
}: DialogPrimitive.Description.Props) {
  return (
    <DialogPrimitive.Description
      data-slot="sheet-description"
      className={cn("text-[14px] leading-[1.6] text-[#1F1E1D]", className)}
      {...props}
    />
  )
}

export {
  Sheet,
  SheetTrigger,
  SheetClose,
  SheetPortal,
  SheetOverlay,
  SheetContent,
  SheetHeader,
  SheetBody,
  SheetFooter,
  SheetTitle,
  SheetDescription,
}
