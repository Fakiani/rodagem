// Rodagem service worker: abre instantâneo do cache e confere atualização em segundo plano.
// A conferência usa requisição condicional (ETag): sem mudança, o servidor responde 304 e quase nada trafega.
const C = "rodagem-v2", EXT = "rodagem-ext", META = "rodagem-meta";
const A = ["./", "index.html", "manifest.webmanifest", "icon-192.png", "icon-512.png"];

// cache:"reload" para não reaproveitar cópia antiga do cache HTTP do navegador
self.addEventListener("install", e => { e.waitUntil(caches.open(C).then(c => c.addAll(A.map(u => new Request(u, { cache: "reload" }))))); self.skipWaiting(); });
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k !== C && k !== EXT && k !== META).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

const isPage = u => /\/$|\/index\.html$/.test(u.pathname);
async function revalidate(e, c, m) {
  const r = e.request, u = new URL(r.url);
  const old = m && isPage(u) ? m.clone() : null; // copiar já: a original vai para a tela
  let x;
  try { x = await fetch(r.url, { cache: "no-cache", credentials: "same-origin" }); } catch (err) { return null; }
  if (!x.ok || x.redirected) return x;
  const changed = old && (await old.text()) !== (await x.clone().text());
  await c.put(r, x.clone());
  if (changed) { // avisa a tela para recarregar com a versão nova
    const id = e.resultingClientId || e.clientId;
    const w = id ? [await self.clients.get(id)].filter(Boolean) : [];
    (w.length ? w : await self.clients.matchAll({ type: "window" })).forEach(cl => cl.postMessage("rodagem:nova-versao"));
  }
  return x;
}

self.addEventListener("fetch", e => {
  const r = e.request;
  if (r.method !== "GET") return;
  const u = new URL(r.url);
  if (u.origin === location.origin) {
    // stale-while-revalidate, com a revalidação protegida por waitUntil
    const p = caches.open(C).then(c => c.match(r, { ignoreSearch: true }).then(m => ({ c, m, n: revalidate(e, c, m) })));
    e.waitUntil(p.then(o => o.n));
    e.respondWith(p.then(o => o.m || o.n.then(x => x || Response.error())));
  } else if (/(^|\.)jsdelivr\.net$|tessdata|projectnaptha/.test(u.hostname)) {
    // leitor OCR: baixa uma vez e guarda
    e.respondWith(caches.open(EXT).then(c => c.match(r).then(m => m || fetch(r).then(x => { if (x.ok) c.put(r, x.clone()); return x; }))));
  }
});

const addD = (s, n) => { const a = s.split("-").map(Number), d = new Date(a[0], a[1] - 1, a[2] + n); return d.toLocaleDateString("sv-SE"); };
async function check() {
  const m = await (await caches.open(META)).match("due");
  if (!m) return;
  const L = await m.json(), lim = addD(new Date().toLocaleDateString("sv-SE"), 15);
  const hit = L.filter(x => (x.nd && x.nd <= lim) || (x.rk != null && x.rk <= 500));
  if (hit.length) await self.registration.showNotification("Rodagem: manutenção", { body: hit.map(x => x.n).join(", "), icon: "icon-192.png", badge: "icon-192.png", tag: "due" });
}
self.addEventListener("periodicsync", e => { if (e.tag === "lembretes") e.waitUntil(check()); });
self.addEventListener("notificationclick", e => {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: "window" }).then(w => w.length ? w[0].focus() : clients.openWindow("./#plan")));
});
