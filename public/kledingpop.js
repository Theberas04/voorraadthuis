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
    kopX: 160, kopY: 104, kopRx: 56, kopRy: 60,
    nekBoven: 158, nekOnder: 200,
    schouderY: 198, schouderL: 104, schouderR: 216,
    tailleY: 302, tailleL: 124, tailleR: 196,
    heupY: 330, heupL: 114, heupR: 206,
    enkelY: 522,
    armL: 'M112,208 C102,246 98,286 104,332 C106,356 110,370 116,380',
    armR: 'M208,208 C218,246 222,286 216,332 C214,356 210,370 204,380',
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

    // Achtergrond: een zacht vlak met een schaduw op de grond, zodat de pop staat en niet zweeft.
    if (o.achtergrond !== false) {
      s.push(`<rect x="4" y="4" width="312" height="612" rx="26" fill="url(#${id}vlak)"/>`);
    }
    s.push(`<ellipse cx="160" cy="550" rx="88" ry="14" fill="rgba(74,62,52,.13)"/>`);

    // Achterkant haar: één massa achter het lijf, tot over de schouders.
    s.push(`<path d="M86,100 C82,48 120,22 160,22 C200,22 238,48 234,100 C246,160 250,228 244,292 C242,314 220,326 204,316 C216,264 218,190 214,142 L106,142 C102,190 104,264 116,316 C100,326 78,314 76,292 C70,228 74,160 86,100 Z" fill="url(#${id}haar)" stroke="${rand}"/>`);

    // Benen: huid, komen onder de broek of rok uit.
    s.push(`<path d="M128,320 C126,392 126,458 124,516 L158,516 C158,458 158,392 158,320 Z" fill="${POP.huid}" stroke="${rand}"/>`);
    s.push(`<path d="M192,320 C194,392 194,458 196,516 L162,516 C162,458 162,392 162,320 Z" fill="${POP.huid}" stroke="${rand}"/>`);

    // Schoenen.
    const schoen = (spiegelen) => `<g transform="translate(${spiegelen ? 320 : 0},0) scale(${spiegelen ? -1 : 1},1)">
      <path d="M106,512 C102,528 106,542 120,544 L150,544 C160,544 165,534 162,522 L158,508 C144,518 120,518 106,512 Z" fill="${schoenkleur}" stroke="${rand}"/>
      <path d="M104,530 C116,540 152,540 162,528 L164,534 C154,546 112,546 104,538 Z" fill="${lichter(schoenkleur, .5)}" stroke="${rand}"/>
      <path d="M118,516 C136,510 150,508 160,514" stroke="${donkerder(schoenkleur, .3)}" stroke-width="4" fill="none"/>
      <path d="M124,530 C140,524 152,522 161,528" stroke="${donkerder(schoenkleur, .18)}" stroke-width="3" fill="none"/></g>`;
    s.push(schoen(false), schoen(true));

    // Broek of rok over de benen.
    if (delen.onder && !delen.jurk) {
      if (isRok) {
        s.push(`<path d="M116,322 C116,326 114,332 110,338 L100,448 C98,458 106,464 118,464 L202,464 C214,464 222,458 220,448 L210,338 C206,332 204,326 204,322 Z" fill="${onderkleur}" stroke="${rand}"/>`);
        s.push(`<path d="M118,340 C138,350 182,350 202,340" stroke="${lichter(onderkleur, .3)}" stroke-width="8" fill="none" opacity=".8"/>`);
        s.push(`<path d="M100,448 C132,460 188,460 220,448" stroke="${donkerder(onderkleur, .22)}" stroke-width="5" fill="none" opacity=".65"/>`);
        // Plooien.
        s.push(`<path d="M140,338 C136,378 132,418 130,456" stroke="${donkerder(onderkleur, .18)}" stroke-width="3" fill="none" opacity=".7"/>`);
        s.push(`<path d="M180,338 C184,378 188,418 190,456" stroke="${donkerder(onderkleur, .18)}" stroke-width="3" fill="none" opacity=".7"/>`);
      } else {
        // Twee duidelijke pijpen met een flared onderkant, zoals een spijkerbroek valt.
        s.push(`<path d="M114,326 C114,376 118,412 121,436 C116,466 108,494 103,518 C102,524 107,528 115,528 L160,528 C160,494 160,462 160,436 C160,408 159,356 159,330 Z" fill="${onderkleur}" stroke="${rand}"/>`);
        s.push(`<path d="M206,326 C206,376 202,412 199,436 C204,466 212,494 217,518 C218,524 213,528 205,528 L160,528 C160,494 160,462 160,436 C160,408 161,356 161,330 Z" fill="${onderkleur}" stroke="${rand}"/>`);
        // De naad tussen de twee pijpen.
        s.push(`<path d="M160,332 L160,526" stroke="${donkerder(onderkleur, .3)}" stroke-width="3" fill="none"/>`);
        // Band, gulp, zakken en zomen: het verschil tussen een spijkerbroek en een effen broek.
        s.push(`<path d="M114,322 C138,336 182,336 206,322 L208,338 C182,352 138,352 112,338 Z" fill="${lichter(onderkleur, .18)}" stroke="${rand}"/>`);
        s.push(`<circle cx="160" cy="330" r="5" fill="${lichter(onderkleur, .5)}" stroke="${rand}"/>`);
        s.push(`<path d="M160,334 C160,368 159,402 158,436" stroke="${donkerder(onderkleur, .28)}" stroke-width="3" fill="none"/>`);
        s.push(`<path d="M124,340 C136,350 147,356 152,360" stroke="${donkerder(onderkleur, .2)}" stroke-width="3" fill="none"/>`);
        s.push(`<path d="M196,340 C184,350 173,356 168,360" stroke="${donkerder(onderkleur, .2)}" stroke-width="3" fill="none"/>`);
        s.push(`<path d="M107,514 L152,514" stroke="${donkerder(onderkleur, .32)}" stroke-width="5" fill="none"/>`);
        s.push(`<path d="M168,514 L213,514" stroke="${donkerder(onderkleur, .32)}" stroke-width="5" fill="none"/>`);
      }
    }

    // Armen, mouwen en handen.
    s.push(`<path d="${M.armL}" stroke="${POP.huid}" stroke-width="27" stroke-linecap="round" fill="none"/>`);
    s.push(`<path d="${M.armR}" stroke="${POP.huid}" stroke-width="27" stroke-linecap="round" fill="none"/>`);
    if (heeftBoven) {
      if (langeMouw) {
        const mouw = heeftJas ? jaskleur : bovenkleur;
        s.push(`<path d="M112,210 C102,248 98,288 104,334 C106,358 110,372 116,382" stroke="${mouw}" stroke-width="30" stroke-linecap="round" fill="none"/>`);
        s.push(`<path d="M208,210 C218,248 222,288 216,334 C214,358 210,372 204,382" stroke="${mouw}" stroke-width="30" stroke-linecap="round" fill="none"/>`);
        // Manchetten.
        s.push(`<path d="M108,372 C110,378 112,382 116,385" stroke="${lichter(mouw, .3)}" stroke-width="30" stroke-linecap="round" fill="none"/>`);
        s.push(`<path d="M212,372 C210,378 208,382 204,385" stroke="${lichter(mouw, .3)}" stroke-width="30" stroke-linecap="round" fill="none"/>`);
      } else {
        s.push(`<path d="M112,212 C104,236 102,254 104,276" stroke="${bovenkleur}" stroke-width="30" stroke-linecap="round" fill="none"/>`);
        s.push(`<path d="M208,212 C216,236 218,254 216,276" stroke="${bovenkleur}" stroke-width="30" stroke-linecap="round" fill="none"/>`);
      }
    }
    s.push(`<circle cx="114" cy="384" r="14" fill="${POP.huid}" stroke="${rand}"/>`);
    s.push(`<circle cx="206" cy="384" r="14" fill="${POP.huid}" stroke="${rand}"/>`);

    // Bovenkleding of jurk.
    if (delen.jurk) {
      s.push(`<path d="M104,204 C122,190 198,190 216,204 C214,244 210,280 206,326 L228,456 C230,466 222,472 210,472 L110,472 C98,472 90,466 92,456 L114,326 C110,280 106,244 104,204 Z" fill="${bovenkleur}" stroke="${rand}"/>`);
      s.push(`<path d="M112,312 C136,324 184,324 208,312" stroke="${donkerder(bovenkleur, .24)}" stroke-width="5" fill="none" opacity=".7"/>`);
      s.push(`<path d="M96,456 C124,470 196,470 224,456" stroke="${lichter(bovenkleur, .3)}" stroke-width="9" fill="none" opacity=".7"/>`);
    } else if (delen.top) {
      s.push(`<path d="M104,202 C122,188 198,188 216,202 C218,240 214,278 208,326 L112,326 C106,278 102,240 104,202 Z" fill="${bovenkleur}" stroke="${rand}"/>`);
      // Kraagje en zoom.
      s.push(`<path d="M136,190 C146,206 174,206 184,190" stroke="${donkerder(bovenkleur, .3)}" stroke-width="5" fill="none"/>`);
      s.push(`<path d="M110,320 C134,330 186,330 210,320" stroke="${lichter(bovenkleur, .22)}" stroke-width="6" fill="none" opacity=".7"/>`);
      s.push(`<path d="M160,196 C158,236 158,282 158,320" stroke="${donkerder(bovenkleur, .12)}" stroke-width="3" fill="none" opacity=".6"/>`);
    } else {
      s.push(`<path d="M104,202 C122,188 198,188 216,202 C218,240 214,278 208,326 L112,326 C106,278 102,240 104,202 Z" fill="${POP.huid}" stroke="${rand}"/>`);
    }

    // De jas: twee panden met een rits, een kraag en een zachte rand zodat het een fleece lijkt.
    if (heeftJas) {
      const jasDonker = donkerder(jaskleur, .18);
      s.push(`<g filter="url(#${id}vacht)">`);
      s.push(`<path d="M102,204 C100,192 110,180 126,176 L148,188 L150,322 L118,330 C108,330 100,322 98,312 Z" fill="url(#${id}jas)" stroke="${rand}"/>`);
      s.push(`<path d="M218,204 C220,192 210,180 194,176 L172,188 L170,322 L202,330 C212,330 220,322 222,312 Z" fill="url(#${id}jas)" stroke="${rand}"/>`);
      s.push(`</g>`);
      // Kraag.
      s.push(`<path d="M128,178 C140,162 180,162 192,178 C186,190 176,196 160,196 C144,196 134,190 128,178 Z" fill="${jasDonker}" stroke="${rand}"/>`);
      s.push(`<path d="M130,180 C144,192 176,192 190,180" stroke="${lichter(jaskleur, .25)}" stroke-width="3" fill="none"/>`);
      // Rits met trekker.
      s.push(`<path d="M160,194 L160,324" stroke="${lichter(jaskleur, .5)}" stroke-width="5"/>`);
      s.push(`<circle cx="160" cy="202" r="5" fill="${lichter(jaskleur, .65)}" stroke="${rand}"/>`);
      s.push(`<path d="M160,206 L160,218" stroke="${lichter(jaskleur, .65)}" stroke-width="3"/>`);
      // Zakken.
      s.push(`<path d="M112,278 L140,284" stroke="${jasDonker}" stroke-width="5" fill="none" stroke-linecap="round"/>`);
      s.push(`<path d="M208,278 L180,284" stroke="${jasDonker}" stroke-width="5" fill="none" stroke-linecap="round"/>`);
    }

    // Nek en hoofd.
    s.push(`<path d="M146,${M.nekBoven} L174,${M.nekBoven} L176,${M.nekOnder} L144,${M.nekOnder} Z" fill="${POP.huidSchaduw}"/>`);
    s.push(`<ellipse cx="160" cy="${M.nekOnder}" rx="22" ry="8" fill="${POP.huidSchaduw}"/>`);
    s.push(`<ellipse cx="${M.kopX}" cy="${M.kopY}" rx="${M.kopRx}" ry="${M.kopRy}" fill="url(#${id}huid)" stroke="${rand}"/>`);
    s.push(`<ellipse cx="104" cy="112" rx="9" ry="13" fill="${POP.huid}" stroke="${rand}"/>`);
    s.push(`<ellipse cx="216" cy="112" rx="9" ry="13" fill="${POP.huid}" stroke="${rand}"/>`);

    // Voorhoofdhaar met een scheiding links van het midden, en slierten langs het gezicht.
    s.push(`<path d="M104,116 C100,64 128,34 160,34 C192,34 220,60 216,100 C208,78 188,64 164,68 C142,72 116,88 104,116 Z" fill="url(#${id}haar)" stroke="${rand}"/>`);
    // Twee lokken die voor de schouders langs vallen, zoals bij het voorbeeld.
    s.push(`<path d="M100,112 C104,164 100,214 90,264 C86,286 86,304 92,318 L114,308 C118,278 122,226 122,170 C122,148 118,126 116,110 Z" fill="url(#${id}haar)" stroke="${rand}"/>`);
    s.push(`<path d="M220,112 C216,164 220,214 230,264 C234,286 234,304 228,318 L206,308 C202,278 198,226 198,170 C198,148 202,126 204,110 Z" fill="url(#${id}haar)" stroke="${rand}"/>`);
    s.push(`<path d="M154,38 C148,54 144,76 144,92" stroke="${POP.haarDonker}" stroke-width="3" fill="none" opacity=".7"/>`);
    s.push(`<path d="M120,84 C140,70 180,68 204,84" stroke="${POP.haarDonker}" stroke-width="3" fill="none" opacity=".5"/>`);

    // Gezicht.
    s.push(`<ellipse cx="136" cy="126" rx="16" ry="18" fill="#ffffff" stroke="${rand}"/>`);
    s.push(`<ellipse cx="184" cy="126" rx="16" ry="18" fill="#ffffff" stroke="${rand}"/>`);
    s.push(`<circle cx="137" cy="128" r="11.5" fill="${POP.oog}"/>`);
    s.push(`<circle cx="183" cy="128" r="11.5" fill="${POP.oog}"/>`);
    s.push(`<circle cx="137" cy="128" r="11.5" fill="none" stroke="${POP.oogRing}" stroke-width="2"/>`);
    s.push(`<circle cx="183" cy="128" r="11.5" fill="none" stroke="${POP.oogRing}" stroke-width="2"/>`);
    s.push(`<circle cx="137" cy="129" r="5.5" fill="#22303f"/>`);
    s.push(`<circle cx="183" cy="129" r="5.5" fill="#22303f"/>`);
    s.push(`<circle cx="133" cy="123" r="3.6" fill="#ffffff" opacity=".95"/>`);
    s.push(`<circle cx="179" cy="123" r="3.6" fill="#ffffff" opacity=".95"/>`);
    s.push(`<path d="M119,101 C129,91 148,93 156,101" stroke="#b07a36" stroke-width="5" fill="none" stroke-linecap="round"/>`);
    s.push(`<path d="M164,101 C172,93 191,91 201,101" stroke="#b07a36" stroke-width="5" fill="none" stroke-linecap="round"/>`);
    s.push(`<path d="M159,138 C163,146 163,150 157,152" stroke="${POP.huidSchaduw}" stroke-width="4" fill="none" stroke-linecap="round"/>`);
    s.push(`<path d="M144,164 C155,178 167,178 178,164 C168,172 154,172 144,164 Z" fill="${POP.mond}" stroke="${rand}"/>`);
    s.push(`<path d="M148,167 C157,170 166,170 174,167 C167,172 155,172 148,167 Z" fill="#ffffff" opacity=".85"/>`);
    s.push(`<ellipse cx="120" cy="146" rx="13" ry="8" fill="#ef8f8f" opacity=".3"/>`);
    s.push(`<ellipse cx="200" cy="146" rx="13" ry="8" fill="#ef8f8f" opacity=".3"/>`);

    // Accessoires uit het advies: een sjaal, een hoed, een riem of een tas in hun eigen kleur.
    for (const a of delen.accessoires) {
      const soort = accessoireSoort(a.naam), k = a.hex;
      if (soort === 'hals') {
        s.push(`<path d="M124,182 C144,200 176,200 196,182 L198,204 C176,220 144,220 122,204 Z" fill="${k}" stroke="${rand}"/>`);
        s.push(`<path d="M188,200 C198,224 202,248 198,270 L178,266 C182,242 182,220 176,202 Z" fill="${lichter(k, .12)}" stroke="${rand}"/>`);
      } else if (soort === 'hoofd') {
        s.push(`<path d="M104,92 C104,48 128,26 160,26 C192,26 216,48 216,92 C196,78 124,78 104,92 Z" fill="${k}" stroke="${rand}"/>`);
        s.push(`<path d="M102,84 C126,70 194,70 218,84 L220,102 C194,86 126,86 100,102 Z" fill="${lichter(k, .14)}" stroke="${rand}"/>`);
        s.push(`<circle cx="160" cy="20" r="12" fill="${lichter(k, .14)}" stroke="${rand}"/>`);
      } else if (soort === 'riem') {
        s.push(`<path d="M114,318 C138,332 182,332 206,318 L208,334 C182,348 138,348 112,334 Z" fill="${k}" stroke="${rand}"/>`);
        s.push(`<rect x="152" y="322" width="16" height="14" rx="3" fill="${lichter(k, .35)}" stroke="${rand}"/>`);
      } else if (soort === 'tas') {
        s.push(`<path d="M206,300 C214,292 232,292 240,300 L244,352 C244,358 238,362 232,362 L214,362 C208,362 202,358 202,352 Z" fill="${k}" stroke="${rand}"/>`);
        s.push(`<path d="M212,300 C216,282 230,282 234,300" stroke="${lichter(k, .3)}" stroke-width="4" fill="none"/>`);
      } else if (soort === 'handen') {
        s.push(`<circle cx="114" cy="384" r="17" fill="${k}" stroke="${rand}"/>`);
        s.push(`<circle cx="206" cy="384" r="17" fill="${k}" stroke="${rand}"/>`);
      } else if (soort === 'bril') {
        s.push(`<g fill="${lichter(k, .55)}" stroke="${k}" stroke-width="3" opacity=".55"><rect x="116" y="112" width="40" height="30" rx="8"/><rect x="164" y="112" width="40" height="30" rx="8"/><path d="M156,124 L164,124" fill="none"/></g>`);
      }
    }

    // Extra's door het weer.
    if (extras.includes('muts')) {
      s.push(`<path d="M104,92 C104,48 128,26 160,26 C192,26 216,48 216,92 C196,78 124,78 104,92 Z" fill="#b4544f" stroke="${rand}"/>`);
      s.push(`<path d="M102,84 C126,70 194,70 218,84 L220,102 C194,86 126,86 100,102 Z" fill="#c96b64" stroke="${rand}"/>`);
      s.push(`<circle cx="160" cy="20" r="12" fill="#c96b64" stroke="${rand}"/>`);
    }
    if (extras.includes('das')) {
      s.push(`<path d="M124,184 C144,202 176,202 196,184 L198,206 C176,222 144,222 122,206 Z" fill="#5f7ea6" stroke="${rand}"/>`);
      s.push(`<path d="M188,202 C198,226 202,250 198,272 L178,268 C182,244 182,222 176,204 Z" fill="#6d8cb4" stroke="${rand}"/>`);
    }
    if (extras.includes('wanten')) {
      s.push(`<circle cx="114" cy="384" r="17" fill="#5f7ea6" stroke="${rand}"/>`);
      s.push(`<circle cx="206" cy="384" r="17" fill="#5f7ea6" stroke="${rand}"/>`);
      s.push(`<path d="M109,384 C111,380 117,380 119,384" stroke="#a8bdd6" stroke-width="3" fill="none"/>`);
      s.push(`<path d="M201,384 C203,380 209,380 211,384" stroke="#a8bdd6" stroke-width="3" fill="none"/>`);
    }

    const defs = `<defs>
      <linearGradient id="${id}vlak" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="${POP.achtergrond[0]}"/><stop offset="1" stop-color="${POP.achtergrond[1]}"/>
      </linearGradient>
      <radialGradient id="${id}huid" cx="0.42" cy="0.34" r="0.72">
        <stop offset="0" stop-color="${lichter(POP.huid, .3)}"/><stop offset="1" stop-color="${POP.huid}"/>
      </radialGradient>
      <linearGradient id="${id}haar" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="${POP.haar}"/><stop offset="1" stop-color="${POP.haarDonker}"/>
      </linearGradient>
      <linearGradient id="${id}jas" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="${lichter(jaskleur || '#33456b', .22)}"/><stop offset="1" stop-color="${donkerder(jaskleur || '#33456b', .14)}"/>
      </linearGradient>
      <filter id="${id}vacht" x="-15%" y="-15%" width="130%" height="130%">
        <feTurbulence type="fractalNoise" baseFrequency="1.1" numOctaves="2" seed="9" result="ruis"/>
        <feDisplacementMap in="SourceGraphic" in2="ruis" scale="4" xChannelSelector="R" yChannelSelector="G"/>
      </filter>
    </defs>`;

    return `<svg class="pop" viewBox="0 0 320 620" role="img" aria-label="De pop met het kledingadvies aan" xmlns="http://www.w3.org/2000/svg">${defs}${s.join('')}</svg>`;
  }

  return { LAAG_VAN_CATEGORIE, TERUGVAL, POP, kleurVan, accessoireSoort, delenVanAdvies, lijstVanDelen, popSVG };
});
