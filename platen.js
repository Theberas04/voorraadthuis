// Platen: de lp-collectie van het huis. Een plaat wordt toegevoegd door de barcode te
// scannen of te typen; de app zoekt de uitgave op in MusicBrainz (open data, CC0) en haalt
// de hoes bij het Cover Art Archive. Alles wat gevonden is wordt lokaal bewaard, zodat een
// tweede scan meteen goed gaat en de collectie ook zonder internet te bekijken is.
const { URL } = require('node:url');

const UA = 'VoorraadThuis/1.0 (self-hosted huishoudapp; https://github.com/Theberas04/voorraadthuis)';
const MB_BASIS = () => process.env.PLATEN_MB_BASIS || 'https://musicbrainz.org/ws/2';
const CAA_BASIS = () => process.env.PLATEN_CAA_BASIS || 'https://coverartarchive.org';
const HANDMATIGE_BARCODE_BRONNEN = {
  '8717662593284': {
    bron: 'Gecorrigeerde barcodevermelding',
    bronUrl: 'https://codarecords.co.uk/products/elton-john-bbc-sessions-1970-limited-edition-clear-vinyl',
  },
  '0602445070718': {
    bron: 'Handmatige aanvulling',
    bronUrl: 'https://www.sounds.nl/detail/4237720/lp/doe_maar/skunk',
  },
};
// Hoe lang een opzoeking geldig blijft voordat we het opnieuw proberen (dertig dagen).
const CACHE_DAGEN = Number(process.env.PLATEN_CACHE_DAGEN || 30);
const MAX_TEKST = 160;
const path = require('node:path');
const fs = require('node:fs');

function leeg(tekst, max = MAX_TEKST) {
  return String(tekst == null ? '' : tekst).trim().slice(0, max);
}

// Barcodes staan in de databank soms met en soms zonder voorloopnullen; probeer de
// varianten die hetzelfde product aanwijzen.
function barcodeVarianten(code) {
  const cijfers = String(code || '').replace(/\D/g, '');
  const varianten = new Set();
  if (cijfers.length === 11) {
    const totaal = [...cijfers].reduce((som, cijfer, index) => som + Number(cijfer) * ((cijfers.length - index) % 2 ? 3 : 1), 0);
    varianten.add(`${cijfers}${(10 - totaal % 10) % 10}`);
  }
  varianten.add(cijfers);
  if (cijfers) {
    varianten.add(cijfers.replace(/^0+/, ''));
    varianten.add(cijfers.padStart(13, '0'));
    varianten.add(cijfers.replace(/^0+/, '').padStart(12, '0'));
  }
  varianten.delete('');
  return [...varianten];
}

function jaarVan(datum) {
  const m = String(datum || '').match(/(\d{4})/);
  return m ? m[1] : '';
}

function artiestVan(uitgave) {
  const krediet = uitgave['artist-credit'];
  if (!Array.isArray(krediet) || !krediet.length) return '';
  return krediet.map(deel => `${deel.name || (deel.artist && deel.artist.name) || ''}${deel.joinphrase || ''}`).join('').trim();
}

function formaatVan(uitgave) {
  const media = (uitgave.media || [])[0] || {};
  const stukken = media.format ? media.format : '';
  const aantal = Number(media['track-count'] || 0);
  const delen = [];
  if (stukken) delen.push(stukken.replace(/"/g, ' inch'));
  if (aantal > 0) delen.push(`${aantal} nummers`);
  return delen.join(' · ');
}

function typeVan(uitgave) {
  const groep = uitgave['release-group'] || {};
  return [groep['primary-type'], ...(groep['secondary-types'] || [])].filter(Boolean).join(' · ');
}

function kiesUitgave(uitgaven) {
  if (!Array.isArray(uitgaven) || !uitgaven.length) return null;
  const score = (u) => {
    let punten = Number(u.score || 0);
    if (jaarVan(u.date)) punten += 5;
    if ((u['label-info'] || []).length) punten += 3;
    const formaat = formaatVan(u).toLowerCase();
    if (formaat.includes('vinyl') || formaat.includes('inch')) punten += 4;
    if (u.country) punten += 1;
    return punten;
  };
  return [...uitgaven].sort((a, b) => score(b) - score(a))[0];
}

function createPlaten({ db, mediaDir, fetchImpl = fetch, nu = () => new Date() }) {
  db.exec(`CREATE TABLE IF NOT EXISTS platen(
      id INTEGER PRIMARY KEY,
      barcode TEXT NOT NULL DEFAULT '',
      titel TEXT NOT NULL,
      artiest TEXT NOT NULL DEFAULT '',
      jaar TEXT NOT NULL DEFAULT '',
      label TEXT NOT NULL DEFAULT '',
      formaat TEXT NOT NULL DEFAULT '',
      genre TEXT NOT NULL DEFAULT '',
      hoes TEXT NOT NULL DEFAULT '',
      locatie TEXT NOT NULL DEFAULT '',
      notitie TEXT NOT NULL DEFAULT '',
      aantal INTEGER NOT NULL DEFAULT 1,
      prijs REAL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS platen_locatie ON platen(locatie);
    CREATE TABLE IF NOT EXISTS plaat_cache(
      barcode TEXT PRIMARY KEY,
      titel TEXT NOT NULL DEFAULT '',
      artiest TEXT NOT NULL DEFAULT '',
      jaar TEXT NOT NULL DEFAULT '',
      label TEXT NOT NULL DEFAULT '',
      formaat TEXT NOT NULL DEFAULT '',
      genre TEXT NOT NULL DEFAULT '',
      hoes TEXT NOT NULL DEFAULT '',
      mbid TEXT NOT NULL DEFAULT '',
      gevonden INTEGER NOT NULL DEFAULT 0,
      fetched_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`);

  // Oude installaties krijgen zonder dataverlies een statusveld voor de verlanglijst.
  try { db.exec("ALTER TABLE platen ADD COLUMN gewenst INTEGER NOT NULL DEFAULT 0") } catch { /* bestaat al */ }
  try { db.exec('ALTER TABLE platen ADD COLUMN prijs REAL') } catch { /* bestaat al */ }

  // Een lokale tabel met lp-barcodes uit MusicBrainz (open data, CC0). Zo wordt een
  // gescande plaat ook zonder internet meteen herkend. De tabel wordt uit het bestand in
  // de database gezet en blijft daar staan: zoeken op barcode is daarna indexwerk en het
  // bestand hoeft niet bij elke scan in het geheugen te staan.
  db.exec(`CREATE TABLE IF NOT EXISTS lp_barcodes(
      barcode TEXT PRIMARY KEY,
      titel TEXT NOT NULL DEFAULT '',
      artiest TEXT NOT NULL DEFAULT '',
      jaar TEXT NOT NULL DEFAULT '',
      label TEXT NOT NULL DEFAULT '',
      formaat TEXT NOT NULL DEFAULT '',
      mbid TEXT NOT NULL DEFAULT '',
      groep TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS lp_meta(
      sleutel TEXT PRIMARY KEY,
      waarde TEXT NOT NULL DEFAULT ''
    )`);

  // De grote Discogs-catalogus is een aparte, alleen-lezen SQLite-database.
  // De persoonlijke database en de MusicBrainz-lijst blijven leidend waar ze al een code hebben.
  const discogsBestand = process.env.PLATEN_DISCOGS_DB || path.join(__dirname, 'product-data', 'discogs-vinyl.sqlite');
  let discogsAttached = false;
  if (process.env.PLATEN_DISCOGS_DB !== '0' && fs.existsSync(discogsBestand)) {
    try {
      db.prepare('ATTACH DATABASE ? AS discogs_data').run(`file:${path.resolve(discogsBestand)}?mode=ro`);
      db.prepare('SELECT barcode FROM discogs_data.records LIMIT 0').all();
      discogsAttached = true;
    } catch (e) {
      if (/already in use/i.test(e.message)) {
        // De catalogus hangt al aan deze databank (een tweede app-onderdeel in hetzelfde
        // proces); dan is hij gewoon beschikbaar.
        try { db.prepare('SELECT barcode FROM discogs_data.records LIMIT 0').all(); discogsAttached = true; } catch { /* toch niet */ }
      } else {
        try { db.exec('DETACH DATABASE discogs_data') } catch { /* niet gekoppeld */ }
        console.warn('Discogs-catalogus niet beschikbaar:', e.message);
      }
    }
  }
  const discogsByBarcode = discogsAttached ? db.prepare(`SELECT barcode,release_id,title AS titel,artist AS artiest,year AS jaar,label,format AS formaat,genre,style
      FROM discogs_data.records WHERE barcode=?
      ORDER BY (title<>'') DESC,(artist<>'') DESC,(year<>'') DESC,(label<>'') DESC,CAST(release_id AS INTEGER),release_id
      LIMIT 1`) : null;
  const discogsByName = discogsAttached ? db.prepare(`SELECT barcode,release_id,title,artist,year,label,format,genre,style
      FROM discogs_data.records WHERE instr(lower(title),?)>0 OR instr(lower(artist),?)>0
      ORDER BY CASE WHEN instr(lower(title),?)>0 THEN 0 ELSE 1 END,artist COLLATE NOCASE,title COLLATE NOCASE,CAST(release_id AS INTEGER),release_id
      LIMIT 30`) : null;
  const discogsFtsAvailable = discogsAttached && !!db.prepare(`SELECT 1 FROM discogs_data.sqlite_master
      WHERE type='table' AND name='records_fts'`).get();
  const discogsByNameFts = discogsFtsAvailable ? db.prepare(`SELECT r.barcode,r.release_id,r.title,r.artist,r.year,r.label,r.format,r.genre,r.style
      FROM discogs_data.records_fts AS f
      JOIN discogs_data.records AS r ON r.barcode=f.barcode AND r.release_id=f.release_id
      WHERE records_fts MATCH ?
      ORDER BY CASE WHEN instr(lower(r.title),?)>0 THEN 0 ELSE 1 END,r.artist COLLATE NOCASE,r.title COLLATE NOCASE,CAST(r.release_id AS INTEGER),r.release_id
      LIMIT 30`) : null;

  const lpBestand = () => process.env.PLATEN_TABEL || path.join(__dirname, 'product-data', 'lp-barcodes.json');
  const meta = (sleutel) => (db.prepare('SELECT waarde FROM lp_meta WHERE sleutel=?').get(sleutel) || {}).waarde || '';
  const zetMeta = (sleutel, waarde) => db.prepare('INSERT INTO lp_meta(sleutel,waarde) VALUES(?,?) ON CONFLICT(sleutel) DO UPDATE SET waarde=excluded.waarde').run(sleutel, String(waarde));
  // De tabel vullen of bijwerken als het bestand nieuwer is dan wat er in de database staat.
  // De vingerafdruk wordt bij elke opzoeking even nagekeken (dat is een stat en twee kleine
  // opzoekingen), zodat een bijgewerkte lijst ook zonder herstart wordt ingelezen.
  function zorgVoorTabel() {
    if (process.env.PLATEN_TABEL === '0') return;
    let kenmerk;
    try { const s = fs.statSync(lpBestand()); kenmerk = `${s.size}:${Math.round(s.mtimeMs)}`; } catch { return }
    if (meta('lp_bestand') === lpBestand() && meta('lp_kenmerk') === kenmerk) return;
    let gegevens;
    try { gegevens = JSON.parse(fs.readFileSync(lpBestand(), 'utf8')); } catch { return }
    const rijen = Object.entries(gegevens).filter(([, rij]) => rij && rij.t);
    if (!rijen.length) return;
    const invoegen = db.prepare('INSERT OR REPLACE INTO lp_barcodes(barcode,titel,artiest,jaar,label,formaat,mbid,groep) VALUES(?,?,?,?,?,?,?,?)');
    db.exec('BEGIN');
    try {
      db.exec('DELETE FROM lp_barcodes');
      for (const [code, rij] of rijen) {
        invoegen.run(code, rij.t || '', rij.a || '', rij.j || '', rij.l || '', rij.f || '', rij.m || '', rij.g || '');
      }
      zetMeta('lp_bestand', lpBestand());
      zetMeta('lp_kenmerk', kenmerk);
      zetMeta('lp_aantal', rijen.length);
      db.exec('COMMIT');
    } catch {
      try { db.exec('ROLLBACK') } catch { /* niets */ }
    }
  }

  const uitTabel = (code) => {
    zorgVoorTabel();
    const ophalen = db.prepare('SELECT * FROM lp_barcodes WHERE barcode=?');
    for (const variant of barcodeVarianten(code)) {
      const rij = ophalen.get(variant);
      if (rij) return { ...rij, barcode: variant, bron: 'MusicBrainz' };
    }
    if (discogsByBarcode) {
      for (const variant of barcodeVarianten(code)) {
        const rij = discogsByBarcode.get(variant);
        if (rij) return {
          ...rij, barcode: variant, mbid: '', groep: '', bron: 'Discogs', licentie: 'CC0 1.0',
          bronUrl: `https://www.discogs.com/release/${encodeURIComponent(rij.release_id)}`,
        };
      }
    }
    return null;
  };
  const aantalInTabel = () => {
    zorgVoorTabel();
    return db.prepare('SELECT COUNT(*) AS n FROM lp_barcodes').get().n;
  };
  const aantalDiscogsCodes = () => discogsAttached
    ? db.prepare('SELECT COUNT(DISTINCT barcode) AS n FROM discogs_data.records').get().n : 0;
  const aantalDiscogsUitgaven = () => discogsAttached
    ? db.prepare('SELECT COUNT(DISTINCT release_id) AS n FROM discogs_data.records').get().n : 0;
  const totaalUniekeBarcodes = () => {
    zorgVoorTabel();
    if (!discogsAttached) return aantalInTabel();
    return db.prepare(`SELECT COUNT(*) AS n FROM (
      SELECT barcode FROM lp_barcodes UNION SELECT barcode FROM discogs_data.records
    )`).get().n;
  };

  // Hoezen worden één keer gedownload en daarna uit de eigen opslag geserveerd; zo blijft
  // de verzameling ook zonder internet compleet en laadt hij op een telefoon meteen.
  const hoesMap = () => path.join(mediaDir || path.dirname(process.env.DB_PATH || './data/voorraad.db'), 'platen');
  try { db.exec("ALTER TABLE platen ADD COLUMN hoes_bron TEXT NOT NULL DEFAULT ''") } catch { /* bestaat al */ }
  try { db.exec("ALTER TABLE platen ADD COLUMN hoes_probeerd_op TEXT NOT NULL DEFAULT ''") } catch { /* bestaat al */ }

  const lokaal = (hoes) => /^\/api\/platen\/hoes\//.test(String(hoes || ''));
  const webadres = (bron) => /^https?:\/\//i.test(String(bron || ''));

  function haalHoesOp(id, bron) {
    if (!webadres(bron)) return;
    db.prepare('UPDATE platen SET hoes_bron=? WHERE id=?').run(bron, Number(id));
    const map = hoesMap();
    try { fs.mkdirSync(map, { recursive: true }) } catch { return }
    const doel = path.join(map, `${id}.jpg`);
    fetchImpl(bron, { headers: { 'user-agent': UA } })
      .then(async (antwoord) => {
        if (!antwoord.ok) return;
        const soort = String(antwoord.headers.get('content-type') || '');
        if (!soort.startsWith('image/')) return;
        const inhoud = Buffer.from(await antwoord.arrayBuffer());
        if (inhoud.length < 500 || inhoud.length > 6_000_000) return;
        fs.writeFileSync(doel, inhoud);
        db.prepare('UPDATE platen SET hoes=? WHERE id=?').run(`/api/platen/hoes/${id}`, Number(id));
      })
      .catch(() => { /* zonder hoes verder */ });
  }

  // Een plaat zonder hoes krijgt later alsnog een kans. De gegevens komen vaak uit de eigen
  // lp-lijst of uit de Discogs-catalogus (waarvan we geen hoezen herpubliceren), terwijl het
  // Cover Art Archive de hoes wél heeft. Daarom halen we ontbrekende hoezen rustig bij: één
  // plaat per keer, en dezelfde plaat pas opnieuw als het eerder niets opleverde.
  const hoesWachtrij = new Set();
  const hoesInBehandeling = new Set();
  let hoesBezig = false;
  const hoesAuto = () => process.env.PLATEN_HOES_AUTO !== '0';
  const hoesPauze = () => Number(process.env.PLATEN_HOES_PAUZE ?? 1500);
  // Een plaat waar niets te vinden was krijgt na een dag opnieuw een kans: het archief
  // groeit door, en zo kost het hooguit twee verzoeken per dag per plaat.
  const hoesOpnieuwDagen = () => Number(process.env.PLATEN_HOES_OPNIEUW_DAGEN ?? 1);
  const leesHoesPlaat = db.prepare('SELECT id,barcode,titel,artiest,hoes,hoes_bron,hoes_probeerd_op FROM platen WHERE id=?');
  // Bij het starten (bijvoorbeeld vlak na een bijwerking) krijgen platen zonder hoes meteen
  // een nieuwe kans. De wachttijd hieronder geldt daarna tijdens het draaien, zodat een
  // doorlopende app de databank niet blijft lastigvallen.
  try { db.prepare("UPDATE platen SET hoes_probeerd_op='' WHERE hoes=''").run() } catch { /* nog geen kolom */ }
  // Titels en artiesten vergelijken we op de kern: zonder accenten, leestekens of
  // hoofdletters, zodat "Ik Besta Voor Altijd" en "Ik besta voor altijd" bij elkaar horen.
  const kern = (tekst) => String(tekst || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '');
  // "The Platinum Collection" en "The Platinum Collection: Greatest Hits I, II & III" zijn
  // dezelfde plaat; "Grootste treffers" en "Grootste treffers II" niet. Daarom vergelijken we
  // op de hele titel én op de delen vóór en achter een dubbele punt, haakje of blokhaak —
  // in beide volgordes, want "Grootste hits: Platinum" en "Platinum: Grootste hits" horen
  // bij elkaar. Losse streepjes laten we met rust: "Deel 2" na een streepje is een ander album.
  const titelvarianten = (tekst) => {
    const delen = String(tekst || '').split(/[:(\[]/);
    return [...new Set([
      kern(tekst),
      kern(delen[0]),
      kern(delen.slice(1).join(' ')),
    ])].filter(Boolean);
  };
  // Afstand tussen twee namen (aantal letters dat je moet wijzigen).
  function afstand(a, b) {
    const rij = [...Array(b.length + 1).keys()];
    for (let i = 1; i <= a.length; i += 1) {
      let vorige = rij[0];
      rij[0] = i;
      for (let j = 1; j <= b.length; j += 1) {
        const bewaard = rij[j];
        rij[j] = Math.min(rij[j] + 1, rij[j - 1] + 1, vorige + (a[i - 1] === b[j - 1] ? 0 : 1));
        vorige = bewaard;
      }
    }
    return rij[b.length];
  }
  // Dezelfde artiest, ook met een typefout in de eigen invoer ("Elton Jonh", "Leonardo
  // cohen"). Korte namen moeten helemaal kloppen, anders zou "Queen" bij "Queens" horen.
  function naamGelijk(a, b) {
    if (!a || !b) return false;
    if (a === b) return true;
    const kort = Math.min(a.length, b.length);
    if (kort >= 5 && (a.includes(b) || b.includes(a))) return true;
    if (kort < 8 || a.slice(0, 4) !== b.slice(0, 4)) return false;
    return afstand(a, b) <= 2;
  }

  // Zoeken op titel en artiest is de tweede weg naar een hoes, voor platen waarvan de
  // barcode niets oplevert (live-opnamen, heruitgaven, ontbrekende barcodes). Alleen een
  // uitgave met dezelfde titel én dezelfde artiest telt, anders komt er een hoes van een
  // andere plaat op je verzameling te staan.
  function zelfdeUitgave(plaat, uitgave) {
    const eigen = titelvarianten(plaat.titel);
    if (!eigen.length) return false;
    if (!titelvarianten(uitgave && uitgave.title).some((variant) => eigen.includes(variant))) return false;
    const artiest = kern(plaat.artiest);
    if (!artiest) return false;
    return (uitgave['artist-credit'] || [])
      .map((credit) => kern(credit && credit.name))
      .filter(Boolean)
      .some((naam) => naamGelijk(naam, artiest));
  }

  async function hoesViaTitel(plaat) {
    if (!plaat.titel || !plaat.artiest) return '';
    // Eerst met de artiest erbij. Staat er een typefout in de naam ("Elton Jonh") of is de
    // naam afgekapt, dan vindt de databank niets en zoeken we alleen op de titel; de
    // controle hieronder blijft even streng, dus er komt geen hoes van een andere plaat.
    const vragen = [
      `release:"${plaat.titel}" AND artist:"${plaat.artiest}"`,
      `release:"${plaat.titel}"`,
    ];
    for (const vraag of vragen) {
      const gegevens = await vraagJson(`${MB_BASIS()}/release/?query=${encodeURIComponent(vraag)}&fmt=json&limit=5`);
      if (gegevens === null) throw new Error('de databank gaf geen antwoord');
      // Meerdere persingen van dezelfde plaat: het archief heeft er vaak maar bij één een hoes.
      // Dus niet op de eerste treffer afgaan, maar net zo lang kijken tot er echt een hoes is.
      const kandidaten = (gegevens.releases || []).filter((r) => zelfdeUitgave(plaat, r)).slice(0, 3);
      for (const uitgave of kandidaten) {
        const hoes = await hoesBij(uitgave.id) || '';
        if (hoes) return hoes;
      }
    }
    return '';
  }

  function vraagHoesAan(id) {
    if (!hoesAuto()) return;
    const plaat = leesHoesPlaat.get(Number(id));
    if (!plaat || lokaal(plaat.hoes)) return;
    // Zonder barcode kan het nog steeds: dan zoeken we op titel en artiest.
    if (!plaat.barcode && !(plaat.titel && plaat.artiest)) return;
    if (hoesInBehandeling.has(Number(id))) return;   // deze plaat zijn we al aan het opzoeken
    if (plaat.hoes_probeerd_op) {
      const dagen = (Date.now() - new Date(`${plaat.hoes_probeerd_op.replace(' ', 'T')}Z`).getTime()) / 86400000;
      if (dagen < hoesOpnieuwDagen()) return;
    }
    hoesWachtrij.add(Number(id));
    verwerkHoesWachtrij();
  }

  async function verwerkHoesWachtrij() {
    if (hoesBezig) return;
    hoesBezig = true;
    try {
      while (hoesWachtrij.size) {
        const [id] = hoesWachtrij;
        hoesWachtrij.delete(id);
        hoesInBehandeling.add(id);
        try { await zoekHoesVoor(id) } catch { /* zonder hoes verder */ } finally { hoesInBehandeling.delete(id) }
        if (hoesWachtrij.size) await new Promise(r => setTimeout(r, hoesPauze()));
      }
    } finally {
      hoesBezig = false;
    }
  }

  // Eerst kijken of de eigen lp-lijst de MusicBrainz-uitgave al kent: dan kost het één
  // verzoek aan het Cover Art Archive. Pas als dat niets geeft, gaan we online zoeken.
  async function zoekHoesVoor(id) {
    const plaat = leesHoesPlaat.get(Number(id));
    if (!plaat || lokaal(plaat.hoes)) return;
    const heeftTitel = !!(plaat.titel && plaat.artiest);
    if (!plaat.barcode && !heeftTitel) return;
    const markeer = () => db.prepare('UPDATE platen SET hoes_probeerd_op=CURRENT_TIMESTAMP WHERE id=?').run(Number(id));
    if (webadres(plaat.hoes)) { haalHoesOp(Number(id), plaat.hoes); markeer(); return }
    let bron = '';
    let gelukt = true;
    if (plaat.barcode) {
      const eigen = uitEigenTabel(plaat.barcode);
      if (eigen && eigen.mbid) {
        // De eigen lijst kent de uitgave: het archief vertelt of er een hoes is. Een storing
        // telt niet als 'geen hoes', anders zouden we een week wachten op niets.
        try { bron = await hoesBij(eigen.mbid) || '' } catch { gelukt = false }
      } else {
        const online = await zoekOnline(plaat.barcode).catch(() => null);
        if (!online || online.storing) gelukt = false;
        else if (online.gevonden) bron = online.hoes || '';
      }
    }
    // De barcode leverde niets op (of er is er geen): dan zoeken we op titel en artiest.
    if (!bron && gelukt && heeftTitel) {
      try { bron = await hoesViaTitel(plaat) || '' } catch { gelukt = false }
    }
    // Alleen een echte poging onthouden; bij een storing proberen we het gewoon opnieuw.
    if (gelukt) markeer();
    if (bron) haalHoesOp(Number(id), bron);
  }

  function bewaarHoes(id) {
    const plaat = db.prepare('SELECT id,hoes,hoes_bron FROM platen WHERE id=?').get(Number(id));
    if (!plaat) return;
    const bron = plaat.hoes_bron || plaat.hoes;
    if (!webadres(bron)) { vraagHoesAan(id); return; }   // nog geen hoes: later alsnog proberen
    if (plaat.hoes_bron !== bron) db.prepare('UPDATE platen SET hoes_bron=? WHERE id=?').run(bron, Number(id));
    if (lokaal(plaat.hoes)) return;   // al lokaal
    haalHoesOp(Number(id), bron);
  }

  function serveerHoes(res, id) {
    const plaat = db.prepare('SELECT hoes,hoes_bron FROM platen WHERE id=?').get(Number(id));
    if (!plaat) { res.writeHead(404); return res.end('Geen hoes'); }
    const bestand = path.join(hoesMap(), `${Number(id)}.jpg`);
    if (!fs.existsSync(bestand)) { res.writeHead(404); return res.end('Geen hoes'); }
    res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'no-cache' });
    fs.createReadStream(bestand).pipe(res);
  }

  const rij = (r) => ({
    id: r.id,
    barcode: r.barcode,
    titel: r.titel,
    artiest: r.artiest,
    jaar: r.jaar,
    label: r.label,
    formaat: r.formaat,
    genre: r.genre,
    hoes: r.hoes,
    locatie: r.locatie,
    notitie: r.notitie,
    aantal: r.aantal,
    gewenst: !!r.gewenst,
    prijs: r.prijs == null ? null : Number(r.prijs),
  });

  const lijst = (locatie, gewenst = false) => {
    const sql = gewenst
      ? 'SELECT * FROM platen WHERE gewenst=1 ORDER BY artiest COLLATE NOCASE, titel COLLATE NOCASE'
      : locatie
        ? 'SELECT * FROM platen WHERE gewenst=0 AND locatie=? ORDER BY artiest COLLATE NOCASE, titel COLLATE NOCASE'
        : 'SELECT * FROM platen WHERE gewenst=0 ORDER BY artiest COLLATE NOCASE, titel COLLATE NOCASE';
    const rijen = locatie && !gewenst ? db.prepare(sql).all(locatie) : db.prepare(sql).all();
    return rijen.map(rij);
  };

  const locaties = () => db.prepare(`SELECT locatie AS naam, COUNT(*) AS aantal FROM platen
      WHERE gewenst=0 GROUP BY locatie ORDER BY (locatie='') DESC, locatie COLLATE NOCASE`).all()
    .map(r => ({ naam: r.naam || 'Zonder locatie', sleutel: r.naam, aantal: r.aantal }));

  // Waar staat iets: dezelfde waarde met verschillende spaties of hoofdletters hoort bij
  // elkaar. Zo filtert "the beatles" ook op "The Beatles".
  const gelijk = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
  const jaarGetal = (p) => {
    const m = String(p.jaar || '').match(/\d{4}/);
    return m ? Number(m[0]) : null;
  };
  const decenniumVan = (p) => {
    const jaar = jaarGetal(p);
    return jaar === null ? null : Math.floor(jaar / 10) * 10;
  };
  const ONBEKEND = 'onbekend';

  // De keuzelijsten komen uit de hele verzameling (niet uit wat er nu gefilterd is),
  // zodat een keuze nooit zijn eigen opties kwijtraakt.
  function keuzelijsten() {
    const rijen = db.prepare('SELECT genre, artiest, jaar FROM platen WHERE gewenst=0').all();
    const tel = (kies) => {
      const map = new Map();
      for (const r of rijen) {
        const waarde = kies(r);
        if (waarde === null || waarde === undefined || waarde === '') continue;
        map.set(waarde, (map.get(waarde) || 0) + 1);
      }
      return [...map].map(([naam, aantal]) => ({ naam, aantal }))
        .sort((a, b) => b.aantal - a.aantal || String(a.naam).localeCompare(String(b.naam), 'nl'));
    };
    const decennia = tel((r) => {
      const m = String(r.jaar || '').match(/\d{4}/);
      return m ? Math.floor(Number(m[0]) / 10) * 10 : null;
    }).map((d) => ({ naam: String(d.naam), label: `${d.naam} – ${Number(d.naam) + 9}`, aantal: d.aantal }));
    const genres = tel((r) => String(r.genre || '').trim());
    const artiesten = tel((r) => String(r.artiest || '').trim());
    const zonderJaar = rijen.filter((r) => !/\d{4}/.test(String(r.jaar || ''))).length;
    const zonderGenre = rijen.filter((r) => !String(r.genre || '').trim()).length;
    if (zonderJaar) decennia.push({ naam: ONBEKEND, label: 'Jaar onbekend', aantal: zonderJaar });
    if (zonderGenre) genres.push({ naam: ONBEKEND, label: 'Genre onbekend', aantal: zonderGenre });
    return { genres, artiesten, decennia, locaties: locaties() };
  }

  // Filteren: locatie (via de database), genre, artiest, decennium of jaar van–tot, en
  // een zoekterm over alles heen. Alles wat je combineert, geldt tegelijk.
  function zeef({ locatie, genre, artiest, decennium, van, tot, zoekterm, gewenst }) {
    let rijen = lijst(locatie === '' || locatie === undefined ? undefined : locatie, !!gewenst);
    if (locatie === 'leeg') rijen = rijen.filter((p) => !p.locatie);
    if (genre) rijen = rijen.filter((p) => genre === ONBEKEND ? !String(p.genre || '').trim() : gelijk(p.genre, genre));
    if (artiest) rijen = rijen.filter((p) => artiest === ONBEKEND ? !String(p.artiest || '').trim() : gelijk(p.artiest, artiest));
    if (decennium) {
      rijen = rijen.filter((p) => decennium === ONBEKEND ? decenniumVan(p) === null : decenniumVan(p) === Number(decennium));
    }
    if (van !== null && van !== undefined && van !== '') rijen = rijen.filter((p) => { const j = jaarGetal(p); return j !== null && j >= Number(van); });
    if (tot !== null && tot !== undefined && tot !== '') rijen = rijen.filter((p) => { const j = jaarGetal(p); return j !== null && j <= Number(tot); });
    if (zoekterm) {
      rijen = rijen.filter((p) => `${p.titel} ${p.artiest} ${p.jaar} ${p.label} ${p.formaat} ${p.genre} ${p.locatie} ${p.notitie}`.toLowerCase().includes(zoekterm));
    }
    return rijen;
  }

  const antwoord = (rijen, filters) => {
    const prijsStat = db.prepare('SELECT AVG(prijs) AS gemiddelde, COUNT(prijs) AS aantal FROM platen WHERE gewenst=1 AND prijs IS NOT NULL').get();
    // Ontbrekende hoezen worden rustig bijgehaald terwijl je de verzameling bekijkt.
    for (const p of rijen) vraagHoesAan(p.id);
    return {
      platen: rijen,
      totaal: rijen.length,
      locaties: locaties(),
      stuks: rijen.reduce((som, p) => som + (Number(p.aantal) || 0), 0),
      gemiddeldePrijs: prijsStat.aantal ? Math.round(Number(prijsStat.gemiddelde) * 100) / 100 : null,
      prijsAantal: prijsStat.aantal,
      keuzelijsten: keuzelijsten(),
      filters,
    };
  };

  const alles = () => antwoord(lijst(), {});

  // --- Waarde en inventaris -------------------------------------------------
  // Wat is de verzameling waard? Alleen platen in bezit met een ingevulde prijs
  // tellen mee; de verlanglijst hoort er niet bij. Wat nog geen prijs heeft wordt
  // eerlijk gemeld in plaats van als nul meegeteld.
  const bedrag = (waarde) => Number(waarde || 0).toFixed(2).replace('.', ',');
  const rond = (waarde) => Math.round(Number(waarde || 0) * 100) / 100;
  const veilig = (tekst) => String(tekst ?? '').replace(/[&<>"]/g, (teken) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[teken]));
  const vandaag = () => { const d = nu(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

  function waarde() {
    const rijen = lijst();
    const metPrijs = rijen.filter((p) => p.prijs != null);
    const totaal = rond(metPrijs.reduce((som, p) => som + p.prijs * (Number(p.aantal) || 0), 0));
    const duurste = metPrijs
      .map((p) => ({ id: p.id, titel: p.titel, artiest: p.artiest, jaar: p.jaar, aantal: p.aantal, prijs: p.prijs, waarde: rond(p.prijs * (Number(p.aantal) || 0)) }))
      .sort((a, b) => b.waarde - a.waarde || a.titel.localeCompare(b.titel, 'nl'))
      .slice(0, 5);
    const perLocatie = new Map();
    for (const p of rijen) {
      const sleutel = p.locatie || '';
      const vak = perLocatie.get(sleutel) || { locatie: p.locatie || 'Zonder locatie', titels: 0, stuks: 0, metPrijs: 0, zonderPrijs: 0, totaal: 0 };
      vak.titels += 1;
      vak.stuks += Number(p.aantal) || 0;
      if (p.prijs != null) { vak.metPrijs += 1; vak.totaal = rond(vak.totaal + p.prijs * (Number(p.aantal) || 0)); } else vak.zonderPrijs += 1;
      perLocatie.set(sleutel, vak);
    }
    return {
      titels: rijen.length,
      stuks: rijen.reduce((som, p) => som + (Number(p.aantal) || 0), 0),
      metPrijs: metPrijs.length,
      zonderPrijs: rijen.length - metPrijs.length,
      totaal,
      gemiddelde: metPrijs.length ? rond(totaal / metPrijs.reduce((som, p) => som + (Number(p.aantal) || 0), 0)) : null,
      duurste,
      perLocatie: [...perLocatie.values()].sort((a, b) => b.totaal - a.totaal || a.locatie.localeCompare(b.locatie, 'nl')),
    };
  }

  // Een printbare inventaris voor de verzekering: één regel per plaat, met het
  // totaal eronder. Via de knop (of Ctrl/Cmd + P) is dit als PDF te bewaren.
  function inventarisHtml() {
    const rijen = lijst();
    const w = waarde();
    const regel = (p) => `<tr>
      <td>${veilig(p.titel)}</td>
      <td>${veilig(p.artiest)}</td>
      <td>${veilig(p.jaar)}</td>
      <td>${veilig(p.label)}</td>
      <td>${veilig(p.formaat)}</td>
      <td>${veilig(p.locatie)}</td>
      <td class="num">${p.aantal}</td>
      <td class="num">${p.prijs == null ? '<em>geen prijs opgegeven</em>' : '€ ' + bedrag(p.prijs)}</td>
      <td class="num">${p.prijs == null ? '—' : '€ ' + bedrag(p.prijs * (Number(p.aantal) || 0))}</td>
      <td>${veilig(p.notitie)}</td>
    </tr>`;
    const locatieRegel = (l) => `<tr><td colspan="6">${veilig(l.locatie)}</td><td class="num">${l.stuks}</td><td class="num">${l.zonderPrijs ? l.zonderPrijs + ' zonder prijs' : ''}</td><td class="num">€ ${bedrag(l.totaal)}</td><td></td></tr>`;
    return `<!doctype html>
<html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Inventaris van mijn platenverzameling</title>
<style>
  :root{color-scheme:light}
  body{font:14px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;color:#1c2822;background:#fff;margin:24px auto;max-width:1100px;padding:0 18px}
  h1{font-size:22px;margin:0 0 6px}
  p.meta{margin:0 0 4px;color:#43574b}
  p.uitleg{margin:0 0 14px;color:#5d6b62;font-size:13px}
  button{font:inherit;background:#173c32;color:#fff;border:0;border-radius:9px;padding:9px 14px;cursor:pointer}
  table{border-collapse:collapse;width:100%;margin-top:14px;font-size:13px}
  th,td{border:1px solid #dbe7d7;padding:6px 8px;text-align:left;vertical-align:top}
  thead th{background:#f3f7f1;white-space:nowrap}
  tfoot th,tfoot td{background:#f3f7f1;font-weight:600}
  td.num,th.num{text-align:right;white-space:nowrap}
  @media print{button{display:none} body{margin:0} thead th{background:#eee}}
</style></head>
<body>
<h1>Inventaris van mijn platenverzameling</h1>
<p class="meta">Opgesteld op ${veilig(vandaag())} · ${w.titels} titels · ${w.stuks} stuks · totaal <strong>€ ${bedrag(w.totaal)}</strong>${w.zonderPrijs ? ` · ${w.zonderPrijs} titel(s) zonder prijs` : ''}</p>
<p class="uitleg">Afdrukken of bewaar als PDF: gebruik de knop hieronder of Ctrl/Cmd + P. Wat nog geen prijs heeft staat er als <em>geen prijs opgegeven</em>; dat is niet als nul meegeteld in het totaal.</p>
<button type="button" onclick="window.print()">🖨 Afdrukken of bewaar als PDF</button>
<table>
<thead><tr><th>Titel</th><th>Artiest</th><th>Jaar</th><th>Label</th><th>Formaat</th><th>Locatie</th><th class="num">Aantal</th><th class="num">Prijs per stuk</th><th class="num">Totaal</th><th>Notitie</th></tr></thead>
<tbody>${rijen.map(regel).join('')}</tbody>
<tfoot>
<tr><th colspan="6">Totaal</th><th class="num">${w.stuks} stuks</th><th class="num"></th><th class="num">€ ${bedrag(w.totaal)}</th><th></th></tr>
${w.perLocatie.length > 1 ? w.perLocatie.map(locatieRegel).join('') : ''}
</tfoot>
</table>
</body></html>`;
  }

  // Dezelfde lijst als CSV, met een puntkomma als scheiding (zoals Excel in
  // Nederland verwacht).
  function inventarisCsv() {
    const veld = (waarde) => {
      const tekst = String(waarde ?? '');
      return /[";\n]/.test(tekst) ? `"${tekst.replace(/"/g, '""')}"` : tekst;
    };
    const kop = ['titel', 'artiest', 'jaar', 'label', 'formaat', 'locatie', 'aantal', 'prijs', 'totaal', 'notitie'];
    const w = waarde();
    const regels = [kop.join(';')];
    for (const p of lijst()) {
      regels.push([veld(p.titel), veld(p.artiest), veld(p.jaar), veld(p.label), veld(p.formaat), veld(p.locatie),
        p.aantal, p.prijs == null ? '' : bedrag(p.prijs), p.prijs == null ? '' : bedrag(p.prijs * (Number(p.aantal) || 0)), veld(p.notitie)].join(';'));
    }
    regels.push(['Totaal', '', '', '', '', '', w.stuks, '', bedrag(w.totaal), ''].join(';'));
    return regels.join('\n') + '\n';
  }

  // ---- Printbare lijst (en CSV) van de verzameling -----------------------------
  // Anders dan de inventaris voor de verzekering - die heeft prijzen en staat standaard
  // verborgen - staat deze lijst gewoon op de pagina: je verzameling op papier of als
  // CSV-bestand, met dezelfde filters als het overzicht. Prijzen komen er alleen bij
  // als de waarde zichtbaar is aangezet.
  function waardeZichtbaar(){
    return process.env.PLATEN_WAARDE_ZICHTBAAR === '1';
  }

  function afdrukFilters(url){
    const q = (naam, max) => { const w = url.searchParams.get(naam); return w === null ? null : leeg(w, max); };
    return {
      locatie: q('locatie', 120),
      genre: q('genre', 80),
      artiest: q('artiest', 160),
      decennium: q('decennium', 12),
      van: q('van', 8),
      tot: q('tot', 8),
      zoekterm: (q('q', 60) || '').toLowerCase(),
      gewenst: url.searchParams.get('status') === 'wens',
    };
  }

  function filterTekst(filters){
    const delen = [];
    if (filters.gewenst) delen.push('alleen de verlanglijst');
    if (filters.locatie) delen.push(`plek ${filters.locatie === 'leeg' ? 'zonder plek' : filters.locatie}`);
    if (filters.genre) delen.push(`genre ${filters.genre === ONBEKEND ? 'onbekend' : filters.genre}`);
    if (filters.artiest) delen.push(`artiest ${filters.artiest === ONBEKEND ? 'onbekend' : filters.artiest}`);
    if (filters.decennium) delen.push(filters.decennium === ONBEKEND ? 'zonder jaartal' : `jaren ${filters.decennium}`);
    if (filters.van) delen.push(`vanaf ${filters.van}`);
    if (filters.tot) delen.push(`tot ${filters.tot}`);
    if (filters.zoekterm) delen.push(`zoekterm "${filters.zoekterm}"`);
    return delen.join(' · ');
  }

  function afdrukQuery(filters){
    const vraag = new URLSearchParams();
    if (filters.gewenst) vraag.set('status', 'wens');
    if (filters.locatie) vraag.set('locatie', filters.locatie);
    if (filters.genre) vraag.set('genre', filters.genre);
    if (filters.artiest) vraag.set('artiest', filters.artiest);
    if (filters.decennium) vraag.set('decennium', filters.decennium);
    if (filters.van) vraag.set('van', filters.van);
    if (filters.tot) vraag.set('tot', filters.tot);
    if (filters.zoekterm) vraag.set('q', filters.zoekterm);
    const tekst = vraag.toString();
    return tekst ? `?${tekst}` : '';
  }

  function afdrukRijen(filters){
    // zeef() levert de rijen al in de vorm van de pagina (met aantal en prijs als getal).
    const rijen = zeef(filters);
    return rijen.map((r) => ({
      ...r,
      prijsTekst: r.prijs == null ? '' : `€ ${bedrag(r.prijs)}`,
      totaalTekst: r.prijs == null ? '' : `€ ${bedrag(Number(r.prijs) * (Number(r.aantal) || 0))}`,
    }));
  }

  function afdrukHtml(filters){
    const rijen = afdrukRijen(filters);
    const stuks = rijen.reduce((som, r) => som + (Number(r.aantal) || 0), 0);
    const metPrijs = rijen.filter((r) => r.prijs != null);
    const totaalPrijs = metPrijs.reduce((som, r) => som + Number(r.prijs) * (Number(r.aantal) || 0), 0);
    const zonderPrijs = rijen.length - metPrijs.length;
    const prijzen = waardeZichtbaar();
    const perLocatie = telPerLocatie(rijen);
    const regel = (r) => `<tr>
      <td>${veilig(r.titel)}${r.barcode ? `<br><span class="code">${veilig(r.barcode)}</span>` : ''}</td>
      <td>${veilig(r.artiest)}</td>
      <td>${veilig(r.jaar)}</td>
      <td>${veilig(r.label)}</td>
      <td>${veilig(r.formaat)}</td>
      <td>${veilig(r.genre)}</td>
      <td>${veilig(r.locatie)}</td>
      <td class="num">${r.aantal}</td>
      ${prijzen ? `<td class="num">${r.prijs == null ? '<em>geen prijs</em>' : r.prijsTekst}</td><td class="num">${r.prijs == null ? '—' : r.totaalTekst}</td>` : ''}
      <td>${veilig(r.notitie)}</td>
    </tr>`;
    const kolommen = prijzen ? 10 : 8;
    const locatieRegel = (l) => `<tr><th colspan="6">${veilig(l.locatie || 'Zonder plek')}</th><th class="num">${l.aantal}</th><th class="num">${l.stuks} stuks</th>${prijzen ? '<td colspan="2"></td>' : ''}</tr>`;
    return `<!doctype html>
<html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Mijn platenverzameling</title>
<style>
  :root{color-scheme:light}
  body{font:14px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;color:#1c2822;background:#fff;margin:24px auto;max-width:1400px;padding:0 18px}
  h1{font-size:22px;margin:0 0 6px}
  p.meta{margin:0 0 4px;color:#43574b}
  p.uitleg{margin:0 0 14px;color:#5d6b62;font-size:13px}
  button{font:inherit;background:#173c32;color:#fff;border:0;border-radius:9px;padding:9px 14px;cursor:pointer}
  a.csv{margin-left:10px;color:#173c32}
  table{border-collapse:collapse;width:100%;margin-top:14px;font-size:12.5px}
  th,td{border:1px solid #dbe7d7;padding:5px 7px;text-align:left;vertical-align:top}
  thead th{background:#f3f7f1;white-space:nowrap}
  tfoot th,tfoot td{background:#f3f7f1;font-weight:600}
  td.num,th.num{text-align:right;white-space:nowrap}
  .code{color:#5d6b62;font-size:11px}
  .alleen-papier{display:none}
  @page{size:A4 landscape;margin:12mm}
  @media print{button,a.csv,.alleen-scherm{display:none} .alleen-papier{display:inline} body{margin:0;max-width:none} thead th{background:#eee}}
</style></head>
<body>
<h1>${filters.gewenst ? 'Mijn lp-verlanglijst' : 'Mijn platenverzameling'}</h1>
<p class="meta">Opgesteld op ${veilig(vandaag())} · ${rijen.length} ${rijen.length === 1 ? 'plaat' : 'platen'} · ${stuks} ${stuks === 1 ? 'exemplaar' : 'exemplaren'}${prijzen && metPrijs.length ? ` · totaal ${veilig('€ ' + bedrag(totaalPrijs))}${zonderPrijs ? ` · ${zonderPrijs} zonder prijs` : ''}` : ''}</p>
${filterTekst(filters) ? `<p class="meta">Filter: ${veilig(filterTekst(filters))}</p>` : ''}
<p class="uitleg"><span class="alleen-scherm">Afdrukken of bewaren als PDF: gebruik de knop hieronder of Ctrl/Cmd + P (het blad staat op A4 liggend). Dezelfde lijst is er ook als <a class="csv" href="/api/platen/afdruk.csv${afdrukQuery(filters)}">CSV-bestand</a> voor een spreadsheet.</span><span class="alleen-papier">Deze lijst is op A4 liggend gemaakt; bewaar hem als PDF via Ctrl/Cmd + P.</span></p>
<button type="button" onclick="window.print()">🖨 Afdrukken of bewaar als PDF</button>
<table>
<thead><tr><th>Titel</th><th>Artiest</th><th>Jaar</th><th>Label</th><th>Formaat</th><th>Genre</th><th>Plek</th><th class="num">Aantal</th>${prijzen ? '<th class="num">Prijs per stuk</th><th class="num">Totaal</th>' : ''}<th>Notitie</th></tr></thead>
<tbody>${rijen.map(regel).join('')}</tbody>
<tfoot>
<tr><th colspan="${prijzen ? 6 : 6}">Totaal</th><th class="num">${rijen.length}</th><th class="num">${stuks} stuks</th>${prijzen ? `<td class="num"></td><td class="num">${metPrijs.length ? veilig('€ ' + bedrag(totaalPrijs)) : '—'}</td>` : ''}<td class="num"></td></tr>
${perLocatie.length > 1 ? perLocatie.map(locatieRegel).join('') : ''}
</tfoot>
</table>
${prijzen ? '' : `<p class="uitleg">De bedragen en de inventaris voor de verzekering staan op een aparte lijst; die is standaard verborgen (zet <code>PLATEN_WAARDE_ZICHTBAAR=1</code> in de dienst om hem te tonen).</p>`}
</body></html>`;
  }

  function telPerLocatie(rijen){
    const map = new Map();
    for (const r of rijen) {
      const naam = String(r.locatie || '').trim();
      const vorige = map.get(naam) || {locatie: naam, aantal: 0, stuks: 0};
      vorige.aantal += 1;
      vorige.stuks += Number(r.aantal) || 0;
      map.set(naam, vorige);
    }
    return [...map.values()].sort((a, b) => b.aantal - a.aantal || a.locatie.localeCompare(b.locatie, 'nl'));
  }

  function afdrukCsv(filters){
    const rijen = afdrukRijen(filters);
    const prijzen = waardeZichtbaar();
    const veld = (waarde) => {
      const tekst = String(waarde ?? '');
      return /[";\n]/.test(tekst) ? `"${tekst.replace(/"/g, '""')}"` : tekst;
    };
    const kop = ['titel', 'barcode', 'artiest', 'jaar', 'label', 'formaat', 'genre', 'plek', 'aantal', 'notitie'].concat(prijzen ? ['prijs', 'totaal'] : []);
    const regels = [kop.join(';')];
    for (const r of rijen) {
      const rij = [veld(r.titel), veld(r.barcode), veld(r.artiest), veld(r.jaar), veld(r.label), veld(r.formaat), veld(r.genre), veld(r.locatie), r.aantal, veld(r.notitie)];
      if (prijzen) rij.push(r.prijs == null ? '' : bedrag(r.prijs), r.prijs == null ? '' : bedrag(Number(r.prijs) * (Number(r.aantal) || 0)));
      regels.push(rij.join(';'));
    }
    return regels.join('\n') + '\n';
  }

  function bewaarCache(code, gegevens) {
    db.prepare(`INSERT INTO plaat_cache(barcode,titel,artiest,jaar,label,formaat,genre,hoes,mbid,gevonden,fetched_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)
        ON CONFLICT(barcode) DO UPDATE SET titel=excluded.titel,artiest=excluded.artiest,jaar=excluded.jaar,
          label=excluded.label,formaat=excluded.formaat,genre=excluded.genre,hoes=excluded.hoes,
          mbid=excluded.mbid,gevonden=excluded.gevonden,fetched_at=CURRENT_TIMESTAMP`)
      .run(code, gegevens.titel || '', gegevens.artiest || '', gegevens.jaar || '', gegevens.label || '',
        gegevens.formaat || '', gegevens.genre || '', gegevens.hoes || '', gegevens.mbid || '',
        gegevens.gevonden ? 1 : 0);
  }

  function leesCache(code) {
    const r = db.prepare('SELECT * FROM plaat_cache WHERE barcode=?').get(code);
    if (!r) return null;
    const ouderdom = (nu().getTime() - new Date(`${r.fetched_at.replace(' ', 'T')}Z`).getTime()) / 86400000;
    return {
      barcode: code,
      titel: r.titel,
      artiest: r.artiest,
      jaar: r.jaar,
      label: r.label,
      formaat: r.formaat,
      genre: r.genre,
      hoes: r.hoes,
      mbid: r.mbid,
      gevonden: !!r.gevonden,
      verouderd: !(ouderdom < CACHE_DAGEN),
      cached: true,
    };
  }

  // MusicBrainz staat ongeveer één verzoek per seconde toe; te snel achter elkaar geeft
  // een 503. Daarom houden we zelf de maat en proberen we het één keer opnieuw.
  let laatsteVraag = 0;
  async function wachtOpMaat() {
    const wachttijd = 1200 - (Date.now() - laatsteVraag);
    if (wachttijd > 0) await new Promise(r => setTimeout(r, wachttijd));
    laatsteVraag = Date.now();
  }

  async function vraagJson(adres) {
    await wachtOpMaat();
    const antwoord = await fetchImpl(adres, { headers: { 'user-agent': UA, accept: 'application/json' } });
    if (!antwoord.ok) return null;
    return antwoord.json();
  }

  // De hoes bij het Cover Art Archive: de voorplaat als die er is, anders de eerste afbeelding.
  async function hoesBij(mbid) {
    if (!mbid) return '';
    const gegevens = await vraagJson(`${CAA_BASIS()}/release/${mbid}`);
    if (!gegevens || !Array.isArray(gegevens.images) || !gegevens.images.length) return '';
    const voorkant = gegevens.images.find(i => i.front) || gegevens.images[0];
    const maten = voorkant.thumbnails || {};
    return maten.large || maten['500'] || maten.small || voorkant.image || '';
  }

  // Het echte genre (rock, jazz, pop) staat in MusicBrainz bij de uitgave-groep, niet bij
  // de uitgave zelf. Lukt dat niet, dan valt het terug op het soort uitgave (Album, Single).
  const netjes = (t) => { const w = leeg(t, 60); return w ? w.charAt(0).toUpperCase() + w.slice(1) : ''; };
  async function genreBij(uitgave) {
    const soort = typeVan(uitgave) || '';
    const groep = uitgave['release-group'] && uitgave['release-group'].id;
    if (!groep) return soort;
    let gegevens = null;
    try { gegevens = await vraagJson(`${MB_BASIS()}/release-group/${groep}?inc=genres+tags&fmt=json`); } catch { gegevens = null }
    const kies = (lijst) => (Array.isArray(lijst) ? lijst : [])
      .filter((g) => g && g.name).sort((a, b) => (b.count || 0) - (a.count || 0));
    const genres = kies(gegevens && gegevens.genres);
    if (genres.length) return netjes(genres[0].name);
    const tags = kies(gegevens && gegevens.tags);
    if (tags.length) return netjes(tags[0].name);
    return soort;
  }

  async function zoekOnline(code) {
    let storing = false;
    for (const variant of barcodeVarianten(code)) {
      const adres = `${MB_BASIS()}/release/?query=${encodeURIComponent(`barcode:${variant}`)}&fmt=json&limit=10`;
      let gegevens;
      try {
        gegevens = await vraagJson(adres);
        if (gegevens === null) {
          // Even te druk bij de databank: één keer opnieuw, met wat meer rust.
          await new Promise(r => setTimeout(r, 1500));
          laatsteVraag = 0;
          gegevens = await vraagJson(adres);
        }
      } catch {
        return { gevonden: false, storing: true, barcode: code };
      }
      // Geen antwoord van de databank (bijvoorbeeld een storing): niet als 'onbekend'
      // wegschrijven, want dan zou een latere scan het niet meer proberen.
      if (gegevens === null) {
        storing = true;
        break;
      }
      const uitgave = kiesUitgave(gegevens.releases);
      if (!uitgave) continue;
      const labelInfo = (uitgave['label-info'] || [])[0] || {};
      const hoes = await hoesBij(uitgave.id).catch(() => '');
      return {
        gevonden: true,
        barcode: variant,
        mbid: uitgave.id || '',
        titel: leeg(uitgave.title),
        artiest: leeg(artiestVan(uitgave)),
        jaar: jaarVan(uitgave.date),
        label: leeg((labelInfo.label && labelInfo.label.name) || labelInfo['catalog-number'] || ''),
        formaat: leeg(formaatVan(uitgave)),
        genre: leeg(await genreBij(uitgave).catch(() => '')) || leeg(typeVan(uitgave) || uitgave.country || ''),
        hoes,
        bron: 'MusicBrainz',
        licentie: 'CC0 1.0',
        bronUrl: uitgave.id ? `https://musicbrainz.org/release/${uitgave.id}` : '',
      };
    }
    return { gevonden: false, barcode: code, storing };
  }

  // Een treffer in de eigen tabel: meteen antwoord, zonder internet. De hoes halen we
  // gewoon bij het Cover Art Archive op het moment dat de plaat in de verzameling komt.
  function uitEigenTabel(code) {
    const rij = uitTabel(code);
    if (!rij) return null;
    const correctie = rij.groep === 'handmatige-correctie';
    const handmatigeBron = HANDMATIGE_BARCODE_BRONNEN[rij.barcode] || null;
    const isDiscogs = rij.bron === 'Discogs';
    return {
      gevonden: true,
      barcode: rij.barcode || code,
      titel: rij.titel,
      artiest: rij.artiest,
      jaar: rij.jaar,
      label: rij.label,
      formaat: rij.formaat,
      genre: rij.genre || '',
      hoes: !isDiscogs && rij.mbid ? `${CAA_BASIS()}/release/${rij.mbid}/front-500.jpg` : '',
      mbid: rij.mbid || '',
      bron: handmatigeBron ? handmatigeBron.bron : isDiscogs ? 'Discogs' : 'MusicBrainz (eigen lp-lijst)',
      licentie: handmatigeBron ? '' : rij.licentie || 'CC0 1.0',
      bronUrl: handmatigeBron ? handmatigeBron.bronUrl : isDiscogs ? rij.bronUrl : rij.mbid ? `https://musicbrainz.org/release/${rij.mbid}` : '',
      uitEigenLijst: true,
      correctie,
      cached: false,
    };
  }

  async function zoek(code, { force = false } = {}) {
    const schoon = String(code || '').replace(/\D/g, '');
    if (schoon.length < 8 || schoon.length > 14) {
      return { gevonden: false, barcode: schoon, reason: 'ongeldig', message: 'Een barcode hoort uit 8 tot 14 cijfers te bestaan.' };
    }
    const eigen = uitEigenTabel(schoon);
    // Een expliciete correctie of genormaliseerde barcode is leidend; geen cache met de
    // oorspronkelijke (onvolledige) code mag die treffer overschrijven.
    if (eigen && (eigen.correctie || eigen.barcode !== schoon)) return eigen;
    const bewaard = leesCache(schoon);
    if (bewaard && !force && !bewaard.verouderd && (bewaard.gevonden || !eigen)) return { ...bewaard, cached: true };
    // De algemene offline-lijst respecteren we na de cachecheck; force=1 kan die overslaan.
    if (!force && eigen) return eigen;
    const vers = await zoekOnline(schoon);
    if (vers.storing) {
      if (bewaard) return { ...bewaard, cached: true, storing: true };
      return { gevonden: false, barcode: schoon, reason: 'storing', message: 'De databank is even niet bereikbaar. Typ de gegevens zelf in; met “Opnieuw zoeken” probeer je het nog eens.' };
    }
    if (vers.gevonden) bewaarCache(schoon, vers);
    return { ...vers, cached: false };
  }

  function leesPrijs(waarde) {
    if (waarde == null || waarde === '') return null;
    const prijs = Number(String(waarde).trim().replace(',', '.'));
    if (!Number.isFinite(prijs) || prijs < 0 || prijs > 100000) throw Error('Vul een richtprijs tussen €0 en €100.000 in.');
    return Math.round(prijs * 100) / 100;
  }

  function voegToe(invoer) {
    const titel = leeg(invoer.titel);
    if (!titel) throw Error('Vul in elk geval de titel van de plaat in.');
    const aantal = invoer.aantal === '' || invoer.aantal == null ? 1 : Math.round(Number(invoer.aantal));
    if (!Number.isFinite(aantal) || aantal < 1 || aantal > 99) throw Error('Geef een aantal tussen 1 en 99 op.');
    const barcode = leeg(invoer.barcode, 20).replace(/\D/g, '');
    const locatie = leeg(invoer.locatie, 60);
    const gegevens = {
      barcode,
      titel,
      artiest: leeg(invoer.artiest),
      jaar: leeg(invoer.jaar, 12),
      label: leeg(invoer.label),
      formaat: leeg(invoer.formaat),
      genre: leeg(invoer.genre, 80),
      hoes: leeg(invoer.hoes, 400),
      locatie,
      notitie: leeg(invoer.notitie, 300),
      aantal,
      prijs: leesPrijs(invoer.prijs),
      gewenst: invoer.gewenst === true || Number(invoer.gewenst) === 1,
    };
    // Een gewenste barcode wordt één keer bijgehouden; hem later toevoegen aan bezit
    // promoveert dezelfde regel in plaats van een tweede plaat te maken.
    if (gegevens.barcode && gegevens.gewenst) {
      const bestaandBezit = db.prepare('SELECT * FROM platen WHERE barcode=? AND gewenst=0 ORDER BY id LIMIT 1').get(gegevens.barcode);
      if (bestaandBezit) return { plaat: rij(bestaandBezit), opgeteld: false, bestondAl: true, alInVerzameling: true };
      const bestaandWens = db.prepare('SELECT * FROM platen WHERE barcode=? AND gewenst=1 ORDER BY id LIMIT 1').get(gegevens.barcode);
      if (bestaandWens) {
        if (invoer.prijs !== undefined && invoer.prijs !== '') db.prepare('UPDATE platen SET prijs=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(gegevens.prijs, bestaandWens.id);
        return { plaat: rij(db.prepare('SELECT * FROM platen WHERE id=?').get(bestaandWens.id)), opgeteld: false, bestondAl: true };
      }
    }
    const bestaand = gegevens.barcode && !gegevens.gewenst
      ? db.prepare('SELECT id FROM platen WHERE barcode=? AND gewenst=0 AND locatie=? ORDER BY id LIMIT 1').get(gegevens.barcode, locatie)
      : null;
    if (bestaand) {
      db.prepare(`UPDATE platen SET aantal=aantal+?, updated_at=CURRENT_TIMESTAMP WHERE id=?`).run(aantal, bestaand.id);
      return { plaat: rij(db.prepare('SELECT * FROM platen WHERE id=?').get(bestaand.id)), opgeteld: true };
    }
    if (gegevens.barcode && !gegevens.gewenst) {
      const wens = db.prepare('SELECT id FROM platen WHERE barcode=? AND gewenst=1 ORDER BY id LIMIT 1').get(gegevens.barcode);
      if (wens) {
        db.prepare(`UPDATE platen SET titel=?,artiest=?,jaar=?,label=?,formaat=?,genre=?,hoes=?,locatie=?,notitie=?,aantal=?,gewenst=0,updated_at=CURRENT_TIMESTAMP WHERE id=?`)
          .run(gegevens.titel, gegevens.artiest, gegevens.jaar, gegevens.label, gegevens.formaat, gegevens.genre,
            gegevens.hoes, gegevens.locatie, gegevens.notitie, gegevens.aantal, wens.id);
        bewaarHoes(wens.id);
        return { plaat: rij(db.prepare('SELECT * FROM platen WHERE id=?').get(wens.id)), opgeteld: false, gekocht: true };
      }
    }
    const uitkomst = db.prepare(`INSERT INTO platen(barcode,titel,artiest,jaar,label,formaat,genre,hoes,locatie,notitie,aantal,prijs,gewenst)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(gegevens.barcode, gegevens.titel, gegevens.artiest, gegevens.jaar, gegevens.label, gegevens.formaat,
        gegevens.genre, gegevens.hoes, gegevens.locatie, gegevens.notitie, gegevens.aantal, gegevens.prijs, gegevens.gewenst ? 1 : 0);
    const id = Number(uitkomst.lastInsertRowid);
    bewaarHoes(id);
    return { plaat: rij(db.prepare('SELECT * FROM platen WHERE id=?').get(id)), opgeteld: false };
  }

  function wijzig(id, invoer) {
    const bestaand = db.prepare('SELECT * FROM platen WHERE id=?').get(Number(id));
    if (!bestaand) return null;
    const velden = {
      titel: invoer.titel == null ? bestaand.titel : leeg(invoer.titel),
      artiest: invoer.artiest == null ? bestaand.artiest : leeg(invoer.artiest),
      jaar: invoer.jaar == null ? bestaand.jaar : leeg(invoer.jaar, 12),
      label: invoer.label == null ? bestaand.label : leeg(invoer.label),
      formaat: invoer.formaat == null ? bestaand.formaat : leeg(invoer.formaat),
      genre: invoer.genre == null ? bestaand.genre : leeg(invoer.genre, 80),
      hoes: invoer.hoes == null ? bestaand.hoes : leeg(invoer.hoes, 400),
      locatie: invoer.locatie == null ? bestaand.locatie : leeg(invoer.locatie, 60),
      notitie: invoer.notitie == null ? bestaand.notitie : leeg(invoer.notitie, 300),
      gewenst: invoer.gewenst == null ? !!bestaand.gewenst : Boolean(invoer.gewenst),
      prijs: Object.hasOwn(invoer, 'prijs') ? leesPrijs(invoer.prijs) : bestaand.prijs,
    };
    if (!velden.titel) throw Error('Een plaat hoort een titel te hebben.');
    let aantal = bestaand.aantal;
    if (invoer.aantal != null && invoer.aantal !== '') {
      aantal = Math.round(Number(invoer.aantal));
      if (!Number.isFinite(aantal) || aantal < 1 || aantal > 99) throw Error('Geef een aantal tussen 1 en 99 op.');
    }
    db.prepare(`UPDATE platen SET titel=?,artiest=?,jaar=?,label=?,formaat=?,genre=?,hoes=?,locatie=?,notitie=?,aantal=?,prijs=?,gewenst=?,updated_at=CURRENT_TIMESTAMP WHERE id=?`)
      .run(velden.titel, velden.artiest, velden.jaar, velden.label, velden.formaat, velden.genre, velden.hoes,
        velden.locatie, velden.notitie, aantal, velden.prijs, velden.gewenst ? 1 : 0, Number(id));
    bewaarHoes(id);
    return rij(db.prepare('SELECT * FROM platen WHERE id=?').get(Number(id)));
  }

  function verwijder(id) {
    const uitkomst = db.prepare('DELETE FROM platen WHERE id=?').run(Number(id));
    return uitkomst.changes > 0;
  }

  function stuur(res, status, gegevens) {
    const tekst = JSON.stringify(gegevens);
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(tekst);
  }

  function lichaam(req) {
    return new Promise((resolve, reject) => {
      let s = '';
      req.on('data', c => {
        s += c;
        if (s.length > 6_000_000) reject(Error('Bestand is te groot; maximaal 4 MB.'));
      });
      req.on('end', () => {
        try { resolve(JSON.parse(s || '{}')); } catch { reject(Error('Ongeldige gegevens.')); }
      });
    });
  }

  async function handle(req, res, url) {
    const pad = url.pathname;
    if (pad === '/api/platen' && req.method === 'GET') {
      const q = (naam, max) => { const w = url.searchParams.get(naam); return w === null ? null : leeg(w, max); };
      const filters = {
        locatie: q('locatie', 120),
        genre: q('genre', 80),
        artiest: q('artiest', 160),
        decennium: q('decennium', 12),
        van: q('van', 8),
        tot: q('tot', 8),
        zoekterm: (q('q', 60) || '').toLowerCase(),
        gewenst: url.searchParams.get('status') === 'wens',
      };
      const leegAlles = Object.values(filters).every((waarde) => !waarde);
      if (leegAlles) return stuur(res, 200, alles());
      const rijen = zeef(filters);
      return stuur(res, 200, antwoord(rijen, Object.fromEntries(Object.entries(filters).filter(([, w]) => w))));
    }
    if (pad === '/api/platen/keuzelijsten' && req.method === 'GET') return stuur(res, 200, keuzelijsten());
    // De printbare lijst van de verzameling (en als CSV): dezelfde filters als het
    // overzicht. Staat vóór de routes met een nummer, zodat 'afdruk' geen id wordt.
    if ((pad === '/api/platen/afdruk' || pad === '/api/platen/afdruk.csv') && req.method === 'GET') {
      const filters = afdrukFilters(url);
      if (pad.endsWith('.csv')) {
        res.writeHead(200, {
          'content-type': 'text/csv; charset=utf-8',
          'content-disposition': `attachment; filename="platen-${filters.gewenst ? 'verlanglijst' : 'verzameling'}-${vandaag()}.csv"`,
          'cache-control': 'no-store',
        });
        return res.end(afdrukCsv(filters));
      }
      res.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'});
      return res.end(afdrukHtml(filters));
    }
    if (pad === '/api/platen/lijst' && req.method === 'GET') return stuur(res, 200, {
      aantal: aantalInTabel(), discogsAantal: aantalDiscogsCodes(), discogsUitgaven: aantalDiscogsUitgaven(),
      totaalUniekeBarcodes: totaalUniekeBarcodes(), bestand: lpBestand(),
    });
    if (pad === '/api/platen/catalogus' && req.method === 'GET') {
      const term = leeg(url.searchParams.get('q') || '', 80).toLowerCase();
      if (term.length < 2) return stuur(res, 200, { resultaten: [] });
      zorgVoorTabel();
      const musicbrainz = db.prepare(`SELECT barcode,titel,artiest,jaar,label,formaat,mbid FROM lp_barcodes
          WHERE instr(lower(titel),?)>0 OR instr(lower(artiest),?)>0
          ORDER BY CASE WHEN instr(lower(titel),?)>0 THEN 0 ELSE 1 END, artiest COLLATE NOCASE, titel COLLATE NOCASE
          LIMIT 30`).all(term, term, term).map((r) => ({
        barcode: r.barcode, titel: r.titel, artiest: r.artiest, jaar: r.jaar, label: r.label,
        formaat: r.formaat, hoes: r.mbid ? `${CAA_BASIS()}/release/${r.mbid}/front-500.jpg` : '',
        bron: 'MusicBrainz', licentie: 'CC0 1.0', bronUrl: r.mbid ? `https://musicbrainz.org/release/${r.mbid}` : '',
      }));
      const discogsRows = discogsByNameFts && [...term].length >= 3
        ? discogsByNameFts.all(`"${term.replace(/"/g, '""')}"`, term)
        : discogsByName ? discogsByName.all(term, term, term) : [];
      const discogs = discogsRows.map((r) => ({
        barcode: r.barcode, titel: r.title, artiest: r.artist, jaar: r.year, label: r.label,
        formaat: r.format, genre: r.genre, hoes: '', bron: 'Discogs', licentie: 'CC0 1.0',
        bronUrl: `https://www.discogs.com/release/${encodeURIComponent(r.release_id)}`,
      }));
      const uniek = new Map();
      for (const resultaat of [...musicbrainz, ...discogs]) {
        const sleutel = [resultaat.barcode, resultaat.titel, resultaat.artiest, resultaat.jaar].join('\u0000');
        if (!uniek.has(sleutel)) uniek.set(sleutel, resultaat);
      }
      const resultaten = [...uniek.values()].sort((a, b) =>
        Number(!a.titel.toLowerCase().includes(term)) - Number(!b.titel.toLowerCase().includes(term)) ||
        Number(a.bron !== 'MusicBrainz') - Number(b.bron !== 'MusicBrainz') ||
        a.artiest.localeCompare(b.artiest, 'nl') || a.titel.localeCompare(b.titel, 'nl')).slice(0, 30);
      return stuur(res, 200, { resultaten });
    }
    if (pad === '/api/platen/locaties' && req.method === 'GET') return stuur(res, 200, locaties());
    if (pad === '/api/platen/waarde' && req.method === 'GET') return stuur(res, 200, waarde());
    if (pad === '/api/platen/inventaris' && req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      return res.end(inventarisHtml());
    }
    if (pad === '/api/platen/inventaris.csv' && req.method === 'GET') {
      res.writeHead(200, {
        'content-type': 'text/csv; charset=utf-8',
        'cache-control': 'no-store',
        'content-disposition': `attachment; filename="platen-inventaris-${vandaag()}.csv"`,
      });
      return res.end(inventarisCsv());
    }
    const hoesPad = pad.match(/^\/api\/platen\/hoes\/(\d+)$/);
    if (hoesPad && req.method === 'GET') return serveerHoes(res, hoesPad[1]);
    const uploadHoes = pad.match(/^\/api\/platen\/(\d+)\/hoes$/);
    if (uploadHoes && req.method === 'POST') {
      try {
        const plaat = db.prepare('SELECT id FROM platen WHERE id=?').get(Number(uploadHoes[1]));
        if (!plaat) return stuur(res, 404, { error: 'Deze plaat staat niet in je verzameling.' });
        const data = (await lichaam(req)).afbeelding;
        if (typeof data !== 'string' || data.length > 5_600_000) return stuur(res, 400, { error: 'Kies een afbeelding van maximaal 4 MB.' });
        const beeld = Buffer.from(data, 'base64');
        if (beeld.length < 500 || beeld.length > 4_000_000 || beeld[0] !== 0xff || beeld[1] !== 0xd8 || beeld[2] !== 0xff) {
          return stuur(res, 400, { error: 'De foto moet een geldige JPEG-afbeelding zijn (maximaal 4 MB).' });
        }
        fs.mkdirSync(hoesMap(), { recursive: true });
        fs.writeFileSync(path.join(hoesMap(), `${plaat.id}.jpg`), beeld);
        const urlHoes = `/api/platen/hoes/${plaat.id}`;
        db.prepare("UPDATE platen SET hoes=?,hoes_bron='Eigen hoes',hoes_probeerd_op=CURRENT_TIMESTAMP WHERE id=?").run(urlHoes, plaat.id);
        return stuur(res, 200, { hoes: urlHoes, bron: 'Eigen hoes' });
      } catch (e) { return stuur(res, 400, { error: e.message }); }
    }
    if (pad === '/api/platen/zoek' && req.method === 'GET') {
      const code = url.searchParams.get('code') || '';
      return stuur(res, 200, await zoek(code, { force: url.searchParams.get('force') === '1' }));
    }
    const zoekPad = pad.match(/^\/api\/platen\/zoek\/([0-9A-Za-z]{4,20})$/);
    if (zoekPad && req.method === 'GET') {
      return stuur(res, 200, await zoek(zoekPad[1], { force: url.searchParams.get('force') === '1' }));
    }
    if (pad === '/api/platen' && req.method === 'POST') {
      try { return stuur(res, 201, voegToe(await lichaam(req))); } catch (e) { return stuur(res, 400, { error: e.message }); }
    }
    const een = pad.match(/^\/api\/platen\/(\d+)$/);
    if (een && req.method === 'PATCH') {
      try {
        const plaat = wijzig(een[1], await lichaam(req));
        return plaat ? stuur(res, 200, plaat) : stuur(res, 404, { error: 'Deze plaat staat niet in je verzameling.' });
      } catch (e) { return stuur(res, 400, { error: e.message }); }
    }
    if (een && req.method === 'DELETE') {
      return verwijder(een[1]) ? stuur(res, 200, { ok: true }) : stuur(res, 404, { error: 'Deze plaat staat niet in je verzameling.' });
    }
    return stuur(res, 404, { error: 'Onbekende platenroute.' });
  }

  return { handle, alles, lijst, locaties, keuzelijsten, zeef, zoek, voegToe, wijzig, verwijder, bewaarHoes, aantalInTabel, waarde, inventarisHtml, inventarisCsv, afdrukHtml, afdrukCsv, afdrukFilters, waardeZichtbaar };
}

module.exports = { createPlaten, barcodeVarianten, kiesUitgave };
