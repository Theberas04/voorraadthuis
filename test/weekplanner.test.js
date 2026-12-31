const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const w=require('../weekplanner');

// ---------------------------------------------------------------------------
// Rekenwerk: breuken, eenheden en verschaling (los van de server te testen).
// ---------------------------------------------------------------------------
test('eenheden en breuken worden leesbaar als 1/2, 1 1/2, 500 gram of 1 kilogram',()=>{
  assert.equal(w.formatteerHoeveelheid(0.5,'stuks'),'1/2 stuks');
  assert.equal(w.formatteerHoeveelheid(1.5,'potje'),'1 1/2 potje');
  assert.equal(w.formatteerHoeveelheid(2,'gram'),'2 gram');
  assert.equal(w.formatteerHoeveelheid(250,'gram'),'250 gram');
  assert.equal(w.formatteerHoeveelheid(1500,'gram'),'1 1/2 kilogram');
  assert.equal(w.formatteerHoeveelheid(1000,'milliliter'),'1 liter');
  assert.equal(w.formatteerHoeveelheid(750,'ml'),'750 ml');
  assert.equal(w.formatteerGetal(1/4),'1/4');
  assert.equal(w.formatteerGetal(0.75),'3/4');
  assert.equal(w.formatteerGetal(3),'3');
  assert.equal(w.formatteerGetal(1.3333),'1 1/3');
});

test('een recept rekenen naar een ander aantal porties',()=>{
  const recept={servings:4,ingredients:[{name:'Pasta',quantity:350,unit:'gram'},{name:'Pesto',quantity:1,unit:'potje'},{name:'Parmezaan',quantity:60,unit:'gram'}]};
  const voor2=w.verschaalRecept(recept,2);
  assert.deepEqual(voor2.map(i=>i.tekst),['175 gram','1/2 potje','30 gram']);
  const voor6=w.verschaalRecept(recept,6);
  assert.deepEqual(voor6.map(i=>i.quantity),[525,1.5,90]);
  assert.deepEqual(w.verschaalRecept(recept,4).map(i=>i.quantity),[350,1,60],'zonder wijziging blijft alles staan');
  assert.deepEqual(w.verschaalRecept(null,2),[],'een leeg recept geeft geen fout');
  assert.deepEqual(w.verschaalRecept({ingredients:'geen lijst'},2),[]);
});

test('de ingrediënten van de week worden samengevoegd tot één regel per product',()=>{
  const pasta={name:'Pasta pesto',servings:4,ingredients:[{name:'Tomaten',quantity:400,unit:'gram'},{name:'Ui',quantity:1,unit:'stuk'}]};
  const soep={name:'Tomatensoep',servings:4,ingredients:[{name:'tomaten',quantity:250,unit:'g'},{name:'Ui',quantity:2,unit:'stuks'}]};
  const byId=id=>id===1?pasta:soep;
  const samen=w.voegWeekSamen([
    {datum:'2027-02-01',maaltijd:'diner',recipeId:1,porties:4},
    {datum:'2027-02-02',maaltijd:'lunch',recipeId:2,porties:4},
  ],byId);
  const tomaten=samen.find(r=>r.name.toLowerCase()==='tomaten');
  const ui=samen.find(r=>r.name.toLowerCase()==='ui');
  assert.equal(samen.length,2,'gelijke producten horen op één regel');
  assert.equal(tomaten.quantity,650);
  assert.equal(tomaten.unit,'gram');
  assert.equal(tomaten.tekst,'650 gram');
  assert.equal(ui.quantity,3,'1 stuk plus 2 stuks wordt 3');
  assert.equal(w.voegWeekSamen([],byId).length,0,'een lege week geeft geen regels');
});

// ---------------------------------------------------------------------------
// De weekplanner via de server: opslaan, laden, samenvoegen en foutwaarden.
// ---------------------------------------------------------------------------
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'weekplanner-'));
process.env.DB_PATH=path.join(dir,'test.db');
process.env.MEDIA_DIR=path.join(dir,'fotos');
process.env.WEER_AUTO='0';
const {server,db}=require('../server');
let base;
test.before(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));base=`http://127.0.0.1:${server.address().port}`;});
test.after(async()=>{await new Promise(r=>server.close(r));db.close();fs.rmSync(dir,{recursive:true,force:true});});
const call=(pad,method='GET',body)=>fetch(base+pad,{method,headers:body?{'content-type':'application/json'}:{},body:body?JSON.stringify(body):undefined});

test('een maaltijd opslaan, teruglezen en weer leegmaken',async()=>{
  const zet=await call('/api/weekplanner/2027-02-03/ontbijt','PUT',{recipeId:1,porties:2});
  assert.equal(zet.status,200,(await zet.text()));
  assert.equal((await call('/api/weekplanner/2027-02-03/diner','PUT',{recipeId:2})).status,200,'zonder porties blijft het aantal van het recept');

  const week=await(await call('/api/weekplanner?van=2027-02-01&tot=2027-02-07')).json();
  assert.equal(week.aantalDagen,7);
  assert.deepEqual(week.maaltijden.map(m=>m.id),['ontbijt','lunch','diner']);
  const dag=week.dagen.find(d=>d.datum==='2027-02-03');
  assert.equal(dag.ontbijt.recipeId,1);
  assert.equal(dag.ontbijt.porties,2);
  assert.equal(dag.diner.recipeId,2);
  assert.equal(dag.diner.porties,null);
  assert.equal(dag.lunch,null,'een leeg moment is null');

  const weg=await call('/api/weekplanner/2027-02-03/ontbijt','DELETE');
  assert.equal(weg.status,200);
  const na=await(await call('/api/weekplanner?van=2027-02-01&tot=2027-02-07')).json();
  assert.equal(na.dagen.find(d=>d.datum==='2027-02-03').ontbijt,null);
});

test('een lege week laadt zonder fout en levert geen boodschappen op',async()=>{
  const week=await(await call('/api/weekplanner?van=2027-06-01&tot=2027-06-07')).json();
  assert.equal(week.dagen.length,7);
  assert.ok(week.dagen.every(d=>d.ontbijt===null&&d.lunch===null&&d.diner===null));
  const samen=await(await call('/api/weekplanner/boodschappen','POST',{van:'2027-06-01',tot:'2027-06-07'})).json();
  assert.equal(samen.aantalRegels,0);
  assert.equal(samen.aantalMaaltijden,0);
});

test('de week komt samengevoegd op de boodschappenlijst',async()=>{
  // Hetzelfde recept twee keer plannen verdubbelt de hoeveelheden op één regel.
  await call('/api/weekplanner/2027-03-01/ontbijt','PUT',{recipeId:1,porties:4});
  await call('/api/weekplanner/2027-03-02/diner','PUT',{recipeId:1,porties:4});
  const samen=await(await call('/api/weekplanner/boodschappen','POST',{van:'2027-03-01',tot:'2027-03-02'})).json();
  assert.equal(samen.aantalMaaltijden,2);
  assert.equal(samen.aantalRecepten,1);
  const pasta=samen.regels.find(r=>r.name==='Pasta');
  assert.ok(pasta,'Pasta hoort in de samengevoegde lijst te staan');
  assert.equal(pasta.tekst,'700 gram','350 gram twee keer wordt 700 gram');
  const lijst=await(await call('/api/shopping')).json();
  const opLijst=lijst.find(p=>p.name==='Pasta');
  assert.equal(opLijst.quantity,700);
  assert.equal(opLijst.unit,'gram');
});

test('onzin-invoer geeft een nette fout in plaats van een crash',async()=>{
  const fout=async(pad,method,body,verwacht=400)=>{
    const r=await call(pad,method,body);
    assert.equal(r.status,verwacht,`onverwachte status voor ${method} ${pad}`);
    const antwoord=await r.json();
    assert.match(antwoord.error||'',/./,`${method} ${pad} hoort een melding te geven`);
  };
  await fout('/api/weekplanner/2027-13-40/ontbijt','PUT',{recipeId:1},400);
  await fout('/api/weekplanner/2027-02-03/lunch','PUT',{recipeId:999999},400);
  await fout('/api/weekplanner/2027-02-03/lunch','PUT',{recipeId:'abc'},400);
  await fout('/api/weekplanner/2027-02-03/lunch','PUT',{recipeId:1,porties:0},400);
  await fout('/api/weekplanner/2027-02-03/lunch','PUT',{recipeId:1,porties:99},400);
  await fout('/api/weekplanner','GET',undefined,400);
  await fout('/api/weekplanner?van=2027-02-05&tot=2027-02-01','GET',undefined,400);
  await fout('/api/weekplanner/boodschappen','POST',{van:'geen datum',tot:'2027-02-02'},400);
  // Een leeg recept mag wel: het wist de regel zonder te klagen.
  await call('/api/weekplanner/2027-02-03/lunch','PUT',{recipeId:1,porties:2});
  assert.equal((await call('/api/weekplanner/2027-02-03/lunch','PUT',{recipeId:''})).status,200);
});

test('de pagina en de verschaling horen bij elkaar',async()=>{
  const html=await(await call('/')).text();
  for(const stuk of ['data-page="weekplanner"','id="page-weekplanner"','id="weekGrid"','id="weekNaarLijst"','id="weekZoek"','id="weekPreview"','Weekplanner.open','weekplanner.js']){
    assert.ok(html.includes(stuk),`de pagina hoort ${stuk} te bevatten`);
  }
  const script=await(await call('/weekplanner.js')).text();
  assert.match(script,/window\.Weekplanner\s*=\s*\{\s*open/);
  const recept=await(await call('/api/weekplanner/recept?recept=1&porties=2')).json();
  assert.equal(recept.porties,2);
  assert.ok(recept.ingredienten.every(i=>typeof i.tekst==='string'&&i.tekst.length));
  assert.equal((await call('/api/weekplanner/recept?recept=999999')).status,404);
});
