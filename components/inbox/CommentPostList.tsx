"use client"

import { useMemo } from "react"
import { MessageSquare, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { InboxTabSwitcher } from "@/components/inbox/InboxTabSwitcher"
import { cn } from "@/lib/utils"
import type { PostComment, InboxPlatform } from "@/types/db"

interface CommentPostListProps {
  comments: PostComment[]
  selectedPostId: string | null
  platformFilter: "all" | InboxPlatform
  onSelectPost: (postId: string) => void
  onPlatformChange: (platform: "all" | InboxPlatform) => void
  onRefresh: () => void
  isRefreshing: boolean
  hasMore?: boolean
  loadingMore?: boolean
  onLoadMore?: () => void
  activeTab: "dm" | "comments"
  onTabChange: (tab: "dm" | "comments") => void
}

export function CommentPostList({
  comments,
  selectedPostId,
  platformFilter,
  onSelectPost,
  onPlatformChange,
  onRefresh,
  isRefreshing,
  hasMore,
  loadingMore,
  onLoadMore,
  activeTab,
  onTabChange,
}: CommentPostListProps) {
  const posts = useMemo(() => {
    const postMap = new Map<
      string,
      {
        postId: string
        caption: string
        platform: InboxPlatform
        mediaUrl?: string
        permalink?: string
        commentCount: number
        latestDate: string
      }
    >()

    for (const c of comments) {
      if (platformFilter !== "all" && c.platform !== platformFilter) continue
      const existing = postMap.get(c.post_id)
      if (!existing) {
        postMap.set(c.post_id, {
          postId: c.post_id,
          caption: c.post_caption || "Untitled Post",
          platform: c.platform,
          mediaUrl: c.post_media_url,
          permalink: c.post_permalink,
          commentCount: 1,
          latestDate: c.created_at,
        })
      } else {
        existing.commentCount += 1
        if (new Date(c.created_at) > new Date(existing.latestDate)) {
          existing.latestDate = c.created_at
        }
      }
    }

    return Array.from(postMap.values()).sort(
      (a, b) => new Date(b.latestDate).getTime() - new Date(a.latestDate).getTime(),
    )
  }, [comments, platformFilter])

  return (
    <div className="flex flex-col h-full bg-background w-full min-w-0 overflow-hidden">
      <div className="px-4 pt-3.5 pb-3 border-b border-border space-y-3 shrink-0 min-w-0">
        <div className="flex items-center justify-between gap-2">
          <InboxTabSwitcher activeTab={activeTab} onTabChange={onTabChange} />
          <Button
            variant="ghost"
            size="icon"
            onClick={onRefresh}
            disabled={isRefreshing}
            aria-label="Sync comments"
            className="h-10 w-10 md:h-8 md:w-8 text-muted-foreground hover:text-foreground shrink-0"
          >
            <RefreshCw className={cn("w-4 h-4", isRefreshing && "animate-spin")} aria-hidden="true" />
          </Button>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
          {(["all", "instagram", "facebook"] as const).map((p) => {
            const active = platformFilter === p
            return (
              <button
                key={p}
                type="button"
                onClick={() => onPlatformChange(p)}
                className={cn(
                  "px-3 py-1.5 min-h-9 md:min-h-8 rounded-full text-xs font-medium whitespace-nowrap transition-colors shrink-0 border",
                  active
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-muted text-muted-foreground border-transparent hover:text-foreground"
                )}
              >
                {p === "all" ? "All" : p === "instagram" ? "Instagram" : "Facebook"}
              </button>
            )
          })}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto divide-y divide-border pb-[env(safe-area-inset-bottom)]">
        {posts.length === 0 ? (
          <div className="text-center py-12 px-4 text-muted-foreground text-sm">
            No comments found for this filter.
          </div>
        ) : (
          posts.map((post) => {
            const isSelected = selectedPostId === post.postId
            return (
              <button
                key={post.postId}
                type="button"
                onClick={() => onSelectPost(post.postId)}
                className={cn(
                  "w-full px-4 py-3.5 min-h-[76px] flex items-start gap-3.5 text-left transition-colors",
                  isSelected ? "bg-accent" : "hover:bg-accent/60 active:bg-accent"
                )}
              >
                <div className="w-12 h-12 aspect-square rounded-lg bg-muted border border-border overflow-hidden shrink-0 flex items-center justify-center relative">
                  {post.mediaUrl ? (
                    <img
                      src={post.mediaUrl}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <MessageSquare className="w-5 h-5 text-muted-foreground" aria-hidden="true" />
                  )}
                  <span
                    className={cn(
                      "absolute -bottom-1 -right-1 w-4 h-4 rounded-full flex items-center justify-center text-[8px] text-white font-bold ring-2 ring-background",
                      post.platform === "instagram"
                        ? "bg-gradient-to-tr from-amber-500 via-rose-500 to-purple-600"
                        : "bg-blue-600"
                    )}
                  >
                    {post.platform === "instagram" ? "IG" : "FB"}
                  </span>
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between mb-1 gap-2">
                    <span className="text-[11px] font-semibold text-muted-foreground uppercase">
                      {post.platform}
                    </span>
                    <span className="text-[11px] bg-muted px-2 py-0.5 rounded-full font-medium text-foreground shrink-0">
                      {post.commentCount} {post.commentCount === 1 ? "comment" : "comments"}
                    </span>
                  </div>
                  <p className="text-sm md:text-xs text-foreground line-clamp-2 leading-snug">
                    {post.caption}
                  </p>
                </div>
              </button>
            )
          })
        )}

        {hasMore && onLoadMore && (
          <div className="p-3 flex justify-center">
            <Button
              variant="ghost"
              size="sm"
              onClick={onLoadMore}
              disabled={loadingMore}
              className="text-xs text-muted-foreground w-full min-h-10"
            >
              {loadingMore ? "Loading..." : "Load older comments"}
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}
