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
  // Vaste maten van de pop: één bron voor alle lagen, zodat kleding en lijf op elkaar passen.
  const M = {
    kop: { x: 160, y: 104, rx: 58, ry: 64 },
    nek: { y0: 150, y1: 190 },
    armL: 'M114,204 C104,246 100,286 106,328 C108,350 111,362 116,370',
    armR: 'M206,204 C216,246 220,286 214,328 C212,350 209,362 204,370',
    hand: { y: 372, xl: 116, xr: 204, r: 13 },
    // De romp van schouder tot heup, gedeeld door lijf, bovenkleding en de jaspanden.
    romp: 'M104,196 C122,183 198,183 216,196 C220,240 215,272 208,300 C206,312 204,318 202,324 L118,324 C116,318 114,312 112,300 C105,272 100,240 104,196 Z',
  };

  function popSVG(delen, opties) {
    const o = opties || {};
    const id = 'pop' + Math.abs(o.teller == null ? 0 : o.teller);
    const rand = POP.rand;
    const jaskleur = delen.jas ? delen.jas.hex : '';
    const bovenkleur = delen.jurk ? delen.jurk.hex : (delen.top ? delen.top.hex : POP.huid);
    const isRok = Boolean(delen.onder && tekst(delen.onder.categorie).toLowerCase() === 'rok');
    const onderkleur = delen.onder ? delen.onder.hex : '';
    const schoenkleur = delen.schoenen ? delen.schoenen.hex : '#eae7e0';
    const heeftJas = Boolean(delen.jas);
    const heeftBoven = Boolean(delen.jurk || delen.top);
    const langeMouw = heeftJas || /trui|vest|overhemd|bov|blouse/i.test(tekst(delen.top && delen.top.categorie));
    const extras = (delen.extra || []).map(e => e.soort);
    const s = [];

    // Achtergrond: een zacht vlak met een lichte gloed en een schaduw op de grond, zodat de pop
    // staat in plaats van zweeft.
    if (o.achtergrond !== false) {
      s.push(`<rect x="0" y="0" width="320" height="620" rx="28" fill="url(#${id}vlak)"/>`);
      s.push(`<ellipse cx="160" cy="290" rx="210" ry="250" fill="url(#${id}gloed)"/>`);
    }
    s.push(`<ellipse cx="160" cy="542" rx="84" ry="13" fill="rgba(88,74,62,.14)"/>`);
    s.push(`<ellipse cx="160" cy="538" rx="52" ry="7" fill="rgba(88,74,62,.10)"/>`);

    // Achterkant haar: één massa die achter het lijf langs tot over de schouders valt.
    s.push(`<g data-laag="haar-achter"><path d="M96,94 C92,46 122,22 160,22 C198,22 228,46 224,94 C230,144 234,190 230,234 C228,250 214,260 204,250 C212,206 214,160 210,128 L108,130 C104,164 106,212 114,258 C104,268 90,258 88,242 C84,196 88,146 96,94 Z" fill="url(#${id}haar)" stroke="${rand}"/></g>`);

    // Benen: huid, komen onder de broek of rok uit.
    s.push(`<g data-laag="benen" fill="${POP.huid}" stroke="${rand}">`
      + `<path d="M130,314 C128,376 128,438 126,500 C125,507 129,510 136,510 L158,510 C158,438 158,376 158,314 Z"/>`
      + `<path d="M190,314 C192,376 192,438 194,500 C195,507 191,510 184,510 L162,510 C162,438 162,376 162,314 Z"/>`
      + `</g>`);

    // Schoenen: stevige sneakers met een lichte zool.
    const schoen = spiegelen => `<g data-laag="schoenen" transform="translate(${spiegelen ? 320 : 0},0) scale(${spiegelen ? -1 : 1},1)">
      <path d="M106,490 C102,506 106,522 120,526 L148,526 C159,526 165,516 162,504 L158,486 C144,496 120,496 106,490 Z" fill="${schoenkleur}" stroke="${rand}"/>
      <path d="M105,510 C116,522 152,522 163,508 L165,516 C155,528 114,528 106,520 Z" fill="#f7f5f0" stroke="${rand}"/>
      <path d="M118,494 C136,488 150,486 160,492" stroke="${donkerder(schoenkleur, .3)}" stroke-width="4" fill="none"/>
      <path d="M122,508 C138,502 152,500 161,506" stroke="${donkerder(schoenkleur, .16)}" stroke-width="3" fill="none"/>
      <circle cx="154" cy="500" r="2.6" fill="${donkerder(schoenkleur, .35)}"/>
      </g>`;
    s.push(schoen(false), schoen(true));

    // Broek of rok over de benen.
    if (delen.onder && !delen.jurk) {
      if (isRok) {
        s.push(`<g data-laag="rok">
          <path d="M124,314 C124,320 122,326 118,332 L104,440 C102,450 110,456 122,456 L198,456 C210,456 218,450 216,440 L202,332 C198,326 196,320 196,314 Z" fill="${onderkleur}" stroke="${rand}"/>
          <path d="M124,318 C144,330 176,330 196,318" stroke="${lichter(onderkleur, .3)}" stroke-width="8" fill="none" opacity=".8"/>
          <path d="M104,440 C132,452 188,452 216,440" stroke="${donkerder(onderkleur, .2)}" stroke-width="5" fill="none" opacity=".6"/>
          <path d="M142,332 C138,372 134,412 132,448" stroke="${donkerder(onderkleur, .16)}" stroke-width="3" fill="none" opacity=".7"/>
          <path d="M178,332 C182,372 186,412 188,448" stroke="${donkerder(onderkleur, .16)}" stroke-width="3" fill="none" opacity=".7"/>
        </g>`);
      } else {
        s.push(`<g data-laag="broek">
          <path d="M124,316 C123,358 124,384 126,406 C123,432 117,462 114,492 C113,500 118,504 126,504 L158,504 C158,472 158,436 157,406 C158,380 158,344 158,318 Z" fill="${onderkleur}" stroke="${rand}"/>
          <path d="M196,316 C197,358 196,384 194,406 C197,432 203,462 206,492 C207,500 202,504 194,504 L162,504 C162,472 162,436 163,406 C162,380 162,344 162,318 Z" fill="${onderkleur}" stroke="${rand}"/>
          <path d="M122,312 C144,326 176,326 198,312 L200,326 C176,340 144,340 120,326 Z" fill="${lichter(onderkleur, .16)}" stroke="${rand}"/>
          <circle cx="160" cy="320" r="5" fill="${lichter(onderkleur, .5)}" stroke="${rand}"/>
          <path d="M160,324 L160,404" stroke="${donkerder(onderkleur, .22)}" stroke-width="3" fill="none" opacity=".8"/>
          <path d="M128,332 C140,342 150,348 154,352" stroke="${donkerder(onderkleur, .18)}" stroke-width="3" fill="none"/>
          <path d="M192,332 C180,342 170,348 166,352" stroke="${donkerder(onderkleur, .18)}" stroke-width="3" fill="none"/>
          <path d="M116,490 L152,490" stroke="${donkerder(onderkleur, .3)}" stroke-width="5" fill="none"/>
          <path d="M168,490 L204,490" stroke="${donkerder(onderkleur, .3)}" stroke-width="5" fill="none"/>
          <path d="M121,326 C118,372 120,428 123,488" stroke="${lichter(onderkleur, .12)}" stroke-width="6" fill="none" opacity=".45"/>
          <path d="M199,326 C202,372 200,428 197,488" stroke="${lichter(onderkleur, .12)}" stroke-width="6" fill="none" opacity=".45"/>
        </g>`);
      }
    }

    // Armen (huid).
    s.push(`<path data-laag="arm" d="${M.armL}" stroke="${POP.huid}" stroke-width="26" stroke-linecap="round" fill="none"/>`);
    s.push(`<path data-laag="arm" d="${M.armR}" stroke="${POP.huid}" stroke-width="26" stroke-linecap="round" fill="none"/>`);

    // Bovenkleding of jurk.
    if (delen.jurk) {
      s.push(`<g data-laag="jurk">
        <path d="M108,198 C124,186 196,186 212,198 C216,240 212,272 206,300 C210,330 220,398 228,450 C230,460 222,466 210,466 L110,466 C98,466 90,460 92,450 C100,398 110,330 114,300 C108,272 104,240 108,198 Z" fill="${bovenkleur}" stroke="${rand}"/>
        <path d="M114,286 C136,298 184,298 206,286" stroke="${donkerder(bovenkleur, .24)}" stroke-width="5" fill="none" opacity=".65"/>
        <path d="M96,450 C124,464 196,464 224,450" stroke="${lichter(bovenkleur, .28)}" stroke-width="9" fill="none" opacity=".65"/>
        <path d="M124,200 C138,182 182,182 196,200 C186,212 134,212 124,200 Z" fill="${bovenkleur}" stroke="${rand}"/>
        <path d="M134,194 C146,206 174,206 186,194" stroke="${donkerder(bovenkleur, .22)}" stroke-width="4" fill="none"/>
        <path d="M112,220 C136,214 184,214 208,220" stroke="${lichter(bovenkleur, .2)}" stroke-width="4" fill="none" opacity=".6"/>
      </g>`);
    } else if (delen.top) {
      s.push(`<g data-laag="top">
        <path d="${M.romp}" fill="${bovenkleur}" stroke="${rand}"/>
        <path d="M124,198 C138,180 182,180 196,198 C186,210 134,210 124,198 Z" fill="${bovenkleur}" stroke="${rand}"/>
        <path d="M132,192 C144,204 176,204 188,192" stroke="${donkerder(bovenkleur, .22)}" stroke-width="4" fill="none"/>
        <path d="M112,312 C136,322 184,322 208,312" stroke="${lichter(bovenkleur, .2)}" stroke-width="6" fill="none" opacity=".65"/>
        <path d="M160,196 C158,238 158,282 158,318" stroke="${donkerder(bovenkleur, .1)}" stroke-width="3" fill="none" opacity=".5"/>
        <path d="M120,224 C114,258 114,286 118,308" stroke="${lichter(bovenkleur, .16)}" stroke-width="7" fill="none" opacity=".45"/>
        <path d="M200,224 C206,258 206,286 202,308" stroke="${lichter(bovenkleur, .16)}" stroke-width="7" fill="none" opacity=".45"/>
      </g>`);
    } else {
      s.push(`<g data-laag="lijf"><path d="${M.romp}" fill="${POP.huid}" stroke="${rand}"/></g>`);
    }

    // Mouwen: kort bij een t-shirt, lang bij een trui of jas, met een manchet onderaan.
    if (heeftBoven) {
      const mouw = heeftJas ? jaskleur : bovenkleur;
      if (langeMouw) {
        s.push(`<g data-laag="mouw">
          <path d="M112,206 C102,248 98,288 104,330 C106,352 110,364 115,372" stroke="${mouw}" stroke-width="29" stroke-linecap="round" fill="none"/>
          <path d="M208,206 C218,248 222,288 216,330 C214,352 210,364 205,372" stroke="${mouw}" stroke-width="29" stroke-linecap="round" fill="none"/>
          <path d="M110,364 C112,370 113,374 116,377" stroke="${lichter(mouw, .3)}" stroke-width="29" stroke-linecap="round" fill="none"/>
          <path d="M210,364 C208,370 207,374 204,377" stroke="${lichter(mouw, .3)}" stroke-width="29" stroke-linecap="round" fill="none"/>
        </g>`);
      } else {
        s.push(`<g data-laag="mouw">
          <path d="M112,206 C104,232 102,252 104,270" stroke="${mouw}" stroke-width="29" stroke-linecap="round" fill="none"/>
          <path d="M208,206 C216,232 218,252 216,270" stroke="${mouw}" stroke-width="29" stroke-linecap="round" fill="none"/>
        </g>`);
      }
    }
    s.push(`<circle data-laag="hand" cx="${M.hand.xl}" cy="${M.hand.y}" r="${M.hand.r}" fill="${POP.huid}" stroke="${rand}"/>`);
    s.push(`<circle data-laag="hand" cx="${M.hand.xr}" cy="${M.hand.y}" r="${M.hand.r}" fill="${POP.huid}" stroke="${rand}"/>`);

    // De jas: twee panden met een kraag en een zachte rand, zodat het een fleece lijkt.
    if (heeftJas) {
      const jasDonker = donkerder(jaskleur, .16);
      s.push(`<g data-laag="jas">`);
      s.push(`<g filter="url(#${id}vacht)">`);
      s.push(`<path d="M106,200 C102,188 112,176 126,172 L148,190 L150,326 L120,334 C110,334 102,326 100,314 Z" fill="url(#${id}jas)" stroke="${rand}"/>`);
      s.push(`<path d="M214,200 C218,188 208,176 194,172 L172,190 L170,326 L200,334 C210,334 218,326 220,314 Z" fill="url(#${id}jas)" stroke="${rand}"/>`);
      s.push(`<path d="M124,182 C138,166 182,166 196,182 C190,200 176,210 160,210 C144,210 130,200 124,182 Z" fill="${lichter(jaskleur, .14)}" stroke="${rand}"/>`);
      s.push(`</g>`);
      s.push(`<path d="M132,178 C146,190 174,190 188,178" stroke="${lichter(jaskleur, .22)}" stroke-width="3" fill="none"/>`);
      s.push(`<path d="M160,208 L160,326" stroke="${lichter(jaskleur, .55)}" stroke-width="4"/>`);
      s.push(`<circle cx="160" cy="214" r="5" fill="${lichter(jaskleur, .65)}" stroke="${rand}"/>`);
      s.push(`<path d="M160,218 L160,230" stroke="${lichter(jaskleur, .65)}" stroke-width="3"/>`);
      s.push(`<path d="M114,282 L138,288" stroke="${jasDonker}" stroke-width="5" fill="none" stroke-linecap="round"/>`);
      s.push(`<path d="M206,282 L182,288" stroke="${jasDonker}" stroke-width="5" fill="none" stroke-linecap="round"/>`);
      s.push(`<path d="M104,316 C112,328 146,330 154,328" stroke="${jasDonker}" stroke-width="5" fill="none" opacity=".8"/>`);
      s.push(`<path d="M216,316 C208,328 174,330 166,328" stroke="${jasDonker}" stroke-width="5" fill="none" opacity=".8"/>`);
      s.push(`</g>`);
    }

    // Nek en hoofd.
    s.push(`<g data-laag="nek">
      <path d="M153,156 L167,156 L168,184 L152,184 Z" fill="${POP.huid}"/>
      <path d="M152,158 C158,164 162,164 168,158" stroke="${POP.huidSchaduw}" stroke-width="4" fill="none" opacity=".45"/>
    </g>`);
    // Oren achter het haar langs.
    s.push(`<ellipse cx="104" cy="124" rx="8" ry="12" fill="${POP.huid}" stroke="${rand}"/>`);
    s.push(`<ellipse cx="216" cy="124" rx="8" ry="12" fill="${POP.huid}" stroke="${rand}"/>`);
    s.push(`<ellipse data-laag="hoofd" cx="${M.kop.x}" cy="${M.kop.y}" rx="${M.kop.rx}" ry="${M.kop.ry}" fill="url(#${id}huid)" stroke="${rand}"/>`);

    // Gezicht: eerst het gezicht, dan valt het haar er overheen.
    s.push(`<g data-laag="gezicht">
      <ellipse cx="138" cy="126" rx="15" ry="16" fill="#ffffff" stroke="${rand}"/>
      <ellipse cx="182" cy="126" rx="15" ry="16" fill="#ffffff" stroke="${rand}"/>
      <circle cx="139" cy="128" r="10" fill="${POP.oog}"/>
      <circle cx="181" cy="128" r="10" fill="${POP.oog}"/>
      <circle cx="139" cy="128" r="10" fill="none" stroke="${POP.oogRing}" stroke-width="1.6"/>
      <circle cx="181" cy="128" r="10" fill="none" stroke="${POP.oogRing}" stroke-width="1.6"/>
      <circle cx="139" cy="129" r="4.6" fill="#22303f"/>
      <circle cx="181" cy="129" r="4.6" fill="#22303f"/>
      <circle cx="135.5" cy="124" r="3" fill="#ffffff" opacity=".95"/>
      <circle cx="177.5" cy="124" r="3" fill="#ffffff" opacity=".95"/>
      <path d="M125,114 C133,109 146,109 152,114" stroke="#3a4a58" stroke-width="2.6" fill="none" stroke-linecap="round" opacity=".7"/>
      <path d="M168,114 C174,109 187,109 195,114" stroke="#3a4a58" stroke-width="2.6" fill="none" stroke-linecap="round" opacity=".7"/>
      <path d="M126,102 C134,95 149,97 156,104" stroke="#bd8b42" stroke-width="3.4" fill="none" stroke-linecap="round"/>
      <path d="M164,104 C171,97 186,95 194,102" stroke="#bd8b42" stroke-width="3.4" fill="none" stroke-linecap="round"/>
      <path d="M159,142 C162,149 162,152 157,154" stroke="${POP.huidSchaduw}" stroke-width="3" fill="none" stroke-linecap="round" opacity=".85"/>
      <path d="M149,160 C154,170 166,170 171,160" stroke="${POP.mond}" stroke-width="3.6" fill="none" stroke-linecap="round"/>
      <path d="M153,168 C157,172 163,172 167,168" stroke="${donkerder(POP.mond, .12)}" stroke-width="2.2" fill="none" stroke-linecap="round" opacity=".8"/>
      <ellipse cx="124" cy="150" rx="11" ry="6" fill="#f08f8f" opacity=".22"/>
      <ellipse cx="196" cy="150" rx="11" ry="6" fill="#ef8f8f" opacity=".22"/>
    </g>`);

    // Haar: een ponykap over het voorhoofd en lokken die voor de schouders langs vallen.
    s.push(`<g data-laag="haar-voor">
      <path d="M104,114 C100,52 126,26 160,26 C194,26 220,52 216,114 C210,102 198,96 186,98 C170,106 150,106 134,98 C122,96 110,102 104,114 Z" fill="url(#${id}haar)" stroke="${rand}"/>
      <path d="M106,108 C110,140 108,168 102,192 C98,208 100,220 106,224 C113,228 120,222 122,210 C125,184 124,152 122,130 C121,118 117,110 115,105 Z" fill="url(#${id}haar)" stroke="${rand}"/>
      <path d="M214,108 C210,140 212,168 218,192 C222,208 220,220 214,224 C207,228 200,222 198,210 C195,184 196,152 198,130 C199,118 203,110 205,105 Z" fill="url(#${id}haar)" stroke="${rand}"/>
      <path d="M111,132 C108,160 106,184 104,204" stroke="${lichter(POP.haar, .3)}" stroke-width="4" fill="none" opacity=".4"/>
      <path d="M209,132 C212,160 214,184 216,204" stroke="${lichter(POP.haar, .3)}" stroke-width="4" fill="none" opacity=".4"/>
      <path d="M156,30 C146,44 138,64 134,82" stroke="${POP.haarDonker}" stroke-width="3" fill="none" opacity=".5"/>
      <path d="M120,86 C142,68 182,66 204,84" stroke="${POP.haarDonker}" stroke-width="3" fill="none" opacity=".28"/>
      <path d="M116,116 C118,156 112,196 102,232" stroke="${lichter(POP.haar, .35)}" stroke-width="4" fill="none" opacity=".5"/>
      <path d="M204,116 C202,156 208,196 218,232" stroke="${lichter(POP.haar, .35)}" stroke-width="4" fill="none" opacity=".5"/>
      <path d="M128,54 C148,36 178,36 196,54" stroke="${lichter(POP.haar, .35)}" stroke-width="5" fill="none" opacity=".5"/>
    </g>`);

    // Accessoires uit het advies: hun eigen vorm en kleur.
    for (const a of delen.accessoires) {
      const soort = accessoireSoort(a.naam), k = a.hex;
      if (soort === 'hals') {
        s.push(`<g data-laag="accessoire-hals">
          <path d="M132,172 C148,188 172,188 188,172 L190,190 C172,204 148,204 130,190 Z" fill="${k}" stroke="${rand}"/>
          <path d="M184,188 C192,208 195,228 192,246 L176,242 C179,224 179,208 174,190 Z" fill="${lichter(k, .14)}" stroke="${rand}"/>
          <path d="M138,180 C152,192 168,192 182,180" stroke="${lichter(k, .3)}" stroke-width="3" fill="none" opacity=".55"/>
        </g>`);
      } else if (soort === 'hoofd') {
        s.push(`<g data-laag="muts">
          <path d="M102,88 C102,42 128,20 160,20 C192,20 218,42 218,88 C198,74 122,74 102,88 Z" fill="${k}" stroke="${rand}"/>
          <path d="M100,80 C124,66 196,66 220,80 L222,98 C196,82 124,82 98,98 Z" fill="${lichter(k, .16)}" stroke="${rand}"/>
          <circle cx="160" cy="14" r="12" fill="${lichter(k, .16)}" stroke="${rand}"/>
          <path d="M118,58 C138,40 182,40 202,58" stroke="${lichter(k, .3)}" stroke-width="4" fill="none" opacity=".5"/>
        </g>`);
      } else if (soort === 'riem') {
        s.push(`<g data-laag="riem">
          <path d="M120,310 C144,324 176,324 200,310 L202,326 C176,340 144,340 118,326 Z" fill="${k}" stroke="${rand}"/>
          <rect x="151" y="314" width="18" height="14" rx="3" fill="${lichter(k, .35)}" stroke="${rand}"/>
        </g>`);
      } else if (soort === 'tas') {
        s.push(`<g data-laag="tas">
          <path d="M206,296 C214,288 232,288 240,296 L244,348 C244,354 238,358 232,358 L214,358 C208,358 202,354 202,348 Z" fill="${k}" stroke="${rand}"/>
          <path d="M212,296 C216,278 230,278 234,296" stroke="${lichter(k, .3)}" stroke-width="4" fill="none"/>
          <path d="M206,320 L240,320" stroke="${lichter(k, .2)}" stroke-width="3" fill="none" opacity=".7"/>
        </g>`);
      } else if (soort === 'handen') {
        s.push(`<g data-laag="wanten">
          <circle cx="${M.hand.xl}" cy="${M.hand.y}" r="16" fill="${k}" stroke="${rand}"/>
          <circle cx="${M.hand.xr}" cy="${M.hand.y}" r="16" fill="${k}" stroke="${rand}"/>
          <path d="M107,374 C109,370 115,370 117,374" stroke="${lichter(k, .35)}" stroke-width="3" fill="none"/>
          <path d="M203,374 C205,370 211,370 213,374" stroke="${lichter(k, .35)}" stroke-width="3" fill="none"/>
        </g>`);
      } else if (soort === 'bril') {
        s.push(`<g data-laag="bril" fill="${lichter(k, .6)}" stroke="${k}" stroke-width="3" opacity=".6">
          <rect x="118" y="104" width="38" height="32" rx="9"/><rect x="164" y="104" width="38" height="32" rx="9"/>
          <path d="M156,118 L164,118" fill="none"/>
        </g>`);
      }
    }

    // Extra's door het weer: muts, das en wanten.
    if (extras.includes('muts')) {
      s.push(`<g data-laag="muts">
        <path d="M102,88 C102,42 128,20 160,20 C192,20 218,42 218,88 C198,74 122,74 102,88 Z" fill="#b4544f" stroke="${rand}"/>
        <path d="M100,80 C124,66 196,66 220,80 L222,98 C196,82 124,82 98,98 Z" fill="#c96b64" stroke="${rand}"/>
        <circle cx="160" cy="14" r="12" fill="#c96b64" stroke="${rand}"/>
      </g>`);
    }
    if (extras.includes('das')) {
      s.push(`<g data-laag="das">
        <path d="M132,172 C148,188 172,188 188,172 L190,192 C172,206 148,206 130,192 Z" fill="#5f7ea6" stroke="${rand}"/>
        <path d="M184,190 C192,210 195,230 192,248 L176,244 C179,226 179,210 174,192 Z" fill="#6d8cb4" stroke="${rand}"/>
      </g>`);
    }
    if (extras.includes('wanten')) {
      s.push(`<g data-laag="wanten">
        <circle cx="${M.hand.xl}" cy="${M.hand.y}" r="16" fill="#5f7ea6" stroke="${rand}"/>
        <circle cx="${M.hand.xr}" cy="${M.hand.y}" r="16" fill="#5f7ea6" stroke="${rand}"/>
        <path d="M107,374 C109,370 115,370 117,374" stroke="#a8bdd6" stroke-width="3" fill="none"/>
        <path d="M203,374 C205,370 211,370 213,374" stroke="#a8bdd6" stroke-width="3" fill="none"/>
      </g>`);
    }

    const defs = `<defs>
      <linearGradient id="${id}vlak" x1="0" y1="0" x2="0.3" y2="1">
        <stop offset="0" stop-color="${POP.achtergrond[0]}"/><stop offset="1" stop-color="${POP.achtergrond[1]}"/>
      </linearGradient>
      <radialGradient id="${id}gloed" cx="0.5" cy="0.34" r="0.62">
        <stop offset="0" stop-color="#fffaf1" stop-opacity=".85"/><stop offset="1" stop-color="#fffaf1" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="${id}huid" cx="0.4" cy="0.32" r="0.78">
        <stop offset="0" stop-color="${lichter(POP.huid, .34)}"/><stop offset=".72" stop-color="${POP.huid}"/><stop offset="1" stop-color="${donkerder(POP.huid, .07)}"/>
      </radialGradient>
      <linearGradient id="${id}haar" x1="0.2" y1="0" x2="0.7" y2="1">
        <stop offset="0" stop-color="${lichter(POP.haar, .22)}"/><stop offset=".55" stop-color="${POP.haar}"/><stop offset="1" stop-color="${POP.haarDonker}"/>
      </linearGradient>
      <linearGradient id="${id}jas" x1="0.1" y1="0" x2="0.6" y2="1">
        <stop offset="0" stop-color="${lichter(jaskleur || '#33456b', .26)}"/><stop offset="1" stop-color="${donkerder(jaskleur || '#33456b', .16)}"/>
      </linearGradient>
      <filter id="${id}vacht" x="-15%" y="-15%" width="130%" height="130%">
        <feTurbulence type="fractalNoise" baseFrequency="1.15" numOctaves="2" seed="11" result="ruis"/>
        <feDisplacementMap in="SourceGraphic" in2="ruis" scale="4" xChannelSelector="R" yChannelSelector="G"/>
      </filter>
    </defs>`;

    return `<svg class="pop" viewBox="0 0 320 620" role="img" aria-label="De pop met het kledingadvies aan" xmlns="http://www.w3.org/2000/svg">${defs}${s.join('')}</svg>`;
  }

  return { LAAG_VAN_CATEGORIE, TERUGVAL, POP, kleurVan, accessoireSoort, delenVanAdvies, lijstVanDelen, popSVG };
});
