// Uitgaven: wat er per maand is uitgegeven, met een maandbudget per categorie.
//
// Dit is dezelfde tool als die in de Homebase-app (het scherm Uitgaven): bedrag, datum,
// categorie en winkel invullen, per maand het totaal en een lijst, en per categorie een
// maandbudget met een balk, het resterende bedrag en een waarschuwing als het bijna op is.
// Daar hoort ook het jaaroverzicht bij: wat er per maand is uitgegeven, het gemiddelde,
// de grootste uitgave en de verdeling over winkels.
//
// De rekenregels komen één op één uit de app, zodat een bedrag hier hetzelfde telt:
//   - de categorie van een uitgave is `categorie`, anders de winkel, anders 'Overig';
//   - waarschuwen vanaf tachtig procent van het budget, 'over' bij overschrijding;
//   - bedragen worden op twee cijfers afgerond, en een maand zonder uitgaven is nul.
const MAX_BEDRAG = 1000000;
const MAX_TEKST = 300;
const WAARSCHUWING = 0.8;
const OVERIG = 'Overig';
const CATEGORIEEN = ['Boodschappen', 'Huishouden', 'Vervoer', 'Kleding', 'Uit eten', 'Cadeaus', 'Kinderen', 'Klussen', 'Abonnementen', 'Overig'];

function rond(bedrag){
  return Math.round((Number(bedrag) || 0) * 100) / 100;
}

// Bedragen zoals in Nederland: een punt als duizendtal en een komma voor de centen.
const BEDRAG_OPMAAK = new Intl.NumberFormat('nl-NL', {minimumFractionDigits: 2, maximumFractionDigits: 2});

function bedragTekst(bedrag){
  return `€ ${BEDRAG_OPMAAK.format(rond(bedrag))}`;
}

function leeg(tekst, max = MAX_TEKST){
  return String(tekst == null ? '' : tekst).replace(/\s+/g, ' ').trim().slice(0, max);
}

function isMaand(waarde){
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(waarde || ''));
}

function isDatum(waarde){
  const tekst = String(waarde || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(tekst)) return false;
  const datum = new Date(`${tekst}T12:00:00Z`);
  return !Number.isNaN(datum.getTime()) && datum.toISOString().slice(0, 10) === tekst;
}

// De maandsleutel een aantal maanden verder of terug, ook over de jaargrens heen.
function maandVerschuif(maand, stappen){
  const teller = Number(maand.slice(0, 4)) * 12 + (Number(maand.slice(5, 7)) - 1) + Number(stappen);
  const jaar = Math.floor(teller / 12);
  const rest = ((teller % 12) + 12) % 12;
  return `${jaar}-${String(rest + 1).padStart(2, '0')}`;
}

function createUitgaven({db, nu = () => new Date()}){
  db.exec(`CREATE TABLE IF NOT EXISTS uitgaven(
      id INTEGER PRIMARY KEY,
      bedrag REAL NOT NULL,
      datum TEXT NOT NULL,
      categorie TEXT NOT NULL DEFAULT '',
      winkel TEXT NOT NULL DEFAULT '',
      notitie TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS uitgaven_datum ON uitgaven(datum);
    CREATE TABLE IF NOT EXISTS uitgaven_budget(
      categorie TEXT PRIMARY KEY,
      bedrag REAL NOT NULL DEFAULT 0,
      bijgewerkt_op TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`);

  const stuur = (res, status, gegevens) => {
    res.writeHead(status, {'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store'});
    res.end(JSON.stringify(gegevens));
  };

  const vandaag = () => nu().toISOString().slice(0, 10);
  const dezeMaand = () => vandaag().slice(0, 7);

  // ---- Lezen ------------------------------------------------------------------
  const alle = () => db.prepare('SELECT * FROM uitgaven ORDER BY datum DESC, id DESC').all();

  function vanMaand(maand){
    return db.prepare('SELECT * FROM uitgaven WHERE datum LIKE ? ORDER BY datum DESC, id DESC').all(`${maand}-%`);
  }

  function naarBuiten(rij){
    return {
      ...rij,
      bedrag: rond(rij.bedrag),
      bedragTekst: bedragTekst(rij.bedrag),
      categorie: rij.categorie || '',
      categorieNaam: categorieVan(rij),
    };
  }

  // De categorie van een uitgave: die van de uitgave zelf, anders de winkel, anders Overig
  // - dezelfde val als in de app, zodat een uitgave zonder categorie nooit verdwijnt.
  function categorieVan(rij){
    const eigen = leeg(rij.categorie, 60);
    if (eigen) return eigen;
    const winkel = leeg(rij.winkel, 60);
    return winkel || OVERIG;
  }

  function maandTotaal(maand){
    return rond(vanMaand(maand).reduce((som, rij) => som + (Number(rij.bedrag) || 0), 0));
  }

  function budgetten(){
    const uit = {};
    for (const rij of db.prepare('SELECT categorie, bedrag FROM uitgaven_budget').all()) {
      if (Number(rij.bedrag) > 0) uit[rij.categorie] = rond(rij.bedrag);
    }
    return uit;
  }

  function budgetStatus(besteed, budget){
    if (budget <= 0) return 'ok';
    if (besteed > budget) return 'over';
    // Kleine marge tegen drijvende-kommafouten: tachtig procent van honderd euro waarschuwt echt.
    if (besteed + 1e-9 >= budget * WAARSCHUWING) return 'waarschuwing';
    return 'ok';
  }

  // Budget per categorie voor één maand: wat er is besteed tegenover het budget, het
  // resterende bedrag, het percentage en een signaal (waarschuwing of over).
  function budgetOverzicht(maand){
    const besteed = new Map();
    for (const rij of vanMaand(maand)) {
      const bedrag = Number(rij.bedrag);
      if (!Number.isFinite(bedrag) || bedrag <= 0) continue;
      const naam = categorieVan(rij);
      besteed.set(naam, (besteed.get(naam) || 0) + bedrag);
    }
    const ingesteld = budgetten();
    const namen = new Set([...besteed.keys(), ...Object.keys(ingesteld)]);
    const categorieën = [...namen].map(naam => {
      const budget = Math.max(0, rond(ingesteld[naam] || 0));
      const op = rond(besteed.get(naam) || 0);
      const resterend = rond(budget - op);
      return {
        categorie: naam,
        budget,
        budgetTekst: bedragTekst(budget),
        besteed: op,
        besteedTekst: bedragTekst(op),
        resterend,
        // In tekst nooit een negatief bedrag: het te veel staat er als bedrag met 'te veel' bij.
        resterendTekst: bedragTekst(Math.abs(resterend)),
        teVeel: resterend < 0,
        percentage: budget > 0 ? Math.round((op / budget) * 100) : null,
        status: budgetStatus(op, budget),
      };
    }).sort((a, b) => a.categorie.localeCompare(b.categorie, 'nl'));
    const totaalBudget = rond(categorieën.reduce((som, rij) => som + rij.budget, 0));
    const totaalBesteed = rond(categorieën.reduce((som, rij) => som + rij.besteed, 0));
    return {
      maand,
      categorieën,
      totaal: {
        budget: totaalBudget,
        budgetTekst: bedragTekst(totaalBudget),
        besteed: totaalBesteed,
        besteedTekst: bedragTekst(totaalBesteed),
        resterend: rond(totaalBudget - totaalBesteed),
        resterendTekst: bedragTekst(Math.abs(rond(totaalBudget - totaalBesteed))),
        teVeel: rond(totaalBudget - totaalBesteed) < 0,
        percentage: totaalBudget > 0 ? Math.round((totaalBesteed / totaalBudget) * 100) : null,
        status: budgetStatus(totaalBesteed, totaalBudget),
      },
    };
  }

  // Het jaaroverzicht: per maand wat er is uitgegeven, het gemiddelde per maand, de
  // grootste uitgave en de verdeling over winkels.
  function jaarOverzicht(jaar){
    const waarde = Number(jaar);
    if (!Number.isInteger(waarde) || waarde < 2000 || waarde > 2100) throw Error('Kies een jaartal tussen 2000 en 2100.');
    const van = db.prepare('SELECT * FROM uitgaven WHERE datum LIKE ?').all(`${waarde}-%`);
    const totaal = rond(van.reduce((som, rij) => som + (Number(rij.bedrag) || 0), 0));
    const maanden = Array.from({length: 12}, (_, i) => {
      const maand = `${waarde}-${String(i + 1).padStart(2, '0')}`;
      const bedrag = rond(van.filter(rij => String(rij.datum).startsWith(maand)).reduce((som, rij) => som + (Number(rij.bedrag) || 0), 0));
      return {maand, bedrag, bedragTekst: bedragTekst(bedrag)};
    });
    const perWinkel = new Map();
    for (const rij of van) {
      const naam = leeg(rij.winkel, 60) || 'Onbekend';
      const groep = perWinkel.get(naam) || {winkel: naam, bedrag: 0, aantal: 0};
      groep.bedrag += Number(rij.bedrag) || 0;
      groep.aantal += 1;
      perWinkel.set(naam, groep);
    }
    const grootste = van.slice().sort((a, b) => (Number(b.bedrag) || 0) - (Number(a.bedrag) || 0))[0] || null;
    return {
      jaar: waarde,
      totaal,
      totaalTekst: bedragTekst(totaal),
      aantal: van.length,
      gemiddeldePerMaand: rond(totaal / 12),
      gemiddeldeTekst: bedragTekst(totaal / 12),
      maanden,
      hoogsteMaand: Math.max(0, ...maanden.map(m => m.bedrag)),
      winkels: [...perWinkel.values()]
        .map(g => ({winkel: g.winkel, bedrag: rond(g.bedrag), bedragTekst: bedragTekst(g.bedrag), aantal: g.aantal}))
        .sort((a, b) => b.bedrag - a.bedrag || a.winkel.localeCompare(b.winkel, 'nl')),
      grootste: grootste ? {...naarBuiten(grootste)} : null,
    };
  }

  function suggesties(){
    const rijen = db.prepare('SELECT categorie, winkel, COUNT(*) AS aantal FROM uitgaven GROUP BY categorie, winkel').all();
    const tel = (veld) => {
      const map = new Map();
      for (const rij of rijen) {
        const naam = leeg(rij[veld], 60);
        if (!naam) continue;
        map.set(naam, (map.get(naam) || 0) + rij.aantal);
      }
      return [...map].map(([naam, aantal]) => ({naam, aantal})).sort((a, b) => b.aantal - a.aantal || a.naam.localeCompare(b.naam, 'nl'));
    };
    return {categorieën: tel('categorie'), winkels: tel('winkel'), standaardCategorieën: CATEGORIEEN};
  }

  function overzicht(maand){
    const keuze = isMaand(maand) ? maand : dezeMaand();
    const rijen = vanMaand(keuze).map(naarBuiten);
    const totaal = rond(rijen.reduce((som, rij) => som + rij.bedrag, 0));
    return {
      maand: keuze,
      vandaag: vandaag(),
      totaal,
      totaalTekst: bedragTekst(totaal),
      aantal: rijen.length,
      uitgaven: rijen,
      budget: budgetOverzicht(keuze),
      suggesties: suggesties(),
      vorigeMaand: maandVerschuif(keuze, -1),
      volgendeMaand: maandVerschuif(keuze, 1),
    };
  }

  // ---- Schrijven ---------------------------------------------------------------
  function leesInvoer(gegevens, bestaand = {}){
    const bron = gegevens || {};
    const uit = {};
    const heeft = (veld) => Object.prototype.hasOwnProperty.call(bron, veld);

    if (heeft('bedrag')) {
      const bedrag = Number(String(bron.bedrag).replace(',', '.'));
      if (!Number.isFinite(bedrag) || bedrag <= 0) throw Error('Vul een bedrag in dat groter is dan nul.');
      if (bedrag > MAX_BEDRAG) throw Error('Dat bedrag is te groot; vul iets onder een miljoen in.');
      uit.bedrag = rond(bedrag);
    } else if (bestaand.bedrag == null) {
      throw Error('Vul een bedrag in.');
    }

    if (heeft('datum')) {
      const datum = leeg(bron.datum, 10);
      if (!datum) uit.datum = vandaag();
      else if (!isDatum(datum)) throw Error('Vul een datum in als jjjj-mm-dd.');
      else uit.datum = datum;
    } else if (!bestaand.datum) {
      uit.datum = vandaag();
    }

    if (heeft('categorie')) uit.categorie = leeg(bron.categorie, 60);
    if (heeft('winkel')) uit.winkel = leeg(bron.winkel, 60);
    if (heeft('notitie')) uit.notitie = leeg(bron.notitie);
    return uit;
  }

  function voegToe(gegevens){
    const invoer = leesInvoer(gegevens);
    const rij = {
      bedrag: invoer.bedrag,
      datum: invoer.datum || vandaag(),
      categorie: invoer.categorie || '',
      winkel: invoer.winkel || '',
      notitie: invoer.notitie || '',
    };
    const uitkomst = db.prepare('INSERT INTO uitgaven(bedrag,datum,categorie,winkel,notitie) VALUES(?,?,?,?,?)')
      .run(rij.bedrag, rij.datum, rij.categorie, rij.winkel, rij.notitie);
    return naarBuiten(db.prepare('SELECT * FROM uitgaven WHERE id=?').get(Number(uitkomst.lastInsertRowid)));
  }

  function wijzig(id, gegevens){
    const bestaand = db.prepare('SELECT * FROM uitgaven WHERE id=?').get(Number(id));
    if (!bestaand) return null;
    const invoer = leesInvoer(gegevens, bestaand);
    const samen = {
      bedrag: invoer.bedrag == null ? bestaand.bedrag : invoer.bedrag,
      datum: invoer.datum == null ? bestaand.datum : invoer.datum,
      categorie: invoer.categorie == null ? bestaand.categorie : invoer.categorie,
      winkel: invoer.winkel == null ? bestaand.winkel : invoer.winkel,
      notitie: invoer.notitie == null ? bestaand.notitie : invoer.notitie,
    };
    db.prepare('UPDATE uitgaven SET bedrag=?, datum=?, categorie=?, winkel=?, notitie=? WHERE id=?')
      .run(samen.bedrag, samen.datum, samen.categorie, samen.winkel, samen.notitie, Number(id));
    return naarBuiten(db.prepare('SELECT * FROM uitgaven WHERE id=?').get(Number(id)));
  }

  function verwijder(id){
    const bestaand = db.prepare('SELECT * FROM uitgaven WHERE id=?').get(Number(id));
    if (!bestaand) return null;
    db.prepare('DELETE FROM uitgaven WHERE id=?').run(Number(id));
    return {verwijderd: true, id: Number(id)};
  }

  // Het maandbudget per categorie; nul of leeg betekent: geen budget meer voor die categorie.
  function zetBudget(gegevens){
    const categorie = leeg(gegevens && gegevens.categorie, 60);
    if (!categorie) throw Error('Kies eerst een categorie.');
    const ruw = Number(String((gegevens && gegevens.bedrag) ?? '').replace(',', '.'));
    const bedrag = Number.isFinite(ruw) ? rond(ruw) : 0;
    if (bedrag < 0) throw Error('Een budget kan niet negatief zijn.');
    if (bedrag > MAX_BEDRAG) throw Error('Dat budget is te groot; vul iets onder een miljoen in.');
    if (bedrag === 0) db.prepare('DELETE FROM uitgaven_budget WHERE categorie=?').run(categorie);
    else db.prepare(`INSERT INTO uitgaven_budget(categorie,bedrag,bijgewerkt_op) VALUES(?,?,CURRENT_TIMESTAMP)
        ON CONFLICT(categorie) DO UPDATE SET bedrag=excluded.bedrag, bijgewerkt_op=CURRENT_TIMESTAMP`).run(categorie, bedrag);
    return budgetten();
  }

  // ---- Delen en afdrukken ------------------------------------------------------
  const veld = (waarde) => {
    const tekst = String(waarde ?? '');
    return /[";\n]/.test(tekst) ? `"${tekst.replace(/"/g, '""')}"` : tekst;
  };

  function csv(maand){
    const keuze = isMaand(maand) ? maand : dezeMaand();
    const regels = ['datum;bedrag;categorie;winkel;notitie'];
    for (const rij of vanMaand(keuze)) {
      regels.push([rij.datum, rond(rij.bedrag).toFixed(2), veld(categorieVan(rij)), veld(rij.winkel), veld(rij.notitie)].join(';'));
    }
    regels.push(`totaal;${maandTotaal(keuze).toFixed(2)};;;;`);
    return regels.join('\n') + '\n';
  }

  function printHtml(maand){
    const gegevens = overzicht(maand);
    const veilig = (tekst) => String(tekst == null ? '' : tekst).replace(/[&<>"]/g, t => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[t]));
    const maandNaam = new Date(`${gegevens.maand}-01T12:00:00`).toLocaleDateString('nl-NL', {month: 'long', year: 'numeric'});
    const regel = (rij) => `<tr><td>${veilig(rij.datum)}</td><td>${veilig(rij.categorieNaam)}</td><td>${veilig(rij.winkel)}</td><td>${veilig(rij.notitie)}</td><td class="num">${rij.bedragTekst}</td></tr>`;
    const budgetRegel = (rij) => `<tr><td>${veilig(rij.categorie)}</td><td class="num">${rij.budget > 0 ? rij.budgetTekst : '—'}</td><td class="num">${rij.besteedTekst}</td><td class="num">${rij.budget <= 0 ? '—' : rij.teVeel ? `${rij.resterendTekst} te veel` : `nog ${rij.resterendTekst}`}</td><td class="num">${rij.percentage == null ? '—' : `${rij.percentage}%`}</td></tr>`;
    return `<!doctype html>
<html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Uitgaven ${veilig(gegevens.maand)}</title>
<style>
  :root{color-scheme:light}
  body{font:14px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;color:#1c2822;background:#fff;margin:24px auto;max-width:900px;padding:0 18px}
  h1{font-size:21px;margin:0 0 4px}
  h2{font-size:16px;margin:22px 0 6px}
  p.meta{margin:0 0 14px;color:#43574b}
  button{font:inherit;background:#173c32;color:#fff;border:0;border-radius:9px;padding:9px 14px;cursor:pointer}
  a.csv{margin-left:10px;color:#173c32}
  table{border-collapse:collapse;width:100%;margin-top:8px;font-size:13px}
  th,td{border:1px solid #dbe7d7;padding:6px 8px;text-align:left;vertical-align:top}
  thead th{background:#f3f7f1;white-space:nowrap}
  tfoot th,tfoot td{background:#f3f7f1;font-weight:600}
  td.num,th.num{text-align:right;white-space:nowrap}
  @page{size:A4 portrait;margin:14mm}
  @media print{button,a.csv{display:none} body{margin:0} thead th{background:#eee}}
</style></head>
<body>
<h1>Uitgaven ${veilig(maandNaam)}</h1>
<p class="meta">${gegevens.aantal} ${gegevens.aantal === 1 ? 'uitgave' : 'uitgaven'} · totaal <strong>${gegevens.totaalTekst}</strong>${gegevens.budget.totaal.budget > 0 ? ` · budget ${gegevens.budget.totaal.budgetTekst} · ${gegevens.budget.totaal.teVeel ? `${gegevens.budget.totaal.resterendTekst} te veel` : `nog ${gegevens.budget.totaal.resterendTekst}`}` : ''}</p>
<button type="button" onclick="window.print()">🖨 Afdrukken of bewaar als PDF</button><a class="csv" href="/api/uitgaven/lijst.csv?maand=${veilig(gegevens.maand)}">CSV</a>
<table>
<thead><tr><th>Datum</th><th>Categorie</th><th>Winkel</th><th>Notitie</th><th class="num">Bedrag</th></tr></thead>
<tbody>${gegevens.uitgaven.map(regel).join('')}</tbody>
<tfoot><tr><th colspan="4">Totaal</th><td class="num">${gegevens.totaalTekst}</td></tr></tfoot>
</table>
${gegevens.budget.categorieën.length ? `<h2>Budget per categorie</h2>
<table>
<thead><tr><th>Categorie</th><th class="num">Budget</th><th class="num">Besteed</th><th class="num">Over</th><th class="num">Percentage</th></tr></thead>
<tbody>${gegevens.budget.categorieën.map(budgetRegel).join('')}</tbody>
<tfoot><tr><th>Totaal</th><td class="num">${gegevens.budget.totaal.budget > 0 ? gegevens.budget.totaal.budgetTekst : '—'}</td><td class="num">${gegevens.budget.totaal.besteedTekst}</td><td class="num">${gegevens.budget.totaal.budget > 0 ? gegevens.budget.totaal.resterendTekst : '—'}</td><td class="num">${gegevens.budget.totaal.percentage == null ? '—' : gegevens.budget.totaal.percentage + '%'}</td></tr></tfoot>
</table>` : ''}
</body></html>`;
  }

  // ---- Routes ------------------------------------------------------------------
  async function handle(req, res, url){
    const pad = url.pathname;
    const maand = url.searchParams.get('maand') || '';

    if (pad === '/api/uitgaven' && req.method === 'GET') return stuur(res, 200, overzicht(maand));

    if (pad === '/api/uitgaven/jaar' && req.method === 'GET') {
      try { return stuur(res, 200, jaarOverzicht(url.searchParams.get('jaar') || vandaag().slice(0, 4))); }
      catch (fout) { return stuur(res, 400, {error: fout.message}); }
    }

    if (pad === '/api/uitgaven/lijst.csv' && req.method === 'GET') {
      const keuze = isMaand(maand) ? maand : dezeMaand();
      res.writeHead(200, {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="uitgaven-${keuze}.csv"`,
        'cache-control': 'no-store',
      });
      return res.end(csv(keuze));
    }

    if (pad === '/api/uitgaven/lijst' && req.method === 'GET') {
      res.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'});
      return res.end(printHtml(maand));
    }

    if (pad === '/api/uitgaven' && req.method === 'POST') {
      const gegevens = await leesLichaam(req);
      if (gegevens === null) return stuur(res, 400, {error: 'De invoer is geen geldige JSON.'});
      try { return stuur(res, 201, {uitgave: voegToe(gegevens)}); }
      catch (fout) { return stuur(res, 400, {error: fout.message}); }
    }

    if (pad === '/api/uitgaven/budget' && req.method === 'POST') {
      const gegevens = await leesLichaam(req);
      if (gegevens === null) return stuur(res, 400, {error: 'De invoer is geen geldige JSON.'});
      try { return stuur(res, 200, {budgetten: zetBudget(gegevens)}); }
      catch (fout) { return stuur(res, 400, {error: fout.message}); }
    }

    const idPad = pad.match(/^\/api\/uitgaven\/(\d+)$/);
    if (idPad) {
      const id = Number(idPad[1]);
      if (req.method === 'PATCH' || req.method === 'PUT') {
        const gegevens = await leesLichaam(req);
        if (gegevens === null) return stuur(res, 400, {error: 'De invoer is geen geldige JSON.'});
        try {
          const uitkomst = wijzig(id, gegevens);
          return uitkomst ? stuur(res, 200, {uitgave: uitkomst}) : stuur(res, 404, {error: 'Deze uitgave bestaat niet (meer).'});
        } catch (fout) { return stuur(res, 400, {error: fout.message}); }
      }
      if (req.method === 'DELETE') {
        const uitkomst = verwijder(id);
        return uitkomst ? stuur(res, 200, uitkomst) : stuur(res, 404, {error: 'Deze uitgave bestaat niet (meer).'});
      }
    }
    return stuur(res, 404, {error: 'Onbekende uitgavenroute.'});
  }

  function leesLichaam(req, max = 20_000){
    return new Promise((klaar) => {
      let brokken = '';
      req.on('data', stuk => {
        brokken += stuk;
        if (brokken.length > max) { klaar(null); req.destroy(); }
      });
      req.on('error', () => klaar(null));
      req.on('end', () => {
        try { klaar(brokken ? JSON.parse(brokken) : {}); }
        catch { klaar(null); }
      });
    });
  }

  return {
    handle, overzicht, jaarOverzicht, maandTotaal, budgetOverzicht, budgetten, suggesties,
    voegToe, wijzig, verwijder, zetBudget, csv, printHtml, vanMaand, categorieVan, maandVerschuif,
    isMaand, isDatum, bedragTekst, rond, CATEGORIEEN, MAX_BEDRAG, WAARSCHUWING, OVERIG,
  };
}

module.exports = {createUitgaven, maandVerschuif, isMaand, isDatum, rond, bedragTekst, CATEGORIEEN, WAARSCHUWING, OVERIG};
