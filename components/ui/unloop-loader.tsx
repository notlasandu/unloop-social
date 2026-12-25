import { cn } from "@/lib/utils"

interface LoaderProps {
  className?: string
  label?: string
}

/**
 * Branded orbital Unloop Social loader. Adapts to light/dark mode and
 * respects prefers-reduced-motion.
 */
export function UnloopLoader({ className, label = "Loading" }: LoaderProps) {
  return (
    <div
      role="status"
      aria-label={label}
      className={cn("flex flex-col items-center justify-center gap-3", className)}
    >
      <div className="relative flex size-11 items-center justify-center">
        <span
          aria-hidden="true"
          className="absolute inset-0 rounded-full border-2 border-border/60 border-t-foreground animate-spin motion-reduce:animate-none"
        />
        <svg
          aria-hidden="true"
          viewBox="0 0 32 32"
          className="size-5 text-foreground animate-pulse motion-reduce:animate-none"
        >
          <path
            d="M9 10v8.5a7 7 0 0 0 14 0V14l3-3m-4.5 0H26v4.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>
      <span className="sr-only">{label}</span>
    </div>
  )
}

/**
 * Full-viewport-area centered loader for dashboard pages and route transitions.
 * Anchored consistently so tabbing between sidebar pages never jumps.
 */
export function PageLoader({ className, label }: LoaderProps) {
  return (
    <div
      className={cn(
        "flex min-h-[calc(100dvh-4rem)] w-full items-center justify-center md:min-h-screen",
        className
      )}
    >
      <UnloopLoader label={label} />
    </div>
  )
}

/**
 * Centered loader for cards, inbox panes, and media grids.
 */
export function SectionLoader({ className, label }: LoaderProps) {
  return (
    <div className={cn("flex w-full items-center justify-center py-12", className)}>
      <UnloopLoader label={label} />
    </div>
  )
}
