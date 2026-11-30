import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import type { ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

export const buttonVariants = cva(
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg text-sm font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-45 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 cursor-pointer active:scale-[0.985]",
  {
    variants: {
      variant: {
        default: "bg-foreground text-background hover:bg-foreground/88",
        accent: "bg-foreground text-background hover:bg-foreground/88",
        destructive:
          "bg-destructive text-destructive-foreground hover:bg-destructive/90",
        outline:
          "border border-border/90 bg-transparent text-foreground hover:bg-foreground/[0.04] dark:hover:bg-foreground/[0.07]",
        secondary:
          "bg-foreground/[0.055] text-foreground hover:bg-foreground/[0.09] dark:bg-foreground/[0.08] dark:hover:bg-foreground/[0.13]",
        ghost:
          "text-foreground/80 hover:bg-foreground/[0.05] hover:text-foreground dark:hover:bg-foreground/[0.08]",
        link: "text-foreground underline-offset-4 hover:underline",
      },
      size: {
        default: "h-9 px-4 py-2",
        sm: "h-8 rounded-lg px-3 text-[13px]",
        xs: "h-7 rounded-md px-2.5 text-xs",
        lg: "h-11 rounded-lg px-5 text-sm",
        icon: "size-9",
        "icon-sm": "size-8",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export function Button({ className, variant, size, asChild = false, ...props }: ButtonProps) {
  const Comp = asChild ? Slot : "button";
  return <Comp className={cn(buttonVariants({ variant, size, className }))} {...props} />;
}
