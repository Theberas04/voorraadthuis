/* De scanwachtrij: wat je zonder internet scant of toevoegt gaat hierin en wordt verstuurd
   zodra er weer verbinding is. Hetzelfde script werkt in de pagina, in de service worker
   (achtergrondsynchronisatie) en in de Node-tests, daarom is het één klassiek script zonder
   modules en zonder import.

   Er zijn drie soorten scans, elk met hun eigen tab in de app:
     product -> /api/products  (voorraad)
     plaat   -> /api/platen    (lp-verzameling)
     puzzel  -> /api/puzzels   (legpuzzels)
   Per soort staat hier waar hij naartoe gaat, hoe je hem opzoekt en hoe je de opgezochte
   gegevens in de velden van die tab aanvult. De pagina en de service worker gebruiken allebei
   deze tabel, zodat er maar één plek is die bepaalt wat er verstuurd wordt. */
(function attach(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.ScanWachtrij = api;
})(typeof globalThis === 'object' ? globalThis : null, function () {
  const DB = 'voorraadthuis-scannen';
  const WINKEL = 'scans';
  const MAX_REGELS = 200;
  const MAX_CODE = 32;
  const MAX_NAAM = 120;

  const SOORTEN = {
    product: {
      label: 'Product',
      meervoud: 'producten',
      pad: '/api/products',
      zoek: (code) => `/api/barcode/${code}`,
      // Wat de databank weet; alleen wat in het formulier nog leeg is wordt aangevuld.
      aanvullen: (gegevens) => ({
        name: gegevens && gegevens.name ? String(gegevens.name) : '',
        quantity: gegevens && gegevens.quantity ? gegevens.quantity : '',
        unit: gegevens && gegevens.unit ? String(gegevens.unit) : '',
      }),
    },
    plaat: {
      label: 'Plaat',
      meervoud: 'platen',
      pad: '/api/platen',
      zoek: (code) => `/api/platen/zoek?code=${encodeURIComponent(code)}`,
      aanvullen: (gegevens) => {
        const uit = gegevens && gegevens.gevonden ? gegevens : {};
        return {
          titel: uit.titel ? String(uit.titel) : '',
          artiest: uit.artiest ? String(uit.artiest) : '',
          jaar: uit.jaar ? String(uit.jaar) : '',
          label: uit.label ? String(uit.label) : '',
          formaat: uit.formaat ? String(uit.formaat) : '',
          genre: uit.genre ? String(uit.genre) : '',
        };
      },
    },
    puzzel: {
      label: 'Puzzel',
      meervoud: 'puzzels',
      pad: '/api/puzzels',
      zoek: (code) => `/api/puzzels/zoek?code=${encodeURIComponent(code)}`,
      aanvullen: (gegevens) => {
        const voorstel = (gegevens && gegevens.voorstel) || {};
        return {
          titel: voorstel.titel ? String(voorstel.titel) : '',
          merk: voorstel.merk ? String(voorstel.merk) : '',
          stukken: voorstel.stukken ? String(voorstel.stukken) : '',
          soort: voorstel.soort ? String(voorstel.soort) : '',
        };
      },
    },
  };

  const soortVan = (waarde) => (SOORTEN[waarde] ? waarde : 'product');
  const labelVan = (waarde) => SOORTEN[soortVan(waarde)].label;
  const cijfers = (code) => String(code == null ? '' : code).replace(/\D/g, '');
  const sleutelVan = (regel) => `${regel.soort}#${regel.code}#${regel.moment}`;

  // Een barcode is bruikbaar als hij uit 8 tot 14 cijfers bestaat (EAN-8, UPC-A, EAN-13, ITF-14).
  function geldigeCode(code) {
    const kaal = cijfers(code);
    return kaal.length >= 8 && kaal.length <= 14;
  }

  function kort(waarde, lengte) {
    return String(waarde == null ? '' : waarde).trim().replace(/\s+/g, ' ').slice(0, lengte);
  }

  function getal(waarde, standaard, minimum, maximum) {
    const tekst = String(waarde == null ? '' : waarde).trim().replace(',', '.');
    if (tekst === '') return standaard;
    const uit = Number(tekst);
    if (!Number.isFinite(uit)) return standaard;
    return Math.min(Math.max(uit, minimum), maximum);
  }

  // Alleen wat de server aankan: tekst, getallen en ja/nee. Zo kan er nooit iets vreemds
  // in de wachtrij staan dat bij het versturen de server laat struikelen.
  function schoneVelden(velden) {
    if (!velden || typeof velden !== 'object' || Array.isArray(velden)) return {};
    const uit = {};
    Object.keys(velden).forEach((sleutel) => {
      const waarde = velden[sleutel];
      if (typeof waarde === 'string') uit[sleutel] = waarde.slice(0, 500);
      else if (typeof waarde === 'number' && Number.isFinite(waarde)) uit[sleutel] = waarde;
      else if (typeof waarde === 'boolean') uit[sleutel] = waarde;
    });
    return uit;
  }

  // Wat de app opzij zet als het versturen niet lukt. Wat de gebruiker zelf invulde blijft
  // leidend; staat er geen naam, dan zoekt de app hem op zodra er weer internet is.
  function schoon(scan) {
    const bron = scan || {};
    const code = cijfers(bron.code || (bron.velden && (bron.velden.barcode || bron.velden.code))).slice(0, MAX_CODE);
    if (!geldigeCode(code)) return null;
    const soort = soortVan(bron.soort);
    const velden = schoneVelden(bron.velden);
    if (soort === 'puzzel') { if (velden.code === undefined) velden.code = code; }
    else if (velden.barcode === undefined) velden.barcode = code;
    const regel = {
      soort,
      code,
      naam: kort(bron.naam, MAX_NAAM),
      velden,
      aantal: Math.round(getal(bron.aantal, 1, 1, 9999)),
      moment: Number(bron.moment) > 0 ? Number(bron.moment) : Date.now(),
      // Een scan die nog niet bevestigd is (je hebt de gegevens nog niet ingevuld en op
      // toevoegen gedrukt) mag bijgewerkt worden in plaats van nog een keer geteld.
      onbevestigd: bron.onbevestigd === true,
    };
    if (regel.velden.aantal === undefined || regel.velden.aantal === '') regel.velden.aantal = regel.aantal;
    regel.sleutel = sleutelVan(regel);
    return regel;
  }

  // Twee keer dezelfde scan wordt één regel met een hoger aantal, net als bij "aantal in huis".
  function voegSamen(lijst, scan) {
    const regel = schoon(scan);
    if (!regel) return {regels: (lijst || []).slice(), regel: null, samengevoegd: false};
    const regels = (lijst || []).slice();
    const bestaand = regels.find((rij) => rij.soort === regel.soort && rij.code === regel.code);
    if (bestaand) {
      // Je drukt op toevoegen voor een scan die nog openstaat: dan vult dat de regel aan in
      // plaats van hetzelfde ding een tweede keer te tellen.
      if (!regel.onbevestigd && bestaand.onbevestigd) {
        bestaand.naam = regel.naam || bestaand.naam;
        bestaand.velden = {...bestaand.velden, ...regel.velden};
        bestaand.aantal = Math.max(regel.aantal, bestaand.aantal);
        bestaand.moment = regel.moment;
        bestaand.onbevestigd = false;
        bestaand.sleutel = sleutelVan(bestaand);
        return {regels, regel: bestaand, samengevoegd: true, bevestigd: true};
      }
      // Hetzelfde nog eens gescand: bij elkaar optellen, en wat je later typte vult aan.
      bestaand.aantal = Math.min(9999, bestaand.aantal + regel.aantal);
      bestaand.velden.aantal = bestaand.aantal;
      if (regel.naam) bestaand.naam = regel.naam;
      Object.keys(regel.velden).forEach((sleutel) => {
        const waarde = regel.velden[sleutel];
        if (waarde !== '' && waarde !== undefined && waarde !== null) bestaand.velden[sleutel] = waarde;
      });
      bestaand.moment = regel.moment;
      bestaand.sleutel = sleutelVan(bestaand);
      return {regels, regel: bestaand, samengevoegd: true};
    }
    regels.push(regel);
    return {regels: regels.slice(-MAX_REGELS), regel, samengevoegd: false};
  }

  function samenvatting(lijst) {
    const regels = (lijst || []).slice();
    const perSoort = {};
    regels.forEach((rij) => { perSoort[soortVan(rij.soort)] = (perSoort[soortVan(rij.soort)] || 0) + 1; });
    return {
      aantal: regels.length,
      stuks: regels.reduce((som, rij) => som + (Number(rij.aantal) || 0), 0),
      zonderNaam: regels.filter((rij) => !rij.naam).length,
      perSoort,
      soorten: Object.keys(perSoort),
      codes: regels.map((rij) => rij.code),
    };
  }

  function wachtrijTekst(aantal) {
    if (!aantal) return 'Geen scans in de wachtrij.';
    if (aantal === 1) return 'Nog 1 scan wacht op internet.';
    return `Nog ${aantal} scans wachten op internet.`;
  }

  // Wat de server aanpast: velden die je zelf invulde blijven staan, lege velden worden
  // aangevuld met wat de databank weet. Zo hoef je offline niets in te vullen.
  function vulAan(bestaand, aanvulling) {
    const uit = {...bestaand};
    Object.keys(aanvulling || {}).forEach((sleutel) => {
      const huidig = uit[sleutel];
      const leeg = huidig === undefined || huidig === null || huidig === '' || huidig === 0 || huidig === '0';
      const nieuw = aanvulling[sleutel];
      if (leeg && nieuw !== '' && nieuw !== undefined && nieuw !== null) uit[sleutel] = nieuw;
    });
    return uit;
  }

  function bericht(regel, opgezocht) {
    const soort = SOORTEN[soortVan(regel.soort)];
    return vulAan(regel.velden || {}, soort.aanvullen(opgezocht));
  }

  async function zoek(regel, haal) {
    const fetchFn = haal || (typeof fetch === 'function' ? fetch : null);
    if (!fetchFn) return null;
    const soort = SOORTEN[soortVan(regel.soort)];
    try {
      const antwoord = await fetchFn(soort.zoek(regel.code));
      if (!antwoord.ok) return null;
      return await antwoord.json();
    } catch {
      return null;
    }
  }

  // Eén regel versturen: eerst opzoeken als er nog geen naam is, dan naar de route van die tab.
  async function verstuur(regel, haal) {
    const fetchFn = haal || (typeof fetch === 'function' ? fetch : null);
    if (!fetchFn) throw Error('geen verbinding');
    const soort = SOORTEN[soortVan(regel.soort)];
    const opgezocht = regel.naam ? null : await zoek(regel, fetchFn);
    const lichaam = bericht(regel, opgezocht);
    const antwoord = await fetchFn(soort.pad, {
      method: 'POST',
      headers: {'content-type': 'application/json', 'x-voorraadthuis': 'scanwachtrij'},
      body: JSON.stringify(lichaam),
    });
    if (!antwoord.ok) {
      const gegevens = await antwoord.json().catch(() => ({}));
      throw Error(gegevens.error || 'versturen mislukt');
    }
    return lichaam;
  }

  // Alles versturen wat er staat. Wat lukt gaat uit de wachtrij; wat niet lukt blijft staan,
  // zodat de volgende poging het opnieuw probeert. De opslaglaag mag je meegeven (de tests
  // doen dat, want Node heeft geen IndexedDB); standaard is het de opslag hieronder.
  async function verstuurAlles(haalWeg, haal, opslaglaag) {
    const winkel = opslaglaag || {alle, verwijder, aantal};
    const regels = await winkel.alle();
    const uitkomst = {gelukt: 0, mislukt: 0, over: 0, perSoort: {}};
    for (const regel of regels) {
      try {
        await verstuur(regel, haal);
        if (haalWeg) await haalWeg(regel.sleutel);
        else await winkel.verwijder(regel.sleutel);
        uitkomst.gelukt += 1;
        uitkomst.perSoort[soortVan(regel.soort)] = (uitkomst.perSoort[soortVan(regel.soort)] || 0) + 1;
      } catch {
        uitkomst.mislukt += 1;
      }
    }
    uitkomst.over = await winkel.aantal();
    return uitkomst;
  }

  function samenvattingZin(uitkomst) {
    if (!uitkomst || !uitkomst.gelukt) return '';
    const delen = Object.keys(uitkomst.perSoort).map((soort) => {
      const n = uitkomst.perSoort[soort];
      return `${n} ${n === 1 ? SOORTEN[soort].label.toLowerCase() : SOORTEN[soort].meervoud}`;
    });
    return `${delen.join(', ')} uit de wachtrij toegevoegd.`;
  }

  // --- opslag -------------------------------------------------------------
  // IndexedDB, zodat de wachtrij een herstart en een offline herlaadbeurt overleeft. Kan de
  // browser het niet (of zit je in een proefomgeving zonder opslag), dan houdt een gewone
  // lijst in het geheugen de wachtrij bij zolang de pagina open is.
  function openDb() {
    return new Promise((klaar, mis) => {
      if (typeof indexedDB === 'undefined') { mis(Error('geen IndexedDB')); return; }
      const verzoek = indexedDB.open(DB, 1);
      verzoek.onupgradeneeded = () => {
        const db = verzoek.result;
        if (!db.objectStoreNames.contains(WINKEL)) db.createObjectStore(WINKEL, {keyPath: 'sleutel'});
      };
      verzoek.onsuccess = () => klaar(verzoek.result);
      verzoek.onerror = () => mis(verzoek.error || Error('opslag mislukt'));
    });
  }

  let geheugen = [];

  function metWinkel(soort, werk) {
    return openDb().then((db) => new Promise((klaar, mis) => {
      const transactie = db.transaction(WINKEL, soort);
      let uitkomst;
      try { uitkomst = werk(transactie.objectStore(WINKEL)); } catch (fout) { mis(fout); return; }
      // Een IDBRequest levert zijn uitslag pas bij oncomplete; een gewone waarde meteen.
      const uitslag = () => (uitkomst && typeof uitkomst === 'object' && 'result' in uitkomst ? uitkomst.result : uitkomst);
      transactie.oncomplete = () => { db.close(); klaar(uitslag()); };
      transactie.onerror = () => { db.close(); mis(transactie.error || Error('opslag mislukt')); };
      transactie.onabort = () => { db.close(); mis(transactie.error || Error('opslag afgebroken')); };
    })).catch(() => null);
  }

  async function alle() {
    const uit = await metWinkel('readonly', (winkel) => winkel.getAll());
    if (uit === null) return geheugen.slice();
    return (uit || []).sort((een, twee) => een.moment - twee.moment);
  }

  async function aantal() {
    return (await alle()).length;
  }

  async function bewaar(lijst) {
    const uit = await metWinkel('readwrite', (winkel) => { winkel.clear(); lijst.forEach((rij) => winkel.put(rij)); return lijst.length; });
    if (uit === null) geheugen = lijst.slice();
    return lijst.length;
  }

  async function voegToe(scan) {
    const lijst = await alle();
    const uitkomst = voegSamen(lijst, scan);
    if (!uitkomst.regel) return null;
    await bewaar(uitkomst.regels);
    return uitkomst.regel;
  }

  async function verwijder(sleutel) {
    const uit = await metWinkel('readwrite', (winkel) => { winkel.delete(String(sleutel)); return true; });
    if (uit === null) geheugen = geheugen.filter((rij) => rij.sleutel !== sleutel);
    return true;
  }

  async function leeg() {
    const uit = await metWinkel('readwrite', (winkel) => { winkel.clear(); return 0; });
    if (uit === null) geheugen = [];
    return true;
  }

  return {
    cijfers, geldigeCode, schoon, voegSamen, samenvatting, wachtrijTekst, vulAan, bericht,
    zoek, verstuur, verstuurAlles, samenvattingZin, soortVan, labelVan, SOORTEN,
    alle, aantal, voegToe, verwijder, leeg, bewaar,
    DB, WINKEL, MAX_REGELS,
  };
});
