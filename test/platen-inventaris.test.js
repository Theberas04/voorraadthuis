// Tests voor de waarde en de inventaris van de platenverzameling: wat is de
// verzameling waard, wat heeft nog geen prijs, en hoe zet je alles op papier voor
// de verzekering (printbare pagina en CSV).
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'platen-waarde-'));
process.env.DB_PATH=path.join(dir,'test.db');
process.env.MEDIA_DIR=path.join(dir,'fotos');
process.env.WEER_AUTO='0';
// Geen internet in de test: hoezen en de barcodetabel blijven buiten beeld.
process.env.PLATEN_HOES_AUTO='0';
process.env.PLATEN_DISCOGS_DB='0';
process.env.PLATEN_TABEL='0';
const {server,db}=require('../server');
let base;
test.before(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));base=`http://127.0.0.1:${server.address().port}`;});
test.after(async()=>{await new Promise(r=>server.close(r));db.close();fs.rmSync(dir,{recursive:true,force:true});});

const call=(pad,method='GET',body)=>fetch(base+pad,{method,headers:body?{'content-type':'application/json'}:{},body:body?JSON.stringify(body):undefined});
async function zetPlaat(gegevens){
  const r=await call('/api/platen','POST',gegevens);
  const tekst=await r.text();
  assert.equal(r.status,201,tekst);
  return JSON.parse(tekst).plaat;
}

test('de verzameling heeft een totaalwaarde, en de verlanglijst telt niet mee',async()=>{
  const a=await zetPlaat({titel:'The Dark Side of the Moon',artiest:'Pink Floyd',jaar:'1973',prijs:'12,50',aantal:2,locatie:'Kast woonkamer'});
  const b=await zetPlaat({titel:'Rumours',artiest:'Fleetwood Mac',jaar:'1977',prijs:30,locatie:'Kast woonkamer'});
  await zetPlaat({titel:'Onbekende persing',artiest:'Iemand',jaar:'1985',locatie:'Zolder'});
  await zetPlaat({titel:'Toekomstige aankoop',artiest:'Niemand',prijs:100,gewenst:true});
  const waarde=await(await call('/api/platen/waarde')).json();
  assert.equal(waarde.stuks,4,'twee exemplaren van de eerste plaat tellen als vier stuks met Rumours erbij');
  assert.equal(waarde.metPrijs,2);
  assert.equal(waarde.zonderPrijs,1);
  assert.equal(waarde.totaal,55,'12,50 × 2 + 30');
  assert.equal(waarde.duurste[0].titel,'Rumours');
  const locatie=waarde.perLocatie.find(l=>l.locatie==='Kast woonkamer');
  assert.equal(locatie.totaal,55);
  assert.equal(waarde.perLocatie.find(l=>l.locatie==='Zolder').totaal,0);
  assert.equal(a.prijs,12.5,'een prijs met een komma wordt een getal');
  assert.equal(b.prijs,30);
});

test('de inventaris komt als printbare pagina met alle gegevens en het totaal',async()=>{
  const r=await call('/api/platen/inventaris');
  assert.equal(r.status,200);
  assert.match(r.headers.get('content-type'),/text\/html/);
  const html=await r.text();
  for(const stuk of ['Inventaris van mijn platenverzameling','The Dark Side of the Moon','Pink Floyd','Fleetwood Mac','Kast woonkamer','Onbekende persing','Afdrukken of bewaar als PDF','€ 55,00']){
    assert.ok(html.includes(stuk),`de inventaris hoort ${stuk} te bevatten`);
  }
  // De verlanglijst hoort niet in een verzekeringslijst te staan.
  assert.equal(html.includes('Toekomstige aankoop'),false);
  assert.ok(html.includes('4 stuks'),'het aantal exemplaren hoort erbij te staan');
  assert.ok(html.includes('geen prijs opgegeven'),'wat nog geen prijs heeft wordt eerlijk gemeld');
});

test('de inventaris is ook als CSV te bewaren, met een puntkomma als scheiding',async()=>{
  const r=await call('/api/platen/inventaris.csv');
  assert.equal(r.status,200);
  assert.match(r.headers.get('content-type'),/text\/csv/);
  assert.match(r.headers.get('content-disposition')||'',/attachment; filename="platen-inventaris-\d{4}-\d{2}-\d{2}\.csv"/);
  const csv=await r.text();
  const regels=csv.trim().split('\n');
  assert.match(regels[0],/^titel;artiest;jaar;label;formaat;locatie;aantal;prijs;totaal;notitie$/);
  assert.equal(regels.length,5,'kopregel plus vier regels (drie platen en het totaal)');
  assert.ok(regels.some(r=>r.startsWith('The Dark Side of the Moon;Pink Floyd')),'de eerste plaat staat erin');
  assert.ok(csv.includes('12,50'),'bedragen staan met een komma, zoals in Nederland gebruikelijk');
  assert.match(regels.at(-1),/^Totaal;;;;;;4;;55,00;$/);
});

test('de platenpagina toont de waarde en de knoppen voor de inventaris',async()=>{
  const html=await(await call('/')).text();
  for(const stuk of ['id="platenWaarde"','id="platenInventaris"','id="platenCsv"','/api/platen/inventaris','/api/platen/inventaris.csv']){
    assert.ok(html.includes(stuk),`de platenpagina hoort ${stuk} te bevatten`);
  }
  const bundel=await(await call('/platen.js')).text();
  assert.ok(bundel.includes("api('/api/platen/waarde')"),'de pagina hoort de waarde bij de server op te halen');
  assert.ok(bundel.includes('function toonWaarde'),'de waarde hoort ook echt in de kop te komen');
});

test('de platenfunctie is zichtbaar, maar de waarde en de inventaris staan standaard verborgen',async()=>{
  const uit=await(await call('/api/instellingen/weergave')).json();
  assert.equal(uit.platen,true,'de platenfunctie hoort gewoon zichtbaar te zijn');
  assert.equal(uit.platenWaarde,false,'de waarde en de inventaris horen standaard verborgen te zijn');
  const html=await(await call('/')).text();
  assert.ok(html.includes('id="navPlaten"'),'de platenknop hoort een eigen id te hebben');
  assert.equal(/<button[^>]*data-page="platen"[^>]*hidden/.test(html),false,'de platenknop hoort niet verborgen te staan');
  assert.match(html,/<span class="pill" id="platenWaarde" hidden>/,'de waardepil hoort verborgen te beginnen');
  assert.match(html,/<a class="btn" id="platenInventaris"[^>]*hidden/,'de inventarisknop hoort verborgen te beginnen');
  assert.match(html,/<a class="btn" id="platenCsv"[^>]*hidden/,'de CSV-knop hoort verborgen te beginnen');
  assert.ok(html.includes("api('/api/instellingen/weergave')"),'de pagina hoort de instelling bij de server op te halen');
  assert.ok(html.includes('function toonWeergave'),'de pagina hoort de knoppen pas te tonen als de functie aanstaat');
  const bundel=await(await call('/platen.js')).text();
  assert.ok(bundel.includes('PLATEN_WAARDE_AAN'),'de platenpagina hoort niets op te halen als de functie uitstaat');
  const vorige=process.env.PLATEN_WAARDE_ZICHTBAAR;
  process.env.PLATEN_WAARDE_ZICHTBAAR='1';
  try{
    const aan=await(await call('/api/instellingen/weergave')).json();
    assert.equal(aan.platenWaarde,true,'met PLATEN_WAARDE_ZICHTBAAR=1 zijn de waarde en de inventaris zichtbaar');
  }finally{
    if(vorige===undefined)delete process.env.PLATEN_WAARDE_ZICHTBAAR;else process.env.PLATEN_WAARDE_ZICHTBAAR=vorige;
  }
});

test('de printbare lijst van de verzameling staat gewoon op de pagina, zonder prijzen',async()=>{
  await zetPlaat({titel:'Nevermind',artiest:'Nirvana',jaar:'1991',genre:'Rock',locatie:'Kast woonkamer'});
  const r=await call('/api/platen/afdruk');
  assert.equal(r.status,200);
  assert.match(r.headers.get('content-type'),/text\/html/);
  const html=await r.text();
  for(const stuk of ['Mijn platenverzameling','The Dark Side of the Moon','Fleetwood Mac','Nirvana','Kast woonkamer','Afdrukken of bewaar als PDF','platen/afdruk.csv']){
    assert.ok(html.includes(stuk),`de lijst hoort ${stuk} te bevatten`);
  }
  assert.ok(html.includes('>Aantal<'),'het aantal exemplaren staat erbij');
  assert.ok(html.includes('5 stuks'),'alles bij elkaar opgeteld');
  assert.equal(html.includes('Toekomstige aankoop'),false,'de verlanglijst hoort hier niet tussen te staan');
  // De waarde en de inventaris blijven standaard verborgen; deze lijst heeft geen prijzen.
  assert.equal(html.includes('Prijs per stuk'),false);
  assert.equal(html.includes('€ 55,00'),false);
  assert.ok(html.includes('PLATEN_WAARDE_ZICHTBAAR=1'),'en dat staat er eerlijk bij');
});

test('de printbare lijst volgt de filters en de verlanglijst',async()=>{
  const rock=await(await call('/api/platen/afdruk?genre=Rock')).text();
  assert.ok(rock.includes('Nirvana'),'de Rock-plaat staat erin');
  assert.equal(rock.includes('Fleetwood Mac'),false,'en de rest niet');
  assert.ok(rock.includes('Filter: genre Rock'),'de filter staat er eerlijk boven');
  const wens=await(await call('/api/platen/afdruk?status=wens')).text();
  assert.ok(wens.includes('Mijn lp-verlanglijst'));
  assert.ok(wens.includes('Toekomstige aankoop'));
  assert.equal(wens.includes('Nevermind'),false,'de verzameling hoort niet op de verlanglijst te staan');
});

test('dezelfde lijst is er als CSV, met een puntkomma als scheiding',async()=>{
  const r=await call('/api/platen/afdruk.csv');
  assert.equal(r.status,200);
  assert.match(r.headers.get('content-type'),/text\/csv/);
  assert.match(r.headers.get('content-disposition')||'',/attachment; filename="platen-verzameling-\d{4}-\d{2}-\d{2}\.csv"/);
  const csv=await r.text();
  const regels=csv.trim().split('\n');
  assert.equal(regels[0],'titel;barcode;artiest;jaar;label;formaat;genre;plek;aantal;notitie');
  assert.ok(regels.some(regel=>regel.startsWith('Nevermind;;Nirvana;1991')),'de plaat staat erin met puntkomma als scheiding');
  assert.equal(csv.includes('€'),false,'zonder prijzen zolang de waarde verborgen is');
  const wens=await call('/api/platen/afdruk.csv?status=wens');
  assert.match(wens.headers.get('content-disposition')||'',/platen-verlanglijst-/);
});

test('met de waarde aangezet komen de prijzen er wél bij op de lijst',async()=>{
  const vorige=process.env.PLATEN_WAARDE_ZICHTBAAR;
  process.env.PLATEN_WAARDE_ZICHTBAAR='1';
  try{
    const html=await(await call('/api/platen/afdruk')).text();
    assert.ok(html.includes('Prijs per stuk'),'de prijskolom hoort er dan te zijn');
    assert.ok(html.includes('€ 55,00'),'met het totaal van de verzameling');
    assert.ok(html.includes('geen prijs'),'en wat nog geen prijs heeft wordt gemeld');
    const csv=await(await call('/api/platen/afdruk.csv')).text();
    assert.match(csv.trim().split('\n')[0],/;prijs;totaal$/,'de CSV krijgt de prijskolommen erbij');
  }finally{
    if(vorige===undefined)delete process.env.PLATEN_WAARDE_ZICHTBAAR;else process.env.PLATEN_WAARDE_ZICHTBAAR=vorige;
  }
});

test('de knoppen voor de printbare lijst staan zichtbaar op de platenpagina en nemen de filters mee',async()=>{
  const html=await(await call('/')).text();
  assert.ok(html.includes('id="platenAfdruk"'),'de printknop hoort er te zijn');
  assert.ok(html.includes('id="platenAfdrukCsv"'),'en de CSV-knop');
  assert.match(html,/<a class="btn" id="platenAfdruk"[^>]*href="\/api\/platen\/afdruk"/);
  assert.equal(/<a class="btn" id="platenAfdruk"[^>]*hidden/.test(html),false,'en die horen zichtbaar te zijn');
  assert.ok(html.includes('href="/api/platen/afdruk.csv"'),'de CSV-knop wijst naar de CSV-route');
  const bundel=await(await call('/platen.js')).text();
  assert.ok(bundel.includes('/api/platen/afdruk.csv'),'de pagina zet de filters door naar beide koppen');
  assert.ok(bundel.includes("afdruk.href = `/api/platen/afdruk${staart}`"),'ook naar de printbare lijst');
});
