import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/cn';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[10px] text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c9a227] disabled:pointer-events-none disabled:opacity-55 min-h-[44px] lg:min-h-[42px] px-4',
  {
    variants: {
      variant: {
        primary:
          'bg-navy text-white border border-navy hover:bg-navy-light active:bg-navy-dark',
        gold: 'bg-gold text-navy-dark font-bold border border-gold hover:bg-gold-light',
        secondary:
          'bg-white text-navy border border-[#cbd5e1] hover:bg-canvas hover:border-navy',
        ghost: 'bg-transparent text-navy hover:bg-navy-tint',
        danger:
          'bg-[#b91c1c] text-white border border-[#b91c1c] hover:bg-[#991b1b]',
      },
      size: {
        default: 'min-h-[44px] lg:min-h-[42px] px-4',
        sm: 'min-h-[40px] lg:min-h-[36px] px-3 text-xs',
        icon: 'h-11 w-11 lg:h-10 lg:w-10 p-0',
      },
    },
    defaultVariants: {
      variant: 'primary',
      size: 'default',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        ref={ref}
        className={cn(buttonVariants({ variant, size, className }))}
        {...props}
      />
    );
  },
);
Button.displayName = 'Button';
