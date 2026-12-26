"use client"

import { MessageSquare, Send } from "lucide-react"
import { cn } from "@/lib/utils"

interface InboxTabSwitcherProps {
  activeTab: "dm" | "comments"
  onTabChange: (tab: "dm" | "comments") => void
}

export function InboxTabSwitcher({ activeTab, onTabChange }: InboxTabSwitcherProps) {
  return (
    <div
      role="tablist"
      aria-label="Inbox sections"
      className="inline-flex items-center gap-1 p-1 bg-muted rounded-xl"
    >
      <button
        type="button"
        role="tab"
        aria-selected={activeTab === "dm"}
        onClick={() => onTabChange("dm")}
        className={cn(
          "flex items-center gap-1.5 px-3 py-1.5 min-h-9 md:min-h-7 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap",
          activeTab === "dm"
            ? "bg-background text-foreground shadow-sm"
            : "text-muted-foreground hover:text-foreground"
        )}
      >
        <Send className="w-3.5 h-3.5" aria-hidden="true" />
        <span>DMs</span>
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={activeTab === "comments"}
        onClick={() => onTabChange("comments")}
        className={cn(
          "flex items-center gap-1.5 px-3 py-1.5 min-h-9 md:min-h-7 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap",
          activeTab === "comments"
            ? "bg-background text-foreground shadow-sm"
            : "text-muted-foreground hover:text-foreground"
        )}
      >
        <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
        <span>Comments</span>
      </button>
    </div>
  )
}
