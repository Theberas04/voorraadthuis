const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

const pop=require('../public/kledingpop.js');
const root=path.join(__dirname,'..');
const lees=(pad)=>fs.readFileSync(path.join(root,pad),'utf8');

const stuk=(naam,categorie,hex,extra={})=>({id:Math.floor(Math.random()*1000)+1,name:naam,category:categorie,colorHex:hex,...extra});
const advies=(items,weer=null)=>({occasion:'casual',season:'herfst',date:'2026-12-08',score:8.5,items,weer,reasons:['test']});

test('de pop krijgt per laag het juiste kledingstuk uit het advies',()=>{
  const delen=pop.delenVanAdvies(advies([
    stuk('Fleece jas','jas','#2F3F66'),
    stuk('Groene trui','trui','#6F8F5F'),
    stuk('Spijkerbroek','broek','#5B7FA6'),
    stuk('Witte sneakers','schoenen','#ECEAE4'),
    stuk('Zijden sjaal','accessoire','#C98A4B'),
  ]));
  assert.equal(delen.jas.naam,'Fleece jas');
  assert.equal(delen.top.naam,'Groene trui','een trui hoort bij de bovenkleding');
  assert.equal(delen.onder.naam,'Spijkerbroek');
  assert.equal(delen.schoenen.naam,'Witte sneakers');
  assert.deepEqual(delen.accessoires.map(a=>a.naam),['Zijden sjaal']);
  assert.equal(delen.top.hex,'#6f8f5f','de kleurcode wordt in kleine letters bewaard');
  assert.deepEqual(delen.ontbreekt,[],'er mist niets');
});

test('een jurk vervangt de combinatie van boven- en onderkleding',()=>{
  const delen=pop.delenVanAdvies(advies([
    stuk('Zomerjurk','jurk','#8A6FA8'),
    stuk('Groene trui','trui','#6F8F5F'),
    stuk('Spijkerbroek','broek','#5B7FA6'),
    stuk('Sneakers','schoenen','#ECEAE4'),
  ]));
  assert.equal(delen.jurk.naam,'Zomerjurk');
  assert.equal(delen.top,null,'naast een jurk geen losse bovenkleding');
  assert.equal(delen.onder,null);
  const svg=pop.popSVG(delen);
  assert.match(svg,/#8a6fa8/,'de jurkkleur staat in de tekening');
  assert.doesNotMatch(svg,/#6f8f5f/,'de trui is niet getekend');
});

test('zonder kleurcode krijgt de laag een rustige vaste kleur',()=>{
  const delen=pop.delenVanAdvies(advies([
    {id:1,name:'Onbekende trui',category:'trui',color:'groen'},
    {id:2,name:'Onbekende broek',category:'broek',color:''},
  ]));
  assert.equal(delen.top.hex,pop.TERUGVAL.top);
  assert.equal(delen.onder.hex,pop.TERUGVAL.onder);
  assert.equal(pop.kleurVan('schoenen',{colorHex:'niet-hex'}),pop.TERUGVAL.schoenen);
  assert.equal(pop.kleurVan('schoenen',{colorHex:'#ABCDEF'}),'#abcdef');
});

test('wat het advies niet noemt, blijft leeg en wordt benoemd',()=>{
  const delen=pop.delenVanAdvies(advies([stuk('Trui','trui','#6F8F5F')]));
  assert.deepEqual(delen.ontbreekt,['broek of rok','schoenen']);
  const regels=pop.lijstVanDelen(delen);
  assert.deepEqual(regels.map(r=>r.laag),['Bovenkleding']);
  assert.equal(pop.popSVG(delen).includes('#6f8f5f'),true,'de trui staat er wel');
});

test('een advies zonder kleding geeft een pop zonder kleedlagen',()=>{
  const delen=pop.delenVanAdvies({items:[]});
  assert.equal(delen.top,null);
  assert.equal(delen.jurk,null);
  assert.equal(pop.lijstVanDelen(delen).length,0);
  const svg=pop.popSVG(delen);
  assert.match(svg,/^<svg /,'de pop zelf wordt altijd getekend');
  assert.doesNotMatch(svg,/#7f9c6f/,'geen verzonnen bovenkleding');
});

test('de tekening gebruikt de vorm van het kledingstuk',()=>{
  const broek=pop.popSVG(pop.delenVanAdvies(advies([stuk('Broek','broek','#5B7FA6'),stuk('Trui','trui','#6F8F5F')])));
  const rok=pop.popSVG(pop.delenVanAdvies(advies([stuk('Rok','rok','#A8552F'),stuk('Trui','trui','#6F8F5F')])));
  assert.match(broek,/data-laag="broek"/,'een broek zit als broek op de pop');
  assert.doesNotMatch(broek,/data-laag="rok"/);
  assert.match(rok,/data-laag="rok"/,'een rok als rok');
  assert.doesNotMatch(rok,/data-laag="broek"/,'en niet allebei');
  assert.match(rok,/#a8552f/);
  // Zonder jas houdt de pop het bovenlijf vrij; met jas komen er panden en een rits bij.
  const zonderJas=pop.popSVG(pop.delenVanAdvies(advies([stuk('Trui','trui','#6F8F5F')])));
  const metJas=pop.popSVG(pop.delenVanAdvies(advies([stuk('Trui','trui','#6F8F5F'),stuk('Jas','jas','#2F3F66')])));
  assert.doesNotMatch(zonderJas,/filter="url\(#pop0vacht\)"/,'zonder jas geen fleecejas');
  assert.match(metJas,/filter="url\(#pop0vacht\)"/,'met jas wel een zachte jasrand');
  assert.match(metJas,/#2f3f66/,         'en de jaskleur');
});

test('kou en regen zetten de pop extra kleding aan',()=>{
  const koud=pop.delenVanAdvies(advies([stuk('Trui','trui','#6F8F5F')],{koud:true,fris:false,regen:false,warm:false}));
  assert.deepEqual(koud.extra.map(e=>e.soort),['muts','das','wanten']);
  assert.match(pop.popSVG(koud),/data-laag="muts"/,'de muts staat op het hoofd');
  const regen=pop.delenVanAdvies(advies([stuk('Trui','trui','#6F8F5F')],{koud:false,fris:false,regen:true,warm:false}));
  assert.deepEqual(regen.extra.map(e=>e.soort),['das'],'bij regen alleen een das');
  const zacht=pop.delenVanAdvies(advies([stuk('Trui','trui','#6F8F5F')],{koud:false,fris:false,regen:false,warm:true}));
  assert.deepEqual(zacht.extra,[],'bij warm weer niets extra');
  assert.equal(koud.weer.koud,true,'het weer wordt bewaard');
});

test('twee keer hetzelfde schrijven geeft hetzelfde beeld, en losse tellers botsen niet',()=>{
  const delen=pop.delenVanAdvies(advies([stuk('Trui','trui','#6F8F5F'),stuk('Broek','broek','#5B7FA6')]));
  assert.equal(pop.popSVG(delen,{teller:1}),pop.popSVG(delen,{teller:1}),'het tekenen is puur');
  const een=pop.popSVG(delen,{teller:1}), twee=pop.popSVG(delen,{teller:2});
  assert.notEqual(een,twee);
  assert.match(een,/id="pop1haar"/);
  assert.match(twee,/id="pop2haar"/,'twee poppen op één pagina krijgen eigen gradienten');
  assert.equal((twee.match(/id="pop1/g)||[]).length,0,'het tweede beeld verwijst niet naar de eerste pop');
});

test('de lagen van de pop staan in een logische volgorde',()=>{
  const svg=pop.popSVG(pop.delenVanAdvies(advies([stuk('Trui','trui','#6F8F5F'),stuk('Broek','broek','#5B7FA6'),stuk('Schoenen','schoenen','#ECEAE4'),stuk('Jas','jas','#2F3F66'),stuk('Zijden sjaal','accessoire','#C98A4B')])));
  const op=naam=>svg.indexOf(`data-laag="${naam}"`);
  assert.ok(op('broek')<op('top'),'de broek zit onder de bovenkleding');
  assert.ok(op('top')<op('jas'),'de jas valt over de bovenkleding');
  assert.ok(op('jas')<op('gezicht'),'het hoofd komt boven de kleding uit');
  assert.ok(op('gezicht')<op('haar-voor'),'het haar valt over het voorhoofd');
  assert.ok(op('haar-voor')<op('accessoire-hals'),'de sjaal gaat over het haar');
  assert.ok(op('schoenen')<op('broek'),'de pijpen vallen over de schoenen heen, zodat de zoom klopt');
  assert.ok(op('mouw')<op('hand'),'de hand komt onder de mouw uit');
});

test('de tekening is één sluitend svg-blok',()=>{
  const svg=pop.popSVG(pop.delenVanAdvies(advies([stuk('Trui','trui','#6F8F5F'),stuk('Broek','broek','#5B7FA6'),stuk('Schoenen','schoenen','#ECEAE4'),stuk('Jas','jas','#2F3F66')])));
  assert.match(svg,/^<svg class="pop" viewBox="0 0 320 620"/);
  assert.match(svg,/<\/svg>$/);
  assert.match(svg,/role="img"/,'de pop heeft een beschrijving voor een schermlezer');
  const open=(svg.match(/<g[ >]/g)||[]).length, dicht=(svg.match(/<\/g>/g)||[]).length;
  assert.equal(open,dicht,'elke groep wordt gesloten');
  assert.doesNotMatch(svg,/NaN|undefined/,'geen ontbrekende waarden in de tekening');
});

test('de lijst naast de pop noemt de laag, de naam en de kleur',()=>{
  const delen=pop.delenVanAdvies(advies([
    stuk('Fleece jas','jas','#2F3F66'),
    stuk('Rok','rok','#A8552F'),
    stuk('Blouse','blouse','#F2EFE6'),
    stuk('Sneakers','schoenen','#ECEAE4'),
  ]));
  const regels=pop.lijstVanDelen(delen);
  assert.deepEqual(regels.map(r=>r.laag),['Bovenkleding','Rok','Jas','Schoenen']);
  assert.equal(regels[1].naam,'Rok');
  assert.equal(regels[1].hex,'#a8552f');
  assert.ok(regels.every(r=>r.kleur),'elke regel noemt een kleur, ook zonder kleurnaam');
});

test('de pagina en de service worker kennen de pop',()=>{
  const html=lees('public/index.html');
  assert.match(html,/<script src="kledingpop\.js\?v=1"><\/script>/,'de pagina laadt de module');
  assert.match(html,/id="kledingPopVlak"/,'met een plek voor de tekening');
  assert.match(html,/id="kledingPopLijst"/,'en een plek voor de lijst erlangs');
  assert.match(html,/KledingPop\.popSVG/,'de pagina tekent de pop zelf');
  assert.match(html,/KledingPop\.delenVanAdvies/);
  const sw=lees('public/sw.js');
  assert.match(sw,/'\/kledingpop\.js\?v=1'/,'de service worker bewaart het bestand voor offline gebruik');
  assert.match(sw,/voorraadthuis-v2[4-9]|voorraadthuis-v[3-9]\d/,'de cachemap is opgehoogd');
});

test('de uitrolscripts nemen het nieuwe bestand mee',()=>{
  for(const bestand of ['deploy/proxmox/install.sh','deploy/proxmox/update-from-github.sh','deploy/proxmox/provision-voorraadthuis.sh']){
    assert.match(lees(bestand),/kledingpop\.js/,`${bestand} moet kledingpop.js meenemen`);
  }
});

test('een accessoire krijgt de vorm die bij de naam past, in zijn eigen kleur',()=>{
  assert.equal(pop.accessoireSoort('Zijden sjaal'),'hals');
  assert.equal(pop.accessoireSoort('Wollen muts'),'hoofd');
  assert.equal(pop.accessoireSoort('Leren riem'),'riem');
  assert.equal(pop.accessoireSoort('Schoudertas'),'tas');
  assert.equal(pop.accessoireSoort('Zonnebril'),'bril');
  assert.equal(pop.accessoireSoort('Iets onbekends'),'hals','onbekend wordt een sjaal');
  const sjaal=pop.popSVG(pop.delenVanAdvies(advies([stuk('Trui','trui','#6F8F5F'),stuk('Zijden sjaal','accessoire','#C98A4B')])));
  assert.match(sjaal,/#c98a4b/,'de sjaalkleur staat in de tekening');
  const muts=pop.popSVG(pop.delenVanAdvies(advies([stuk('Trui','trui','#6F8F5F'),stuk('Wollen muts','accessoire','#7A3B34')])));
  assert.match(muts,/data-laag="muts"/,'een muts komt op het hoofd');
  assert.doesNotMatch(muts,/#c98a4b/);
});

test('een eigen sjaal laat de das van het weer weg, een eigen muts de muts',()=>{
  const met=pop.delenVanAdvies(advies([stuk('Trui','trui','#6F8F5F'),stuk('Zijden sjaal','accessoire','#C98A4B')],{koud:true,fris:false,regen:true,warm:false}));
  assert.deepEqual(met.extra.map(e=>e.soort),['muts','wanten'],'de das valt weg omdat de sjaal er al is');
  const zonder=pop.delenVanAdvies(advies([stuk('Trui','trui','#6F8F5F')],{koud:true,fris:false,regen:false,warm:false}));
  assert.deepEqual(zonder.extra.map(e=>e.soort),['muts','das','wanten']);
});
