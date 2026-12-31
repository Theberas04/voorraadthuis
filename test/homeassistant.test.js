const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');

const dir=fs.mkdtempSync(path.join(os.tmpdir(),'homeassistant-'));
process.env.DB_PATH=path.join(dir,'test.db');
process.env.MEDIA_DIR=path.join(dir,'fotos');
process.env.WEER_AUTO='0';
const {server,db}=require('../server');
let base;
test.before(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));base=`http://127.0.0.1:${server.address().port}`;});
test.after(async()=>{await new Promise(r=>server.close(r));db.close();fs.rmSync(dir,{recursive:true,force:true});});
const call=(pad,method='GET',body,kop)=>fetch(base+pad,{method,headers:{...(body?{'content-type':'application/json'}:{}),...(kop||{})},body:body?JSON.stringify(body):undefined});

// De datum van vandaag op de eigen klok, in hetzelfde formaat als de app.
const vandaag=()=>new Date().toLocaleDateString('sv-SE');
const kaartBestand=path.join(__dirname,'..','public','homeassistant','voorraadthuis-kaart.js');

// ---------------------------------------------------------------------------
// Een kleine YAML-lezer, zodat de voorbeeldconfiguratie echt nagekeken wordt
// zonder een extra afhankelijkheid. Ondersteunt koppeltekens, lijsten en
// ingesprongen blokken — precies wat de voorbeelden gebruiken.
// ---------------------------------------------------------------------------
function leesYaml(tekst){
  const regels=String(tekst).split('\n')
    .map(r=>({indent:(r.match(/^ */)||[''])[0].length,inhoud:r.trim()}))
    .filter(r=>r.inhoud!==''&&!r.inhoud.startsWith('#'));
  let pos=0;
  const sleutel=inhoud=>{const m=inhoud.match(/^([^:]+):\s?(.*)$/);if(!m)throw Error(`Geen sleutel: ${inhoud}`);return [m[1].trim(),m[2].trim()];};
  function blok(indent){
    if(pos>=regels.length||regels[pos].indent<indent)return null;
    if(regels[pos].inhoud.startsWith('- ')){
      const lijst=[];
      while(pos<regels.length&&regels[pos].indent===indent&&regels[pos].inhoud.startsWith('- ')){
        const rest=regels[pos].inhoud.slice(2).trim();pos+=1;
        if(rest===''){lijst.push(blok(regels[pos]?regels[pos].indent:indent));continue;}
        if(rest.includes(':')){
          const item={},[k,v]=sleutel(rest);item[k]=v;
          while(pos<regels.length&&regels[pos].indent>indent&&!regels[pos].inhoud.startsWith('- ')){
            const [ok,ov]=sleutel(regels[pos].inhoud);pos+=1;
            item[ok]=ov===''&&pos<regels.length&&regels[pos].indent>indent?blok(regels[pos].indent):ov;
          }
          lijst.push(item);
        }else lijst.push(rest);
      }
      return lijst;
    }
    const object={};
    while(pos<regels.length&&regels[pos].indent===indent&&!regels[pos].inhoud.startsWith('- ')){
      const [k,v]=sleutel(regels[pos].inhoud);pos+=1;
      object[k]=(v===''&&pos<regels.length&&regels[pos].indent>indent)?blok(regels[pos].indent):v;
    }
    return object;
  }
  return blok(regels.length?regels[0].indent:0);
}

// ---------------------------------------------------------------------------
// Het eindpunt: de juiste velden, als platte JSON.
// ---------------------------------------------------------------------------
test('de kaart-koppeling levert de voor het dashboard nuttige velden',async()=>{
  await call('/api/products','POST',{name:'Halfvolle melk',quantity:1,unit:'pak',aantal:1});
  await call('/api/products','POST',{name:'Rijst',quantity:1,unit:'pak',aantal:5});
  await call('/api/shopping','POST',{name:'Volkorenbrood',quantity:1,unit:'stuks'});
  const r=await call('/api/homeassistant/kaart');
  assert.equal(r.status,200);
  const d=await r.json();
  assert.equal(d.app,'VoorraadThuis');
  assert.match(d.updated,/^\d{4}-\d{2}-\d{2}T/,'updated is ISO 8601');
  assert.ok(Number.isInteger(d.aantalRecepten)&&d.aantalRecepten>0,'het aantal recepten is een getal');
  assert.ok(Array.isArray(d.voorraadBijnaOp.items));
  assert.equal(d.voorraadBijnaOp.aantal,d.voorraadBijnaOp.items.length);
  const melk=d.voorraadBijnaOp.items.find(i=>i.naam==='Halfvolle melk');
  assert.ok(melk,'een product met één stuk geldt als bijna op');
  assert.equal(melk.aantal,1);
  assert.equal(melk.eenheid,'pak');
  assert.equal(d.voorraadBijnaOp.items.some(i=>i.naam==='Rijst'),false,'een product met vijf stuks is niet bijna op');
  assert.ok(Array.isArray(d.boodschappen.items));
  assert.equal(d.boodschappen.aantal,d.boodschappen.items.length);
  const brood=d.boodschappen.items.find(i=>i.naam==='Volkorenbrood');
  assert.ok(brood&&typeof brood.hoeveelheid==='string','elk lijstitem heeft een leesbare hoeveelheid');
  assert.equal(d.weekplannerVandaag.datum,vandaag());
  assert.ok(Array.isArray(d.weekplannerVandaag.maaltijden));
  assert.deepEqual(d.weekplannerVandaag.maaltijden.map(m=>m.id),['ontbijt','lunch','diner']);
});

test('de weekplanner van vandaag staat in het kaartantwoord',async()=>{
  const datum=vandaag();
  await call(`/api/weekplanner/${datum}/diner`,'PUT',{recipeId:1,porties:2});
  const d=await(await call('/api/homeassistant/kaart')).json();
  assert.equal(d.weekplannerVandaag.datum,datum);
  assert.equal(d.weekplannerVandaag.aantalGepland,1);
  const diner=d.weekplannerVandaag.maaltijden.find(m=>m.id==='diner');
  assert.equal(diner.recipeId,1);
  assert.equal(diner.porties,2);
  assert.ok(diner.recept,'de naam van het recept zit erbij');
  await call(`/api/weekplanner/${datum}/diner`,'DELETE');
});

// ---------------------------------------------------------------------------
// Beveiliging: het token, zoals bij het sms-kanaal.
// ---------------------------------------------------------------------------
test('de koppeling respecteert het token',async()=>{
  // Zonder token is het eindpunt open (eigen netwerk).
  assert.equal((await call('/api/homeassistant/kaart')).status,200);
  let inst=await(await call('/api/instellingen/homeassistant')).json();
  assert.equal(inst.tokenSet,false);
  // Een token zetten; het token zelf komt niet terug.
  const gezet=await(await call('/api/instellingen/homeassistant','PUT',{token:'geheim-token-123'})).json();
  assert.equal(gezet.tokenSet,true);
  assert.equal(gezet.tokenMask,'[REDACTED]');
  assert.ok(!JSON.stringify(gezet).includes('geheim-token-123'),'het token mag niet in het antwoord staan');
  // Zonder token nu 401; met het juiste token 200 (kop en query).
  assert.equal((await call('/api/homeassistant/kaart')).status,401);
  assert.equal((await call('/api/homeassistant/kaart','GET',undefined,{authorization:'Bearer geheim-token-123'})).status,200);
  assert.equal((await call('/api/homeassistant/kaart?token=geheim-token-123')).status,200);
  assert.equal((await call('/api/homeassistant/kaart','GET',undefined,{authorization:'Bearer verkeerd'})).status,401);
  assert.equal((await call('/api/homeassistant/kaart?token=verkeerd')).status,401);
  // Weer wissen maakt het eindpunt opnieuw open.
  const gewist=await(await call('/api/instellingen/homeassistant','PUT',{token:''})).json();
  assert.equal(gewist.tokenSet,false);
  assert.equal((await call('/api/homeassistant/kaart')).status,200);
});

// ---------------------------------------------------------------------------
// Lege voorraad en lege lijst: nette nulwaarden, geen fouten.
// ---------------------------------------------------------------------------
test('een lege voorraad en een lege boodschappenlijst geven nette nulwaarden',async()=>{
  for(const product of await(await call('/api/products')).json()) await call(`/api/products/${product.id}`,'PATCH',{action:'consume'});
  for(const regel of await(await call('/api/shopping')).json()) await call(`/api/shopping/${regel.id}`,'DELETE');
  const d=await(await call('/api/homeassistant/kaart')).json();
  assert.equal(d.voorraadBijnaOp.aantal,0);
  assert.deepEqual(d.voorraadBijnaOp.items,[]);
  assert.equal(d.boodschappen.aantal,0);
  assert.deepEqual(d.boodschappen.items,[]);
});

// ---------------------------------------------------------------------------
// Het kaartbestand: eigen werk, geen externe URL en geen framework.
// ---------------------------------------------------------------------------
test('het kaartbestand bevat geen externe URL en geen framework',()=>{
  const bron=fs.readFileSync(kaartBestand,'utf8');
  assert.ok(!/https?:\/\//i.test(bron),'geen enkele link naar buiten');
  for(const verboden of ['cdn.','unpkg','jsdelivr','googleapis','importScripts','from \'lit','LitElement','lit-html','react','vue','angular','jquery','require(']){
    assert.equal(bron.toLowerCase().includes(verboden.toLowerCase()),false,`het kaartbestand hoort geen ${verboden} te bevatten`);
  }
  // Een eigen element met eigen CSS, in een shadow DOM.
  assert.match(bron,/customElements\.define\('voorraadthuis-kaart'/);
  assert.match(bron,/attachShadow\(\{ ?mode: ?'open' ?\}\)/);
  assert.match(bron,/vt-kaart/,'de eigen klassennamen hebben het vt-prefix');
});

// ---------------------------------------------------------------------------
// De kaart tekent de regels uit nagebootste JSON — zonder DOM.
// ---------------------------------------------------------------------------
test('de kaart tekent de regels uit nagebootste gegevens',()=>{
  const kaart=require(kaartBestand);
  assert.equal(typeof kaart.bouwKaart,'function');
  assert.equal(kaart.metPuntjes(9807),'9.807');
  const nagebootst={
    app:'VoorraadThuis',updated:'2026-12-31T12:00:00.000Z',aantalRecepten:9807,
    voorraadBijnaOp:{aantal:1,items:[{id:1,naam:'Halfvolle melk',aantal:1,eenheid:'pak'}]},
    boodschappen:{aantal:1,items:[{id:2,naam:'Volkorenbrood',hoeveelheid:'1 stuks'}]},
    weekplannerVandaag:{datum:'2026-12-31',aantalGepland:1,maaltijden:[
      {id:'ontbijt',naam:'Ontbijt',receptId:1,recept:'Pasta pesto',porties:2},
      {id:'lunch',naam:'Lunch',receptId:null,recept:null,porties:null},
      {id:'diner',naam:'Diner',receptId:null,recept:null,porties:null},
    ]},
  };
  const html=kaart.bouwKaart(nagebootst,{titel:'VoorraadThuis',appUrl:'/'});
  assert.ok(html.includes('Halfvolle melk'),'het voorraadproduct staat erin');
  assert.ok(html.includes('Volkorenbrood'),'het boodschappenproduct staat erin');
  assert.ok(html.includes('Pasta pesto'),'de maaltijd van vandaag staat erin');
  assert.ok(html.includes('Ontbijt'));
  assert.ok(html.includes('9.807 recepten'),'het aantal recepten staat erin');
  assert.match(html,/vt-status-waarschuwing/,'de statuskleur volgt uit de gegevens (voorraad bijna op)');
  assert.match(html,/vt-open/,'de kaart is tikbaar naar de app');
  // Een lege stand kleurt rustig en toont geen regels.
  const leeg=kaart.bouwKaart({app:'VoorraadThuis',aantalRecepten:3,voorraadBijnaOp:{aantal:0,items:[]},boodschappen:{aantal:0,items:[]},weekplannerVandaag:{maaltijden:[]}});
  assert.match(leeg,/vt-status-rustig/);
  assert.ok(leeg.includes('Niets bijna op'));
  // Onbekende tekst wordt ontsmet.
  const ontsmet=kaart.bouwKaart({aantalRecepten:1,voorraadBijnaOp:{aantal:1,items:[{naam:'<b>vet</b>',aantal:1,eenheid:'x'}]},boodschappen:{items:[]},weekplannerVandaag:{maaltijden:[]}});
  assert.ok(!ontsmet.includes('<b>vet</b>'));
  assert.ok(ontsmet.includes('&lt;b&gt;vet&lt;/b&gt;'));
});

// ---------------------------------------------------------------------------
// De voorbeeldconfiguratie is geldige YAML en JSON.
// ---------------------------------------------------------------------------
test('de voorbeeldconfiguratie is geldige YAML en JSON',()=>{
  const json=JSON.parse(fs.readFileSync(path.join(__dirname,'..','examples','homeassistant','voorraadthuis-kaart.json'),'utf8'));
  assert.ok(Array.isArray(json.resources)&&json.resources.length>=1);
  assert.match(json.resources[0].url,/voorraadthuis-kaart\.js$/);
  assert.equal(json.resources[0].type,'module');
  assert.equal(json.kaart.type,'custom:voorraadthuis-kaart');
  assert.ok(json.kaart.url.includes('/api/homeassistant/kaart'));
  assert.ok(json.kaart.app_url,'de app-url hoort erin te staan');

  const yaml=leesYaml(fs.readFileSync(path.join(__dirname,'..','examples','homeassistant','voorraadthuis-kaart.yaml'),'utf8'));
  assert.ok(Array.isArray(yaml.lovelace.resources));
  assert.match(yaml.lovelace.resources[0].url,/voorraadthuis-kaart\.js$/);
  assert.equal(yaml.lovelace.resources[0].type,'module');
  assert.equal(yaml.type,'custom:voorraadthuis-kaart');
  assert.ok(yaml.url.includes('/api/homeassistant/kaart'));
  assert.equal(yaml.titel,'VoorraadThuis');
});

// ---------------------------------------------------------------------------
// Zonder Home Assistant is de kaart ook te bekijken.
// ---------------------------------------------------------------------------
test('de kaart is zonder Home Assistant te bekijken op de eigen testpagina',async()=>{
  const pagina=await call('/homeassistant-kaart.html');
  assert.equal(pagina.status,200);
  assert.equal(pagina.headers.get('content-type'),'text/html; charset=utf-8');
  const html=await pagina.text();
  assert.match(html,/voorraadthuis-kaart\.js/,'de pagina laadt het kaartbestand');
  assert.match(html,/voorraadthuis-kaart demo/,'met voorbeeldgegevens, zonder server');
  // Het kaartbestand zelf wordt ook met het juiste type geserveerd.
  const script=await call('/homeassistant/voorraadthuis-kaart.js');
  assert.equal(script.status,200);
  assert.equal(script.headers.get('content-type'),'text/javascript; charset=utf-8');
  assert.match(await script.text(),/customElements\.define\('voorraadthuis-kaart'/);
});
