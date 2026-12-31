import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const hier = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(hier, '..');

// Elke map waarin de deploy-scripts bestanden zetten, moet ook echt aangemaakt worden.
// Zonder deze controle bleef de Home Assistant-kaart stil liggen: de submap
// public/homeassistant werd nooit gemaakt en `pct push` meldt dat wel op stderr maar
// geeft tóch exitcode 0, dus de bijwerking leek geslaagd.
const SCRIPTS = [
  'deploy/proxmox/update-from-github.sh',
  'deploy/proxmox/provision-voorraadthuis.sh',
];

// ${STAGE} en $STAGE zijn hetzelfde; eerst gelijktrekken.
const norm = (s) => s.replace(/\$\{(\w+)\}/g, (_, naam) => '$' + naam);

// Losse woorden uit een shell-lijst halen, met en zonder aanhalingstekens. Een
// "${LIJST[@]}" wordt uitgeklapt met de inhoud van die lijstvariabele.
function woorden(lijst, vars = {}) {
  const uit = [];
  for (const m of lijst.matchAll(/"([^"]*)"|(\S+)/g)) {
    const w = m[1] ?? m[2];
    const arr = w.match(/^\$\{(\w+)\[@\]\}$/);
    if (arr && vars[arr[1]]) uit.push(...vars[arr[1]]);
    else uit.push(w);
  }
  return uit;
}

// De lijstvariabelen die het script bovenaan definieert (bijvoorbeeld ASSETS=(...)).
function lijstVariabelen(inhoud) {
  const vars = {};
  for (const m of inhoud.matchAll(/^([A-Z_]+)=\((.*)\)\s*$/gm)) vars[m[1]] = woorden(m[2]);
  return vars;
}

// De mappen die het script aanmaakt (alleen de argumenten die met een variabele beginnen).
function gemaakteMappen(inhoud) {
  const regel = inhoud.split('\n').find((r) => /install -d[^\n]*-o voorraadthuis/.test(r));
  assert.ok(regel, 'er is een install -d-regel die de mappen van de app aanmaakt');
  return woorden(regel.replace(/^.*install -d\s+/, ''))
    .filter((w) => w.startsWith('$'))
    .map(norm);
}

// Alle bestemmingen van de push-lussen, met $f en de lijstvariabelen ingevuld.
function pushDoelen(inhoud) {
  const vars = lijstVariabelen(inhoud);
  const doelen = [];
  for (const regel of inhoud.split('\n')) {
    const m = regel.match(/^for f in (.*?); do pct push "\$CTID" "([^"]+)" "([^"]+)"/);
    if (!m) continue;
    for (const f of woorden(m[1], vars)) doelen.push(norm(m[3].replace('$f', f)));
  }
  assert.ok(doelen.length > 0, 'er zijn push-lussen gevonden');
  return doelen;
}

// Een map bestaat als hij zelf is aangemaakt, of als er een diepere map onder ligt
// (install -d maakt de tussenliggende mappen mee aan).
function bestaat(map, gemaakt) {
  return gemaakt.some((g) => g === map || g.startsWith(map + '/'));
}

for (const script of SCRIPTS) {
  test(`${script}: elke push-bestemming heeft een aangemaakte map`, () => {
    const inhoud = fs.readFileSync(path.join(root, script), 'utf8');
    const gemaakt = gemaakteMappen(inhoud);
    for (const doel of pushDoelen(inhoud)) {
      const map = doel.slice(0, doel.lastIndexOf('/'));
      assert.ok(
        bestaat(map, gemaakt),
        `${script}: ${doel} belandt in ${map}, maar die map wordt niet aangemaakt`,
      );
    }
  });
}

test('update-from-github.sh: de Home Assistant-kaart wordt meegestuurd', () => {
  const inhoud = fs.readFileSync(path.join(root, SCRIPTS[0]), 'utf8');
  const doelen = pushDoelen(inhoud);
  assert.ok(
    doelen.some((d) => d.endsWith('public/homeassistant/voorraadthuis-kaart.js')),
    'de kaart-JavaScript hoort in de push-lussen te staan',
  );
  assert.ok(
    doelen.some((d) => d.endsWith('public/homeassistant/voorraadthuis-kaart-test.html')),
    'de kaart-testpagina hoort in de push-lussen te staan',
  );
});
