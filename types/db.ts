export type InboxPlatform = 'instagram' | 'facebook'
export type AiPlaybookStatus = 'idle' | 'active' | 'completed' | 'escalated'

export interface Conversation {
    id: string
    user_id: string
    recipient_id: string
    recipient_username: string
    platform: InboxPlatform
    thread_id?: string
    last_message_snippet?: string
    unread_count?: number
    last_message_at: string
    active_automation_id?: string | null
    ai_playbook_status?: AiPlaybookStatus
    ai_paused_until?: string | null
    ai_escalation_reason?: string | null
    ai_draft_reply?: string | null
    ai_last_trigger_mid?: string | null
    ai_potential_score?: number | null
    ai_heat_score?: number | null
    ai_lead_summary?: string | null
    ai_last_intent?: string | null
    ai_diagnostic_data?: Record<string, any> | null
    created_at: string
    updated_at: string
}

export interface Message {
    id: string
    conversation_id: string
    user_id: string
    sender_id: string
    sender_username?: string
    content: string
    platform: InboxPlatform
    sender_type?: 'contact' | 'user' | 'bot'
    attachments?: any[]
    status?: string
    is_from_instagram: boolean
    created_at: string
}

export interface AiAgentTraceStep {
    id: string
    label: string
    status: 'running' | 'done' | 'skipped' | 'failed'
    detail?: string
    meta?: Record<string, any>
    ts: string
}

export interface AiAgentTrace {
    id: string
    user_id: number | string
    conversation_id: string
    trigger_mid?: string | null
    status: 'running' | 'completed' | 'escalated' | 'ignored' | 'failed'
    model?: string | null
    tokens_used: number
    steps: AiAgentTraceStep[]
    created_at: string
    updated_at: string
}

export interface IceBreaker {
    id: string
    user_id: string
    question: string
    response: string
    is_active: boolean
    created_at: string
}

export interface CommentReply {
    id: string
    sender_id: string
    sender_username: string
    text: string
    created_at: string
    like_count?: number
}

export interface PostComment {
    id: string
    user_id: number | string
    platform: InboxPlatform
    post_id: string
    post_caption?: string
    post_media_url?: string
    post_permalink?: string
    parent_comment_id?: string | null
    sender_id: string
    sender_username: string
    text: string
    like_count: number
    reply_count: number
    replies: CommentReply[]
    created_at: string
    updated_at: string
}

