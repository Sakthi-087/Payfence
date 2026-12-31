import {Slot} from '@radix-ui/react-slot';
import {cva,type VariantProps} from 'class-variance-authority';
import {clsx,type ClassValue} from 'clsx';
import {twMerge} from 'tailwind-merge';
import type {ButtonHTMLAttributes} from 'react';
export const cn=(...v:ClassValue[])=>twMerge(clsx(v));
const buttonVariants=cva('inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed',{variants:{variant:{default:'bg-emerald-800 text-white hover:bg-emerald-900',outline:'border border-slate-200 bg-white text-slate-800 hover:bg-slate-50',ghost:'text-slate-700 hover:bg-slate-100',danger:'bg-red-50 text-red-700 hover:bg-red-100'},size:{default:'min-h-10',sm:'min-h-8 py-1.5 px-3 text-xs'}},defaultVariants:{variant:'default',size:'default'}});
export function Button({className,variant,size,asChild,...props}:ButtonHTMLAttributes<HTMLButtonElement>&VariantProps<typeof buttonVariants>&{asChild?:boolean}){const Component=asChild?Slot:'button';return <Component className={cn(buttonVariants({variant,size}),className)} {...props}/>;}
