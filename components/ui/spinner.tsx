import { Loader2Icon } from "lucide-react"
import { cn } from "@/lib/utils"

const SIZE_CLASSES = {
  xs: "size-3",
  sm: "size-4",
  md: "size-5",
} as const

interface SpinnerProps extends React.ComponentProps<"svg"> {
  size?: keyof typeof SIZE_CLASSES
}

function Spinner({ className, size = "sm", ...props }: SpinnerProps) {
  return (
    <Loader2Icon
      role="status"
      aria-label="Loading"
      className={cn(SIZE_CLASSES[size], "animate-spin motion-reduce:animate-none", className)}
      {...props}
    />
  )
}

export { Spinner }
