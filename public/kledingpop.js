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
  // De maten komen uit de foto die Tom stuurde — een meisje van ruim zes hoofden hoog, smalle
  // schouders, lang blond haar dat langs het gezicht voor de schouders valt, een open fleecejas
  // tot op de heup, een spijkerbroek die vanaf de knie wijd uitloopt en stevige sneakers.
  //
  // De tekening is opgebouwd als een zachte 3D-render in plaats van als een kleurplaat: elk vlak
  // heeft een verloop, elke laag een slagschaduw, het haar bestaat uit losse strengen en de
  // stof krijgt plooien en naden. Alles hangt aan één ankerpuntentabel P, zodat kleding en lijf
  // altijd op elkaar passen.
  const P = {
    kruin: 24,
    kop: { cx: 160, cy: 74, rx: 33, ry: 41 },   // kin op 115
    nek: { top: 104, bot: 140 },
    schouder: 148,
    taille: 240,
    heup: 272,
    knie: 376, zoom: 468, grond: 512,
    oog: { y: 78, links: 147, rechts: 173, rx: 9, ry: 10 },
    mond: 104,
    hand: { y: 330, xl: 102, xr: 218, rx: 6.4, ry: 8.4 },
  };

  function popSVG(delen, opties) {
    const o = opties || {};
    const id = 'pop' + Math.abs(o.teller == null ? 0 : o.teller);
    const rand = POP.rand;
    const zachtRand = 'rgba(74,58,86,.10)';
    const jaskleur = delen.jas ? delen.jas.hex : '#33456b';
    const heeftJurk = Boolean(delen.jurk);
    const bovenkleur = heeftJurk ? delen.jurk.hex : (delen.top ? delen.top.hex : POP.huid);
    const isRok = Boolean(delen.onder && tekst(delen.onder.categorie).toLowerCase() === 'rok');
    const onderkleur = delen.onder ? delen.onder.hex : '#3f5b86';
    const schoenkleur = delen.schoenen ? delen.schoenen.hex : '#e9e6df';
    const heeftJas = Boolean(delen.jas);
    const heeftBoven = Boolean(heeftJurk || delen.top);
    const langeMouw = heeftJas || /trui|vest|overhemd|bov|blouse/i.test(tekst(delen.top && delen.top.categorie));
    const extras = (delen.extra || []).map(e => e.soort);
    const u = n => `url(#${id}${n})`;
    const s = [];
    // Schaduw onder een kledingstuk: zacht en donker, zodat de lagen van elkaar loskomen.
    const schaduw = (d, dekking) => `<path d="${d}" fill="#4a3240" opacity="${dekking == null ? .16 : dekking}" filter="url(#${id}zacht)"/>`;

    // Achtergrond: een warm vlak met een gloed en een zachte schaduw op de grond, zodat de pop staat.
    if (o.achtergrond !== false) {
      s.push(`<rect x="0" y="0" width="320" height="620" rx="28" fill="url(#${id}vlak)"/>`);
      s.push(`<ellipse cx="160" cy="270" rx="200" ry="240" fill="url(#${id}gloed)"/>`);
    }
    s.push(`<ellipse cx="160" cy="${P.grond}" rx="86" ry="13" fill="#5b4636" opacity=".20" filter="url(#${id}zachtGroot)"/>`);

    // Achterkant haar: een dichte massa met losse strengen, zodat het haar leest als haar.
    const strengenAchter = [];
    for (let i = 0; i < 13; i++) {
      const x = 100 + i * 10;
      const zwaai = i % 2 ? 3 : -3;
      strengenAchter.push(`<path d="M${x},${40 + (i % 3) * 6} C${x - 5},${104 + (i % 4) * 4} ${x + zwaai},${170 + (i % 5) * 5} ${x - 2},${228 - (i % 3) * 6}" stroke="${i % 3 === 0 ? '#e0b45f' : (i % 3 === 1 ? '#f7dc9c' : '#ecc471')}" stroke-width="${i % 3 === 0 ? 1.4 : 2}" fill="none" opacity=".55"/>`);
    }
    s.push(`<g data-laag="haar-achter">
      <path d="M96,100 C92,46 126,${P.kruin} 160,${P.kruin} C194,${P.kruin} 228,46 224,100 C232,150 236,200 234,240 C232,258 196,266 160,266 C124,266 88,258 86,240 C84,200 88,150 96,100 Z" fill="${u('haar')}" stroke="${rand}"/>
      <g clip-path="url(#${id}clipAchter)">${strengenAchter.join('')}
      <path d="M104,90 C118,60 200,58 216,88" stroke="#fbe7b4" stroke-width="7" fill="none" opacity=".35" filter="url(#${id}zacht)"/></g>
    </g>`);

    // Benen: huid met verloop en een zachte schaduw aan de binnenkant.
    s.push(`<g data-laag="benen">
      <path d="M140,${P.heup} C138,330 140,400 138,470 L156,470 C156,400 156,330 156,${P.heup} Z" fill="${u('huid')}" stroke="${rand}"/>
      <path d="M180,${P.heup} C182,330 180,400 182,470 L164,470 C164,400 164,330 164,${P.heup} Z" fill="${u('huid')}" stroke="${rand}"/>
      ${schaduw('M150,272 C150,340 150,410 150,470 L156,470 C156,410 156,340 156,272 Z', .18)}
      ${schaduw('M170,272 C170,340 170,410 170,470 L164,470 C164,410 164,340 164,272 Z', .18)}
    </g>`);

    // Schoenen: sneakers met verloop, een dikke lichte zool, veters en een schaduw eronder.
    const schoen = spiegel => `<g data-laag="schoenen" transform="translate(${spiegel ? 320 : 0},0) scale(${spiegel ? -1 : 1},1)">
      <ellipse cx="138" cy="506" rx="31" ry="7" fill="#5b4636" opacity=".22" filter="url(#${id}zacht)"/>
      <path d="M126,468 C120,476 114,488 117,497 C120,505 130,508 142,508 L157,508 C159,498 159,482 157,468 C146,475 134,475 126,468 Z" fill="${u('schoen')}" stroke="${rand}"/>
      <path d="M126,468 C133,474 140,477 148,478 C152,478 155,476 157,468 L157,482 C150,485 138,485 128,481 Z" fill="#ffffff" opacity=".35"/>
      <path d="M115,493 C124,504 152,506 158,493 L161,503 C155,514 119,514 115,503 Z" fill="#fbfaf7" stroke="${rand}"/>
      <path d="M115,501 C124,510 152,512 160,501" stroke="#b9b0a0" stroke-width="2" fill="none" opacity=".8"/>
      <path d="M122,475 C133,481 146,481 156,475" stroke="${donkerder(schoenkleur, .22)}" stroke-width="2.4" fill="none"/>
      <path d="M119,487 C131,494 148,494 157,487" stroke="#cfc6b4" stroke-width="2.4" fill="none"/>
      <path d="M127,473 L133,481 M136,473 L142,481 M145,474 L150,481" stroke="#ffffff" stroke-width="1.8" fill="none" opacity=".75"/>
      <path d="M122,498 C133,503 147,503 157,498" stroke="${donkerder(schoenkleur, .16)}" stroke-width="2" fill="none"/>
      </g>`;
    s.push(schoen(false), schoen(true));

    // Broek of rok over de benen, met plooien en naden.
    if (delen.onder && !heeftJurk) {
      if (isRok) {
        s.push(`<g data-laag="rok">
          <path d="M116,262 C116,268 114,272 110,278 L98,392 C96,402 106,408 118,408 L202,408 C214,408 224,402 222,392 L210,278 C206,272 204,268 204,262 Z" fill="${u('onder')}" stroke="${rand}"/>
          <path d="M116,266 C138,278 182,278 204,266 L205,276 C182,288 138,288 115,276 Z" fill="${lichter(onderkleur, .28)}" opacity=".9"/>
          <path d="M98,392 C126,406 194,406 222,392" stroke="${donkerder(onderkleur, .18)}" stroke-width="4" fill="none" opacity=".55"/>
          <path d="M136,282 C132,324 128,366 126,402" stroke="${donkerder(onderkleur, .14)}" stroke-width="3" fill="none" opacity=".6"/>
          <path d="M184,282 C188,324 192,366 194,402" stroke="${donkerder(onderkleur, .14)}" stroke-width="3" fill="none" opacity=".6"/>
          <path d="M160,286 C158,324 158,364 158,402" stroke="${lichter(onderkleur, .16)}" stroke-width="6" fill="none" opacity=".35"/>
          ${schaduw('M110,398 C140,412 180,412 210,398 L212,408 C182,420 138,420 108,408 Z', .18)}
        </g>`);
      } else {
        s.push(`<g data-laag="broek">
          <path d="M122,272 C124,308 130,344 133,378 C135,412 126,450 116,468 C114,476 120,480 128,480 L158,480 C158,444 158,406 158,378 C158,340 158,306 158,272 Z" fill="${u('onder')}" stroke="${rand}"/>
          <path d="M198,272 C196,308 190,344 187,378 C185,412 194,450 204,468 C206,476 200,480 192,480 L162,480 C162,444 162,406 162,378 C162,340 162,306 162,272 Z" fill="${u('onder')}" stroke="${rand}"/>
          <path d="M118,262 C138,272 182,272 202,262 L204,278 C182,288 138,288 116,278 Z" fill="${lichter(onderkleur, .12)}" stroke="${rand}"/>
          <path d="M118,264 C138,273 182,273 202,264" stroke="${lichter(onderkleur, .3)}" stroke-width="3" fill="none" opacity=".7"/>
          <circle cx="160" cy="270" r="3.2" fill="${lichter(onderkleur, .5)}" stroke="${rand}"/>
          <path d="M160,274 L160,300" stroke="${donkerder(onderkleur, .2)}" stroke-width="2.4" fill="none" opacity=".8"/>
          <path d="M124,286 C136,294 145,300 149,304" stroke="${donkerder(onderkleur, .16)}" stroke-width="2.4" fill="none"/>
          <path d="M196,286 C184,294 175,300 171,304" stroke="${donkerder(onderkleur, .16)}" stroke-width="2.4" fill="none"/>
          <path d="M128,300 C132,314 134,326 134,338" stroke="${lichter(onderkleur, .16)}" stroke-width="5" fill="none" opacity=".3"/>
          <path d="M192,300 C188,314 186,326 186,338" stroke="${lichter(onderkleur, .16)}" stroke-width="5" fill="none" opacity=".3"/>
          <path d="M134,374 C144,380 154,382 158,382" stroke="${donkerder(onderkleur, .14)}" stroke-width="2.4" fill="none" opacity=".7"/>
          <path d="M186,374 C176,380 166,382 162,382" stroke="${donkerder(onderkleur, .14)}" stroke-width="2.4" fill="none" opacity=".7"/>
          <path d="M136,400 C140,408 142,416 144,424" stroke="${donkerder(onderkleur, .12)}" stroke-width="3" fill="none" opacity=".5"/>
          <path d="M184,400 C180,408 178,416 176,424" stroke="${donkerder(onderkleur, .12)}" stroke-width="3" fill="none" opacity=".5"/>
          <path d="M116,472 C126,478 150,478 158,472" stroke="${donkerder(onderkleur, .28)}" stroke-width="4" fill="none"/>
          <path d="M204,472 C194,478 170,478 162,472" stroke="${donkerder(onderkleur, .28)}" stroke-width="4" fill="none"/>
          <path d="M138,290 C136,334 140,392 126,470" stroke="${lichter(onderkleur, .14)}" stroke-width="7" fill="none" opacity=".16"/>
          <path d="M182,290 C184,334 180,392 194,470" stroke="${lichter(onderkleur, .14)}" stroke-width="7" fill="none" opacity=".16"/>
          <path d="M158,276 C158,340 158,410 158,474 L154,476 C154,410 154,340 154,276 Z" fill="${donkerder(onderkleur, .2)}" opacity=".5"/>
          <path d="M162,276 C162,340 162,410 162,474 L166,476 C166,410 166,340 166,276 Z" fill="${donkerder(onderkleur, .2)}" opacity=".5"/>
          ${schaduw('M112,462 C122,474 150,476 156,466 L158,476 C150,484 120,482 110,472 Z', .16)}
        </g>`);
      }
    }

    // Nek met schaduw onder de kin. Staat vóór de kleding, zodat de kraag er netjes overheen valt.
    s.push(`<g data-laag="nek">
      <path d="M150,${P.nek.top} L170,${P.nek.top} L171,${P.nek.bot} L149,${P.nek.bot} Z" fill="${u('huid')}"/>
      <path d="M149,108 C148,116 148,124 150,${P.nek.bot} L171,${P.nek.bot} C173,124 173,116 172,108 Z" fill="#c9885c" opacity=".35"/>
      <path d="M148,116 C153,123 167,123 172,116" stroke="#c9885c" stroke-width="4" fill="none" opacity=".5" filter="url(#${id}zacht)"/>
    </g>`);

    // Armen (huid) met een ronde schaduw aan de binnenkant.
    s.push(`<path data-laag="arm" d="M112,152 C106,192 104,244 103,296 C102,312 102,322 102,326" stroke="${u('arm')}" stroke-width="19" stroke-linecap="round" fill="none"/>`);
    s.push(`<path data-laag="arm" d="M208,152 C214,192 216,244 217,296 C218,312 218,322 218,326" stroke="${u('arm')}" stroke-width="19" stroke-linecap="round" fill="none"/>`);

    // Bovenkleding of jurk: gebreide trui met ribbels en plooien, of een jurk over de benen.
    if (heeftJurk) {
      s.push(`<g data-laag="jurk">
        <path d="M106,152 C120,140 200,140 214,152 C216,180 212,212 208,232 C214,268 226,346 234,398 C236,408 228,414 216,414 L104,414 C92,414 84,408 86,398 C94,346 106,268 112,232 C108,212 104,180 106,152 Z" fill="${u('jurk')}" stroke="${rand}"/>
        <path d="M112,232 C132,244 188,244 208,232" stroke="${donkerder(bovenkleur, .22)}" stroke-width="5" fill="none" opacity=".5"/>
        <path d="M90,398 C118,412 202,412 230,398" stroke="${lichter(bovenkleur, .3)}" stroke-width="8" fill="none" opacity=".55"/>
        <path d="M140,150 C147,166 173,166 180,150 C173,160 147,160 140,150 Z" fill="${donkerder(bovenkleur, .16)}" stroke="${rand}"/>
        <path d="M118,182 C144,176 176,176 202,182" stroke="${lichter(bovenkleur, .2)}" stroke-width="4" fill="none" opacity=".5"/>
        <path d="M124,196 C120,238 122,300 118,394" stroke="${lichter(bovenkleur, .24)}" stroke-width="9" fill="none" opacity=".28"/>
        <path d="M196,196 C200,238 198,300 202,394" stroke="${lichter(bovenkleur, .24)}" stroke-width="9" fill="none" opacity=".28"/>
        <path d="M160,196 C156,250 158,330 160,394" stroke="${donkerder(bovenkleur, .16)}" stroke-width="10" fill="none" opacity=".3"/>
      </g>`);
    } else if (delen.top) {
      const ribbels = [];
      for (let i = 0; i < 7; i++) {
        const x = 141 + i * 6;
        ribbels.push(`<path d="M${x},${168 + Math.abs(i - 3) * 2} C${x - 3},${204} ${x - 3},${236} ${x},${264}" stroke="${donkerder(bovenkleur, .12)}" stroke-width="2" fill="none" opacity=".4"/>`);
      }
      s.push(`<g data-laag="top">
        <path d="M104,150 C118,138 202,138 216,150 C218,180 214,212 210,232 C214,248 216,260 214,270 L106,270 C104,260 106,248 110,232 C106,212 102,180 104,150 Z" fill="${u('top')}" stroke="${rand}"/>
        <path d="M138,132 C146,156 174,156 182,132 C174,146 146,146 138,132 Z" fill="${donkerder(bovenkleur, .18)}" stroke="${rand}"/>
        <path d="M112,262 C140,274 180,274 208,262" stroke="${donkerder(bovenkleur, .16)}" stroke-width="5" fill="none" opacity=".5"/>
        <path d="M116,200 C110,216 110,236 114,258" stroke="${lichter(bovenkleur, .22)}" stroke-width="7" fill="none" opacity=".35"/>
        <path d="M204,200 C210,216 210,236 206,258" stroke="${lichter(bovenkleur, .22)}" stroke-width="7" fill="none" opacity=".35"/>
        ${ribbels.join('')}
        ${schaduw('M106,258 C140,272 180,272 214,258 L214,272 C180,286 140,286 106,272 Z', .18)}
      </g>`);
    } else {
      s.push(`<g data-laag="lijf"><path d="M104,150 C118,138 202,138 216,150 C218,180 214,212 210,232 C214,248 216,260 214,270 L106,270 C104,260 106,248 110,232 C106,212 102,180 104,150 Z" fill="${u('huid')}" stroke="${rand}"/></g>`);
    }

    // Mouwen: kort bij een t-shirt, lang bij een trui of jas, met een manchet onderaan.
    if (heeftBoven) {
      const mouw = heeftJas ? jaskleur : bovenkleur;
      if (langeMouw) {
        s.push(`<g data-laag="mouw">
          <path d="M112,154 C106,192 104,244 103,294 C102,310 102,320 102,324" stroke="${heeftJas ? u('jas') : u('top')}" stroke-width="22" stroke-linecap="round" fill="none"/>
          <path d="M208,154 C214,192 216,244 217,294 C218,310 218,320 218,324" stroke="${heeftJas ? u('jas') : u('top')}" stroke-width="22" stroke-linecap="round" fill="none"/>
          <path d="M107,170 C104,200 102,240 101,286" stroke="${lichter(mouw, .16)}" stroke-width="6" fill="none" opacity=".28" stroke-linecap="round"/>
          <path d="M213,170 C216,200 218,240 219,286" stroke="${lichter(mouw, .16)}" stroke-width="6" fill="none" opacity=".28" stroke-linecap="round"/>
          <path d="M109,214 C106,226 105,236 105,246" stroke="${donkerder(mouw, .18)}" stroke-width="3" fill="none" opacity=".45"/>
          <path d="M211,214 C214,226 215,236 215,246" stroke="${donkerder(mouw, .18)}" stroke-width="3" fill="none" opacity=".45"/>
          <path d="M102,316 C102,322 102,326 102,330" stroke="${lichter(mouw, .3)}" stroke-width="23" stroke-linecap="round" fill="none"/>
          <path d="M218,316 C218,322 218,326 218,330" stroke="${lichter(mouw, .3)}" stroke-width="23" stroke-linecap="round" fill="none"/>
        </g>`);
      } else {
        s.push(`<g data-laag="mouw">
          <path d="M112,154 C107,176 106,196 108,214" stroke="${u('top')}" stroke-width="22" stroke-linecap="round" fill="none"/>
          <path d="M208,154 C213,176 214,196 212,214" stroke="${u('top')}" stroke-width="22" stroke-linecap="round" fill="none"/>
          <path d="M108,212 C108,218 108,222 108,226" stroke="${lichter(mouw, .28)}" stroke-width="23" stroke-linecap="round" fill="none"/>
          <path d="M212,212 C212,218 212,222 212,226" stroke="${lichter(mouw, .28)}" stroke-width="23" stroke-linecap="round" fill="none"/>
        </g>`);
      }
    }
    s.push(`<ellipse data-laag="hand" cx="${P.hand.xl}" cy="${P.hand.y}" rx="${P.hand.rx}" ry="${P.hand.ry}" fill="${u('huid')}" stroke="${rand}"/>`);
    s.push(`<ellipse data-laag="hand" cx="${P.hand.xr}" cy="${P.hand.y}" rx="${P.hand.rx}" ry="${P.hand.ry}" fill="${u('huid')}" stroke="${rand}"/>`);
    s.push(`<path data-laag="hand" d="M100,326 C100,332 102,336 104,338" stroke="#c9885c" stroke-width="2" fill="none" opacity=".5"/>`);
    s.push(`<path data-laag="hand" d="M220,326 C220,332 218,336 216,338" stroke="#c9885c" stroke-width="2" fill="none" opacity=".5"/>`);

    // De jas: een open fleece met een kraag van pluisjes, plooien in de mouwen en een schaduw
    // op de trui eronder.
    if (heeftJas) {
      const jasDonker = donkerder(jaskleur, .2);
      const pluis = (cx0, cy0, cx1, cy1, n) => {
        let uit = '';
        for (let i = 0; i <= n; i++) {
          const t = i / n;
          uit += `<circle cx="${(cx0 + (cx1 - cx0) * t).toFixed(1)}" cy="${(cy0 + (cy1 - cy0) * t).toFixed(1)}" r="${(1.6 + (i % 2) * .4).toFixed(1)}" fill="${lichter(jaskleur, .45)}" opacity=".38"/>`;
        }
        return uit;
      };
      s.push(`<g data-laag="jas">`);
      s.push(schaduw('M104,152 C118,140 202,140 216,152 C216,200 212,236 208,268 L112,268 C108,236 104,200 104,152 Z', .12));
      s.push(`<g filter="url(#${id}vacht)">`);
      s.push(`<path d="M102,160 C96,150 102,140 114,136 L140,152 L142,264 C142,268 138,272 134,272 L114,274 C106,274 100,268 99,258 Z" fill="${u('jas')}" stroke="${rand}"/>`);
      s.push(`<path d="M218,160 C224,150 218,140 206,136 L180,152 L178,264 C178,268 182,272 186,272 L206,274 C214,274 220,268 221,258 Z" fill="${u('jas')}" stroke="${rand}"/>`);
      s.push(`<path d="M118,136 C128,120 192,120 202,136 C196,154 186,164 160,164 C134,164 124,154 118,136 Z" fill="${u('jas')}" stroke="${rand}"/>`);
      s.push(`</g>`);
      s.push(`<path d="M126,134 C136,144 184,144 194,134" stroke="${lichter(jaskleur, .26)}" stroke-width="3" fill="none" opacity=".7"/>`);
      s.push(`<path d="M142,158 L142,268" stroke="${jasDonker}" stroke-width="2.6" fill="none" opacity=".85"/>`);
      s.push(`<path d="M178,158 L178,268" stroke="${jasDonker}" stroke-width="2.6" fill="none" opacity=".85"/>`);
      s.push(`<path d="M146,166 C144,204 144,238 146,266" stroke="${lichter(jaskleur, .18)}" stroke-width="4" fill="none" opacity=".25"/>`);
      s.push(`<path d="M174,166 C176,204 176,238 174,266" stroke="${lichter(jaskleur, .18)}" stroke-width="4" fill="none" opacity=".25"/>`);
      s.push(`<circle cx="160" cy="172" r="3.4" fill="${lichter(jaskleur, .6)}" stroke="${rand}"/>`);
      s.push(`<path d="M160,176 L160,190" stroke="${lichter(jaskleur, .6)}" stroke-width="2.4"/>`);
      s.push(`<path d="M108,230 L128,234" stroke="${jasDonker}" stroke-width="4" fill="none" stroke-linecap="round"/>`);
      s.push(`<path d="M212,230 L192,234" stroke="${jasDonker}" stroke-width="4" fill="none" stroke-linecap="round"/>`);
      s.push(`<path d="M102,262 C111,270 132,272 140,270" stroke="${jasDonker}" stroke-width="4" fill="none" opacity=".8"/>`);
      s.push(`<path d="M218,262 C209,270 188,272 180,270" stroke="${jasDonker}" stroke-width="4" fill="none" opacity=".8"/>`);
      // Pluisjes langs de kraag en de open randen: dat maakt er een fleece van.
      s.push(pluis(122, 129, 198, 129, 14));
      s.push(`</g>`);
    }

    // Oren achter het haar langs, en het hoofd met een zachte schaduw onder de kaaklijn.
    s.push(`<ellipse cx="130" cy="86" rx="5.5" ry="8" fill="${u('huid')}" stroke="${rand}"/>`);
    s.push(`<ellipse cx="190" cy="86" rx="5.5" ry="8" fill="${u('huid')}" stroke="${rand}"/>`);
    s.push(`<ellipse data-laag="hoofd" cx="${P.kop.cx}" cy="${P.kop.cy}" rx="${P.kop.rx}" ry="${P.kop.ry}" fill="${u('huid')}" stroke="${rand}"/>`);

    // Gezicht: grote glanzende ogen met oogleden en wimpers, dunne wenkbrauwen, een klein neusje,
    // blosjes en een open glimlach met tanden.
    s.push(`<g data-laag="gezicht">
      <ellipse cx="${P.oog.links - 1}" cy="${P.oog.y - 3}" rx="11.5" ry="10" fill="#d99a72" opacity=".22" filter="url(#${id}zacht)"/>
      <ellipse cx="${P.oog.rechts + 1}" cy="${P.oog.y - 3}" rx="11.5" ry="10" fill="#d99a72" opacity=".22" filter="url(#${id}zacht)"/>
      <ellipse cx="${P.oog.links}" cy="${P.oog.y}" rx="${P.oog.rx}" ry="${P.oog.ry}" fill="${u('oogwit')}" stroke="${zachtRand}"/>
      <ellipse cx="${P.oog.rechts}" cy="${P.oog.y}" rx="${P.oog.rx}" ry="${P.oog.ry}" fill="${u('oogwit')}" stroke="${zachtRand}"/>
      <circle cx="${P.oog.links}" cy="${P.oog.y + 1}" r="7.3" fill="${u('iris')}"/>
      <circle cx="${P.oog.rechts}" cy="${P.oog.y + 1}" r="7.3" fill="${u('iris')}"/>
      <circle cx="${P.oog.links}" cy="${P.oog.y + 1}" r="7.3" fill="none" stroke="#24557f" stroke-width="1.5" opacity=".8"/>
      <circle cx="${P.oog.rechts}" cy="${P.oog.y + 1}" r="7.3" fill="none" stroke="#24557f" stroke-width="1.5" opacity=".8"/>
      <circle cx="${P.oog.links}" cy="${P.oog.y + 2}" r="3.4" fill="#1d2733"/>
      <circle cx="${P.oog.rechts}" cy="${P.oog.y + 2}" r="3.4" fill="#1d2733"/>
      <circle cx="${P.oog.links - 2.8}" cy="${P.oog.y - 3}" r="2.7" fill="#ffffff" opacity=".95"/>
      <circle cx="${P.oog.rechts - 2.8}" cy="${P.oog.y - 3}" r="2.7" fill="#ffffff" opacity=".95"/>
      <circle cx="${P.oog.links + 3}" cy="${P.oog.y + 4}" r="1.3" fill="#ffffff" opacity=".6"/>
      <circle cx="${P.oog.rechts + 3}" cy="${P.oog.y + 4}" r="1.3" fill="#ffffff" opacity=".6"/>
      <path d="M${P.oog.links - 10},${P.oog.y - 1} C${P.oog.links - 6},${P.oog.y - 11} ${P.oog.links + 6},${P.oog.y - 11} ${P.oog.links + 10},${P.oog.y - 2}" stroke="#3b2c22" stroke-width="2.8" fill="none" stroke-linecap="round"/>
      <path d="M${P.oog.rechts - 10},${P.oog.y - 2} C${P.oog.rechts - 6},${P.oog.y - 11} ${P.oog.rechts + 6},${P.oog.y - 11} ${P.oog.rechts + 10},${P.oog.y - 1}" stroke="#3b2c22" stroke-width="2.8" fill="none" stroke-linecap="round"/>
      <path d="M${P.oog.links + 8},${P.oog.y - 7} L${P.oog.links + 13},${P.oog.y - 10}" stroke="#3b2c22" stroke-width="2" fill="none" stroke-linecap="round"/>
      <path d="M${P.oog.rechts - 8},${P.oog.y - 7} L${P.oog.rechts - 13},${P.oog.y - 10}" stroke="#3b2c22" stroke-width="2" fill="none" stroke-linecap="round"/>
      <path d="M${P.oog.links - 9},${P.oog.y + 8} C${P.oog.links - 4},${P.oog.y + 12} ${P.oog.links + 4},${P.oog.y + 12} ${P.oog.links + 9},${P.oog.y + 8}" stroke="#c9885c" stroke-width="1.4" fill="none" opacity=".5"/>
      <path d="M${P.oog.rechts - 9},${P.oog.y + 8} C${P.oog.rechts - 4},${P.oog.y + 12} ${P.oog.rechts + 4},${P.oog.y + 12} ${P.oog.rechts + 9},${P.oog.y + 8}" stroke="#c9885c" stroke-width="1.4" fill="none" opacity=".5"/>
      <path d="M138,62 C144,56 153,55 159,59" stroke="#b07f3c" stroke-width="2.6" fill="none" stroke-linecap="round"/>
      <path d="M162,59 C168,55 177,56 183,62" stroke="#b07f3c" stroke-width="2.6" fill="none" stroke-linecap="round"/>
      <path d="M158,90 C161,94 161,97 157,98" stroke="#c9885c" stroke-width="2.4" fill="none" stroke-linecap="round" opacity=".8"/>
      <ellipse cx="153" cy="94" rx="1.6" ry="2.2" fill="#c9885c" opacity=".45"/>
      <ellipse cx="167" cy="94" rx="1.6" ry="2.2" fill="#c9885c" opacity=".45"/>
      <ellipse cx="160" cy="93" rx="6" ry="4" fill="#ffffff" opacity=".35" filter="url(#${id}zacht)"/>
      <path d="M150,102 C154,110 166,110 170,102 C166,106 154,106 150,102 Z" fill="${u('mond')}"/>
      <path d="M152,102.5 C156,105 164,105 168,102.5 C164,104.5 156,104.5 152,102.5 Z" fill="#fdfbf7"/>
      <path d="M150,102 C154,107 166,107 170,102" stroke="#8f4149" stroke-width="1.2" fill="none" opacity=".7"/>
      <ellipse cx="160" cy="107" rx="6" ry="2.6" fill="#f2a2a6" opacity=".4"/>
      <ellipse cx="130" cy="94" rx="8" ry="5" fill="#f08f8f" opacity=".3" filter="url(#${id}zacht)"/>
      <ellipse cx="190" cy="94" rx="8" ry="5" fill="#ef8f8f" opacity=".3" filter="url(#${id}zacht)"/>
      <path d="M143,116 C152,122 168,122 177,116" stroke="#c9885c" stroke-width="4" fill="none" opacity=".3" filter="url(#${id}zacht)"/>
    </g>`);

    // Haar: een scheiding bovenop, strengen die langs het gezicht vallen en lokken voor de
    // schouders, met een lichte glans over de bovenkant.
    const strengenVoor = [];
    for (let i = 0; i < 4; i++) {
      const x = 106 + i * 4;
      strengenVoor.push(`<path d="M${x},${78 + i * 2} C${x - 3},${120 + i * 10} ${x - 2},${160 + i * 12} ${x + 1},${200 + i * 4}" stroke="${i % 2 ? '#f7dc9c' : '#e6b967'}" stroke-width="1.6" fill="none" opacity=".6"/>`);
      const r = 214 - i * 4;
      strengenVoor.push(`<path d="M${r},${78 + i * 2} C${r + 3},${120 + i * 10} ${r + 2},${160 + i * 12} ${r - 1},${200 + i * 4}" stroke="${i % 2 ? '#f7dc9c' : '#e6b967'}" stroke-width="1.6" fill="none" opacity=".6"/>`);
    }
    s.push(`<g data-laag="haar-voor">
      <path d="M96,100 C92,46 126,${P.kruin} 160,${P.kruin} C194,${P.kruin} 228,46 224,100 C214,86 200,78 188,80 C180,70 140,70 132,80 C120,78 106,86 96,100 Z" fill="${u('haar')}" stroke="${rand}"/>
      <path d="M112,72 C108,112 107,158 109,200 C110,226 113,244 119,250 C125,254 131,248 130,236 C127,196 124,150 123,116 C122,98 117,82 115,74 Z" fill="${u('haar')}" stroke="${rand}"/>
      <path d="M208,72 C212,112 213,158 211,200 C210,226 207,244 201,250 C195,254 189,248 190,236 C193,196 196,150 197,116 C198,98 203,82 205,74 Z" fill="${u('haar')}" stroke="${rand}"/>
      <path d="M112,112 C110,148 110,184 112,206" stroke="${lichter(POP.haar, .35)}" stroke-width="3.4" fill="none" opacity=".45"/>
      <path d="M208,112 C210,148 210,184 208,206" stroke="${lichter(POP.haar, .35)}" stroke-width="3.4" fill="none" opacity=".45"/>
      <g clip-path="url(#${id}clipVoor)">${strengenVoor.join('')}</g>
      <path d="M176,32 C162,48 150,66 146,84" stroke="#c79a48" stroke-width="2.6" fill="none" opacity=".5"/>
      <path d="M116,56 C136,38 184,38 204,58" stroke="#fbe7b4" stroke-width="9" fill="none" opacity=".4" filter="url(#${id}zacht)"/>
      <path d="M128,84 C140,72 180,72 192,84" stroke="#c79a48" stroke-width="2.2" fill="none" opacity=".3"/>
      <path d="M100,110 C98,150 98,186 104,210" stroke="#fbe7b4" stroke-width="5" fill="none" opacity=".3" filter="url(#${id}zacht)"/>
      <path d="M220,110 C222,150 222,186 216,210" stroke="#fbe7b4" stroke-width="5" fill="none" opacity=".3" filter="url(#${id}zacht)"/>
    </g>`);

    // Accessoires uit het advies: hun eigen vorm en kleur.
    for (const a of delen.accessoires) {
      const soort = accessoireSoort(a.naam), k = a.hex;
      if (soort === 'hals') {
        s.push(`<g data-laag="accessoire-hals">
          <path d="M134,152 C144,164 176,164 186,152 L188,172 C176,184 144,184 132,172 Z" fill="${k}" stroke="${rand}"/>
          <path d="M184,170 C192,190 194,210 190,226 L176,222 C179,204 179,188 174,172 Z" fill="${lichter(k, .14)}" stroke="${rand}"/>
          <path d="M140,160 C152,170 168,170 180,160" stroke="${lichter(k, .3)}" stroke-width="3" fill="none" opacity=".55"/>
          ${schaduw('M134,176 C148,188 172,188 186,176 L188,186 C172,198 148,198 132,186 Z', .16)}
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
          <path d="M112,260 C136,271 184,271 208,260" stroke="${lichter(k, .3)}" stroke-width="2.6" fill="none" opacity=".7"/>
          <rect x="152" y="264" width="16" height="12" rx="3" fill="${lichter(k, .35)}" stroke="${rand}"/>
        </g>`);
      } else if (soort === 'tas') {
        s.push(`<g data-laag="tas">
          <path d="M214,242 C222,234 240,234 248,242 L252,292 C252,298 246,302 240,302 L222,302 C216,302 210,298 210,292 Z" fill="${k}" stroke="${rand}"/>
          <path d="M220,242 C224,224 238,224 242,242" stroke="${lichter(k, .3)}" stroke-width="4" fill="none"/>
          <path d="M214,266 L248,266" stroke="${lichter(k, .2)}" stroke-width="3" fill="none" opacity=".7"/>
          <path d="M216,248 C220,244 240,244 244,250" stroke="${lichter(k, .3)}" stroke-width="3" fill="none" opacity=".5"/>
        </g>`);
      } else if (soort === 'handen') {
        s.push(`<g data-laag="wanten">
          <ellipse cx="${P.hand.xl}" cy="${P.hand.y}" rx="10" ry="12" fill="${k}" stroke="${rand}"/>
          <ellipse cx="${P.hand.xr}" cy="${P.hand.y}" rx="10" ry="12" fill="${k}" stroke="${rand}"/>
          <path d="M96,326 C98,322 106,322 108,326" stroke="${lichter(k, .35)}" stroke-width="3" fill="none"/>
          <path d="M212,326 C214,322 222,322 224,326" stroke="${lichter(k, .35)}" stroke-width="3" fill="none"/>
        </g>`);
      } else if (soort === 'bril') {
        s.push(`<g data-laag="bril" fill="#ffffff" opacity=".3" stroke="${k}" stroke-width="3">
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

    const verloop = (naam, kleur, meer) => `<linearGradient id="${id}${naam}" x1="0.15" y1="0" x2="0.55" y2="1">
        <stop offset="0" stop-color="${lichter(kleur, meer)}"/><stop offset=".5" stop-color="${kleur}"/><stop offset="1" stop-color="${donkerder(kleur, .26)}"/>
      </linearGradient>`;
    const defs = `<defs>
      <linearGradient id="${id}vlak" x1="0" y1="0" x2="0.3" y2="1">
        <stop offset="0" stop-color="${POP.achtergrond[0]}"/><stop offset="1" stop-color="${POP.achtergrond[1]}"/>
      </linearGradient>
      <radialGradient id="${id}gloed" cx="0.5" cy="0.3" r="0.62">
        <stop offset="0" stop-color="#fffaf1" stop-opacity=".95"/><stop offset="1" stop-color="#fffaf1" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="${id}huid" cx="0.38" cy="0.28" r="0.85">
        <stop offset="0" stop-color="${lichter(POP.huid, .4)}"/><stop offset=".6" stop-color="${POP.huid}"/><stop offset="1" stop-color="${donkerder(POP.huid, .12)}"/>
      </radialGradient>
      <linearGradient id="${id}arm" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stop-color="${donkerder(POP.huid, .1)}"/><stop offset=".45" stop-color="${lichter(POP.huid, .3)}"/><stop offset="1" stop-color="${POP.huid}"/>
      </linearGradient>
      <linearGradient id="${id}haar" x1="0.25" y1="0" x2="0.7" y2="1">
        <stop offset="0" stop-color="${lichter(POP.haar, .32)}"/><stop offset=".45" stop-color="${POP.haar}"/><stop offset="1" stop-color="${POP.haarDonker}"/>
      </linearGradient>
      <radialGradient id="${id}oogwit" cx="0.4" cy="0.3" r="0.8">
        <stop offset="0" stop-color="#ffffff"/><stop offset=".7" stop-color="#fbf6f0"/><stop offset="1" stop-color="#e6dcd2"/>
      </radialGradient>
      <radialGradient id="${id}iris" cx="0.4" cy="0.3" r="0.75">
        <stop offset="0" stop-color="#8fc0e6"/><stop offset=".55" stop-color="#4a8cc6"/><stop offset="1" stop-color="#27567f"/>
      </radialGradient>
      <linearGradient id="${id}mond" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#b06a72"/><stop offset="1" stop-color="#94515b"/>
      </linearGradient>
      ${verloop('jas', jaskleur, .12)}
      ${verloop('top', bovenkleur, .14)}
      ${verloop('onder', onderkleur, .1)}
      ${verloop('jurk', bovenkleur, .14)}
      ${verloop('schoen', schoenkleur, .16)}
      <clipPath id="${id}clipAchter"><path d="M96,100 C92,46 126,${P.kruin} 160,${P.kruin} C194,${P.kruin} 228,46 224,100 C232,150 236,200 234,240 C232,258 196,266 160,266 C124,266 88,258 86,240 C84,200 88,150 96,100 Z"/></clipPath>
      <clipPath id="${id}clipVoor"><path d="M96,100 C92,46 126,${P.kruin} 160,${P.kruin} C194,${P.kruin} 228,46 224,100 C214,86 200,78 188,80 C180,70 140,70 132,80 C120,78 106,86 96,100 Z"/><path d="M112,72 C108,112 107,158 109,200 C110,226 113,244 119,250 C125,254 131,248 130,236 C127,196 124,150 123,116 C122,98 117,82 115,74 Z"/><path d="M208,72 C212,112 213,158 211,200 C210,226 207,244 201,250 C195,254 189,248 190,236 C193,196 196,150 197,116 C198,98 203,82 205,74 Z"/></clipPath>
      <filter id="${id}zacht" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="2.4"/></filter>
      <filter id="${id}zachtGroot" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="6"/></filter>
      <filter id="${id}vacht" x="-15%" y="-15%" width="130%" height="130%">
        <feTurbulence type="fractalNoise" baseFrequency="1.5" numOctaves="2" seed="11" result="ruis"/>
        <feDisplacementMap in="SourceGraphic" in2="ruis" scale="2.4" xChannelSelector="R" yChannelSelector="G"/>
      </filter>
    </defs>`;

    return `<svg class="pop" viewBox="0 0 320 620" role="img" aria-label="De pop met het kledingadvies aan" xmlns="http://www.w3.org/2000/svg">${defs}${s.join('')}</svg>`;
  }

  return { LAAG_VAN_CATEGORIE, TERUGVAL, POP, kleurVan, accessoireSoort, delenVanAdvies, lijstVanDelen, popSVG };
});
