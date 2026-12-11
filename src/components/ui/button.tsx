"use client"

import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"
import { Loader2 } from "lucide-react"

import { cn } from "@/lib/utils"

const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center border border-transparent font-normal tracking-tight whitespace-nowrap outline-none select-none transition-[transform,background-color,border-color,box-shadow,color] duration-150 ease-smooth active:duration-100 [&.w-full]:active:scale-[0.99] focus-visible:ring-1 focus-visible:ring-[#141413]/10 focus-visible:ring-offset-0 disabled:pointer-events-none disabled:opacity-50 disabled:hover:translate-y-0 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg]:stroke-[1.5]",
  {
    variants: {
      variant: {
        default:
          "bg-[#D97757] text-white hover:bg-[#C46A4D] active:bg-[#C46A4D] active:brightness-95 shadow-input",
        outline:
          "border-[#E2E2DF] bg-transparent text-[#1F1E1D] hover:bg-[#EBEBE9] hover:text-[#141413] active:bg-[#E4E4E1]",
        secondary:
          "bg-[#F1F1F0] text-[#1F1E1D] hover:bg-[#EBEBE9] active:bg-[#E4E4E1]",
        ghost:
          "text-[#1F1E1D] hover:bg-[#EBEBE9] hover:text-[#141413] active:bg-[#E4E4E1]",
        destructive:
          "bg-status-danger/[0.08] text-status-danger border border-status-danger/20 hover:bg-status-danger/15 active:bg-status-danger/20",
        link: "text-[#D97757] underline-offset-4 hover:underline hover:translate-y-0 active:scale-100",
      },
      size: {
        // M 标准级 (28px, h-7 px-2.5 text-[14px]) - 常规中小按钮按压缩放 0.98
        default:
          "h-7 gap-1 rounded-md px-2.5 text-[14px] active:scale-[0.98] has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2 [&_svg:not([class*='size-'])]:size-3.5",
        m: "h-7 gap-1 rounded-md px-2.5 text-[14px] active:scale-[0.98] has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2 [&_svg:not([class*='size-'])]:size-3.5",
        sm: "h-7 gap-1 rounded-md px-2.5 text-[14px] active:scale-[0.98] has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2 [&_svg:not([class*='size-'])]:size-3.5",
        // S 紧凑级 (24px, h-6 px-2 text-[12px]) - 常规中小按钮按压缩放 0.98
        s: "h-6 gap-1 rounded-md px-2 text-[12px] active:scale-[0.98] has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
        xs: "h-6 gap-1 rounded-md px-2 text-[12px] active:scale-[0.98] has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
        // L 主控级 (40px, h-10 px-4 text-[14px]) - 宽长型主按钮收敛为 0.99
        l: "h-10 gap-2 rounded-md px-4 text-[14px] active:scale-[0.99] has-data-[icon=inline-end]:pr-3 has-data-[icon=inline-start]:pl-3 [&_svg:not([class*='size-'])]:size-4",
        lg: "h-10 gap-2 rounded-md px-4 text-[14px] active:scale-[0.99] has-data-[icon=inline-end]:pr-3 has-data-[icon=inline-start]:pl-3 [&_svg:not([class*='size-'])]:size-4",
        // 纯图标按钮统一按压缩放 0.94
        icon: "size-7 rounded-md active:scale-[0.94] [&_svg:not([class*='size-'])]:size-3.5",
        "icon-m": "size-7 rounded-md active:scale-[0.94] [&_svg:not([class*='size-'])]:size-3.5",
        "icon-sm": "size-7 rounded-md active:scale-[0.94] [&_svg:not([class*='size-'])]:size-3.5",
        "icon-s": "size-6 rounded-md active:scale-[0.94] [&_svg:not([class*='size-'])]:size-3",
        "icon-xs": "size-6 rounded-md active:scale-[0.94] [&_svg:not([class*='size-'])]:size-3",
        "icon-l": "size-10 rounded-md active:scale-[0.94] [&_svg:not([class*='size-'])]:size-4",
        "icon-lg": "size-10 rounded-md active:scale-[0.94] [&_svg:not([class*='size-'])]:size-4",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

export interface ButtonProps
  extends ButtonPrimitive.Props,
    VariantProps<typeof buttonVariants> {
  loading?: boolean
}

function Button({
  className,
  variant = "default",
  size = "default",
  loading = false,
  disabled,
  children,
  ...props
}: ButtonProps) {
  const spinnerColor =
    variant === "default"
      ? "text-white"
      : variant === "destructive"
        ? "text-status-danger"
        : variant === "link"
          ? "text-[#D97757]"
          : "text-[#1F1E1D]"

  const spinnerSize =
    size === "s" || size === "xs" || size === "icon-s" || size === "icon-xs"
      ? "size-3"
      : size === "l" || size === "lg" || size === "icon-l" || size === "icon-lg"
        ? "size-4"
        : "size-3.5"

  return (
    <ButtonPrimitive
      data-slot="button"
      data-loading={loading ? "" : undefined}
      aria-busy={loading || undefined}
      disabled={disabled || loading}
      className={cn(
        buttonVariants({ variant, size, className }),
        loading && "relative select-none text-transparent! [&>*]:invisible"
      )}
      {...props}
    >
      {loading && (
        <span className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <Loader2 className={cn(spinnerSize, "animate-spin", spinnerColor)} />
        </span>
      )}
      {children}
    </ButtonPrimitive>
  )
}

export { Button, buttonVariants }

/* [Claude 设计契约] S(24px) / M(28px) / L(40px) 三档高度体系，按压分级 L/全宽 0.99、常规中小 0.98、图标 0.94，原生防跳宽 loading 支持 */
