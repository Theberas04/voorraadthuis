/* De scanwachtrij: wat je zonder internet scant of toevoegt gaat hierin en wordt verstuurd
   zodra er weer verbinding is. Hetzelfde script werkt in de pagina, in de service worker
   (achtergrondsynchronisatie) en in de Node-tests, daarom is het één klassiek script zonder
   modules en zonder import. */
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
  const MAX_EENHEID = 24;

  const cijfers = (code) => String(code == null ? '' : code).replace(/\D/g, '');
  const sleutelVan = (regel) => `${regel.code}#${regel.moment}`;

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

  // Wat de app opzij zet als het versturen niet lukt. Wat de gebruiker zelf invulde blijft
  // leidend; staat er geen naam, dan zoekt de app hem op zodra er weer internet is.
  function schoon(scan) {
    const bron = scan || {};
    const code = cijfers(bron.code).slice(0, MAX_CODE);
    if (!geldigeCode(code)) return null;
    const regel = {
      code,
      naam: kort(bron.naam, MAX_NAAM),
      hoeveelheid: getal(bron.hoeveelheid, 1, 0.01, 1000000),
      eenheid: kort(bron.eenheid, MAX_EENHEID) || 'stuks',
      aantal: Math.round(getal(bron.aantal, 1, 1, 9999)),
      moment: Number(bron.moment) > 0 ? Number(bron.moment) : Date.now(),
      // Een scan die nog niet bevestigd is (je hebt de naam nog niet ingevuld en op toevoegen
      // gedrukt) mag bijgewerkt worden in plaats van nog een keer geteld.
      onbevestigd: bron.onbevestigd === true,
    };
    regel.sleutel = sleutelVan(regel);
    return regel;
  }

  // Twee keer dezelfde barcode met dezelfde naam wordt één regel met een hoger aantal:
  // dat is precies wat "aantal in huis" betekent. Een andere naam maakt een eigen regel.
  function voegSamen(lijst, scan) {
    const regel = schoon(scan);
    if (!regel) return {regels: (lijst || []).slice(), regel: null, samengevoegd: false};
    const regels = (lijst || []).slice();
    const bestaand = regels.find((rij) => rij.code === regel.code);
    if (bestaand) {
      // Je drukt op toevoegen voor een scan die nog openstaat: dan vult dat de regel aan in
      // plaats van het product een tweede keer te tellen.
      if (!regel.onbevestigd && bestaand.onbevestigd) {
        bestaand.naam = regel.naam || bestaand.naam;
        bestaand.hoeveelheid = regel.hoeveelheid;
        bestaand.eenheid = regel.eenheid;
        bestaand.aantal = Math.max(regel.aantal, bestaand.aantal);
        bestaand.moment = regel.moment;
        bestaand.onbevestigd = false;
        bestaand.sleutel = sleutelVan(bestaand);
        return {regels, regel: bestaand, samengevoegd: true, bevestigd: true};
      }
      // Hetzelfde product nog eens gescand: bij elkaar optellen. Wat je later typte vult aan
      // (een naam, een hoeveelheid of eenheid), de standaardwaarde overschrijft niets.
      bestaand.aantal = Math.min(9999, bestaand.aantal + regel.aantal);
      if (regel.naam) bestaand.naam = regel.naam;
      if (regel.hoeveelheid !== 1) bestaand.hoeveelheid = regel.hoeveelheid;
      if (regel.eenheid !== 'stuks') bestaand.eenheid = regel.eenheid;
      bestaand.moment = regel.moment;
      bestaand.sleutel = sleutelVan(bestaand);
      return {regels, regel: bestaand, samengevoegd: true};
    }
    regels.push(regel);
    return {regels: regels.slice(-MAX_REGELS), regel, samengevoegd: false};
  }

  function samenvatting(lijst) {
    const regels = (lijst || []).slice();
    const stuks = regels.reduce((som, rij) => som + (Number(rij.aantal) || 0), 0);
    return {
      aantal: regels.length,
      stuks,
      zonderNaam: regels.filter((rij) => !rij.naam).length,
      codes: regels.map((rij) => rij.code),
    };
  }

  function wachtrijTekst(aantal) {
    if (!aantal) return 'Geen scans in de wachtrij.';
    if (aantal === 1) return 'Nog 1 scan wacht op internet.';
    return `Nog ${aantal} scans wachten op internet.`;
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
    cijfers, geldigeCode, schoon, voegSamen, samenvatting, wachtrijTekst,
    alle, aantal, voegToe, verwijder, leeg, bewaar,
    DB, WINKEL, MAX_REGELS,
  };
});
