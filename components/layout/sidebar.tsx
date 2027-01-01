"use client"

import type React from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { Brain, ChevronLeft, ChevronRight, LogOut, Sparkles } from "lucide-react"
import { cn } from "@/lib/utils"
import { ThemeToggle } from "@/components/theme-toggle"
import { NotificationsBell } from "@/components/layout/NotificationsBell"

const NAV = [
  { href: "/dashboard", label: "Home", icon: "/icons/home.svg" },
  { href: "/dashboard/automations", label: "Auto replies", icon: "/icons/journal.svg" },
  { href: "/dashboard/inbox", label: "Conversations", icon: "/icons/chat.svg" },
  { href: "/dashboard/ice-breakers", label: "Conversation starters", icon: "/icons/squads.svg" },
  { href: "/dashboard/analytics", label: "Insights", icon: "/icons/analytics.svg" },
  { href: "/dashboard/diagnostics", label: "Diagnostics", icon: "/icons/code.svg" },
]

interface SidebarProps extends React.HTMLAttributes<HTMLDivElement> {
  username?: string
  profilePic?: string | null
  onLogout?: () => void
  onNavigate?: () => void
  collapsed?: boolean
  onToggle?: () => void
}

export function Sidebar({ className, username = "creator", profilePic, onLogout, onNavigate, collapsed = false, onToggle, ...props }: SidebarProps) {
  const pathname = usePathname()

  const itemClass = (active: boolean) => cn(
    "relative flex h-10 items-center rounded-lg text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
    collapsed ? "justify-center px-0" : "gap-3 px-3",
    active ? "bg-sidebar-accent text-sidebar-foreground" : "text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground",
  )

  return (
    <aside className={cn("flex flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground", className)} {...props}>
      <div className={cn("flex h-16 items-center border-b border-sidebar-border", collapsed ? "justify-center" : "px-3")}>
        <Link href="/dashboard" onClick={onNavigate} aria-label="Unloop Social home" className={cn("flex items-center gap-2.5 rounded-lg", !collapsed && "px-2")}>
          <img src="/apple-icon.png" alt="" className="size-8 shrink-0 rounded-lg" />
          {!collapsed && <span className="text-sm font-semibold tracking-tight">Unloop Social</span>}
        </Link>
        {!collapsed && <div className="ml-auto flex items-center gap-1"><NotificationsBell className="size-8" />{onToggle && <button onClick={onToggle} aria-label="Collapse sidebar" title="Collapse sidebar" className="flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground"><ChevronLeft className="size-4" /></button>}</div>}
      </div>

      {collapsed && <div className="px-3 pt-3 flex flex-col items-center gap-1"><NotificationsBell className="size-9" />{onToggle && <button onClick={onToggle} aria-label="Expand sidebar" title="Expand sidebar" className="flex size-10 w-full items-center justify-center rounded-lg text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground"><ChevronRight className="size-4" /></button>}</div>}

      <nav className="flex-1 flex flex-col px-3 py-3" aria-label="Dashboard navigation">
        <div className="space-y-1">
          {NAV.map(item => {
            const active = pathname === item.href
            return <Link key={item.href} href={item.href} onClick={onNavigate} aria-current={active ? "page" : undefined} aria-label={collapsed ? item.label : undefined} title={collapsed ? item.label : undefined} className={itemClass(active)}>
              <img src={item.icon} alt="" className={cn("size-4 shrink-0 dark:invert", active && item.href === "/dashboard" && "dark:invert-0")} />
              {!collapsed && <span className="truncate">{item.label}</span>}
            </Link>
          })}
          <Link href="/dashboard/ai-assistant" onClick={onNavigate} aria-current={pathname === "/dashboard/ai-assistant" ? "page" : undefined} aria-label={collapsed ? "AI Assistant" : undefined} title={collapsed ? "AI Assistant" : undefined} className={itemClass(pathname === "/dashboard/ai-assistant")}>
            <Brain className="size-4 shrink-0" />
            {!collapsed && <span className="truncate">AI Assistant</span>}
          </Link>
        </div>

        <div className="mt-auto space-y-1 border-t border-sidebar-border pt-3">
          <Link href="/dashboard/mcp" onClick={onNavigate} aria-current={pathname === "/dashboard/mcp" ? "page" : undefined} aria-label={collapsed ? "MCP Engine & Docs" : undefined} title={collapsed ? "MCP Engine & Docs" : undefined} className={itemClass(pathname === "/dashboard/mcp")}>
            <img src="/icons/code.svg" alt="" className="size-4 shrink-0 dark:invert" />
            {!collapsed && <span className="truncate">MCP Engine &amp; Docs</span>}
          </Link>
          <Link href="/dashboard/settings" onClick={onNavigate} aria-current={pathname === "/dashboard/settings" ? "page" : undefined} aria-label={collapsed ? "Preferences" : undefined} title={collapsed ? "Preferences" : undefined} className={itemClass(pathname === "/dashboard/settings")}>
            <img src="/icons/profile.svg" alt="" className="size-4 shrink-0 dark:invert" />
            {!collapsed && <span>Preferences</span>}
          </Link>
          <Link href="/dashboard/about" onClick={onNavigate} aria-current={pathname === "/dashboard/about" ? "page" : undefined} aria-label={collapsed ? "About Developer" : undefined} title={collapsed ? "About Developer" : undefined} className={itemClass(pathname === "/dashboard/about")}>
            <Sparkles className="size-4 shrink-0" />
            {!collapsed && <span>About Developer</span>}
          </Link>
        </div>
      </nav>

      <div className="border-t border-sidebar-border p-3">
        {!collapsed && <div className="mb-3 flex items-center justify-between px-1"><span className="text-xs text-muted-foreground">Appearance</span><ThemeToggle className="h-7 w-14" /></div>}
        <div className={cn("flex items-center rounded-lg bg-sidebar-accent p-2", collapsed ? "justify-center" : "gap-2.5")}>
          <div className="flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-sidebar-primary text-xs font-semibold text-sidebar-primary-foreground">
            {profilePic ? <img src={profilePic} alt={username} className="size-full object-cover" /> : username.charAt(0).toUpperCase()}
          </div>
          {!collapsed && <><div className="min-w-0 flex-1"><p className="truncate text-xs font-medium">@{username}</p><p className="mt-0.5 text-[11px] text-muted-foreground">Instagram connected</p></div><button onClick={onLogout} aria-label="Log out" title="Log out" className="flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-sidebar hover:text-destructive"><LogOut className="size-4" /></button></>}
        </div>
      </div>
    </aside>
  )
}
