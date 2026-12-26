"use client"

import { PageLoader } from "@/components/ui/unloop-loader"
import { useInstagramSession } from "@/hooks/use-instagram-session"
import { AssistantSettings } from "@/components/dashboard/AssistantSettings"

export default function AiAssistantPage() {
  const { userId, isLoading } = useInstagramSession()

  if (isLoading) return <PageLoader />
  if (!userId) {
    return (
      <p className="p-8 text-sm text-muted-foreground">
        Connect your Instagram account to configure your Gemini AI Assistant.
      </p>
    )
  }

  return (
    <div className="mx-auto max-w-4xl px-5 py-7 sm:px-8 lg:px-10 space-y-7">
      <div className="border-b border-border pb-6">
        <p className="text-sm text-muted-foreground">Automation &amp; Inbox AI</p>
        <h1 className="mt-1 text-3xl font-semibold tracking-[-0.03em] text-foreground">
          Gemini AI Assistant
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Configure Shadow/Live mode, Gemini model &amp; encrypted API key, talkativeness quota guard, and business contact links.
        </p>
      </div>

      <AssistantSettings userId={userId} />
    </div>
  )
}
