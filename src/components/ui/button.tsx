import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-[color,background-color,box-shadow,transform,opacity] duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 disabled:pointer-events-none disabled:opacity-40 active:not-disabled:scale-[0.96] [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-accent text-accent-fg shadow-border hover:opacity-90",
        secondary:
          "bg-raised text-fg shadow-border hover:shadow-border-hover",
        outline:
          "bg-transparent text-fg shadow-border hover:bg-raised hover:shadow-border-hover",
        ghost: "text-muted hover:bg-raised hover:text-fg",
        paper: "bg-paper text-ink hover:opacity-90",
      },
      size: {
        default: "h-11 px-4",
        sm: "h-9 rounded-sm px-3 text-xs",
        lg: "h-12 rounded-lg px-6",
        icon: "size-11",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  },
);
Button.displayName = "Button";

function SaveButton({
  dirty,
  pending = false,
  className,
  children,
  disabled,
  ...props
}: ButtonProps & { dirty: boolean; pending?: boolean }) {
  return (
    <Button
      type="button"
      variant={dirty ? "default" : "secondary"}
      disabled={disabled || !dirty || pending}
      className={cn(!dirty && "disabled:opacity-100", className)}
      {...props}
    >
      {children}
    </Button>
  );
}

export { Button, SaveButton, buttonVariants };
