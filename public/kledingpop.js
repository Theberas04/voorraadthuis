/* kledingpop.js — het kledingadvies aan een pop gehangen.
 *
 * Het advies geeft kledingstukken met een categorie, een kleurnaam en (als de app die kent)
 * een kleurcode. Deze module zet dat om in één SVG: een vaste pop waarvan de kledinglagen
 * de kleur en de vorm van het geadviseerde setje krijgen, met de jas, de broek of rok, de
 * schoenen en de accessoires die het advies noemt. Zo zie je in één blik wat het advies
 * voorstelt in plaats van een lijst namen.
 *
 * Alles is puur: geen DOM, geen netwerk. De pagina tekent de uitkomst, de testrekent na.
 *
 *   KledingPop.delenVanAdvies(advies)   -> wat er per laag aan moet (kleuren, namen)
 *   KledingPop.popSVG(delen, opties)    -> de pop als SVG-tekst
 *   KledingPop.lijstVanDelen(delen)     -> regels voor naast de pop
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.KledingPop = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // Welke laag van de pop een categorie vult.
  const LAAG_VAN_CATEGORIE = {
    jurk: 'jurk',
    bovenkleding: 'top',
    trui: 'top',
    overhemd: 'top',
    blouse: 'top',
    vest: 'jas',
    jas: 'jas',
    broek: 'onder',
    rok: 'onder',
    sport: 'onder',
    schoenen: 'schoenen',
    accessoire: 'accessoire',
  };

  // Een kleur per laag als het kledingstuk geen kleurcode heeft: rustig en herkenbaar.
  const TERUGVAL = {
    top: '#7f9c6f',
    onder: '#3f5b86',
    jas: '#33456b',
    jurk: '#8a6fa8',
    schoenen: '#eceae4',
    accessoire: '#c98a4b',
  };

  const POP = {
    huid: '#f6c8a4',
    huidSchaduw: '#e2a37a',
    haar: '#efc873',
    haarDonker: '#c79a48',
    oog: '#3f7fc4',
    oogRing: '#2b5f96',
    mond: '#b8545f',
    rand: 'rgba(58,48,74,.18)',
    achtergrond: ['#f6efe4', '#e6dccb'],
  };

  // Welke vorm een accessoire op de pop krijgt. De naam bepaalt het; onbekend wordt een sjaal.
  function accessoireSoort(naam) {
    const n = tekst(naam).toLowerCase();
    if (/muts|pet|hoed|cap|barett|hoofddoek/.test(n)) return 'hoofd';
    if (/zonnebril|bril/.test(n)) return 'bril';
    if (/riem|ceintuur/.test(n)) return 'riem';
    if (/tas|rugzak|schoudertas|handtas/.test(n)) return 'tas';
    if (/handschoen|wanten/.test(n)) return 'handen';
    return 'hals';
  }
  const hex = v => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v.trim()) ? v.trim().toLowerCase() : '');
  const tekst = v => String(v == null ? '' : v).trim();

  /** Kleur van een laag: de kleurcode van het kledingstuk, anders een vaste kleur. */
  function kleurVan(laag, stuk) {
    return hex(stuk && stuk.colorHex) || TERUGVAL[laag] || '#8d8d8d';
  }

  /** Wat moet er aan? Per laag het gekozen kledingstuk, plus wat er mist. */
  function delenVanAdvies(advies) {
    const items = Array.isArray(advies && advies.items) ? advies.items : [];
    const delen = { top: null, onder: null, jurk: null, jas: null, schoenen: null, accessoires: [], weer: advies && advies.weer ? advies.weer : null, ontbreekt: [] };
    for (const stuk of items) {
      const laag = LAAG_VAN_CATEGORIE[tekst(stuk.category).toLowerCase()];
      if (!laag) continue;
      const regel = { naam: tekst(stuk.name) || 'naamloos', categorie: tekst(stuk.category), kleur: tekst(stuk.color), hex: kleurVan(laag, stuk), id: stuk.id };
      if (laag === 'accessoire') { delen.accessoires.push(regel); continue; }
      if (laag === 'jurk') { if (!delen.jurk) delen.jurk = regel; else delen.accessoires.push(regel); continue; }
      // Per laag één stuk; een tweede stuk van dezelfde laag is een extraatje.
      if (!delen[laag]) delen[laag] = regel; else delen.accessoires.push(regel);
    }
    // Een jurk is het hele setje: daar hoort geen losse broek of trui naast.
    if (delen.jurk) { delen.top = null; delen.onder = null; }
    if (!delen.jurk) {
      if (!delen.top) delen.ontbreekt.push('bovenkleding');
      if (!delen.onder) delen.ontbreekt.push('broek of rok');
    }
    if (!delen.schoenen) delen.ontbreekt.push('schoenen');
    // Kou of regen zet de pop zelf iets extra's aan: muts, das en wanten.
    const w = delen.weer || {};
    const koud = Boolean(w.koud || w.fris);
    const regen = Boolean(w.regen);
    const heeftHals = delen.accessoires.some(a => accessoireSoort(a.naam) === 'hals');
    const heeftHoofd = delen.accessoires.some(a => accessoireSoort(a.naam) === 'hoofd');
    delen.extra = [];
    if (w.koud && !heeftHoofd) delen.extra.push({ soort: 'muts' });
    if ((koud || regen) && !heeftHals) delen.extra.push({ soort: 'das' });
    if (w.koud) delen.extra.push({ soort: 'wanten' });
    return delen;
  }

  /** Regels naast de pop: per laag het kledingstuk met zijn kleur. */
  function lijstVanDelen(delen) {
    const regels = [];
    if (delen.jurk) regels.push({ laag: 'Jurk', naam: delen.jurk.naam, kleur: delen.jurk.kleur || 'kleur onbekend', hex: delen.jurk.hex });
    else {
      if (delen.top) regels.push({ laag: 'Bovenkleding', naam: delen.top.naam, kleur: delen.top.kleur || 'kleur onbekend', hex: delen.top.hex });
      if (delen.onder) regels.push({ laag: tekst(delen.onder.categorie).toLowerCase() === 'rok' ? 'Rok' : 'Broek', naam: delen.onder.naam, kleur: delen.onder.kleur || 'kleur onbekend', hex: delen.onder.hex });
    }
    if (delen.jas) regels.push({ laag: 'Jas', naam: delen.jas.naam, kleur: delen.jas.kleur || 'kleur onbekend', hex: delen.jas.hex });
    if (delen.schoenen) regels.push({ laag: 'Schoenen', naam: delen.schoenen.naam, kleur: delen.schoenen.kleur || 'kleur onbekend', hex: delen.schoenen.hex });
    for (const a of delen.accessoires) regels.push({ laag: 'Accessoire', naam: a.naam, kleur: a.kleur || 'kleur onbekend', hex: a.hex });
    for (const e of (delen.extra || [])) regels.push({ laag: 'Extra', naam: e.soort === 'muts' ? 'Muts' : e.soort === 'das' ? 'Das' : 'Wanten', kleur: 'mee door het weer', hex: '#6d8cb4' });
    return regels;
  }

  // ---------------------------------------------------------------------------
  // Kleuren bijstellen
  // ---------------------------------------------------------------------------
  const naarRgb = kleur => {
    const c = hex(kleur) || '#8d8d8d';
    return [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
  };
  const donkerder = (kleur, deel) => {
    const n = Math.max(0, Math.min(1, deel));
    const [r, g, b] = naarRgb(kleur).map(v => Math.round(v * (1 - n)));
    return `rgb(${r},${g},${b})`;
  };
  const lichter = (kleur, deel) => {
    const n = Math.max(0, Math.min(1, deel));
    const [r, g, b] = naarRgb(kleur).map(v => Math.round(v + (255 - v) * n));
    return `rgb(${r},${g},${b})`;
  };

  // ---------------------------------------------------------------------------
  // Tekenen
  // ---------------------------------------------------------------------------
  // De maten van de pop komen uit de foto die Tom stuurde: een meisje van ±6 hoofden hoog,
  // met lang blond haar dat voor de schouders langs valt, een open fleecejas over een
  // gebreide trui, een spijkerbroek met wijd uitlopende pijpen en stevige sneakers.
  // Alles hangt aan deze maten, zodat kleding en lijf altijd op elkaar passen.
  const M = {
    kop: { x: 160, y: 94, rx: 35, ry: 43 },
    nek: { y0: 126, y1: 160 },
    // De romp van schouder tot heup, gedeeld door het lijf, de bovenkleding en de jaspanden.
    romp: 'M106,164 C122,152 198,152 214,164 C214,196 208,214 204,230 C208,244 210,254 208,264 L112,264 C110,254 112,244 116,230 C112,214 106,196 108,170 Z',
    armL: 'M117,176 C110,208 106,250 104,294 C103,310 102,320 101,330',
    armR: 'M203,176 C210,208 214,250 216,294 C217,310 218,320 219,330',
    hand: { y: 334, xl: 102, xr: 218, r: 7.5 },
    beenL: 'M132,258 C131,318 132,392 131,458 L152,458 C152,392 152,318 152,258 Z',
    beenR: 'M188,258 C189,318 188,392 189,458 L168,458 C168,392 168,318 168,258 Z',
  };

  function popSVG(delen, opties) {
    const o = opties || {};
    const id = 'pop' + Math.abs(o.teller == null ? 0 : o.teller);
    const rand = POP.rand;
    const jaskleur = delen.jas ? delen.jas.hex : '';
    const bovenkleur = delen.jurk ? delen.jurk.hex : (delen.top ? delen.top.hex : POP.huid);
    const isRok = Boolean(delen.onder && tekst(delen.onder.categorie).toLowerCase() === 'rok');
    const onderkleur = delen.onder ? delen.onder.hex : '';
    const schoenkleur = delen.schoenen ? delen.schoenen.hex : '#e9e6df';
    const heeftJas = Boolean(delen.jas);
    const heeftBoven = Boolean(delen.jurk || delen.top);
    const langeMouw = heeftJas || /trui|vest|overhemd|bov|blouse/i.test(tekst(delen.top && delen.top.categorie));
    const extras = (delen.extra || []).map(e => e.soort);
    const s = [];

    // Achtergrond: een zacht vlak met een lichte gloed en een schaduw op de grond, zodat de pop
    // staat in plaats van zweeft.
    if (o.achtergrond !== false) {
      s.push(`<rect x="0" y="0" width="320" height="620" rx="28" fill="url(#${id}vlak)"/>`);
      s.push(`<ellipse cx="160" cy="270" rx="210" ry="230" fill="url(#${id}gloed)"/>`);
    }
    s.push(`<ellipse cx="160" cy="512" rx="86" ry="12" fill="rgba(88,74,62,.14)"/>`);
    s.push(`<ellipse cx="160" cy="508" rx="52" ry="6.5" fill="rgba(88,74,62,.10)"/>`);

    // Achterkant haar: één massa die achter het lijf langs tot over de schouders valt.
    s.push(`<g data-laag="haar-achter"><path d="M104,104 C100,52 126,28 160,28 C194,28 220,52 216,104 C226,148 232,196 230,232 C228,250 200,258 160,258 C120,258 92,250 90,232 C88,196 94,148 104,104 Z" fill="url(#${id}haar)" stroke="${rand}"/></g>`);

    // Benen: huid, komen onder de broek of rok uit.
    s.push(`<g data-laag="benen" fill="${POP.huid}" stroke="${rand}">`
      + `<path d="${M.beenL}"/><path d="${M.beenR}"/></g>`);

    // Schoenen: stevige sneakers met een dikke lichte zool en een teen die naar buiten wijst.
    const schoen = spiegel => `<g data-laag="schoenen" transform="translate(${spiegel ? 320 : 0},0) scale(${spiegel ? -1 : 1},1)">
      <path d="M118,462 C111,470 107,482 110,492 C113,499 122,503 134,503 L152,503 C155,494 155,478 153,462 C142,468 128,468 118,462 Z" fill="${schoenkleur}" stroke="${rand}"/>
      <path d="M110,490 C119,501 146,503 153,490 L156,499 C150,510 114,510 110,499 Z" fill="#f7f5f0" stroke="${rand}"/>
      <path d="M116,469 C128,475 142,475 152,469" stroke="${donkerder(schoenkleur, .22)}" stroke-width="2.6" fill="none"/>
      <path d="M113,482 C125,489 141,489 153,482" stroke="#cfc6b4" stroke-width="2.6" fill="none"/>
      <path d="M118,494 C129,499 143,499 153,494" stroke="${donkerder(schoenkleur, .16)}" stroke-width="2" fill="none"/>
      </g>`;
    s.push(schoen(false), schoen(true));

    // Broek of rok over de benen.
    if (delen.onder && !delen.jurk) {
      if (isRok) {
        s.push(`<g data-laag="rok">
          <path d="M118,258 C118,264 116,270 112,276 L98,404 C96,414 106,420 118,420 L202,420 C214,420 224,414 222,404 L208,276 C204,270 202,264 202,258 Z" fill="${onderkleur}" stroke="${rand}"/>
          <path d="M118,262 C140,274 180,274 202,262" stroke="${lichter(onderkleur, .3)}" stroke-width="7" fill="none" opacity=".8"/>
          <path d="M98,404 C126,418 194,418 222,404" stroke="${donkerder(onderkleur, .2)}" stroke-width="5" fill="none" opacity=".6"/>
          <path d="M138,278 C134,320 130,364 128,414" stroke="${donkerder(onderkleur, .16)}" stroke-width="3" fill="none" opacity=".7"/>
          <path d="M182,278 C186,320 190,364 192,414" stroke="${donkerder(onderkleur, .16)}" stroke-width="3" fill="none" opacity=".7"/>
        </g>`);
      } else {
        s.push(`<g data-laag="broek">
          <path d="M120,266 C120,300 127,336 130,364 C133,398 124,442 112,470 C110,478 116,482 124,482 L154,482 C156,442 156,400 156,364 C156,332 156,300 156,266 Z" fill="${onderkleur}" stroke="${rand}"/>
          <path d="M200,266 C200,300 193,336 190,364 C187,398 196,442 208,470 C210,478 204,482 196,482 L166,482 C164,442 164,400 164,364 C164,332 164,300 164,266 Z" fill="${onderkleur}" stroke="${rand}"/>
          <path d="M118,256 C140,268 180,268 202,256 L204,272 C180,284 140,284 116,272 Z" fill="${lichter(onderkleur, .16)}" stroke="${rand}"/>
          <circle cx="160" cy="266" r="3.6" fill="${lichter(onderkleur, .5)}" stroke="${rand}"/>
          <path d="M160,270 L160,300" stroke="${donkerder(onderkleur, .22)}" stroke-width="2.6" fill="none" opacity=".8"/>
          <path d="M126,282 C138,290 148,294 152,298" stroke="${donkerder(onderkleur, .18)}" stroke-width="2.6" fill="none"/>
          <path d="M194,282 C182,290 172,294 168,298" stroke="${donkerder(onderkleur, .18)}" stroke-width="2.6" fill="none"/>
          <path d="M130,362 C139,368 149,370 155,370" stroke="${donkerder(onderkleur, .12)}" stroke-width="2.4" fill="none" opacity=".7"/>
          <path d="M190,362 C181,368 171,370 165,370" stroke="${donkerder(onderkleur, .12)}" stroke-width="2.4" fill="none" opacity=".7"/>
          <path d="M112,474 C122,480 144,480 154,474" stroke="${donkerder(onderkleur, .3)}" stroke-width="4" fill="none"/>
          <path d="M208,474 C198,480 176,480 166,474" stroke="${donkerder(onderkleur, .3)}" stroke-width="4" fill="none"/>
          <path d="M134,286 C130,330 132,388 124,466" stroke="${lichter(onderkleur, .14)}" stroke-width="7" fill="none" opacity=".25"/>
          <path d="M186,286 C190,330 188,388 196,466" stroke="${lichter(onderkleur, .14)}" stroke-width="7" fill="none" opacity=".25"/>
        </g>`);
      }
    }

    // Nek: kort, zodat alleen het stukje tussen kin en kraag zichtbaar blijft.
    s.push(`<g data-laag="nek">
      <path d="M150,122 L170,122 L171,160 L149,160 Z" fill="${POP.huid}"/>
      <path d="M150,126 C155,133 165,133 170,126" stroke="${POP.huidSchaduw}" stroke-width="3" fill="none" opacity=".45"/>
    </g>`);

    // Armen (huid).
    s.push(`<path data-laag="arm" d="${M.armL}" stroke="${POP.huid}" stroke-width="19" stroke-linecap="round" fill="none"/>`);
    s.push(`<path data-laag="arm" d="${M.armR}" stroke="${POP.huid}" stroke-width="19" stroke-linecap="round" fill="none"/>`);

    // Bovenkleding of jurk.
    if (delen.jurk) {
      s.push(`<g data-laag="jurk">
        <path d="M110,170 C124,158 196,158 210,170 C212,196 208,214 204,232 C210,268 222,346 230,398 C232,408 224,414 212,414 L108,414 C96,414 88,408 90,398 C98,346 110,268 116,232 C112,214 108,196 110,170 Z" fill="${bovenkleur}" stroke="${rand}"/>
        <path d="M116,232 C138,244 182,244 204,232" stroke="${donkerder(bovenkleur, .24)}" stroke-width="5" fill="none" opacity=".6"/>
        <path d="M94,398 C124,412 196,412 226,398" stroke="${lichter(bovenkleur, .28)}" stroke-width="8" fill="none" opacity=".6"/>
        <path d="M138,166 C146,182 174,182 182,166 C174,176 146,176 138,166 Z" fill="${donkerder(bovenkleur, .14)}" stroke="${rand}"/>
        <path d="M120,196 C140,190 180,190 200,196" stroke="${lichter(bovenkleur, .2)}" stroke-width="4" fill="none" opacity=".55"/>
      </g>`);
    } else if (delen.top) {
      s.push(`<g data-laag="top">
        <path d="${M.romp}" fill="${bovenkleur}" stroke="${rand}"/>
        <path d="M140,156 C148,176 172,176 180,156 C172,168 148,168 140,156 Z" fill="${donkerder(bovenkleur, .16)}" stroke="${rand}"/>
        <path d="M112,258 C136,268 184,268 208,258" stroke="${donkerder(bovenkleur, .14)}" stroke-width="5" fill="none" opacity=".55"/>
        <path d="M146,172 C143,208 143,236 146,260" stroke="${donkerder(bovenkleur, .1)}" stroke-width="2.2" fill="none" opacity=".45"/>
        <path d="M154,172 C151,208 151,236 154,260" stroke="${donkerder(bovenkleur, .1)}" stroke-width="2.2" fill="none" opacity=".45"/>
        <path d="M166,172 C169,208 169,236 166,260" stroke="${donkerder(bovenkleur, .1)}" stroke-width="2.2" fill="none" opacity=".45"/>
        <path d="M174,172 C177,208 177,236 174,260" stroke="${donkerder(bovenkleur, .1)}" stroke-width="2.2" fill="none" opacity=".45"/>
        <path d="M124,214 C118,228 118,244 122,256" stroke="${lichter(bovenkleur, .16)}" stroke-width="6" fill="none" opacity=".4"/>
        <path d="M196,214 C202,228 202,244 198,256" stroke="${lichter(bovenkleur, .16)}" stroke-width="6" fill="none" opacity=".4"/>
      </g>`);
    } else {
      s.push(`<g data-laag="lijf"><path d="${M.romp}" fill="${POP.huid}" stroke="${rand}"/></g>`);
    }

    // Mouwen: kort bij een t-shirt, lang bij een trui of jas, met een manchet onderaan.
    if (heeftBoven) {
      const mouw = heeftJas ? jaskleur : bovenkleur;
      if (langeMouw) {
        s.push(`<g data-laag="mouw">
          <path d="M116,176 C110,208 107,248 105,290 C104,306 103,316 102,326" stroke="${mouw}" stroke-width="21" stroke-linecap="round" fill="none"/>
          <path d="M204,176 C210,208 213,248 215,290 C216,306 217,316 218,326" stroke="${mouw}" stroke-width="21" stroke-linecap="round" fill="none"/>
          <path d="M102,320 C102,325 102,329 102,332" stroke="${lichter(mouw, .28)}" stroke-width="22" stroke-linecap="round" fill="none"/>
          <path d="M218,320 C218,325 218,329 218,332" stroke="${lichter(mouw, .28)}" stroke-width="22" stroke-linecap="round" fill="none"/>
        </g>`);
      } else {
        s.push(`<g data-laag="mouw">
          <path d="M116,176 C110,198 108,216 110,232" stroke="${mouw}" stroke-width="21" stroke-linecap="round" fill="none"/>
          <path d="M204,176 C210,198 212,216 210,232" stroke="${mouw}" stroke-width="21" stroke-linecap="round" fill="none"/>
        </g>`);
      }
    }
    s.push(`<ellipse data-laag="hand" cx="${M.hand.xl}" cy="${M.hand.y}" rx="6.4" ry="8.4" fill="${POP.huid}" stroke="${rand}"/>`);
    s.push(`<ellipse data-laag="hand" cx="${M.hand.xr}" cy="${M.hand.y}" rx="6.4" ry="8.4" fill="${POP.huid}" stroke="${rand}"/>`);

    // De jas: een open fleece met een kraag, twee panden en een zachte rand.
    if (heeftJas) {
      const jasDonker = donkerder(jaskleur, .18);
      s.push(`<g data-laag="jas">`);
      s.push(`<g filter="url(#${id}vacht)">`);
      s.push(`<path d="M104,172 C98,164 104,152 118,148 L146,166 L148,258 C148,262 144,266 140,266 L118,268 C110,268 103,262 102,252 Z" fill="url(#${id}jas)" stroke="${rand}"/>`);
      s.push(`<path d="M216,172 C222,164 216,152 202,148 L174,166 L172,258 C172,262 176,266 180,266 L202,268 C210,268 217,262 218,252 Z" fill="url(#${id}jas)" stroke="${rand}"/>`);
      s.push(`<path d="M120,156 C132,140 188,140 200,156 C192,174 178,184 160,184 C142,184 128,174 120,156 Z" fill="${jaskleur}" stroke="${rand}"/>`);
      s.push(`</g>`);
      s.push(`<path d="M128,154 C142,168 178,168 192,154" stroke="${lichter(jaskleur, .22)}" stroke-width="3" fill="none"/>`);
      s.push(`<path d="M148,172 L148,262" stroke="${jasDonker}" stroke-width="2.4" fill="none" opacity=".8"/>`);
      s.push(`<path d="M172,172 L172,262" stroke="${jasDonker}" stroke-width="2.4" fill="none" opacity=".8"/>`);
      s.push(`<circle cx="160" cy="190" r="3.2" fill="${lichter(jaskleur, .6)}" stroke="${rand}"/>`);
      s.push(`<path d="M160,194 L160,208" stroke="${lichter(jaskleur, .6)}" stroke-width="2.4"/>`);
      s.push(`<path d="M112,224 L130,228" stroke="${jasDonker}" stroke-width="4" fill="none" stroke-linecap="round"/>`);
      s.push(`<path d="M208,224 L190,228" stroke="${jasDonker}" stroke-width="4" fill="none" stroke-linecap="round"/>`);
      s.push(`<path d="M104,256 C112,264 134,266 142,264" stroke="${jasDonker}" stroke-width="4" fill="none" opacity=".8"/>`);
      s.push(`<path d="M216,256 C208,264 186,266 178,264" stroke="${jasDonker}" stroke-width="4" fill="none" opacity=".8"/>`);
      s.push(`</g>`);
    }

    // Hoofd (de nek staat al eerder in de tekening, zodat de kraag eroverheen valt).
    // Oren achter het haar langs.
    s.push(`<ellipse cx="126" cy="104" rx="6" ry="9" fill="${POP.huid}" stroke="${rand}"/>`);
    s.push(`<ellipse cx="194" cy="104" rx="6" ry="9" fill="${POP.huid}" stroke="${rand}"/>`);
    s.push(`<ellipse data-laag="hoofd" cx="${M.kop.x}" cy="${M.kop.y}" rx="${M.kop.rx}" ry="${M.kop.ry}" fill="url(#${id}huid)" stroke="${rand}"/>`);

    // Gezicht: grote blauwe ogen, dunne wenkbrauwen, een klein neusje en een open glimlach.
    s.push(`<g data-laag="gezicht">
      <ellipse cx="140" cy="96" rx="11.5" ry="12.5" fill="#fdfbf7" stroke="${rand}"/>
      <ellipse cx="180" cy="96" rx="11.5" ry="12.5" fill="#fdfbf7" stroke="${rand}"/>
      <circle cx="140" cy="97" r="8.4" fill="${POP.oog}"/>
      <circle cx="180" cy="97" r="8.4" fill="${POP.oog}"/>
      <circle cx="140" cy="97" r="8.4" fill="none" stroke="${POP.oogRing}" stroke-width="1.4"/>
      <circle cx="180" cy="97" r="8.4" fill="none" stroke="${POP.oogRing}" stroke-width="1.4"/>
      <circle cx="140" cy="98" r="3.8" fill="#22303f"/>
      <circle cx="180" cy="98" r="3.8" fill="#22303f"/>
      <circle cx="137" cy="93.5" r="2.6" fill="#ffffff" opacity=".95"/>
      <circle cx="177" cy="93.5" r="2.6" fill="#ffffff" opacity=".95"/>
      <path d="M129,89 C134,84 146,83 151,88" stroke="#4a3a2c" stroke-width="2.6" fill="none" stroke-linecap="round"/>
      <path d="M169,88 C174,83 186,84 191,89" stroke="#4a3a2c" stroke-width="2.6" fill="none" stroke-linecap="round"/>
      <path d="M151,86 C153,83 154,81 154,79" stroke="#4a3a2c" stroke-width="2" fill="none" stroke-linecap="round"/>
      <path d="M169,86 C167,83 166,81 166,79" stroke="#4a3a2c" stroke-width="2" fill="none" stroke-linecap="round"/>
      <path d="M131,76 C138,70 148,70 155,75" stroke="#c1914c" stroke-width="2.4" fill="none" stroke-linecap="round"/>
      <path d="M165,75 C172,70 182,70 189,76" stroke="#c1914c" stroke-width="2.4" fill="none" stroke-linecap="round"/>
      <path d="M158,110 C161,116 161,119 157,120" stroke="${POP.huidSchaduw}" stroke-width="2.8" fill="none" stroke-linecap="round" opacity=".9"/>
      <path d="M147,124 C152,136 168,136 173,124 C168,130 152,130 147,124 Z" fill="#c0656d"/>
      <path d="M149,124.5 C154,129 166,129 171,124.5 C166,127 154,127 149,124.5 Z" fill="#fdfbf7"/>
      <path d="M148,121.5 C153,126 167,126 172,121.5" stroke="#a8545c" stroke-width="1.6" fill="none" stroke-linecap="round" opacity=".7"/>
      <ellipse cx="130" cy="112" rx="9" ry="5" fill="#f08f8f" opacity=".22"/>
      <ellipse cx="190" cy="112" rx="9" ry="5" fill="#ef8f8f" opacity=".22"/>
    </g>`);

    // Haar: een scheiding bovenop, met lokken die langs het gezicht voor de schouders vallen.
    s.push(`<g data-laag="haar-voor">
      <path d="M104,108 C100,56 126,30 160,30 C194,30 220,56 216,108 C205,92 191,84 178,86 C169,76 151,76 142,86 C129,84 115,92 104,108 Z" fill="url(#${id}haar)" stroke="${rand}"/>
      <path d="M106,78 C101,116 100,158 102,198 C103,214 106,228 112,234 C118,238 124,231 123,220 C121,188 118,152 117,120 C116,102 111,86 109,80 Z" fill="url(#${id}haar)" stroke="${rand}"/>
      <path d="M214,78 C219,116 220,158 218,198 C217,214 214,228 208,234 C202,238 196,231 197,220 C199,188 202,152 203,120 C204,102 209,86 211,80 Z" fill="url(#${id}haar)" stroke="${rand}"/>
      <path d="M115,120 C112,158 110,196 112,222" stroke="${lichter(POP.haar, .3)}" stroke-width="4" fill="none" opacity=".42"/>
      <path d="M205,120 C208,158 210,196 208,222" stroke="${lichter(POP.haar, .3)}" stroke-width="4" fill="none" opacity=".42"/>
      <path d="M168,34 C160,48 152,66 148,84" stroke="${POP.haarDonker}" stroke-width="3" fill="none" opacity=".45"/>
      <path d="M124,60 C142,42 180,42 198,62" stroke="${lichter(POP.haar, .35)}" stroke-width="5" fill="none" opacity=".45"/>
      <path d="M134,86 C142,74 178,74 186,86" stroke="${POP.haarDonker}" stroke-width="2.6" fill="none" opacity=".3"/>
    </g>`);

    // Accessoires uit het advies: hun eigen vorm en kleur.
    for (const a of delen.accessoires) {
      const soort = accessoireSoort(a.naam), k = a.hex;
      if (soort === 'hals') {
        s.push(`<g data-laag="accessoire-hals">
          <path d="M138,158 C148,170 172,170 182,158 L184,178 C170,190 150,190 136,178 Z" fill="${k}" stroke="${rand}"/>
          <path d="M180,176 C188,196 190,216 186,232 L172,228 C175,210 175,194 170,178 Z" fill="${lichter(k, .14)}" stroke="${rand}"/>
          <path d="M144,166 C154,176 168,176 178,166" stroke="${lichter(k, .3)}" stroke-width="3" fill="none" opacity=".55"/>
        </g>`);
      } else if (soort === 'hoofd') {
        s.push(`<g data-laag="muts">
          <path d="M102,84 C102,36 128,18 160,18 C192,18 218,36 218,84 C198,70 122,70 102,84 Z" fill="${k}" stroke="${rand}"/>
          <path d="M100,76 C124,62 196,62 220,76 L222,94 C196,78 124,78 98,94 Z" fill="${lichter(k, .16)}" stroke="${rand}"/>
          <circle cx="160" cy="12" r="10" fill="${lichter(k, .16)}" stroke="${rand}"/>
          <path d="M120,54 C140,36 180,36 200,54" stroke="${lichter(k, .3)}" stroke-width="4" fill="none" opacity=".5"/>
        </g>`);
      } else if (soort === 'riem') {
        s.push(`<g data-laag="riem">
          <path d="M116,252 C140,264 180,264 204,252 L206,268 C180,280 140,280 114,268 Z" fill="${k}" stroke="${rand}"/>
          <rect x="152" y="258" width="16" height="12" rx="3" fill="${lichter(k, .35)}" stroke="${rand}"/>
        </g>`);
      } else if (soort === 'tas') {
        s.push(`<g data-laag="tas">
          <path d="M214,252 C222,244 240,244 248,252 L252,300 C252,306 246,310 240,310 L222,310 C216,310 210,306 210,300 Z" fill="${k}" stroke="${rand}"/>
          <path d="M220,252 C224,234 238,234 242,252" stroke="${lichter(k, .3)}" stroke-width="4" fill="none"/>
          <path d="M214,276 L248,276" stroke="${lichter(k, .2)}" stroke-width="3" fill="none" opacity=".7"/>
        </g>`);
      } else if (soort === 'handen') {
        s.push(`<g data-laag="wanten">
          <ellipse cx="${M.hand.xl}" cy="${M.hand.y}" rx="11" ry="13" fill="${k}" stroke="${rand}"/>
          <ellipse cx="${M.hand.xr}" cy="${M.hand.y}" rx="11" ry="13" fill="${k}" stroke="${rand}"/>
          <path d="M94,330 C96,326 104,326 106,330" stroke="${lichter(k, .35)}" stroke-width="3" fill="none"/>
          <path d="M214,330 C216,326 224,326 226,330" stroke="${lichter(k, .35)}" stroke-width="3" fill="none"/>
        </g>`);
      } else if (soort === 'bril') {
        s.push(`<g data-laag="bril" fill="${lichter(k, .6)}" stroke="${k}" stroke-width="3" opacity=".6">
          <rect x="124" y="84" width="32" height="26" rx="8"/><rect x="164" y="84" width="32" height="26" rx="8"/>
          <path d="M156,96 L164,96" fill="none"/>
        </g>`);
      }
    }

    // Extra's door het weer: muts, das en wanten.
    if (extras.includes('muts')) {
      s.push(`<g data-laag="muts">
        <path d="M102,84 C102,36 128,18 160,18 C192,18 218,36 218,84 C198,70 122,70 102,84 Z" fill="#b4544f" stroke="${rand}"/>
        <path d="M100,76 C124,62 196,62 220,76 L222,94 C196,78 124,78 98,94 Z" fill="#c96b64" stroke="${rand}"/>
        <circle cx="160" cy="12" r="10" fill="#c96b64" stroke="${rand}"/>
      </g>`);
    }
    if (extras.includes('das')) {
      s.push(`<g data-laag="das">
        <path d="M138,158 C148,170 172,170 182,158 L184,180 C170,192 150,192 136,180 Z" fill="#5f7ea6" stroke="${rand}"/>
        <path d="M180,178 C188,198 190,218 186,234 L172,230 C175,212 175,196 170,180 Z" fill="#6d8cb4" stroke="${rand}"/>
      </g>`);
    }
    if (extras.includes('wanten')) {
      s.push(`<g data-laag="wanten">
        <ellipse cx="${M.hand.xl}" cy="${M.hand.y}" rx="11" ry="13" fill="#5f7ea6" stroke="${rand}"/>
        <ellipse cx="${M.hand.xr}" cy="${M.hand.y}" rx="11" ry="13" fill="#5f7ea6" stroke="${rand}"/>
        <path d="M94,330 C96,326 104,326 106,330" stroke="#a8bdd6" stroke-width="3" fill="none"/>
        <path d="M214,330 C216,326 224,326 226,330" stroke="#a8bdd6" stroke-width="3" fill="none"/>
      </g>`);
    }

    const defs = `<defs>
      <linearGradient id="${id}vlak" x1="0" y1="0" x2="0.3" y2="1">
        <stop offset="0" stop-color="${POP.achtergrond[0]}"/><stop offset="1" stop-color="${POP.achtergrond[1]}"/>
      </linearGradient>
      <radialGradient id="${id}gloed" cx="0.5" cy="0.3" r="0.62">
        <stop offset="0" stop-color="#fffaf1" stop-opacity=".9"/><stop offset="1" stop-color="#fffaf1" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="${id}huid" cx="0.4" cy="0.3" r="0.8">
        <stop offset="0" stop-color="${lichter(POP.huid, .34)}"/><stop offset=".72" stop-color="${POP.huid}"/><stop offset="1" stop-color="${donkerder(POP.huid, .07)}"/>
      </radialGradient>
      <linearGradient id="${id}haar" x1="0.2" y1="0" x2="0.7" y2="1">
        <stop offset="0" stop-color="${lichter(POP.haar, .26)}"/><stop offset=".5" stop-color="${POP.haar}"/><stop offset="1" stop-color="${POP.haarDonker}"/>
      </linearGradient>
      <linearGradient id="${id}jas" x1="0.1" y1="0" x2="0.6" y2="1">
        <stop offset="0" stop-color="${lichter(jaskleur || '#33456b', .26)}"/><stop offset="1" stop-color="${donkerder(jaskleur || '#33456b', .16)}"/>
      </linearGradient>
      <filter id="${id}vacht" x="-15%" y="-15%" width="130%" height="130%">
        <feTurbulence type="fractalNoise" baseFrequency="1.4" numOctaves="2" seed="11" result="ruis"/>
        <feDisplacementMap in="SourceGraphic" in2="ruis" scale="2.6" xChannelSelector="R" yChannelSelector="G"/>
      </filter>
    </defs>`;

    return `<svg class="pop" viewBox="0 0 320 620" role="img" aria-label="De pop met het kledingadvies aan" xmlns="http://www.w3.org/2000/svg">${defs}${s.join('')}</svg>`;
  }

  return { LAAG_VAN_CATEGORIE, TERUGVAL, POP, kleurVan, accessoireSoort, delenVanAdvies, lijstVanDelen, popSVG };
});
