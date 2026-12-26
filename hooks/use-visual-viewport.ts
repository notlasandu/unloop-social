"use client"

import { useEffect, useState } from "react"

interface VisualViewportState {
  height: number
  offsetTop: number
}

/**
 * Tracks window.visualViewport on mobile viewports (< 768px) so fixed
 * full-screen chat threads shrink cleanly above the iOS Safari soft keyboard.
 */
export function useVisualViewport(enabled: boolean): VisualViewportState | null {
  const [viewport, setViewport] = useState<VisualViewportState | null>(null)

  useEffect(() => {
    if (!enabled || typeof window === "undefined") {
      setViewport(null)
      return
    }

    const vv = window.visualViewport
    if (!vv) {
      setViewport(null)
      return
    }

    const update = () => {
      if (window.innerWidth >= 768) {
        setViewport(null)
        return
      }
      setViewport({
        height: Math.round(vv.height),
        offsetTop: Math.round(vv.offsetTop),
      })
    }

    update()
    vv.addEventListener("resize", update)
    vv.addEventListener("scroll", update)
    window.addEventListener("resize", update)

    return () => {
      vv.removeEventListener("resize", update)
      vv.removeEventListener("scroll", update)
      window.removeEventListener("resize", update)
    }
  }, [enabled])

  return viewport
}
