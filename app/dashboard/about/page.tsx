"use client"

import Link from "next/link"
import { ArrowUpRight, BookOpen, FlaskConical, Github, Instagram, MessageCircle, Sparkles } from "lucide-react"

const INSTAGRAM_URL = "https://www.instagram.com/copiumbuilder/"
const GITHUB_URL = "https://github.com/notlasandu/unloop-social"

export default function AboutDeveloperPage() {
  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8">
      <header className="border-b border-border pb-6">
        <div className="flex items-center gap-2">
          <span className="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Sparkles className="size-4" />
          </span>
          <p className="text-sm font-medium text-muted-foreground">Developer &amp; Live Testing Grounds</p>
        </div>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">About the Developer</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
          Unloop Social is built and maintained by{" "}
          <a
            href={INSTAGRAM_URL}
            target="_blank"
            rel="noreferrer"
            className="font-medium text-foreground underline underline-offset-4 hover:text-primary"
          >
            @copiumbuilder
          </a>
          — a self-hosted Instagram &amp; Facebook automation platform evolved from{" "}
          <span className="font-mono text-xs text-foreground">insta-p8</span> and OpenReply.
        </p>
      </header>

      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        <div className="rounded-xl border border-border bg-card p-6">
          <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
            <BookOpen className="size-4 text-primary" />
            <span>Guides &amp; Walkthroughs</span>
          </div>
          <h2 className="mt-3 text-lg font-semibold">Follow @copiumbuilder</h2>
          <p className="mt-2 text-sm text-muted-foreground leading-relaxed">
            Find setup guides, automation tips, feature breakdowns, and build-in-public updates on Instagram.
          </p>
          <a
            href={INSTAGRAM_URL}
            target="_blank"
            rel="noreferrer"
            className="mt-4 inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90"
          >
            <Instagram className="size-4" />
            Visit @copiumbuilder
            <ArrowUpRight className="size-3.5" />
          </a>
        </div>

        <div className="rounded-xl border border-border bg-card p-6">
          <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
            <FlaskConical className="size-4 text-primary" />
            <span>Live Testing Grounds</span>
          </div>
          <h2 className="mt-3 text-lg font-semibold">See the System in Action</h2>
          <p className="mt-2 text-sm text-muted-foreground leading-relaxed">
            Use{" "}
            <a
              href={INSTAGRAM_URL}
              target="_blank"
              rel="noreferrer"
              className="font-medium text-foreground underline underline-offset-4"
            >
              @copiumbuilder
            </a>{" "}
            as a live sandbox—comment on posts, reply to stories, or send a DM to experience comment-to-DM funnels,
            follow-gates, and AI auto-replies firsthand before configuring your own rules.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/50 px-3 py-1 text-xs text-muted-foreground">
              <MessageCircle className="size-3" /> Comment-to-DM
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/50 px-3 py-1 text-xs text-muted-foreground">
              Follow-Gate
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/50 px-3 py-1 text-xs text-muted-foreground">
              AI Replies
            </span>
          </div>
        </div>
      </div>

      <section className="mt-6 rounded-xl border border-border bg-card p-6">
        <h2 className="text-base font-semibold">Open-Source Project</h2>
        <p className="mt-1.5 text-sm text-muted-foreground">
          Source code, database schema, and self-hosting instructions are available on GitHub.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <a
            href={GITHUB_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-2 rounded-lg border border-border bg-background px-4 py-2 text-xs font-medium transition-colors hover:bg-accent"
          >
            <Github className="size-4" />
            notlasandu/unloop-social
            <ArrowUpRight className="size-3.5" />
          </a>
          <Link
            href="/dashboard/automations"
            className="inline-flex items-center gap-2 rounded-lg border border-border bg-background px-4 py-2 text-xs font-medium transition-colors hover:bg-accent"
          >
            Open Auto Replies
          </Link>
        </div>
      </section>
    </div>
  )
}
