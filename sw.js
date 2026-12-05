// Rodagem service worker: o app abre sempre do cache do aparelho, sem consultar a rede.
// Atualização só sob demanda (botão "Buscar atualização" em Ajustes).
const C = "rodagem-v3", EXT = "rodagem-ext", META = "rodagem-meta";
const A = ["./", "index.html", "manifest.webmanifest", "icon-192.png", "icon-512.png"];

// cache:"reload" para não reaproveitar cópia antiga do cache HTTP do navegador
self.addEventListener("install", e => { e.waitUntil(caches.open(C).then(c => c.addAll(A.map(u => new Request(u, { cache: "reload" }))))); self.skipWaiting(); });
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k !== C && k !== EXT && k !== META).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Botão "Buscar atualização": uma requisição condicional do index.html (sem mudança = resposta 304, quase sem dados).
// Só se mudou baixa o resto e troca o cache. Responde "nova", "igual" ou "erro".
async function atualizar() {
  const c = await caches.open(C), old = await c.match("index.html");
  const x = await fetch("index.html", { cache: "no-cache" });
  if (!x.ok) throw Error(x.status);
  const t = await x.clone().text();
  if (old && (await old.text()) === t) return "igual";
  const rest = await Promise.all(A.slice(2).map(u => fetch(u, { cache: "no-cache" })));
  if (rest.some(y => !y.ok)) throw Error("arquivo");
  await Promise.all([c.put("./", x.clone()), c.put("index.html", x), ...rest.map((y, i) => c.put(A[i + 2], y))]);
  return "nova";
}
self.addEventListener("message", e => {
  if (e.data !== "rodagem:atualizar" || !e.ports[0]) return;
  e.waitUntil(atualizar().catch(() => "erro").then(r => e.ports[0].postMessage(r)));
});

self.addEventListener("fetch", e => {
  const r = e.request;
  if (r.method !== "GET") return;
  const u = new URL(r.url);
  if (u.origin === location.origin) {
    // só do cache; a rede é usada apenas para algo que ainda não está guardado
    e.respondWith(caches.open(C).then(c => c.match(r, { ignoreSearch: true }).then(m => m || fetch(r).then(x => { if (x.ok) c.put(r, x.clone()); return x; }))));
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
