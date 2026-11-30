/* VoorraadThuis service worker: houdt de app installeerbaar en offline bruikbaar op de
   telefoon. Wat je zonder internet scant, wacht in de scanwachtrij (scanwachtrij.js) en
   wordt verstuurd zodra er weer verbinding is - ook als de app dicht staat, via
   achtergrondsynchronisatie. */
importScripts('/scanwachtrij.js?v=1');

const CACHE = 'voorraadthuis-v22';
const GEGEVENS = 'voorraadthuis-gegevens';
const SHELL = ['/', '/index.html', '/barcode-scan.js?v=1', '/qr.js?v=1', '/puzzels.js?v=2', '/beheer.js?v=2', '/uitgaven.js?v=1', '/scanwachtrij.js?v=1', '/favicon.svg', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png'];
// Wat de app nodig heeft om ook zonder internet iets te laten zien: de laatste stand van de
// voorraad en de boodschappenlijst. Die twee komen uit een eigen cache en krijgen een kop
// mee, zodat de pagina eerlijk kan zeggen dat het om de laatst bekende stand gaat.
const OFFLINE_LEESBAAR = ['/api/products', '/api/shopping'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key !== CACHE && key !== GEGEVENS).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

function bewaarGegevens(request, response) {
  const copy = response.clone();
  caches.open(GEGEVENS).then(cache => cache.put(request, copy));
}

function uitCache(request) {
  return caches.open(GEGEVENS).then(cache => cache.match(request)).then(hit => {
    if (!hit) return hit;
    return hit.text().then(lijf => new Response(lijf, {
      status: 200,
      headers: {'content-type': 'application/json; charset=utf-8', 'x-voorraadthuis': 'offline'},
    }));
  });
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // De voorraad en de boodschappenlijst: eerst vers, maar wel de laatste stand bewaren.
  if (OFFLINE_LEESBAAR.includes(url.pathname)) {
    event.respondWith(
      fetch(request)
        .then(response => {
          if (response.ok) bewaarGegevens(request, response);
          return response;
        })
        .catch(() => uitCache(request))
    );
    return;
  }

  // De rest van de gegevens komt altijd vers van de server.
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/media/') || url.pathname === '/health' || url.pathname === '/healthz') return;

  // Pagina's: eerst netwerk, bij storing de laatst bewaarde versie.
  if (request.mode === 'navigate' || url.pathname === '/' || url.pathname === '/index.html') {
    event.respondWith(
      fetch(request)
        .then(response => {
          const copy = response.clone();
          caches.open(CACHE).then(cache => cache.put('/index.html', copy));
          return response;
        })
        .catch(() => caches.match('/index.html').then(hit => hit || caches.match('/')))
    );
    return;
  }

  // Vaste bestanden (pictogrammen, manifest): eerst cache, daarna netwerk.
  event.respondWith(
    caches.match(request).then(hit => {
      if (hit) return hit;
      return fetch(request).then(response => {
        if (response.ok && response.type === 'basic') {
          const copy = response.clone();
          caches.open(CACHE).then(cache => cache.put(request, copy));
        }
        return response;
      });
    })
  );
});

// --- de scanwachtrij versturen -------------------------------------------
// Per regel: is er nog geen naam, dan zoeken we hem eerst op bij de open databanken. Lukt
// versturen niet, dan blijft de regel staan en laten we de browser het later opnieuw proberen.
async function zoekNaam(code) {
  try {
    const antwoord = await fetch(`/api/barcode/${code}`);
    if (!antwoord.ok) return '';
    const gegevens = await antwoord.json();
    return gegevens && gegevens.found && gegevens.name ? String(gegevens.name) : '';
  } catch {
    return '';
  }
}

async function verstuurScan(regel) {
  const naam = regel.naam || await zoekNaam(regel.code);
  const antwoord = await fetch('/api/products', {
    method: 'POST',
    headers: {'content-type': 'application/json', 'x-voorraadthuis': 'scanwachtrij'},
    body: JSON.stringify({name: naam, barcode: regel.code, quantity: regel.hoeveelheid, unit: regel.eenheid, aantal: regel.aantal}),
  });
  if (!antwoord.ok) {
    const gegevens = await antwoord.json().catch(() => ({}));
    throw Error(gegevens.error || 'versturen mislukt');
  }
  return true;
}

async function verstuurWachtrij() {
  const wachtrij = self.ScanWachtrij;
  if (!wachtrij) return {gelukt: 0, mislukt: 0, over: 0};
  const regels = await wachtrij.alle();
  let gelukt = 0;
  let mislukt = 0;
  for (const regel of regels) {
    try {
      await verstuurScan(regel);
      await wachtrij.verwijder(regel.sleutel);
      gelukt += 1;
    } catch {
      mislukt += 1;
    }
  }
  const over = await wachtrij.aantal();
  const klanten = await self.clients.matchAll({includeUncontrolled: true});
  klanten.forEach((klant) => klant.postMessage({soort: 'scans-verstuurd', gelukt, mislukt, over}));
  if (mislukt) throw Error('niet alles verstuurd'); // dan probeert de browser het zelf opnieuw
  return {gelukt, mislukt, over};
}

self.addEventListener('sync', event => {
  if (event.tag === 'scanwachtrij') event.waitUntil(verstuurWachtrij());
});

self.addEventListener('message', event => {
  if (event.data && event.data.soort === 'verstuur-nu') event.waitUntil(verstuurWachtrij());
});
