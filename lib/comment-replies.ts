export interface CommentReplyRecord {
  id: string
  sender_id: string
  sender_username: string
  text: string
  created_at: string
  like_count: number
}

export function buildCommentReplyRecord(
  replyId: string | undefined,
  senderUsername: string | null | undefined,
  text: string,
): CommentReplyRecord {
  const username = senderUsername || "copiumbuilder"
  return {
    id: replyId || `rep_${Date.now()}`,
    sender_id: username,
    sender_username: username,
    text,
    created_at: new Date().toISOString(),
    like_count: 0,
  }
}

/**
 * Append a sent reply to the cached `post_comments` row so `replies` and
 * `reply_count` stay in sync with Meta.
 */
export async function appendCommentReply(
  supabase: any,
  commentId: string,
  reply: CommentReplyRecord,
): Promise<void> {
  try {
    const { data: existing } = await supabase
      .from("post_comments")
      .select("replies")
      .eq("id", commentId)
      .maybeSingle()

    const currentReplies: CommentReplyRecord[] = Array.isArray(existing?.replies) ? existing.replies : []
    if (currentReplies.some((r) => r?.id === reply.id)) return

    const updatedReplies = [...currentReplies, reply]
    await supabase
      .from("post_comments")
      .update({
        replies: updatedReplies,
        reply_count: updatedReplies.length,
        updated_at: new Date().toISOString(),
      })
      .eq("id", commentId)
  } catch (e) {
    console.warn(`[comment-replies] Failed to append reply to ${commentId}:`, e)
  }
}
