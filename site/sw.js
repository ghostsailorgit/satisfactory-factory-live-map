// Service Worker: nimmt das Push-Signal des Browsers an, holt die Meldungen und zeigt sie als Benachrichtigung.
// Das Signal selbst ist leer (siehe sammler.py): Titel und Text stehen in meldungen.json.
const hexId = async (text) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 16);

async function gesehen() {
  const c = await caches.open('werkplan-meldungen');
  const r = await c.match('gesehen');
  return { c, ids: r ? await r.json() : [] };
}

self.addEventListener('push', (ev) => ev.waitUntil((async () => {
  let liste = [];
  try { liste = await (await fetch('meldungen.json', { cache: 'no-store' })).json(); } catch { /* weiter mit der Standardmeldung */ }
  const abo = await self.registration.pushManager.getSubscription();
  const ich = abo ? await hexId(abo.endpoint) : null;
  const { c, ids } = await gesehen();
  const neu = liste.filter((m) => m.t > Date.now() / 1000 - 600 && (!m.fuer || m.fuer === ich) && !ids.includes(m.id));
  if (!neu.length) {
    // Der Browser verlangt zu jedem Signal eine sichtbare Meldung; ohne Neues bleibt es bei einem knappen Hinweis
    if (!liste.length) await self.registration.showNotification('Werkplan', { body: '…', tag: 'werkplan' });
    return;
  }
  for (const m of neu) await self.registration.showNotification(m.titel, { body: m.text, tag: m.id, icon: 'icon.svg', badge: 'icon.svg' });
  await c.put('gesehen', new Response(JSON.stringify([...ids, ...neu.map((m) => m.id)].slice(-40))));
})()));

self.addEventListener('notificationclick', (ev) => {
  ev.notification.close();
  ev.waitUntil((async () => {
    const fenster = await clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (fenster.length) return fenster[0].focus();
    return clients.openWindow('./');
  })());
});
