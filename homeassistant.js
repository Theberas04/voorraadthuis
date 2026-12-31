'use strict';
// Home Assistant-koppeling van VoorraadThuis.
//
// Dit onderdeel levert één plat JSON-antwoord met de gegevens die een dashboard
// nodig heeft: de voorraad die bijna op is, de open regels van de
// boodschappenlijst, de maaltijden van vandaag uit de weekplanner en het aantal
// recepten. De bijbehorende kaart (public/homeassistant/voorraadthuis-kaart.js)
// haalt dit antwoord op en tekent het als één compacte kaart.
//
// Dit is eigen werk. Het idee om VoorraadThuis-gegevens als een kleine kaart in
// Home Assistant te tonen is vergeleken met piitaya/lovelace-mushroom en
// Clooos/Bubble-Card, maar er is niets overgenomen: geen code, geen tekst, geen
// asset en geen framework. De kaart is platte JavaScript met eigen CSS.
//
// Beveiliging: de koppeling gebruikt hetzelfde idee als het sms-kanaal. Er kan
// één token in de instellingen worden bewaard (ha.token). Is er een token gezet,
// dan moet elk verzoek dat meesturen als `Authorization: Bearer <token>` of als
// `?token=<token>`; is er geen token gezet, dan is het eindpunt open (handig op
// een eigen LAN). Het token komt nooit volledig terug in een antwoord.
const crypto = require('node:crypto');

const TOKEN_KEY = 'ha.token';
const MAX_TOKEN = 200;
// Een product met dit aantal stuks of minder geldt als "bijna op".
const BIJNA_OP_DREMPEL = 1;

function createHomeAssistant({ db, producten, boodschappen, receptAantal, vandaag, week, receptNaam, maaltijden } = {}) {
  if (!db) throw new TypeError('Een database is verplicht voor de Home Assistant-koppeling.');
  // De tabel bestaat normaal al (de profielen maken hem aan); hier alleen voor de
  // zekerheid, zodat dit onderdeel ook los werkt.
  db.exec('CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL)');

  const leesToken = () => (db.prepare('SELECT value FROM settings WHERE key=?').get(TOKEN_KEY) || {}).value || '';
  const leesInstelling = key => (db.prepare('SELECT value FROM settings WHERE key=?').get(key) || {}).value || '';
  const bewaarInstelling = (key, value) => db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, String(value ?? ''));

  // Hoeveelheid leesbaar maken zoals de app dat al doet (2 pakken, 1,5 liter).
  const hoeveelheid = (n, u) => {
    const g = Number(n);
    return (Number.isFinite(g) && g === Math.floor(g) ? String(g) : String(g).replace('.', ',')) + ' ' + u;
  };

  // Welk token een verzoek meestuurt: uit de Authorization-kop of uit ?token=.
  function aangebodenToken(req) {
    const url = new URL((req.url || '/').replace(/^\/{2,}/, '/'), 'http://localhost');
    const uitKop = String((req.headers && req.headers.authorization) || '');
    const match = uitKop.match(/^Bearer\s+(.+)$/i);
    if (match) return match[1].trim();
    return String(url.searchParams.get('token') || '').trim();
  }

  // Klopt het aangeboden token? Zonder bewaard token is alles toegestaan. De
  // vergelijking gebeurt in constante tijd, zodat het token niet te raden is aan
  // de hand van de reactietijd.
  function tokenToegestaan(req) {
    const verwacht = leesToken();
    if (!verwacht) return true;
    const gegeven = aangebodenToken(req);
    const a = Buffer.from(verwacht);
    const b = Buffer.from(gegeven);
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  // De instellingen voor het scherm: of er een token staat en het adres van het
  // eindpunt. Het token zelf komt nooit terug.
  function instellingen() {
    const gezet = Boolean(leesToken());
    return {
      tokenSet: gezet,
      tokenMask: gezet ? '[REDACTED]' : '',
      endpoint: '/api/homeassistant/kaart',
      kaart: '/homeassistant/voorraadthuis-kaart.js',
      hint: gezet ? 'Elk verzoek moet het token meesturen als Authorization: Bearer <token> of ?token=<token>.' : 'Er is nog geen token; het eindpunt is nu open op je eigen netwerk.',
    };
  }

  function bewaarInstellingen(invoer = {}) {
    if (Object.hasOwn(invoer, 'token')) {
      const token = String(invoer.token ?? '').trim().slice(0, MAX_TOKEN);
      bewaarInstelling(TOKEN_KEY, token);
    }
    return instellingen();
  }

  // Het volledige kaartantwoord: platte JSON met de vier onderdelen.
  function kaart() {
    const lijst = (producten ? producten() : []).filter(p => Number(p.aantal) <= BIJNA_OP_DREMPEL);
    const bijna = lijst.map(p => ({ id: p.id, naam: p.name, aantal: Number(p.aantal), eenheid: p.unit }));

    const boodschappenLijst = boodschappen ? boodschappen() : [];
    const regels = boodschappenLijst.map(r => ({ id: r.id, naam: r.name, hoeveelheid: hoeveelheid(r.quantity, r.unit) }));

    const datum = vandaag ? vandaag() : '';
    const dag = (week ? week(datum) : null) || {};
    const maaltijdLijst = (maaltijden || []).map(m => {
      const gevuld = dag[m.id] || null;
      return {
        id: m.id,
        naam: m.naam,
        recipeId: gevuld ? gevuld.recipeId : null,
        recept: gevuld && receptNaam ? receptNaam(gevuld.recipeId) || null : null,
        porties: gevuld ? gevuld.porties : null,
      };
    });

    return {
      app: 'VoorraadThuis',
      updated: new Date().toISOString(),
      aantalRecepten: Number(receptAantal ? receptAantal() : 0),
      voorraadBijnaOp: { aantal: bijna.length, items: bijna },
      boodschappen: { aantal: regels.length, items: regels },
      weekplannerVandaag: {
        datum,
        aantalGepland: maaltijdLijst.filter(m => m.recipeId != null).length,
        maaltijden: maaltijdLijst,
      },
    };
  }

  return {
    kaart, instellingen, bewaarInstellingen, tokenToegestaan, leesToken,
    BIJNA_OP_DREMPEL, TOKEN_KEY,
  };
}

module.exports = { createHomeAssistant, TOKEN_KEY, BIJNA_OP_DREMPEL };
