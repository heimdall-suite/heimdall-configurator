// Form controls in shadcn/ui's style. Native <select> and checkbox instead of
// shadcn's Radix-based ones: accessible out of the box, zero dependencies.
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils.ts';

const field =
  'rounded-md border border-input bg-transparent shadow-xs transition-[color,box-shadow] outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:bg-input/30';

export function Input({ className, ...props }: ComponentProps<'input'>) {
  return <input className={cn(field, 'h-9 w-28 px-3 py-1 text-sm tabular-nums', className)} {...props} />;
}

export function NativeSelect({ className, ...props }: ComponentProps<'select'>) {
  return <select className={cn(field, 'h-9 min-w-32 px-2 py-1 text-sm', className)} {...props} />;
}

export function Checkbox({ className, ...props }: Omit<ComponentProps<'input'>, 'type'>) {
  return <input type="checkbox" className={cn('size-4 accent-primary', className)} {...props} />;
}
