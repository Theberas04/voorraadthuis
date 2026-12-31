'use strict';
// Eigen weekplanner: per dag ontbijt, lunch en diner een recept uit het eigen
// receptenboek, met een portie-aantal en de mogelijkheid om te verschalen.
//
// Dit is eigen werk: het idee (een week vol maaltijden plannen en daar de
// boodschappen van samenvoegen) is vergeleken met wat TandoorRecipes doet, maar
// er is niets overgenomen — geen code, geen tekst, geen recept. Het rekenwerk
// voor eenheden en het samenvoegen leunt op de bestaande rekenkern (keuken.js),
// zodat de app één manier van omrekenen houdt. De keuzes worden in de bestaande
// SQLite-database bewaard, net als de rest van de app.
const {normaliseerEenheid, schaalIngredienten, voegBoodschappenSamen} = require('./keuken');

// De drie maaltijdmomenten van een dag. Ze staan op één plek, zodat de server en
// de pagina dezelfde lijst en volgorde gebruiken.
const MAALTIJDEN = [
  {id:'ontbijt', naam:'Ontbijt'},
  {id:'lunch', naam:'Lunch'},
  {id:'diner', naam:'Diner'},
];
const MAALTIJD_IDS = MAALTIJDEN.map(m=>m.id);
const MAX_PORTIES = 24;

function isDatum(waarde) {
  const tekst = String(waarde ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(tekst)) return false;
  const d = new Date(`${tekst}T00:00:00.000Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0,10) === tekst;
}

// ---------------------------------------------------------------------------
// Breuken en eenheden: een hoeveelheid leesbaar maken als "1/2", "1 1/2",
// "500 gram", "1 1/2 kilogram" of een heel getal. Zelf geschreven, zodat we niet
// van een externe bibliotheek afhankelijk zijn en de uitkomst in het Nederlands
// klopt.
// ---------------------------------------------------------------------------

// De breuken die in de keuken gangbaar zijn, met hun benadering als getal.
const BREUKEN = [
  [1/8, '1/8'], [1/4, '1/4'], [1/3, '1/3'], [3/8, '3/8'],
  [1/2, '1/2'], [5/8, '5/8'], [2/3, '2/3'], [3/4, '3/4'], [7/8, '7/8'],
];
const BREUK_TOLERANTIE = 0.02;

// Eén getal als leesbare tekst: heel waar het kan, anders als gemengde breuk
// ("1 1/2") en pas als laatste redmiddel met een komma ("0,7").
function formatteerGetal(waarde) {
  const getal = Number(waarde);
  if (!Number.isFinite(getal)) return '';
  const afgerond = Math.round(getal * 100) / 100;
  const heel = Math.floor(afgerond + 1e-9);
  const rest = afgerond - heel;
  if (rest < BREUK_TOLERANTIE) return String(heel);
  if (rest > 1 - BREUK_TOLERANTIE) return String(heel + 1);
  let beste = null, kleinsteVerschil = BREUK_TOLERANTIE;
  for (const [alsGetal, alsTekst] of BREUKEN) {
    const verschil = Math.abs(rest - alsGetal);
    if (verschil < kleinsteVerschil) { kleinsteVerschil = verschil; beste = alsTekst; }
  }
  if (beste) return heel ? `${heel} ${beste}` : beste;
  const komma = rest.toFixed(2).replace(/\.?0+$/, '').replace('.', ',');
  return heel ? `${heel} ${komma}` : komma;
}

// Massa en inhoud in de grootste eenheid waarin het nog netjes past: gram wordt
// kilogram vanaf 1000, milliliter wordt liter vanaf 1000. Stuks en andere
// eenheden blijven zoals ze zijn.
function formatteerHoeveelheid(quantity, eenheid) {
  const een = String(eenheid ?? '').trim() || 'stuks';
  const getal = Number(quantity);
  if (!Number.isFinite(getal)) return `${getal === 0 ? '0' : '?'} ${een}`.trim();
  const {eenheid:canon, factor} = normaliseerEenheid(een);
  if (canon === 'gram') {
    const gram = getal * factor;
    if (gram >= 1000) return `${formatteerGetal(gram / 1000)} kilogram`;
    return `${formatteerGetal(gram)} gram`;
  }
  if (canon === 'milliliter') {
    const milliliter = getal * factor;
    if (milliliter >= 1000) return `${formatteerGetal(milliliter / 1000)} liter`;
    return `${formatteerGetal(milliliter)} ml`;
  }
  return `${formatteerGetal(getal)} ${een}`.trim();
}

// Een recept verschalen naar een ander aantal porties en elke hoeveelheid meteen
// leesbaar maken. Zonder geldig portie-aantal blijven de bronhoeveelheden staan.
function verschaalRecept(recept, porties) {
  if (!recept || !Array.isArray(recept.ingredients)) return [];
  const basis = recept.servings ?? recept.porties ?? null;
  const geschaald = schaalIngredienten(recept.ingredients, porties, basis);
  return geschaald.map(i => ({...i, tekst: formatteerHoeveelheid(i.quantity, i.unit)}));
}

// De ingrediënten van alle gevulde momenten in een week bij elkaar, met gelijke
// producten op één regel en de hoeveelheden opgeteld. De regel onthoudt uit welke
// dag en welk moment hij komt, zodat je op de lijst kunt terugzien waar iets
// vandaan komt.
function voegWeekSamen(momenten, receptById) {
  const regels = [];
  for (const moment of momenten || []) {
    if (!moment || !moment.recipeId) continue;
    const recept = receptById(moment.recipeId);
    if (!recept) continue;
    for (const ingredient of verschaalRecept(recept, moment.porties)) {
      regels.push({name:ingredient.name, quantity:ingredient.quantity, unit:ingredient.unit, uit:{datum:moment.datum, maaltijd:moment.maaltijd, name:recept.name}});
    }
  }
  return voegBoodschappenSamen(regels).map(r => ({...r, tekst:formatteerHoeveelheid(r.quantity, r.unit)}));
}

// ---------------------------------------------------------------------------
// Opslag: de weekkeuzes in de bestaande database, één rij per dag en moment.
// ---------------------------------------------------------------------------
function createWeekplanner({db, receptById}) {
  db.exec(`CREATE TABLE IF NOT EXISTS weekplan(
    plan_date TEXT NOT NULL,
    maaltijd TEXT NOT NULL,
    recipe_id INTEGER,
    porties INTEGER,
    PRIMARY KEY(plan_date, maaltijd))`);

  // Een dag en moment vullen, bijstellen of leegmaken. Een leeg recept wist de
  // regel. Onzin-invoer (verkeerde datum, onbekend moment, te veel porties) geeft
  // een nette fout in plaats van een crash.
  function bewaar(datum, maaltijd, invoer = {}) {
    if (!isDatum(datum)) throw Error('Ongeldige datum.');
    if (!MAALTIJD_IDS.includes(maaltijd)) throw Error('Kies ontbijt, lunch of diner.');
    const recipeId = invoer.recipeId === '' || invoer.recipeId == null ? null : Number(invoer.recipeId);
    if (recipeId === null) {
      db.prepare('DELETE FROM weekplan WHERE plan_date=? AND maaltijd=?').run(datum, maaltijd);
      return null;
    }
    if (!Number.isInteger(recipeId) || recipeId < 1 || !receptById(recipeId)) throw Error('Kies een bestaand recept.');
    let porties = null;
    if (invoer.porties != null && invoer.porties !== '') {
      porties = Math.round(Number(invoer.porties));
      if (!Number.isFinite(porties) || porties < 1 || porties > MAX_PORTIES) throw Error(`Kies een aantal porties tussen 1 en ${MAX_PORTIES}.`);
    }
    db.prepare(`INSERT INTO weekplan(plan_date,maaltijd,recipe_id,porties) VALUES(?,?,?,?)
      ON CONFLICT(plan_date,maaltijd) DO UPDATE SET recipe_id=excluded.recipe_id, porties=excluded.porties`)
      .run(datum, maaltijd, recipeId, porties);
    return {recipeId, porties};
  }

  function verwijder(datum, maaltijd) {
    if (!MAALTIJD_IDS.includes(maaltijd)) return false;
    const result = db.prepare('DELETE FROM weekplan WHERE plan_date=? AND maaltijd=?').run(datum, maaltijd);
    return result.changes > 0;
  }

  // Alle gevulde momenten tussen twee datums (inclusief), elk met zijn eigen
  // recept en porties.
  function momenten(van, tot) {
    return db.prepare('SELECT plan_date AS datum, maaltijd, recipe_id AS recipeId, porties FROM weekplan WHERE plan_date BETWEEN ? AND ? ORDER BY plan_date, maaltijd').all(van, tot);
  }

  // De week als een rij dagen, elke dag met de drie momenten (leeg waar niets
  // gepland staat). Zo tekent de pagina altijd een volledig raster.
  function week(van, tot) {
    const begin = new Date(`${van}T12:00:00`), eind = new Date(`${tot}T12:00:00`);
    const dagen = Math.round((eind - begin) / 86400000) + 1;
    const perDatum = new Map();
    for (const moment of momenten(van, tot)) {
      if (!perDatum.has(moment.datum)) perDatum.set(moment.datum, {});
      perDatum.get(moment.datum)[moment.maaltijd] = {recipeId:moment.recipeId, porties:moment.porties};
    }
    const uit = [];
    for (let i = 0; i < dagen; i++) {
      const datum = new Date(begin.getTime() + i * 86400000).toISOString().slice(0, 10);
      const gevuld = perDatum.get(datum) || {};
      uit.push({datum, ontbijt:gevuld.ontbijt || null, lunch:gevuld.lunch || null, diner:gevuld.diner || null});
    }
    return uit;
  }

  return {bewaar, verwijder, week, momenten, MAALTIJDEN, MAX_PORTIES};
}

module.exports = {createWeekplanner, MAALTIJDEN, MAALTIJD_IDS, MAX_PORTIES, isDatum, formatteerGetal, formatteerHoeveelheid, verschaalRecept, voegWeekSamen};
