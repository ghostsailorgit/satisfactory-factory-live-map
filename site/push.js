// Knopf für Browser-Benachrichtigungen: fragt die Erlaubnis, meldet den Browser beim Sammler an und kann eine Testnachricht auslösen.
import { t as tr } from './sprache.js';

const alsBytes = (b64u) => Uint8Array.from(atob(b64u.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const post = (weg, daten) => fetch(weg, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(daten) });

export async function startePush(knopf, test, hinweis) {
  const sag = (text) => { hinweis.textContent = text; hinweis.hidden = !text; };
  const geht = window.isSecureContext && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  let abo = null, reg = null;
  const zeige = () => {
    const an = !!abo;
    knopf.textContent = an ? tr('Benachrichtigungen: an') : tr('Benachrichtigungen einschalten');
    knopf.setAttribute('aria-pressed', String(an));
    test.hidden = !an;
  };
  if (geht) {
    try { reg = await navigator.serviceWorker.register('sw.js'); abo = await reg.pushManager.getSubscription(); } catch { /* weiter ohne */ }
    if (abo) post('push/anmelden', { endpoint: abo.endpoint, origin: location.origin }).catch(() => {}); // hält die Anmeldung beim Sammler aktuell
  }
  zeige();
  knopf.addEventListener('click', async () => {
    sag('');
    if (!window.isSecureContext) return sag(tr('Benachrichtigungen gehen nur über HTTPS. Rufe den Werkplan über seine https-Adresse auf.'));
    if (!geht || !reg) return sag(tr('Dieser Browser kann keine Benachrichtigungen empfangen. Auf dem iPhone muss der Werkplan zuerst zum Home-Bildschirm hinzugefügt werden.'));
    try {
      if (abo) { // ausschalten
        await post('push/abmelden', { endpoint: abo.endpoint });
        await abo.unsubscribe(); abo = null; return zeige();
      }
      if (Notification.permission === 'denied') return sag(tr('Der Browser blockiert Benachrichtigungen für diese Seite. Das lässt sich in den Seiteneinstellungen des Browsers ändern.'));
      if (await Notification.requestPermission() !== 'granted') return sag(tr('Ohne Erlaubnis kann der Werkplan nichts melden.'));
      const { key } = await (await fetch('push/schluessel')).json();
      abo = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: alsBytes(key) });
      const r = await post('push/anmelden', { endpoint: abo.endpoint, origin: location.origin });
      if (!r.ok) { await abo.unsubscribe(); abo = null; return sag(tr('Der Sammler hat die Anmeldung abgelehnt. Der Push-Dienst dieses Browsers wird nicht unterstützt.')); }
      zeige();
    } catch (e) { sag(tr('Das ging nicht: {0}', e.message)); }
  });
  test.addEventListener('click', async () => {
    if (!abo) return;
    const r = await post('push/test', { endpoint: abo.endpoint });
    sag(r.status === 429 ? tr('Einen Moment, die letzte Testnachricht ist gerade erst raus.') : r.ok ? tr('Testnachricht ist unterwegs.') : tr('Die Testnachricht ging nicht raus.'));
  });
}
