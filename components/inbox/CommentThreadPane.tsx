"use client"

import { useState } from "react"
import { Send, ExternalLink, CornerDownRight, MessageSquare, ChevronLeft } from "lucide-react"
import { toast } from "sonner"
import { Spinner } from "@/components/ui/spinner"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import type { PostComment } from "@/types/db"

interface CommentThreadPaneProps {
  comments: PostComment[]
  selectedPostId: string | null
  userId: string
  onBack?: () => void
  onReplySuccess: (commentId: string, reply: any) => void
}

export function CommentThreadPane({
  comments,
  selectedPostId,
  userId,
  onBack,
  onReplySuccess,
}: CommentThreadPaneProps) {
  const [activeReplyId, setActiveReplyId] = useState<string | null>(null)
  const [replyText, setReplyText] = useState("")
  const [isSubmitting, setIsSubmitting] = useState(false)

  const postComments = comments.filter((c) => c.post_id === selectedPostId)
  const currentPost = postComments[0]

  if (!selectedPostId || !currentPost) {
    return (
      <div className="flex-1 flex items-center justify-center flex-col gap-3 text-center bg-background h-full p-6">
        <div className="w-14 h-14 rounded-full bg-muted border border-border flex items-center justify-center">
          <MessageSquare className="w-6 h-6 text-muted-foreground" aria-hidden="true" />
        </div>
        <h3 className="text-base font-semibold text-foreground">Select a Post</h3>
        <p className="text-sm text-muted-foreground max-w-xs">
          Choose a post from the left to view customer comments and send replies.
        </p>
      </div>
    )
  }

  const handleSendReply = async (commentId: string, platform: string) => {
    if (!replyText.trim() || isSubmitting) return
    setIsSubmitting(true)
    try {
      const res = await fetch("/api/inbox/comments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, commentId, message: replyText.trim(), platform }),
      })
      const data = await res.json()
      if (res.ok && data.reply) {
        onReplySuccess(commentId, data.reply)
        setReplyText("")
        setActiveReplyId(null)
      } else {
        toast.error(data.error || "Failed to post reply")
      }
    } catch (e: any) {
      toast.error(e.message || "Network error")
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="flex-1 flex flex-col h-full bg-background min-w-0">
      <header className="min-h-14 pt-[env(safe-area-inset-top)] px-3 md:px-5 py-2 border-b border-border flex items-center justify-between gap-3 bg-background shrink-0 min-w-0">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {onBack && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={onBack}
              aria-label="Back to posts"
              className="md:hidden h-11 w-11 -ml-1.5 text-muted-foreground hover:text-foreground shrink-0"
            >
              <ChevronLeft className="w-6 h-6" aria-hidden="true" />
            </Button>
          )}
          <span
            className={cn(
              "text-[10px] font-bold px-2 py-0.5 rounded-full text-white uppercase tracking-wider shrink-0",
              currentPost.platform === "instagram"
                ? "bg-gradient-to-r from-pink-500 to-purple-600"
                : "bg-blue-600"
            )}
          >
            {currentPost.platform}
          </span>
          <p className="text-sm md:text-xs text-foreground truncate font-medium">
            {currentPost.post_caption}
          </p>
        </div>
        {currentPost.post_permalink && (
          <a
            href={currentPost.post_permalink}
            target="_blank"
            rel="noreferrer"
            className="text-xs text-primary flex items-center gap-1 shrink-0 min-h-9 px-2 hover:underline"
          >
            <span>View</span>
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
          </a>
        )}
      </header>

      <div className="flex-1 overflow-y-auto p-3.5 md:p-5 space-y-3.5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        {postComments.map((comment) => (
          <div
            key={comment.id}
            className="p-4 rounded-2xl bg-card border border-border space-y-2.5"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-full bg-accent flex items-center justify-center font-bold text-xs text-foreground shrink-0">
                  {comment.sender_username.slice(0, 1).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <div className="text-sm md:text-xs font-semibold text-foreground truncate">
                    @{comment.sender_username}
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    {new Date(comment.created_at).toLocaleString([], {
                      dateStyle: "short",
                      timeStyle: "short",
                    })}
                  </div>
                </div>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setActiveReplyId(activeReplyId === comment.id ? null : comment.id)
                  setReplyText("")
                }}
                className="min-h-9 px-3 text-xs text-muted-foreground hover:text-foreground shrink-0"
              >
                Reply
              </Button>
            </div>

            <p className="text-sm md:text-xs text-foreground leading-relaxed pl-10 [overflow-wrap:anywhere]">
              {comment.text}
            </p>

            {comment.replies && comment.replies.length > 0 && (
              <div className="ml-10 mt-2 pl-3 border-l-2 border-border space-y-2">
                {comment.replies.map((rep, idx) => (
                  <div key={rep.id || idx} className="text-xs bg-muted p-2.5 rounded-xl">
                    <div className="font-semibold text-xs text-foreground">
                      @{rep.sender_username}
                    </div>
                    <p className="text-muted-foreground text-xs mt-0.5">{rep.text}</p>
                  </div>
                ))}
              </div>
            )}

            {activeReplyId === comment.id && (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  void handleSendReply(comment.id, comment.platform)
                }}
                className="ml-10 mt-3 flex items-center gap-2 pt-2.5 border-t border-border"
              >
                <CornerDownRight className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" />
                <label htmlFor={`comment-reply-${comment.id}`} className="sr-only">
                  Reply to @{comment.sender_username}
                </label>
                <input
                  id={`comment-reply-${comment.id}`}
                  className="flex-1 bg-muted px-3 py-2 min-h-10 md:min-h-8 rounded-xl text-base md:text-xs text-foreground focus:outline-none placeholder:text-muted-foreground min-w-0"
                  placeholder={`Reply to @${comment.sender_username}...`}
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  disabled={isSubmitting}
                  autoFocus
                />
                <Button
                  type="submit"
                  size="icon"
                  disabled={isSubmitting || !replyText.trim()}
                  aria-label="Send comment reply"
                  className="h-10 w-10 md:h-8 md:w-8 rounded-xl shrink-0"
                >
                  {isSubmitting ? <Spinner size="xs" /> : <Send className="w-4 h-4 md:w-3.5 md:h-3.5" aria-hidden="true" />}
                </Button>
              </form>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
