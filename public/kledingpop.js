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
// ---------------------------------------------------------------------------
  // Tekenen
  // ---------------------------------------------------------------------------
  // De maten komen uit de foto die Tom stuurde: een meisje van ruim zes hoofden hoog, smalle
  // schouders, lang blond haar dat langs het gezicht voor de schouders valt, een open fleecejas
  // tot op de heup, een spijkerbroek die vanaf de knie wijd uitloopt en stevige sneakers.
  // Eén tabel met ankers, zodat kleding en lijf altijd op elkaar passen.
  const P = {
    kruin: 24,            // bovenkant van het haar
    kop: { cx: 160, cy: 74, rx: 33, ry: 41 },   // kin op 115
    nek: { top: 104, bot: 140, half: 11 },
    schouder: 148, halfSchouder: 68,
    taille: 240, halfTaille: 48,
    heup: 272, halfHeup: 44,
    knie: 376, zoom: 468, enkel: 470, grond: 512,
    oog: { y: 78, links: 146, rechts: 174, rx: 10, ry: 11 },
    mond: 104,
    hand: { y: 330, xl: 102, xr: 218, rx: 6.4, ry: 8.4 },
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

    // Achtergrond: zacht vlak met een lichte gloed en een schaduw op de grond, zodat de pop staat.
    if (o.achtergrond !== false) {
      s.push(`<rect x="0" y="0" width="320" height="620" rx="28" fill="url(#${id}vlak)"/>`);
      s.push(`<ellipse cx="160" cy="280" rx="210" ry="240" fill="url(#${id}gloed)"/>`);
    }
    s.push(`<ellipse cx="160" cy="${P.grond}" rx="80" ry="11" fill="rgba(88,74,62,.14)"/>`);
    s.push(`<ellipse cx="160" cy="${P.grond - 4}" rx="48" ry="6" fill="rgba(88,74,62,.10)"/>`);

    // Achterkant haar: één dichte massa die achter het lijf langs tot over de schouders valt.
    s.push(`<g data-laag="haar-achter"><path d="M96,100 C92,46 126,${P.kruin} 160,${P.kruin} C194,${P.kruin} 228,46 224,100 C232,150 236,200 234,240 C232,258 196,266 160,266 C124,266 88,258 86,240 C84,200 88,150 96,100 Z" fill="url(#${id}haar)" stroke="${rand}"/></g>`);

    // Benen: huid, komen onder de broek of rok uit.
    s.push(`<g data-laag="benen" fill="${POP.huid}" stroke="${rand}">`
      + `<path d="M140,${P.heup} C138,330 140,400 138,470 L156,470 C156,400 156,330 156,${P.heup} Z"/>`
      + `<path d="M180,${P.heup} C182,330 180,400 182,470 L164,470 C164,400 164,330 164,${P.heup} Z"/>`
      + `</g>`);

    // Schoenen: stevige sneakers met een dikke lichte zool en een teen die naar buiten wijst.
    const schoen = spiegel => `<g data-laag="schoenen" transform="translate(${spiegel ? 320 : 0},0) scale(${spiegel ? -1 : 1},1)">
      <path d="M126,464 C120,472 115,484 118,493 C121,500 130,503 142,503 L156,503 C158,494 158,478 156,464 C146,471 134,471 126,464 Z" fill="${schoenkleur}" stroke="${rand}"/>
      <path d="M116,490 C125,500 152,502 158,490 L160,499 C154,509 120,509 116,499 Z" fill="#f7f5f0" stroke="${rand}"/>
      <path d="M122,471 C133,477 146,477 156,471" stroke="${donkerder(schoenkleur, .22)}" stroke-width="2.6" fill="none"/>
      <path d="M119,482 C131,489 148,489 157,482" stroke="#cfc6b4" stroke-width="2.6" fill="none"/>
      <path d="M122,494 C133,499 147,499 157,494" stroke="${donkerder(schoenkleur, .16)}" stroke-width="2" fill="none"/>
      </g>`;
    s.push(schoen(false), schoen(true));

    // Broek of rok over de benen.
    if (delen.onder && !delen.jurk) {
      if (isRok) {
        s.push(`<g data-laag="rok">
          <path d="M116,262 C116,268 114,272 110,278 L98,392 C96,402 106,408 118,408 L202,408 C214,408 224,402 222,392 L210,278 C206,272 204,268 204,262 Z" fill="${onderkleur}" stroke="${rand}"/>
          <path d="M116,266 C138,278 182,278 204,266" stroke="${lichter(onderkleur, .3)}" stroke-width="7" fill="none" opacity=".8"/>
          <path d="M98,392 C126,406 194,406 222,392" stroke="${donkerder(onderkleur, .2)}" stroke-width="5" fill="none" opacity=".6"/>
          <path d="M136,282 C132,324 128,366 126,402" stroke="${donkerder(onderkleur, .16)}" stroke-width="3" fill="none" opacity=".7"/>
          <path d="M184,282 C188,324 192,366 194,402" stroke="${donkerder(onderkleur, .16)}" stroke-width="3" fill="none" opacity=".7"/>
        </g>`);
      } else {
        s.push(`<g data-laag="broek">
          <path d="M116,272 C117,306 123,342 127,376 C130,412 124,450 114,470 C112,478 118,482 126,482 L157,482 C158,442 158,404 158,376 C158,338 158,306 158,272 Z" fill="${onderkleur}" stroke="${rand}"/>
          <path d="M204,272 C203,306 197,342 193,376 C190,412 196,450 206,470 C208,478 202,482 194,482 L163,482 C162,442 162,404 162,376 C162,338 162,306 162,272 Z" fill="${onderkleur}" stroke="${rand}"/>
          <path d="M112,262 C136,274 184,274 208,262 L210,278 C184,290 136,290 110,278 Z" fill="${lichter(onderkleur, .16)}" stroke="${rand}"/>
          <circle cx="160" cy="270" r="3.4" fill="${lichter(onderkleur, .5)}" stroke="${rand}"/>
          <path d="M160,274 L160,302" stroke="${donkerder(onderkleur, .22)}" stroke-width="2.6" fill="none" opacity=".8"/>
          <path d="M124,286 C136,294 145,300 149,304" stroke="${donkerder(onderkleur, .18)}" stroke-width="2.6" fill="none"/>
          <path d="M196,286 C184,294 175,300 171,304" stroke="${donkerder(onderkleur, .18)}" stroke-width="2.6" fill="none"/>
          <path d="M131,372 C141,378 152,380 158,380" stroke="${donkerder(onderkleur, .12)}" stroke-width="2.4" fill="none" opacity=".7"/>
          <path d="M189,372 C179,378 168,380 162,380" stroke="${donkerder(onderkleur, .12)}" stroke-width="2.4" fill="none" opacity=".7"/>
          <path d="M114,474 C124,480 148,480 157,474" stroke="${donkerder(onderkleur, .3)}" stroke-width="4" fill="none"/>
          <path d="M206,474 C196,480 172,480 163,474" stroke="${donkerder(onderkleur, .3)}" stroke-width="4" fill="none"/>
          <path d="M130,290 C126,334 128,392 120,468" stroke="${lichter(onderkleur, .14)}" stroke-width="7" fill="none" opacity=".25"/>
          <path d="M190,290 C194,334 192,392 200,468" stroke="${lichter(onderkleur, .14)}" stroke-width="7" fill="none" opacity=".25"/>
        </g>`);
      }
    }

    // Nek: kort, zodat alleen het stukje tussen kin en kraag zichtbaar blijft. Staat vóór de
    // kleding, zodat de kraag en de trui er netjes overheen vallen.
    s.push(`<g data-laag="nek">
      <path d="M150,${P.nek.top} L170,${P.nek.top} L171,${P.nek.bot} L149,${P.nek.bot} Z" fill="${POP.huid}"/>
      <path d="M148,116 C153,123 167,123 172,116" stroke="${POP.huidSchaduw}" stroke-width="3" fill="none" opacity=".45"/>
    </g>`);

    // Armen (huid).
    s.push(`<path data-laag="arm" d="M112,${P.schouder + 4} C106,192 104,244 103,296 C102,312 102,322 102,326" stroke="${POP.huid}" stroke-width="19" stroke-linecap="round" fill="none"/>`);
    s.push(`<path data-laag="arm" d="M208,${P.schouder + 4} C214,192 216,244 217,296 C218,312 218,322 218,326" stroke="${POP.huid}" stroke-width="19" stroke-linecap="round" fill="none"/>`);

    // Bovenkleding of jurk.
    if (delen.jurk) {
      s.push(`<g data-laag="jurk">
        <path d="M106,152 C120,140 200,140 214,152 C216,180 212,212 208,232 C214,268 226,346 234,398 C236,408 228,414 216,414 L104,414 C92,414 84,408 86,398 C94,346 106,268 112,232 C108,212 104,180 106,152 Z" fill="${bovenkleur}" stroke="${rand}"/>
        <path d="M112,232 C132,244 188,244 208,232" stroke="${donkerder(bovenkleur, .24)}" stroke-width="5" fill="none" opacity=".6"/>
        <path d="M90,398 C118,412 202,412 230,398" stroke="${lichter(bovenkleur, .28)}" stroke-width="8" fill="none" opacity=".6"/>
        <path d="M140,150 C147,166 173,166 180,150 C173,160 147,160 140,150 Z" fill="${donkerder(bovenkleur, .14)}" stroke="${rand}"/>
        <path d="M118,182 C144,176 176,176 202,182" stroke="${lichter(bovenkleur, .2)}" stroke-width="4" fill="none" opacity=".55"/>
      </g>`);
    } else if (delen.top) {
      s.push(`<g data-laag="top">
        <path d="M104,150 C118,138 202,138 216,150 C218,180 214,212 210,232 C214,248 216,260 214,270 L106,270 C104,260 106,248 110,232 C106,212 102,180 104,150 Z" fill="${bovenkleur}" stroke="${rand}"/>
        <path d="M138,132 C146,156 174,156 182,132 C174,146 146,146 138,132 Z" fill="${donkerder(bovenkleur, .16)}" stroke="${rand}"/>
        <path d="M112,262 C140,274 180,274 208,262" stroke="${donkerder(bovenkleur, .14)}" stroke-width="5" fill="none" opacity=".55"/>
        <path d="M143,168 C140,204 140,236 143,264" stroke="${donkerder(bovenkleur, .1)}" stroke-width="2.2" fill="none" opacity=".45"/>
        <path d="M152,168 C149,204 149,236 152,264" stroke="${donkerder(bovenkleur, .1)}" stroke-width="2.2" fill="none" opacity=".45"/>
        <path d="M168,168 C171,204 171,236 168,264" stroke="${donkerder(bovenkleur, .1)}" stroke-width="2.2" fill="none" opacity=".45"/>
        <path d="M177,168 C180,204 180,236 177,264" stroke="${donkerder(bovenkleur, .1)}" stroke-width="2.2" fill="none" opacity=".45"/>
        <path d="M116,200 C110,216 110,236 114,258" stroke="${lichter(bovenkleur, .16)}" stroke-width="6" fill="none" opacity=".4"/>
        <path d="M204,200 C210,216 210,236 206,258" stroke="${lichter(bovenkleur, .16)}" stroke-width="6" fill="none" opacity=".4"/>
      </g>`);
    } else {
      s.push(`<g data-laag="lijf"><path d="M104,150 C118,138 202,138 216,150 C218,180 214,212 210,232 C214,248 216,260 214,270 L106,270 C104,260 106,248 110,232 C106,212 102,180 104,150 Z" fill="${POP.huid}" stroke="${rand}"/></g>`);
    }

    // Mouwen: kort bij een t-shirt, lang bij een trui of jas, met een manchet onderaan.
    if (heeftBoven) {
      const mouw = heeftJas ? jaskleur : bovenkleur;
      if (langeMouw) {
        s.push(`<g data-laag="mouw">
          <path d="M112,154 C106,192 104,244 103,294 C102,310 102,320 102,324" stroke="${mouw}" stroke-width="22" stroke-linecap="round" fill="none"/>
          <path d="M208,154 C214,192 216,244 217,294 C218,310 218,320 218,324" stroke="${mouw}" stroke-width="22" stroke-linecap="round" fill="none"/>
          <path d="M102,318 C102,323 102,326 102,329" stroke="${lichter(mouw, .28)}" stroke-width="23" stroke-linecap="round" fill="none"/>
          <path d="M218,318 C218,323 218,326 218,329" stroke="${lichter(mouw, .28)}" stroke-width="23" stroke-linecap="round" fill="none"/>
        </g>`);
      } else {
        s.push(`<g data-laag="mouw">
          <path d="M112,154 C107,176 106,196 108,214" stroke="${mouw}" stroke-width="22" stroke-linecap="round" fill="none"/>
          <path d="M208,154 C213,176 214,196 212,214" stroke="${mouw}" stroke-width="22" stroke-linecap="round" fill="none"/>
        </g>`);
      }
    }
    s.push(`<ellipse data-laag="hand" cx="${P.hand.xl}" cy="${P.hand.y}" rx="${P.hand.rx}" ry="${P.hand.ry}" fill="${POP.huid}" stroke="${rand}"/>`);
    s.push(`<ellipse data-laag="hand" cx="${P.hand.xr}" cy="${P.hand.y}" rx="${P.hand.rx}" ry="${P.hand.ry}" fill="${POP.huid}" stroke="${rand}"/>`);

    // De jas: een open fleece tot op de heup, met een kraag in de jaskleur.
    if (heeftJas) {
      const jasDonker = donkerder(jaskleur, .18);
      s.push(`<g data-laag="jas">`);
      s.push(`<g filter="url(#${id}vacht)">`);
      s.push(`<path d="M102,160 C96,150 102,140 114,136 L140,152 L142,264 C142,268 138,272 134,272 L114,274 C106,274 100,268 99,258 Z" fill="url(#${id}jas)" stroke="${rand}"/>`);
      s.push(`<path d="M218,160 C224,150 218,140 206,136 L180,152 L178,264 C178,268 182,272 186,272 L206,274 C214,274 220,268 221,258 Z" fill="url(#${id}jas)" stroke="${rand}"/>`);
      s.push(`<path d="M120,138 C130,124 190,124 200,138 C193,152 184,160 160,160 C136,160 127,152 120,138 Z" fill="${jaskleur}" stroke="${rand}"/>`);
      s.push(`</g>`);
      s.push(`<path d="M128,136 C138,146 182,146 192,136" stroke="${lichter(jaskleur, .22)}" stroke-width="3" fill="none"/>`);
      s.push(`<path d="M142,158 L142,268" stroke="${jasDonker}" stroke-width="2.4" fill="none" opacity=".8"/>`);
      s.push(`<path d="M178,158 L178,268" stroke="${jasDonker}" stroke-width="2.4" fill="none" opacity=".8"/>`);
      s.push(`<circle cx="160" cy="172" r="3.2" fill="${lichter(jaskleur, .6)}" stroke="${rand}"/>`);
      s.push(`<path d="M160,176 L160,190" stroke="${lichter(jaskleur, .6)}" stroke-width="2.4"/>`);
      s.push(`<path d="M108,230 L128,234" stroke="${jasDonker}" stroke-width="4" fill="none" stroke-linecap="round"/>`);
      s.push(`<path d="M212,230 L192,234" stroke="${jasDonker}" stroke-width="4" fill="none" stroke-linecap="round"/>`);
      s.push(`<path d="M102,262 C111,270 132,272 140,270" stroke="${jasDonker}" stroke-width="4" fill="none" opacity=".8"/>`);
      s.push(`<path d="M218,262 C209,270 188,272 180,270" stroke="${jasDonker}" stroke-width="4" fill="none" opacity=".8"/>`);
      s.push(`</g>`);
    }

    // Oren achter het haar langs, en het hoofd.
    s.push(`<ellipse cx="130" cy="86" rx="5.5" ry="8" fill="${POP.huid}" stroke="${rand}"/>`);
    s.push(`<ellipse cx="190" cy="86" rx="5.5" ry="8" fill="${POP.huid}" stroke="${rand}"/>`);
    s.push(`<ellipse data-laag="hoofd" cx="${P.kop.cx}" cy="${P.kop.cy}" rx="${P.kop.rx}" ry="${P.kop.ry}" fill="url(#${id}huid)" stroke="${rand}"/>`);

    // Gezicht: grote blauwe ogen, dunne wenkbrauwen, een klein neusje en een open glimlach.
    s.push(`<g data-laag="gezicht">
      <ellipse cx="${P.oog.links}" cy="${P.oog.y}" rx="${P.oog.rx}" ry="${P.oog.ry}" fill="#fdfbf7" stroke="${rand}"/>
      <ellipse cx="${P.oog.rechts}" cy="${P.oog.y}" rx="${P.oog.rx}" ry="${P.oog.ry}" fill="#fdfbf7" stroke="${rand}"/>
      <circle cx="${P.oog.links}" cy="${P.oog.y + 1}" r="7" fill="${POP.oog}"/>
      <circle cx="${P.oog.rechts}" cy="${P.oog.y + 1}" r="7" fill="${POP.oog}"/>
      <circle cx="${P.oog.links}" cy="${P.oog.y + 1}" r="7" fill="none" stroke="${POP.oogRing}" stroke-width="1.3"/>
      <circle cx="${P.oog.rechts}" cy="${P.oog.y + 1}" r="7" fill="none" stroke="${POP.oogRing}" stroke-width="1.3"/>
      <circle cx="${P.oog.links}" cy="${P.oog.y + 1.5}" r="3.2" fill="#22303f"/>
      <circle cx="${P.oog.rechts}" cy="${P.oog.y + 1.5}" r="3.2" fill="#22303f"/>
      <circle cx="${P.oog.links - 2.4}" cy="${P.oog.y - 2.4}" r="2.2" fill="#ffffff" opacity=".95"/>
      <circle cx="${P.oog.rechts - 2.4}" cy="${P.oog.y - 2.4}" r="2.2" fill="#ffffff" opacity=".95"/>
      <path d="M138,74 C143,70 152,69 157,73" stroke="#4a3a2c" stroke-width="2.4" fill="none" stroke-linecap="round"/>
      <path d="M163,73 C168,69 177,70 182,74" stroke="#4a3a2c" stroke-width="2.4" fill="none" stroke-linecap="round"/>
      <path d="M157,72 C159,69 160,67 160,65" stroke="#4a3a2c" stroke-width="1.8" fill="none" stroke-linecap="round"/>
      <path d="M163,72 C161,69 160,67 160,65" stroke="#4a3a2c" stroke-width="1.8" fill="none" stroke-linecap="round"/>
      <path d="M139,62 C145,57 153,57 158,61" stroke="#c1914c" stroke-width="2.2" fill="none" stroke-linecap="round"/>
      <path d="M162,61 C167,57 175,57 181,62" stroke="#c1914c" stroke-width="2.2" fill="none" stroke-linecap="round"/>
      <path d="M158,90 C160,95 160,97 157,98" stroke="${POP.huidSchaduw}" stroke-width="2.6" fill="none" stroke-linecap="round" opacity=".9"/>
      <path d="M148,103 C153,114 167,114 172,103 C167,109 153,109 148,103 Z" fill="#c0656d"/>
      <path d="M150,103.5 C155,107 165,107 170,103.5 C165,106 155,106 150,103.5 Z" fill="#fdfbf7"/>
      <path d="M149,101 C154,105 166,105 171,101" stroke="#a8545c" stroke-width="1.4" fill="none" stroke-linecap="round" opacity=".7"/>
      <ellipse cx="132" cy="94" rx="7.5" ry="4.4" fill="#f08f8f" opacity=".22"/>
      <ellipse cx="188" cy="94" rx="7.5" ry="4.4" fill="#ef8f8f" opacity=".22"/>
    </g>`);

    // Haar: een scheiding bovenop, met lokken die langs het gezicht voor de schouders vallen.
    s.push(`<g data-laag="haar-voor">
      <path d="M96,104 C92,46 126,${P.kruin} 160,${P.kruin} C194,${P.kruin} 228,46 224,104 C214,88 200,80 188,82 C180,72 140,72 132,82 C120,80 106,88 96,104 Z" fill="url(#${id}haar)" stroke="${rand}"/>
      <path d="M108,74 C104,112 104,152 106,186 C107,200 110,210 116,214 C121,217 126,212 125,202 C123,174 121,144 120,116 C119,100 114,84 112,76 Z" fill="url(#${id}haar)" stroke="${rand}"/>
      <path d="M212,74 C216,112 216,152 214,186 C213,200 210,210 204,214 C199,217 194,212 195,202 C197,174 199,144 200,116 C201,100 206,84 208,76 Z" fill="url(#${id}haar)" stroke="${rand}"/>
      <path d="M112,112 C110,148 110,184 112,206" stroke="${lichter(POP.haar, .3)}" stroke-width="3.4" fill="none" opacity=".42"/>
      <path d="M208,112 C210,148 210,184 208,206" stroke="${lichter(POP.haar, .3)}" stroke-width="3.4" fill="none" opacity=".42"/>
      <path d="M168,30 C160,44 152,60 148,76" stroke="${POP.haarDonker}" stroke-width="2.8" fill="none" opacity=".45"/>
      <path d="M118,54 C136,38 184,38 202,56" stroke="${lichter(POP.haar, .35)}" stroke-width="4.5" fill="none" opacity=".45"/>
      <path d="M130,82 C140,72 180,72 190,82" stroke="${POP.haarDonker}" stroke-width="2.4" fill="none" opacity=".3"/>
    </g>`);

    // Accessoires uit het advies: hun eigen vorm en kleur.
    for (const a of delen.accessoires) {
      const soort = accessoireSoort(a.naam), k = a.hex;
      if (soort === 'hals') {
        s.push(`<g data-laag="accessoire-hals">
          <path d="M134,152 C144,164 176,164 186,152 L188,172 C176,184 144,184 132,172 Z" fill="${k}" stroke="${rand}"/>
          <path d="M184,170 C192,190 194,210 190,226 L176,222 C179,204 179,188 174,172 Z" fill="${lichter(k, .14)}" stroke="${rand}"/>
          <path d="M140,160 C152,170 168,170 180,160" stroke="${lichter(k, .3)}" stroke-width="3" fill="none" opacity=".55"/>
        </g>`);
      } else if (soort === 'hoofd') {
        s.push(`<g data-laag="muts">
          <path d="M98,84 C98,38 126,20 160,20 C194,20 222,38 222,84 C202,70 118,70 98,84 Z" fill="${k}" stroke="${rand}"/>
          <path d="M96,76 C122,62 198,62 224,76 L226,94 C198,78 122,78 94,94 Z" fill="${lichter(k, .16)}" stroke="${rand}"/>
          <circle cx="160" cy="14" r="9" fill="${lichter(k, .16)}" stroke="${rand}"/>
          <path d="M118,54 C138,36 182,36 202,54" stroke="${lichter(k, .3)}" stroke-width="4" fill="none" opacity=".5"/>
        </g>`);
      } else if (soort === 'riem') {
        s.push(`<g data-laag="riem">
          <path d="M112,258 C136,270 184,270 208,258 L210,274 C184,286 136,286 110,274 Z" fill="${k}" stroke="${rand}"/>
          <rect x="152" y="264" width="16" height="12" rx="3" fill="${lichter(k, .35)}" stroke="${rand}"/>
        </g>`);
      } else if (soort === 'tas') {
        s.push(`<g data-laag="tas">
          <path d="M214,242 C222,234 240,234 248,242 L252,292 C252,298 246,302 240,302 L222,302 C216,302 210,298 210,292 Z" fill="${k}" stroke="${rand}"/>
          <path d="M220,242 C224,224 238,224 242,242" stroke="${lichter(k, .3)}" stroke-width="4" fill="none"/>
          <path d="M214,266 L248,266" stroke="${lichter(k, .2)}" stroke-width="3" fill="none" opacity=".7"/>
        </g>`);
      } else if (soort === 'handen') {
        s.push(`<g data-laag="wanten">
          <ellipse cx="${P.hand.xl}" cy="${P.hand.y}" rx="10" ry="12" fill="${k}" stroke="${rand}"/>
          <ellipse cx="${P.hand.xr}" cy="${P.hand.y}" rx="10" ry="12" fill="${k}" stroke="${rand}"/>
          <path d="M96,326 C98,322 106,322 108,326" stroke="${lichter(k, .35)}" stroke-width="3" fill="none"/>
          <path d="M212,326 C214,322 222,322 224,326" stroke="${lichter(k, .35)}" stroke-width="3" fill="none"/>
        </g>`);
      } else if (soort === 'bril') {
        s.push(`<g data-laag="bril" fill="${lichter(k, .6)}" stroke="${k}" stroke-width="3" opacity=".6">
          <rect x="130" y="68" width="28" height="24" rx="8"/><rect x="162" y="68" width="28" height="24" rx="8"/>
          <path d="M158,79 L162,79" fill="none"/>
        </g>`);
      }
    }

    // Extra's door het weer: muts, das en wanten.
    if (extras.includes('muts')) {
      s.push(`<g data-laag="muts">
        <path d="M98,84 C98,38 126,20 160,20 C194,20 222,38 222,84 C202,70 118,70 98,84 Z" fill="#b4544f" stroke="${rand}"/>
        <path d="M96,76 C122,62 198,62 224,76 L226,94 C198,78 122,78 94,94 Z" fill="#c96b64" stroke="${rand}"/>
        <circle cx="160" cy="14" r="9" fill="#c96b64" stroke="${rand}"/>
      </g>`);
    }
    if (extras.includes('das')) {
      s.push(`<g data-laag="das">
        <path d="M134,152 C144,164 176,164 186,152 L188,174 C176,186 144,186 132,174 Z" fill="#5f7ea6" stroke="${rand}"/>
        <path d="M184,172 C192,192 194,212 190,228 L176,224 C179,206 179,190 174,174 Z" fill="#6d8cb4" stroke="${rand}"/>
      </g>`);
    }
    if (extras.includes('wanten')) {
      s.push(`<g data-laag="wanten">
        <ellipse cx="${P.hand.xl}" cy="${P.hand.y}" rx="10" ry="12" fill="#5f7ea6" stroke="${rand}"/>
        <ellipse cx="${P.hand.xr}" cy="${P.hand.y}" rx="10" ry="12" fill="#5f7ea6" stroke="${rand}"/>
        <path d="M96,326 C98,322 106,322 108,326" stroke="#a8bdd6" stroke-width="3" fill="none"/>
        <path d="M212,326 C214,322 222,322 224,326" stroke="#a8bdd6" stroke-width="3" fill="none"/>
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
