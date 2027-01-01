import { type NextRequest, NextResponse } from "next/server"
import { getSupabaseAdmin } from "@/lib/supabase-admin"
import { invalidateWebhookCache } from "@/lib/webhook-cache"
import { resolveAuthenticatedUserId } from "@/lib/session-server"

export async function GET(request: NextRequest) {
  try {
    const authUserId = await resolveAuthenticatedUserId(request)
    if (!authUserId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

    const requestedUserId = request.nextUrl.searchParams.get("userId")
    if (requestedUserId && requestedUserId !== authUserId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 })
    }
    const userId = authUserId

    const supabase = getSupabaseAdmin()

    // STABLE FIX: Fetch rules by the Login ID (userId) directly.
    // We stop caring about the shifting Business ID here.
    const { data, error } = await supabase
      .from("automations")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })

    if (error) throw error
    return NextResponse.json(data)
  } catch (error) {
    console.error("[v0] Automations GET error:", error)
    return NextResponse.json({ error: "Failed to fetch" }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  try {
    const authUserId = await resolveAuthenticatedUserId(request)
    if (!authUserId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

    const { userId: requestedUserId, name, trigger_source, trigger_type, trigger_value, content, specific_media_id, follow_up_steps, allow_dm_trigger } = await request.json()
    if (requestedUserId && String(requestedUserId) !== authUserId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 })
    }
    const userId = authUserId

    if (!name || !trigger_value || !content || !trigger_source) {
      return NextResponse.json({ error: "Missing fields" }, { status: 400 })
    }

    // Validate trigger_source
    if (!['comment', 'dm', 'story'].includes(trigger_source)) {
      return NextResponse.json({ error: "Invalid trigger source" }, { status: 400 })
    }

    const supabase = getSupabaseAdmin()

    // STABLE FIX: Always save to the Login ID
    const finalTriggerValue =
      trigger_type === "postback"
        ? `PAYLOAD_${Date.now()}_${Math.random().toString(36).substring(7)}`
        : trigger_value.toLowerCase()

    const { data, error } = await supabase
      .from("automations")
      .insert({
        user_id: userId,
        name,
        trigger_source,
        trigger_type: trigger_type || "keyword",
        trigger_value: finalTriggerValue,
        response_type: "pro",
        response_content: content,
        follow_up_steps: follow_up_steps ?? null,
        allow_dm_trigger: typeof allow_dm_trigger === "boolean" ? allow_dm_trigger : true,
        is_active: true,
        specific_media_id: specific_media_id || null,
      })
      .select()
      .single()

    if (error) throw error
    invalidateWebhookCache(userId)
    return NextResponse.json(data)
  } catch (error) {
    console.error("[v0] Automations POST error:", error)
    return NextResponse.json({ error: "Failed to create" }, { status: 500 })
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const authUserId = await resolveAuthenticatedUserId(request)
    if (!authUserId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

    const id = request.nextUrl.searchParams.get("id")
    if (!id) return NextResponse.json({ error: "Missing id" }, { status: 400 })
    const supabase = getSupabaseAdmin()
    const { error } = await supabase.from("automations").delete().eq("id", id).eq("user_id", authUserId)
    if (error) throw error
    invalidateWebhookCache(authUserId)
    return NextResponse.json({ success: true })
  } catch (error) {
    console.error("[v0] Automations DELETE error:", error)
    return NextResponse.json({ error: "Failed to delete" }, { status: 500 })
  }
}

export async function PUT(request: NextRequest) {
  try {
    const authUserId = await resolveAuthenticatedUserId(request)
    if (!authUserId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

    const { id, name, trigger_source, trigger_type, trigger_value, content, specific_media_id, follow_up_steps, allow_dm_trigger } = await request.json()

    if (!id || !name || !trigger_value || !content) {
      return NextResponse.json({ error: "Missing fields" }, { status: 400 })
    }

    // Validate trigger_source if provided
    if (trigger_source && !['comment', 'dm', 'story'].includes(trigger_source)) {
      return NextResponse.json({ error: "Invalid trigger source" }, { status: 400 })
    }

    const supabase = getSupabaseAdmin()

    const updateData: any = {
      name,
      trigger_type: trigger_type || "keyword",
      trigger_value: trigger_value.toLowerCase(),
      response_content: content,
      specific_media_id: specific_media_id || null,
    }
    if (follow_up_steps !== undefined) updateData.follow_up_steps = follow_up_steps
    if (typeof allow_dm_trigger === "boolean") updateData.allow_dm_trigger = allow_dm_trigger

    // Only update trigger_source if provided
    if (trigger_source) {
      updateData.trigger_source = trigger_source
    }

    const { data, error } = await supabase
      .from("automations")
      .update(updateData)
      .eq("id", id)
      .eq("user_id", authUserId)
      .select()
      .single()

    if (error) throw error
    invalidateWebhookCache(data?.user_id)
    return NextResponse.json(data)
  } catch (error) {
    console.error("[v0] Automations PUT error:", error)
    return NextResponse.json({ error: "Failed to update" }, { status: 500 })
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const authUserId = await resolveAuthenticatedUserId(request)
    if (!authUserId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

    const { id, is_active, action } = await request.json()
    if (!id) return NextResponse.json({ error: "Missing id" }, { status: 400 })

    const supabase = getSupabaseAdmin()

    if (action === "duplicate") {
      const { data: original, error: fetchError } = await supabase
        .from("automations")
        .select("*")
        .eq("id", id)
        .eq("user_id", authUserId)
        .single()
      if (fetchError || !original) return NextResponse.json({ error: "Not found" }, { status: 404 })

      const { id: _id, created_at, updated_at, ...rest } = original
      const { data, error } = await supabase
        .from("automations")
        .insert({ ...rest, name: `${original.name} (copy)`, is_active: false })
        .select()
        .single()
      if (error) throw error
      invalidateWebhookCache(data?.user_id)
      return NextResponse.json(data)
    }

    if (typeof is_active !== "boolean") {
      return NextResponse.json({ error: "Missing is_active" }, { status: 400 })
    }

    const { data, error } = await supabase
      .from("automations")
      .update({ is_active })
      .eq("id", id)
      .eq("user_id", authUserId)
      .select()
      .single()

    if (error) throw error
    invalidateWebhookCache(data?.user_id)
    return NextResponse.json(data)
  } catch (error) {
    console.error("[v0] Automations PATCH error:", error)
    return NextResponse.json({ error: "Failed to update" }, { status: 500 })
  }
}
