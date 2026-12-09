// Tests voor de uitgaven: bedragen en datums, de maandtotalen, het budget per categorie
// (met de waarschuwing vanaf tachtig procent), het jaaroverzicht, de routes en de pagina.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {DatabaseSync} = require('node:sqlite');
const {createUitgaven, maandVerschuif, isMaand, isDatum, bedragTekst} = require('../uitgaven');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uitgaven-unit-'));

function maakModule(datum = '2026-11-12T10:00:00Z'){
  const db = new DatabaseSync(path.join(dir, `u-${Math.random().toString(36).slice(2)}.db`));
  return {db, uitgaven: createUitgaven({db, nu: () => new Date(datum)})};
}

test('de maandsleutel schuift over de jaargrens en alleen echte maanden tellen', () => {
  assert.equal(maandVerschuif('2026-11', -1), '2026-10');
  assert.equal(maandVerschuif('2026-01', -1), '2025-12');
  assert.equal(maandVerschuif('2026-12', 1), '2027-01');
  assert.equal(maandVerschuif('2026-06', 12), '2027-06');
  assert.equal(isMaand('2026-11'), true);
  assert.equal(isMaand('2026-13'), false);
  assert.equal(isMaand('2026-1'), false);
  assert.equal(isDatum('2026-11-30'), true);
  assert.equal(isDatum('2026-02-30'), false, 'een dag die niet bestaat telt niet mee');
  assert.equal(isDatum('30-11-2026'), false);
  assert.equal(bedragTekst(1234.5), '€ 1.234,50');
  assert.equal(bedragTekst(470.19), '€ 470,19');
});

test('een uitgave toevoegen: bedrag met een komma, datum, categorie en winkel', () => {
  const {uitgaven} = maakModule();
  const rij = uitgaven.voegToe({bedrag: '84,50', datum: '2026-11-03', categorie: 'Boodschappen', winkel: 'Jumbo', notitie: 'weekboodschappen'});
  assert.equal(rij.bedrag, 84.5);
  assert.equal(rij.bedragTekst, '€ 84,50');
  assert.equal(rij.categorie, 'Boodschappen');
  assert.equal(rij.categorieNaam, 'Boodschappen');
  assert.equal(rij.winkel, 'Jumbo');
  assert.equal(rij.notitie, 'weekboodschappen');

  // Zonder datum wordt het vandaag; zonder categorie valt hij terug op de winkel.
  const zonderDatum = uitgaven.voegToe({bedrag: 12.25, winkel: 'Aldi'});
  assert.equal(zonderDatum.datum, '2026-11-12');
  assert.equal(zonderDatum.categorieNaam, 'Aldi');
  // En zonder categorie én zonder winkel op 'Overig', zodat er niets stil verdwijnt.
  const kaal = uitgaven.voegToe({bedrag: 5});
  assert.equal(kaal.categorieNaam, 'Overig');
});

test('onbruikbare invoer wordt geweigerd met een uitleg', () => {
  const {uitgaven} = maakModule();
  assert.throws(() => uitgaven.voegToe({bedrag: 0}), /groter is dan nul/);
  assert.throws(() => uitgaven.voegToe({bedrag: -5}), /groter is dan nul/);
  assert.throws(() => uitgaven.voegToe({bedrag: 'tien'}), /groter is dan nul/);
  assert.throws(() => uitgaven.voegToe({bedrag: 2_000_000}), /te groot/);
  assert.throws(() => uitgaven.voegToe({bedrag: 10, datum: '2026-02-30'}), /jjjj-mm-dd/);
  assert.throws(() => uitgaven.voegToe({}), /Vul een bedrag in/);
});

test('de maandtotaal telt alleen die maand, en wijzigen laat de rest staan', () => {
  const {uitgaven} = maakModule();
  const een = uitgaven.voegToe({bedrag: 10, datum: '2026-11-01', categorie: 'Boodschappen'});
  uitgaven.voegToe({bedrag: 5.5, datum: '2026-11-20', categorie: 'Vervoer'});
  uitgaven.voegToe({bedrag: 99, datum: '2026-10-31', categorie: 'Boodschappen'});
  assert.equal(uitgaven.maandTotaal('2026-11'), 15.5);
  assert.equal(uitgaven.maandTotaal('2026-10'), 99);
  assert.equal(uitgaven.maandTotaal('2026-12'), 0, 'een maand zonder uitgaven is nul');

  const gewijzigd = uitgaven.wijzig(een.id, {bedrag: 12.5});
  assert.equal(gewijzigd.bedrag, 12.5);
  assert.equal(gewijzigd.categorie, 'Boodschappen', 'de andere velden blijven staan');
  assert.equal(gewijzigd.datum, '2026-11-01');
  assert.equal(uitgaven.maandTotaal('2026-11'), 18);
  assert.equal(uitgaven.wijzig(9999, {bedrag: 1}), null);
  assert.equal(uitgaven.verwijder(9999), null);

  const overzicht = uitgaven.overzicht('2026-11');
  assert.equal(overzicht.maand, '2026-11');
  assert.equal(overzicht.aantal, 2);
  assert.equal(overzicht.uitgaven[0].datum, '2026-11-20', 'nieuwste eerst');
  assert.equal(overzicht.vorigeMaand, '2026-10');
  assert.equal(overzicht.volgendeMaand, '2026-12');
  assert.equal(uitgaven.verwijder(een.id).verwijderd, true);
  assert.equal(uitgaven.overzicht('2026-11').aantal, 1);
});

test('het budget waarschuwt vanaf tachtig procent en gaat over bij overschrijding', () => {
  const {uitgaven} = maakModule();
  uitgaven.voegToe({bedrag: 40, datum: '2026-11-02', categorie: 'Boodschappen'});
  uitgaven.zetBudget({categorie: 'Boodschappen', bedrag: 100});

  const eerste = uitgaven.budgetOverzicht('2026-11').categorieën.find((c) => c.categorie === 'Boodschappen');
  assert.equal(eerste.status, 'ok');
  assert.equal(eerste.percentage, 40);
  assert.equal(eerste.resterend, 60);
  assert.equal(eerste.teVeel, false);

  uitgaven.voegToe({bedrag: 40, datum: '2026-11-02', categorie: 'Boodschappen'});
  const bijTachtig = uitgaven.budgetOverzicht('2026-11').categorieën.find((c) => c.categorie === 'Boodschappen');
  assert.equal(bijTachtig.status, 'waarschuwing', 'precies tachtig procent waarschuwt al');
  assert.equal(bijTachtig.percentage, 80);

  uitgaven.voegToe({bedrag: 40, datum: '2026-11-02', categorie: 'Boodschappen'});
  const over = uitgaven.budgetOverzicht('2026-11').categorieën.find((c) => c.categorie === 'Boodschappen');
  assert.equal(over.status, 'over');
  assert.equal(over.teVeel, true);
  assert.equal(over.resterend, -20);
  assert.equal(over.resterendTekst, '€ 20,00', 'in tekst geen negatief bedrag');

  // Een categorie met een budget maar zonder uitgaven blijft zichtbaar; het totaal telt mee.
  uitgaven.zetBudget({categorie: 'Kleding', bedrag: 50});
  const tweede = uitgaven.budgetOverzicht('2026-11');
  assert.equal(tweede.categorieën.length, 2);
  assert.equal(tweede.totaal.budget, 150);
  assert.equal(tweede.totaal.besteed, 120);
  assert.equal(tweede.totaal.status, 'waarschuwing');

  // Nul of leeg betekent: geen budget meer voor die categorie (de andere blijven staan).
  assert.deepEqual(uitgaven.zetBudget({categorie: 'Kleding', bedrag: ''}), {Boodschappen: 100});
  assert.equal(uitgaven.budgetOverzicht('2026-11').categorieën.some((c) => c.categorie === 'Kleding'), false, 'zonder uitgaven en zonder budget verdwijnt de categorie');
  assert.throws(() => uitgaven.zetBudget({bedrag: 10}), /categorie/);
  assert.throws(() => uitgaven.zetBudget({categorie: 'Kleding', bedrag: -1}), /niet negatief/);
});

test('het jaaroverzicht telt de maanden, het gemiddelde, de grootste en de winkels', () => {
  const {uitgaven} = maakModule();
  uitgaven.voegToe({bedrag: 100, datum: '2026-01-15', categorie: 'Boodschappen', winkel: 'Jumbo'});
  uitgaven.voegToe({bedrag: 50, datum: '2026-03-02', categorie: 'Boodschappen', winkel: 'Jumbo'});
  uitgaven.voegToe({bedrag: 40, datum: '2026-03-09', categorie: 'Vervoer', winkel: 'Shell'});
  uitgaven.voegToe({bedrag: 999, datum: '2025-12-31', categorie: 'Boodschappen', winkel: 'Jumbo'});
  const jaar = uitgaven.jaarOverzicht(2026);
  assert.equal(jaar.jaar, 2026);
  assert.equal(jaar.totaal, 190);
  assert.equal(jaar.aantal, 3);
  assert.equal(jaar.maanden.length, 12);
  assert.equal(jaar.maanden[0].bedrag, 100);
  assert.equal(jaar.maanden[2].bedrag, 90);
  assert.equal(jaar.maanden[11].bedrag, 0);
  assert.equal(jaar.gemiddeldePerMaand, 15.83);
  assert.equal(jaar.grootste.bedrag, 100);
  assert.equal(jaar.winkels[0].winkel, 'Jumbo');
  assert.equal(jaar.winkels[0].bedrag, 150);
  assert.equal(jaar.winkels[0].aantal, 2);
  assert.equal(jaar.winkels[1].winkel, 'Shell');
  assert.throws(() => uitgaven.jaarOverzicht(1999), /2000 en 2100/);
});

test('de CSV en de printbare lijst van een maand', () => {
  const {uitgaven} = maakModule();
  uitgaven.voegToe({bedrag: 84.5, datum: '2026-11-03', categorie: 'Boodschappen', winkel: 'Jumbo', notitie: 'let op; met puntkomma'});
  const csv = uitgaven.csv('2026-11');
  assert.ok(csv.startsWith('datum;bedrag;categorie;winkel;notitie\n'));
  assert.ok(csv.includes('2026-11-03;84.50;Boodschappen;Jumbo;"let op; met puntkomma"'));
  assert.ok(csv.trimEnd().endsWith('totaal;84.50;;;;'));
  const html = uitgaven.printHtml('2026-11');
  assert.ok(html.includes('Uitgaven november 2026'));
  assert.ok(html.includes('window.print()'));
  assert.ok(html.includes('<th class="num">Bedrag</th>'));
  assert.ok(html.includes('€ 84,50'));
  assert.ok(html.includes('Budget per categorie'), 'het budget staat er ook op');
});

// ---- De routes en de pagina, tegen de echte server --------------------------------
const routeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'uitgaven-routes-'));
fs.mkdirSync(path.join(routeDir, 'media'), {recursive: true});
process.env.DB_PATH = path.join(routeDir, 'test.db');
process.env.MEDIA_DIR = path.join(routeDir, 'media');
process.env.WEER_AUTO = '0';
process.env.PLATEN_HOES_AUTO = '0';
process.env.PLATEN_DISCOGS_DB = '0';
process.env.PLATEN_TABEL = '0';
process.env.PUZZEL_BRON = '0';
process.env.BEHEER_OFFLINE = '1';
const {server, db} = require('../server');
let base;
test.before(async () => { await new Promise(r => server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${server.address().port}`; });
test.after(async () => { await new Promise(r => server.close(r)); db.close(); fs.rmSync(routeDir, {recursive: true, force: true}); fs.rmSync(dir, {recursive: true, force: true}); });
const call = (pad, method = 'GET', body) => fetch(base + pad, {method, headers: body ? {'content-type': 'application/json'} : {}, body: body ? JSON.stringify(body) : undefined});

test('de routes: lezen, toevoegen, aanpassen, budget zetten, weghalen, CSV en de printbare lijst', async () => {
  const leeg = await (await call('/api/uitgaven?maand=2026-11')).json();
  assert.equal(leeg.maand, '2026-11');
  assert.equal(leeg.totaal, 0);
  assert.ok(leeg.suggesties.standaardCategorieën.includes('Boodschappen'));
  assert.equal(leeg.vorigeMaand, '2026-10');

  const toe = await call('/api/uitgaven', 'POST', {bedrag: '84,50', datum: '2026-11-03', categorie: 'Boodschappen', winkel: 'Jumbo'});
  assert.equal(toe.status, 201);
  const {uitgave} = await toe.json();
  assert.equal(uitgave.bedragTekst, '€ 84,50');

  const fout = await call('/api/uitgaven', 'POST', {bedrag: 0});
  assert.equal(fout.status, 400);
  assert.match((await fout.json()).error, /groter is dan nul/);
  assert.equal((await call('/api/uitgaven', 'POST', '{')).status, 400, 'kapotte JSON geeft een nette melding');

  const aanpassen = await call(`/api/uitgaven/${uitgave.id}`, 'PATCH', {bedrag: 90, categorie: 'Boodschappen'});
  assert.equal(aanpassen.status, 200);
  assert.equal((await aanpassen.json()).uitgave.bedrag, 90);
  assert.equal((await call('/api/uitgaven/9999', 'PATCH', {bedrag: 1})).status, 404);
  assert.equal((await call('/api/uitgaven/9999', 'DELETE')).status, 404);

  const budget = await call('/api/uitgaven/budget', 'POST', {categorie: 'Boodschappen', bedrag: 100});
  assert.equal(budget.status, 200);
  assert.deepEqual((await budget.json()).budgetten, {Boodschappen: 100});
  assert.equal((await call('/api/uitgaven/budget', 'POST', {bedrag: 10})).status, 400);

  const maand = await (await call('/api/uitgaven?maand=2026-11')).json();
  assert.equal(maand.totaal, 90);
  assert.equal(maand.uitgaven.length, 1);
  assert.equal(maand.budget.categorieën[0].status, 'waarschuwing');
  assert.equal(maand.budget.categorieën[0].percentage, 90);

  const jaar = await (await call('/api/uitgaven/jaar?jaar=2026')).json();
  assert.equal(jaar.totaal, 90);
  assert.equal(jaar.maanden.length, 12);
  assert.equal((await call('/api/uitgaven/jaar?jaar=1800')).status, 400);

  const csv = await call('/api/uitgaven/lijst.csv?maand=2026-11');
  assert.match(csv.headers.get('content-type'), /text\/csv/);
  assert.match(csv.headers.get('content-disposition'), /uitgaven-2026-11\.csv/);
  assert.ok((await csv.text()).includes('2026-11-03;90.00;Boodschappen;Jumbo;'));

  const print = await call('/api/uitgaven/lijst?maand=2026-11');
  assert.match(print.headers.get('content-type'), /text\/html/);
  const printHtml = await print.text();
  assert.ok(printHtml.includes('Uitgaven november 2026'));
  assert.ok(printHtml.includes('Budget per categorie'));

  const weg = await call(`/api/uitgaven/${uitgave.id}`, 'DELETE');
  assert.equal(weg.status, 200);
  assert.equal((await (await call('/api/uitgaven?maand=2026-11')).json()).uitgave, undefined);
  assert.equal((await (await call('/api/uitgaven?maand=2026-11')).json()).aantal, 0);
});

test('de uitgavenpagina zit in de app en de jaarstaaf staat op de hoogte-as', async () => {
  const html = await (await call('/')).text();
  assert.ok(/<button data-page="uitgaven">Uitgaven<\/button>/.test(html), 'de tab hoort er te zijn');
  assert.ok(html.includes('id="page-uitgaven"'), 'met een eigen pagina');
  assert.ok(html.includes('<script src="uitgaven.js?v=1">'), 'en de pagina wordt geladen');
  for (const id of ['uitgaveTotaal', 'uitgaveVorige', 'uitgaveMaandTitel', 'uitgaveVolgende', 'uitgaveDeze', 'uitgavePrint', 'uitgaveCsv', 'uitgaveForm', 'uitgaveBedrag', 'uitgaveDatum', 'uitgaveCategorie', 'uitgaveCategorieen', 'uitgaveWinkel', 'uitgaveWinkels', 'uitgaveOpslaan', 'uitgaveAnnuleren', 'uitgaveLijst', 'uitgaveBudgetTotaal', 'uitgaveBudgetRest', 'uitgaveBudget', 'uitgaveJaarTitel', 'uitgaveJaarVorige', 'uitgaveJaarVolgende', 'uitgaveJaar']) {
    assert.ok(html.includes(`id="${id}"`), `het onderdeel ${id} hoort er te zijn`);
  }
  assert.ok(html.includes("name==='uitgaven'&&window.UitgavenPagina"), 'de pagina hoort te laden als je de tab opent');

  const script = await (await call('/uitgaven.js?v=1')).text();
  assert.ok(script.includes('/api/uitgaven/jaar?jaar='), 'de pagina haalt het jaaroverzicht op');
  assert.ok(script.includes('data-budget'), 'en kan een maandbudget zetten');
  // Een staaf in een kolom groeit in de hoogte; een breedte zou niets tekenen.
  assert.match(script, /height:\$\{hoogte\}px/, 'de jaarstaven staan op de hoogte-as');
  assert.match(script, /width:\$\{gevuld\}%/, 'de budgetbalk is een liggende balk en groeit in de breedte');
  assert.doesNotMatch(script, /jaarKolom[\s\S]{0,120}width:\$\{/, 'geen breedte voor de jaarstaven');

  const sw = await (await call('/sw.js')).text();
  const cache = sw.match(/'voorraadthuis-v(\d+)'/);
  assert.ok(cache && Number(cache[1]) >= 24, 'de cachenaam is opgehoogd');
  assert.ok(sw.includes("'/uitgaven.js?v=1'"), 'en de pagina staat in de voorraadlijst');
});

test('elk onderdeel dat de uitgavenpagina opzoekt bestaat echt in de pagina', async () => {
  // Deze test ving een echte fout: de pagina zocht '#uitgaveCategorieën' terwijl de
  // datalist in de HTML 'uitgaveCategorieen' heet. De opmaaktest was groen (het id
  // bestond) maar in de browser bleef de hele lijst leeg, want het opzoeken gaf null.
  const html = await (await call('/')).text();
  const script = await (await call('/uitgaven.js?v=1')).text();
  const gevraagd = new Set([
    ...[...script.matchAll(/\$\('#([^']+)'\)/g)].map(m => m[1]),
    ...[...script.matchAll(/vulKeuzelijst\('#([^']+)'/g)].map(m => m[1]),
  ]);
  assert.ok(gevraagd.size >= 20, `verwacht een flink aantal onderdelen, gevonden ${gevraagd.size}`);
  const ontbreekt = [...gevraagd].filter(id => !html.includes(`id="${id}"`));
  assert.deepEqual(ontbreekt, [], `deze onderdelen zocht de pagina maar staan niet in index.html: ${ontbreekt.join(', ')}`);
});
