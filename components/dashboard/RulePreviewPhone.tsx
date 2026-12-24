"use client"

/* eslint-disable @next/next/no-img-element */

import type { ProButton, QuickReplyOption } from "@/lib/types"

export type PreviewTab = "post" | "comments" | "dm"

interface RulePreviewPhoneProps {
  tab: PreviewTab
  onTabChange: (tab: PreviewTab) => void
  triggerSource: "comment" | "dm" | "story"
  username: string
  avatarUrl?: string | null
  postThumb?: string | null
  caption?: string
  sampleKeyword: string
  replyMode: "both" | "dm_only" | "public_only"
  publicReplyMessage: string
  checkFollow: boolean
  followGateMessage: string
  responseType: "text" | "card" | "media"
  messageText: string
  linkUrl?: string
  linkTitle?: string
  cardTitle?: string
  cardSubtitle?: string
  cardImage?: string
  buttons?: ProButton[]
  quickReplies?: QuickReplyOption[]
  mediaUrl?: string
  mediaType?: "image" | "video" | "audio"
}

const SAMPLE_USER = "viewer"

const S = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
}

const Ico = {
  back: (c = "") => (
    <svg viewBox="0 0 24 24" className={c} {...S}><path d="M15 18l-6-6 6-6" /></svg>
  ),
  heart: (c = "") => (
    <svg viewBox="0 0 24 24" className={c} {...S}><path d="M20.8 4.6a5.5 5.5 0 00-7.8 0L12 5.6l-1-1a5.5 5.5 0 10-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 000-7.8z" /></svg>
  ),
  comment: (c = "") => (
    <svg viewBox="0 0 24 24" className={c} {...S}><path d="M21 11.5a8.4 8.4 0 01-9 8.4 9.9 9.9 0 01-4-.8L3 21l1.9-4.5A8.4 8.4 0 013 11.5 8.4 8.4 0 0112 3a8.4 8.4 0 019 8.5z" /></svg>
  ),
  share: (c = "") => (
    <svg viewBox="0 0 24 24" className={c} {...S}><path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z" /></svg>
  ),
  bookmark: (c = "") => (
    <svg viewBox="0 0 24 24" className={c} {...S}><path d="M19 21l-7-5-7 5V5a2 2 0 012-2h10a2 2 0 012 2z" /></svg>
  ),
  home: (c = "") => (
    <svg viewBox="0 0 24 24" className={c} {...S}><path d="M3 10l9-7 9 7v9a2 2 0 01-2 2h-4v-6H9v6H5a2 2 0 01-2-2z" /></svg>
  ),
  search: (c = "") => (
    <svg viewBox="0 0 24 24" className={c} {...S}><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" /></svg>
  ),
  plus: (c = "") => (
    <svg viewBox="0 0 24 24" className={c} {...S}><rect x="3" y="3" width="18" height="18" rx="5" /><path d="M12 8v8M8 12h8" /></svg>
  ),
  reels: (c = "") => (
    <svg viewBox="0 0 24 24" className={c} {...S}><rect x="3" y="3" width="18" height="18" rx="4" /><path d="M3 8h18M8 3l2.5 5M14 3l2.5 5M10 12l5 3-5 3z" /></svg>
  ),
  phone: (c = "") => (
    <svg viewBox="0 0 24 24" className={c} {...S}><path d="M22 16.9v3a2 2 0 01-2.2 2 19.8 19.8 0 01-8.6-3 19.5 19.5 0 01-6-6 19.8 19.8 0 01-3-8.6A2 2 0 014.1 2h3a2 2 0 012 1.7c.1.9.4 1.8.7 2.7a2 2 0 01-.5 2.1L8.1 9.6a16 16 0 006 6l1.1-1.1a2 2 0 012.1-.5c.9.3 1.8.6 2.7.7a2 2 0 011.7 2z" /></svg>
  ),
  video: (c = "") => (
    <svg viewBox="0 0 24 24" className={c} {...S}><rect x="2" y="6" width="14" height="12" rx="2" /><path d="M16 10l6-3v10l-6-3z" /></svg>
  ),
  camera: (c = "") => (
    <svg viewBox="0 0 24 24" className={c} {...S}><path d="M3 8a2 2 0 012-2h1.2a2 2 0 001.7-1l.5-.8a2 2 0 011.7-1h3.8a2 2 0 011.7 1l.5.8a2 2 0 001.7 1H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2z" /><circle cx="12" cy="13" r="3.2" /></svg>
  ),
}

function Avatar({ url, size = 28 }: { url?: string | null; size?: number }) {
  return url ? (
    <img
      src={url}
      alt=""
      referrerPolicy="no-referrer"
      className="shrink-0 rounded-full object-cover"
      style={{ width: size, height: size }}
    />
  ) : (
    <span
      className="shrink-0 rounded-full bg-zinc-700"
      style={{ width: size, height: size }}
    />
  )
}

function StatusBar() {
  return (
    <div className="flex items-center justify-between px-6 pt-2.5 text-[11px] font-semibold text-white">
      <span>12:13</span>
      <div className="flex items-center gap-1">
        <svg viewBox="0 0 20 12" className="h-2.5 w-4 fill-white"><rect x="0" y="7" width="3" height="5" rx="1" /><rect x="5" y="4" width="3" height="8" rx="1" /><rect x="10" y="1.5" width="3" height="10.5" rx="1" /><rect x="15" y="0" width="3" height="12" rx="1" /></svg>
        <svg viewBox="0 0 20 14" className="h-3 w-4 fill-white"><path d="M10 3c2.7 0 5.2 1 7 2.7l-1.4 1.5A7.9 7.9 0 0010 5c-2.1 0-4 .8-5.6 2.2L3 5.7A10 10 0 0110 3z" /><path d="M10 8c1.3 0 2.5.5 3.4 1.3L10 12.8 6.6 9.3A5 5 0 0110 8z" /></svg>
        <svg viewBox="0 0 26 13" className="h-3 w-5"><rect x="0.5" y="0.5" width="22" height="12" rx="3" className="fill-none stroke-white/60" /><rect x="2" y="2" width="18" height="9" rx="1.5" className="fill-white" /><rect x="23.5" y="4" width="1.8" height="5" rx="1" className="fill-white/60" /></svg>
      </div>
    </div>
  )
}

function Phone({ children }: { children: React.ReactNode }) {
  const btn = "absolute w-[3px] rounded-sm bg-gradient-to-r from-zinc-500 to-zinc-700"
  return (
    <div className="relative w-[300px] max-w-full">
      <span className={`${btn} -left-[2px] top-[96px] h-7`} />
      <span className={`${btn} -left-[2px] top-[140px] h-12`} />
      <span className={`${btn} -left-[2px] top-[200px] h-12`} />
      <span className={`${btn} -right-[2px] left-auto top-[150px] h-20 bg-gradient-to-l`} />
      <span className={`${btn} -right-[2px] left-auto top-[250px] h-9 bg-gradient-to-l`} />

      <div className="relative rounded-[3rem] bg-gradient-to-br from-zinc-500 via-zinc-700 to-zinc-600 p-[3px] shadow-2xl">
        <div className="rounded-[2.85rem] bg-black p-[9px]">
          <div className="relative h-[620px] overflow-hidden rounded-[2.3rem] bg-black">
            <div className="absolute left-1/2 top-2 z-20 h-6 w-24 -translate-x-1/2 rounded-full bg-black" />
            {children}
          </div>
        </div>
      </div>
    </div>
  )
}

function formatFollowGateText(template: string, username: string, keyword: string, triggerSource: "comment" | "dm" | "story") {
  let out = template.replace(/\{username\}/g, username || "copiumbuilder")
  if (triggerSource === "comment" && keyword) {
    out = out.replace(/\{keyword\}|\(keyword\)/gi, keyword)
  } else {
    out = out
      .replace(/\s*for commenting\s*["']?(?:\{keyword\}|\(keyword\))["']?/gi, "")
      .replace(/\{keyword\}|\(keyword\)/gi, "")
  }
  return out
}

export function RulePreviewPhone(props: RulePreviewPhoneProps) {
  const { tab, onTabChange, triggerSource, username, avatarUrl, postThumb, caption, sampleKeyword } = props

  const tabs: { key: PreviewTab; label: string }[] =
    triggerSource === "comment"
      ? [
          { key: "post", label: "Post" },
          { key: "comments", label: "Comments" },
          { key: "dm", label: "DM" },
        ]
      : [{ key: "dm", label: "DM" }]

  const activeTab: PreviewTab =
    triggerSource !== "comment" ? "dm" : tab

  const resolvedFollowMsg = formatFollowGateText(
    props.followGateMessage,
    username,
    sampleKeyword || "tracking",
    triggerSource,
  )

  return (
    <div className="flex flex-col items-center gap-4">
      <Phone>
        {activeTab === "post" && (
          <div className="flex h-full flex-col text-white">
            <StatusBar />
            <div className="flex items-center px-3 py-2">
              <span className="w-6">{Ico.back("h-5 w-5")}</span>
              <div className="flex-1 text-center">
                <p className="text-[9px] uppercase tracking-wide text-zinc-400">{username}</p>
                <p className="text-sm font-semibold">Posts</p>
              </div>
              <span className="w-6" />
            </div>
            <div className="flex items-center gap-2 px-3 py-1.5">
              <Avatar url={avatarUrl} size={30} />
              <span className="text-sm font-semibold">{username}</span>
              <span className="ml-auto tracking-widest">···</span>
            </div>
            <div className="min-h-0 flex-1 bg-zinc-800 flex items-center justify-center overflow-hidden">
              {postThumb ? (
                <img src={postThumb} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
              ) : (
                <span className="text-xs text-zinc-500">Any Post / Reel</span>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-4 px-3 py-2.5">
              <span className="flex items-center gap-1">{Ico.heart("h-6 w-6")}<span className="text-sm">59</span></span>
              <span className="flex items-center gap-1">{Ico.comment("h-6 w-6")}<span className="text-sm">12</span></span>
              {Ico.share("h-6 w-6")}
              <span className="ml-auto">{Ico.bookmark("h-6 w-6")}</span>
            </div>
            <div className="shrink-0 px-3 text-xs leading-relaxed">
              <p className="line-clamp-2">
                <span className="font-semibold">{username}</span>{" "}
                <span className="text-zinc-200">{caption || `Comment "${sampleKeyword || "tracking"}" to get it!`}</span>
              </p>
              <p className="mt-1 text-zinc-500">View all comments</p>
            </div>
            <div className="flex shrink-0 items-center justify-around border-t border-zinc-800 px-2 py-3 text-white">
              {Ico.home("h-6 w-6")}
              {Ico.search("h-6 w-6")}
              {Ico.plus("h-6 w-6")}
              {Ico.reels("h-6 w-6")}
              <Avatar url={avatarUrl} size={24} />
            </div>
          </div>
        )}

        {activeTab === "comments" && (
          <div className="flex h-full flex-col text-white">
            <StatusBar />
            <div className="h-20 bg-zinc-800/70" />
            <div className="flex flex-1 flex-col rounded-t-2xl bg-[#0b0b0b] px-4 pt-3">
              <div className="mx-auto mb-3 h-1 w-9 rounded-full bg-zinc-600" />
              <p className="text-center text-sm font-semibold">Comments</p>

              <div className="mt-5 flex gap-3">
                <Avatar url={null} size={32} />
                <div className="flex-1">
                  <p className="text-xs">
                    <span className="font-semibold">{SAMPLE_USER}</span>{" "}
                    <span className="text-zinc-500">Now</span>
                  </p>
                  <p className="text-sm">{sampleKeyword || "tracking"}</p>
                  <p className="mt-0.5 text-xs text-zinc-500">Reply</p>
                </div>
                <span className="mt-1">{Ico.heart("h-3.5 w-3.5 text-zinc-500")}</span>
              </div>

              {props.replyMode !== "dm_only" && (
                <div className="mt-4 flex gap-3 pl-10">
                  <Avatar url={avatarUrl} size={28} />
                  <div className="flex-1">
                    <p className="text-xs">
                      <span className="font-semibold">{username}</span>{" "}
                      <span className="text-zinc-500">Now</span>
                    </p>
                    <p className="text-sm">{props.publicReplyMessage || "just sent. check your inbox"}</p>
                    <p className="mt-0.5 text-xs text-zinc-500">Reply</p>
                  </div>
                  <span className="mt-1">{Ico.heart("h-3.5 w-3.5 text-zinc-500")}</span>
                </div>
              )}

              <div className="mt-auto">
                <div className="flex items-center justify-between px-1 pb-2 text-lg">
                  {["❤️", "🙌", "🔥", "👏", "😢", "😍", "😮", "😂"].map((r) => (
                    <span key={r}>{r}</span>
                  ))}
                </div>
                <div className="mb-3 flex items-center gap-2">
                  <Avatar url={avatarUrl} size={28} />
                  <div className="flex-1 rounded-full bg-zinc-800 px-3 py-2 text-xs text-zinc-500">
                    Add a comment for {username}…
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === "dm" && (
          <div className="flex h-full flex-col text-white">
            <StatusBar />
            <div className="flex items-center gap-2 px-3 py-2 border-b border-zinc-900">
              <span className="w-4">{Ico.back("h-5 w-5")}</span>
              <Avatar url={avatarUrl} size={28} />
              <span className="text-sm font-semibold">{username}</span>
              <span className="ml-auto flex items-center gap-3">
                {Ico.phone("h-4 w-4")}
                {Ico.video("h-4 w-4")}
              </span>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2.5 px-3 py-3 text-xs">
              {triggerSource === "dm" && (
                <div className="flex justify-end">
                  <div className="max-w-[80%] rounded-2xl rounded-br-md bg-blue-600 px-3 py-1.5 text-xs">
                    {sampleKeyword || "info"}
                  </div>
                </div>
              )}

              {props.replyMode === "public_only" ? (
                <div className="flex h-full items-center justify-center text-center text-zinc-500 px-4">
                  Public comment reply only — no DM will be sent.
                </div>
              ) : (
                <>
                  {props.checkFollow && (
                    <>
                      <div className="flex items-end gap-1.5">
                        <Avatar url={avatarUrl} size={22} />
                        <div className="max-w-[82%] overflow-hidden rounded-2xl rounded-bl-md bg-zinc-800">
                          <p className="whitespace-pre-wrap px-3 py-2 text-xs leading-relaxed">
                            {resolvedFollowMsg || "Thanks 🙌 Follow to unlock!"}
                          </p>
                          <div className="mx-1.5 mb-1.5 rounded-xl bg-zinc-700 px-3 py-1.5 text-center text-xs font-medium text-white">
                            Following
                          </div>
                        </div>
                      </div>
                      <div className="flex justify-end">
                        <div className="rounded-2xl rounded-br-md bg-blue-600 px-3 py-1.5 text-xs">
                          Following
                        </div>
                      </div>
                    </>
                  )}

                  {props.responseType === "text" && (
                    <div className="flex items-end gap-1.5">
                      <Avatar url={avatarUrl} size={22} />
                      <div className="max-w-[82%] overflow-hidden rounded-2xl rounded-bl-md bg-zinc-800">
                        <p className="whitespace-pre-wrap px-3 py-2 text-xs leading-relaxed">
                          {props.messageText || "Write your DM reply..."}
                        </p>
                        {props.linkUrl?.trim() && (
                          <div className="mx-1.5 mb-1.5 rounded-xl bg-zinc-700 px-3 py-1.5 text-center text-xs font-medium text-sky-400">
                            {props.linkTitle || "Open Guide"}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {props.responseType === "card" && (
                    <div className="flex items-end gap-1.5">
                      <Avatar url={avatarUrl} size={22} />
                      <div className="w-[82%] overflow-hidden rounded-2xl rounded-bl-md bg-zinc-800 border border-zinc-700/60">
                        {props.cardImage && (
                          <img src={props.cardImage} alt="" className="h-24 w-full object-cover" />
                        )}
                        <div className="p-2.5 space-y-1">
                          <p className="font-semibold text-xs">{props.cardTitle || "Card title"}</p>
                          {props.cardSubtitle && (
                            <p className="text-[11px] text-zinc-400 line-clamp-2">{props.cardSubtitle}</p>
                          )}
                        </div>
                        {(props.buttons || []).length > 0 && (
                          <div className="border-t border-zinc-700/60 divide-y divide-zinc-700/60">
                            {(props.buttons || []).map((b, i) => (
                              <div key={i} className="px-3 py-1.5 text-center text-xs font-medium text-sky-400">
                                {b.title || "Button"}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {props.responseType === "media" && (
                    <div className="flex items-end gap-1.5">
                      <Avatar url={avatarUrl} size={22} />
                      <div className="max-w-[82%] overflow-hidden rounded-2xl rounded-bl-md bg-zinc-800">
                        {props.mediaUrl && props.mediaType === "image" ? (
                          <img src={props.mediaUrl} alt="" className="h-32 w-48 object-cover" />
                        ) : (
                          <div className="px-3 py-4 text-center text-[11px] text-zinc-400">
                            [{props.mediaType || "media"} attachment]
                          </div>
                        )}
                        {props.messageText && (
                          <p className="whitespace-pre-wrap px-3 py-2 text-xs">{props.messageText}</p>
                        )}
                      </div>
                    </div>
                  )}

                  {(props.quickReplies || []).length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pl-7 pt-1">
                      {(props.quickReplies || []).map((qr, i) => (
                        <span
                          key={i}
                          className="rounded-full border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-[11px] text-zinc-200"
                        >
                          {qr.title || "Reply"}
                        </span>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="flex items-center gap-2 px-3 py-3">
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-blue-600 text-white">
                {Ico.camera("h-3.5 w-3.5")}
              </span>
              <div className="flex-1 rounded-full bg-zinc-800 px-3 py-1.5 text-[11px] text-zinc-500">Message…</div>
            </div>
          </div>
        )}
      </Phone>

      {tabs.length > 1 && (
        <div className="inline-flex rounded-full border border-border bg-card p-1">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => onTabChange(t.key)}
              className={`rounded-full px-3.5 py-1 text-xs transition-colors ${
                activeTab === t.key
                  ? "bg-primary font-medium text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
