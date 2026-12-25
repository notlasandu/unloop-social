"use client"

import { useState, useEffect } from "react"
import { SectionLoader } from "@/components/ui/unloop-loader"
import { CommentPostList } from "./CommentPostList"
import { CommentThreadPane } from "./CommentThreadPane"
import { cn } from "@/lib/utils"
import { readCache, writeCache } from "@/lib/client-cache"
import type { PostComment, InboxPlatform } from "@/types/db"

interface CommentsViewProps {
  userId: string
}

export function CommentsView({ userId }: CommentsViewProps) {
  const [comments, setComments] = useState<PostComment[]>([])
  const [loading, setLoading] = useState(true)
  const [selectedPostId, setSelectedPostId] = useState<string | null>(null)
  const [platformFilter, setPlatformFilter] = useState<"all" | InboxPlatform>("all")
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [nextCursor, setNextCursor] = useState<string | null>(null)
  const [hasMore, setHasMore] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)

  const fetchComments = async (opts?: { cursor?: string | null; append?: boolean }) => {
    const append = Boolean(opts?.append)
    const cacheKey = !append && !opts?.cursor ? `inbox_comments_${userId}_${platformFilter}` : null
    if (cacheKey) {
      const cached = readCache<{ items: PostComment[]; hasMore: boolean; nextCursor: string | null }>(cacheKey, 20_000)
      if (cached.data) {
        setComments(cached.data.items)
        setHasMore(cached.data.hasMore)
        setNextCursor(cached.data.nextCursor)
        setLoading(false)
      }
    }

    if (append) setLoadingMore(true)
    try {
      const params = new URLSearchParams({
        userId,
        paginated: "true",
        limit: "50",
      })
      if (platformFilter !== "all") params.set("platform", platformFilter)
      if (opts?.cursor) params.set("cursor", opts.cursor)

      const res = await fetch(`/api/inbox/comments?${params.toString()}`)
      const data = await res.json()
      const items: PostComment[] = Array.isArray(data)
        ? data
        : Array.isArray(data?.items)
        ? data.items
        : []

      setComments((prev) => (append ? [...prev, ...items] : items))
      const nextHasMore = Boolean(!Array.isArray(data) && data?.hasMore)
      const nextCur = !Array.isArray(data) ? (data?.nextCursor ?? null) : null
      setHasMore(nextHasMore)
      setNextCursor(nextCur)
      if (cacheKey) writeCache(cacheKey, { items, hasMore: nextHasMore, nextCursor: nextCur })

      if (!append && items.length > 0 && !selectedPostId && typeof window !== "undefined" && window.innerWidth >= 768) {
        setSelectedPostId(items[0].post_id)
      }
    } catch (e) {
      console.error("Failed to load comments", e)
    } finally {
      setLoading(false)
      setIsRefreshing(false)
      setLoadingMore(false)
    }
  }

  useEffect(() => {
    fetchComments()
  }, [userId, platformFilter])

  const handleRefresh = async () => {
    setIsRefreshing(true)
    try {
      await fetch("/api/inbox/sync", { method: "POST" })
    } catch (e) {
      console.warn("Sync triggered with error", e)
    }
    await fetchComments()
  }

  const handleReplySuccess = (commentId: string, newReply: any) => {
    setComments((prev) =>
      prev.map((c) => {
        if (c.id === commentId) {
          const current = Array.isArray(c.replies) ? c.replies : []
          return {
            ...c,
            reply_count: current.length + 1,
            replies: [...current, newReply],
          }
        }
        return c
      })
    )
  }

  if (loading) {
    return <SectionLoader className="h-full py-0" />
  }

  return (
    <div className="flex h-full w-full relative">
      <div
        className={cn(
          "w-full md:w-[350px] shrink-0 border-r border-border bg-card h-full flex flex-col",
          selectedPostId ? "hidden md:flex" : "flex"
        )}
      >
        <CommentPostList
          comments={comments}
          selectedPostId={selectedPostId}
          platformFilter={platformFilter}
          onSelectPost={(id) => setSelectedPostId(id)}
          onPlatformChange={(p) => setPlatformFilter(p)}
          onRefresh={handleRefresh}
          isRefreshing={isRefreshing}
          hasMore={hasMore}
          loadingMore={loadingMore}
          onLoadMore={() => fetchComments({ cursor: nextCursor, append: true })}
        />
      </div>

      <div
        className={cn(
          "flex-1 min-w-0 bg-card h-full flex flex-col",
          selectedPostId ? "flex" : "hidden md:flex"
        )}
      >
        <CommentThreadPane
          comments={comments}
          selectedPostId={selectedPostId}
          userId={userId}
          onBack={() => setSelectedPostId(null)}
          onReplySuccess={handleReplySuccess}
        />
      </div>
    </div>
  )
}
