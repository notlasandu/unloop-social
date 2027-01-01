/* Service Worker for Unloop Social Web Push Notifications */

self.addEventListener("install", () => {
  self.skipWaiting()
})

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim())
})

self.addEventListener("push", (event) => {
  if (!event.data) return
  let payload = {}
  try {
    payload = event.data.json()
  } catch {
    payload = { title: "Unloop Social", body: event.data.text() }
  }

  const title = payload.title || "Unloop Social"
  const options = {
    body: payload.body || "",
    icon: payload.icon || "/apple-icon.png",
    badge: payload.badge || "/apple-icon.png",
    tag: payload.tag || "unloop-alert",
    renotify: true,
    data: {
      href: payload.href || "/dashboard",
      kind: payload.kind || "system",
    },
  }

  event.waitUntil(self.registration.showNotification(title, options))
})

self.addEventListener("notificationclick", (event) => {
  event.notification.close()
  const targetUrl = (event.notification.data && event.notification.data.href) || "/dashboard"

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ("focus" in client) {
          client.focus()
          if ("navigate" in client) {
            return client.navigate(targetUrl)
          }
          return client
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl)
      }
    }),
  )
})
