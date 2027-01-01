/* Imported by the Workbox service worker. Only accept this app's event schema. */
const mydayScope = self.registration.scope

function mydayClaim(owner, key) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('myday-alerts:' + mydayScope, 1)
    request.onupgradeneeded = () => request.result.createObjectStore('events')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      const tx = db.transaction('events', 'readwrite')
      const store = tx.objectStore('events')
      let fresh = false
      const user = store.get('push-owner')
      user.onsuccess = () => {
        if (user.result !== owner) return
        const id = owner + ':' + key
        const previous = store.get(id)
        previous.onsuccess = () => {
          if (previous.result) return
          store.put(Date.now(), id)
          fresh = true
        }
      }
      tx.oncomplete = () => {
        db.close()
        resolve(fresh)
      }
      tx.onabort = () => {
        db.close()
        reject(tx.error)
      }
    }
  })
}

self.addEventListener('push', (event) => {
  if (!event.data) return
  event.waitUntil(
    (async () => {
      const { owner, alert, silent } = event.data.json()
      if (!alert?.key || !owner || !(await mydayClaim(owner, alert.key))) return
      await self.registration.showNotification(alert.title, {
        body: alert.body,
        tag: 'myday:' + alert.key,
        silent: !!silent,
        icon: new URL('icon-192.png', mydayScope).href,
        data: { taskId: alert.taskId },
      })
      const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      const target = clients.find((c) => c.url.startsWith(mydayScope) && c.visibilityState === 'visible')
      target?.postMessage({ type: 'myday-reminder', owner, alert })
    })(),
  )
})

self.addEventListener('notificationclick', (event) => {
  if (!event.notification.tag.startsWith('myday:')) return
  event.notification.close()
  event.waitUntil(
    (async () => {
      const url = new URL(mydayScope)
      const id = event.notification.data?.taskId
      if (id) url.searchParams.set('task', id)
      const windows = await self.clients.matchAll({ type: 'window' })
      const target = windows.find((w) => w.url.startsWith(mydayScope))
      if (target && !id) return target.focus()
      // Keep any open unsaved editor intact when jumping to a different task.
      return self.clients.openWindow(url.href)
    })(),
  )
})
