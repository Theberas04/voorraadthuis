const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

const wachtrij=require('../public/scanwachtrij.js');
const root=path.join(__dirname,'..');
const lees=(pad)=>fs.readFileSync(path.join(root,pad),'utf8');

test('de wachtrij houdt alleen bruikbare scans vast',()=>{
  assert.equal(wachtrij.geldigeCode('1234567'),false,'te kort');
  assert.equal(wachtrij.geldigeCode('12345678'),true);
  assert.equal(wachtrij.geldigeCode('4005 5551 6633 80'),true,'spaties en streepjes mogen');
  assert.equal(wachtrij.geldigeCode('123456789012345'),false,'te lang');
  assert.equal(wachtrij.geldigeCode('geen code'),false);
  assert.equal(wachtrij.cijfers('4-005.555'),'4005555');
  assert.equal(wachtrij.schoon({}),null,'zonder barcode geen regel');
  assert.equal(wachtrij.schoon({code:'1234567'}),null,'en met een te korte code ook niet');
});

test('wat je invulde blijft leidend, de rest krijgt een verstandige standaard',()=>{
  const regel=wachtrij.schoon({code:'4005 5551 6633 80',naam:'  Havermelk   Zoet ',hoeveelheid:'1,5',eenheid:'liter',aantal:'3'});
  assert.equal(regel.code,'40055551663380');
  assert.equal(regel.naam,'Havermelk Zoet','spaties opgeruimd');
  assert.equal(regel.hoeveelheid,1.5,'een komma mag');
  assert.equal(regel.eenheid,'liter');
  assert.equal(regel.aantal,3);
  assert.ok(regel.moment>0);
  assert.equal(regel.sleutel,'40055551663380#'+regel.moment);
  const kaal=wachtrij.schoon({code:'12345678'});
  assert.equal(kaal.naam,'','geen naam is goed: die zoekt de app op bij het versturen');
  assert.equal(kaal.hoeveelheid,1,'niet 0,01');
  assert.equal(kaal.eenheid,'stuks');
  assert.equal(kaal.aantal,1);
  assert.equal(wachtrij.schoon({code:'12345678',aantal:'0'}).aantal,1,'nooit nul stuks');
  assert.equal(wachtrij.schoon({code:'12345678',naam:'x'.repeat(400)}).naam.length,120,'de naam wordt afgekapt');
});

test('twee keer dezelfde barcode wordt één regel met een hoger aantal',()=>{
  const een=wachtrij.voegSamen([],{code:'4005556163380',aantal:2,moment:1});
  assert.equal(een.samengevoegd,false);
  const twee=wachtrij.voegSamen(een.regels,{code:'4005556163380',aantal:3,moment:2});
  assert.equal(twee.samengevoegd,true);
  assert.equal(twee.regels.length,1,'geen tweede regel voor hetzelfde product');
  assert.equal(twee.regels[0].aantal,5);
  assert.equal(twee.regels[0].sleutel,'4005556163380#2','de regel schuift mee naar de laatste scan');
  const naam=wachtrij.voegSamen(twee.regels,{code:'4005556163380',naam:'Soep',moment:3});
  assert.equal(naam.regels[0].naam,'Soep','een naam die later komt vult de regel aan');
  assert.equal(naam.regels[0].aantal,6);
  assert.equal(wachtrij.voegSamen([],{code:'4005556163380',eenheid:'liter',hoeveelheid:750,moment:1}).regels[0].hoeveelheid,750);
  assert.equal(wachtrij.voegSamen([],{code:'4005556163380'}).regels[0].hoeveelheid,1);
});

test('een scan die je daarna invult wordt bijgewerkt, niet dubbel geteld',()=>{
  const scan=(moment)=>({code:'4005556163380',aantal:1,moment,onbevestigd:true});
  let regels=wachtrij.voegSamen([],scan(1)).regels;
  regels=wachtrij.voegSamen(regels,scan(2)).regels;
  assert.equal(regels.length,1);
  assert.equal(regels[0].aantal,2,'twee keer scannen is twee stuks');
  assert.equal(regels[0].onbevestigd,true);
  // Nu vul je de naam in en druk je op toevoegen: dat bevestigt de openstaande scan.
  const bevestigd=wachtrij.voegSamen(regels,{code:'4005556163380',naam:'Soep',hoeveelheid:500,eenheid:'ml',aantal:2,moment:3});
  assert.equal(bevestigd.bevestigd,true);
  assert.equal(bevestigd.regels.length,1,'geen tweede regel voor hetzelfde product');
  assert.equal(bevestigd.regels[0].naam,'Soep');
  assert.equal(bevestigd.regels[0].hoeveelheid,500,'met wat je zelf invulde');
  assert.equal(bevestigd.regels[0].eenheid,'ml');
  assert.equal(bevestigd.regels[0].aantal,2,'en nog steeds twee stuks, niet drie');
  assert.equal(bevestigd.regels[0].onbevestigd,false);
  // Daarna nog eens toevoegen is wél een extra stuk.
  const nog=wachtrij.voegSamen(bevestigd.regels,{code:'4005556163380',naam:'Soep',aantal:1,moment:4});
  assert.equal(nog.regels.length,1);
  assert.equal(nog.regels[0].aantal,3);
});

test('de samenvatting en de zin erboven kloppen',()=>{
  const regels=wachtrij.voegSamen(wachtrij.voegSamen([],{code:'4005556163380',aantal:2,moment:1}).regels,{code:'8712345678906',aantal:1,moment:2}).regels;
  const som=wachtrij.samenvatting(regels);
  assert.equal(som.aantal,2);
  assert.equal(som.stuks,3);
  assert.equal(som.zonderNaam,2);
  assert.deepEqual(som.codes,['4005556163380','8712345678906']);
  assert.equal(wachtrij.wachtrijTekst(0),'Geen scans in de wachtrij.');
  assert.equal(wachtrij.wachtrijTekst(1),'Nog 1 scan wacht op internet.');
  assert.equal(wachtrij.wachtrijTekst(3),'Nog 3 scans wachten op internet.');
});

test('de pagina laadt de wachtrij en laat zien dat je offline bent',()=>{
  const html=lees('public/index.html');
  assert.match(html,/<script src="scanwachtrij\.js\?v=1"><\/script>/,'de wachtrij hoort geladen te worden');
  assert.match(html,/id="offlineHint"/);
  assert.match(html,/id="scanWachtrij"/);
  assert.match(html,/id="scanWachtrijList"/);
  assert.match(html,/id="scanWachtrijHint"/);
  assert.match(html,/id="scanWachtrijProbeer">Nu versturen</);
  assert.match(html,/#beheerTabs\[hidden\],#page-profielen\[hidden\],#scanWachtrij\[hidden\],#offlineHint\[hidden\]\{display:none!important\}/,'verbergen moet ook echt verbergen');
  // Offline mag de pagina niet omvallen: het voorraadgedeelte komt uit de offlinecache en de
  // rest wordt overgeslagen in plaats van dat alles blijft hangen.
  assert.match(html,/const zacht=werk=>Promise\.resolve\(\)\.then\(werk\)\.catch\(\(\)=>null\)/);
  assert.match(html,/isNetwerkfout/,'een netwerkfout wordt herkend, een echte fout niet');
  assert.match(html,/await zetInWachtrij\(gegevens,'toevoegen'\)/,'opslaan zonder internet gaat naar de wachtrij');
  assert.match(html,/if\(ScanQ&&isNetwerkfout\(fout\)\)\{await zetInWachtrij\(scanGegevens\(\),'scan'\)/,'scannen zonder internet ook');
  // Na een offline scan blijft de barcode staan, zodat je er alsnog een naam bij kunt invullen
  // en op toevoegen kunt drukken. De volledige reset wist de barcode en dan kan dat niet meer.
  assert.match(html,/function leegNaScan\(\)\{\$\('#name'\)\.value=''/,'na een offline scan blijft de barcode staan');
  assert.match(html,/await ScanQ\.voegToe\(\{\.\.\.gegevens,onbevestigd:hoe==='scan'\}\);\n  leegNaScan\(\);/,'en de wachtrij gebruikt die halve reset');
  assert.equal(/onbevestigd:hoe==='scan'\}\);\n  leegScanformulier\(\)/.test(html),false,'niet de volledige reset');
  assert.match(html,/window\.addEventListener\('online'/,'bij verbinding probeert de pagina het opnieuw');
  assert.match(html,/r\.sync\.register\('scanwachtrij'\)/,'en vraagt de browser om achtergrondsynchronisatie');
});

test('het formulier levert dezelfde velden aan de wachtrij als aan de server',()=>{
  const html=lees('public/index.html');
  // De wachtrij werkt met Nederlandse veldnamen (naam, hoeveelheid, eenheid) en de server met
  // name/quantity/unit. Wie die door elkaar haalt, bewaart een scan zonder naam en zonder
  // hoeveelheid - dat is precies wat er misging toen deze functie er nog niet was.
  assert.match(html,/function scanGegevens\(\)\{return\{naam:\$\('#name'\)\.value,code:\$\('#barcode'\)\.value,hoeveelheid:\$\('#quantity'\)\.value,eenheid:\$\('#unit'\)\.value,aantal:\$\('#aantal'\)\.value\}\}/);
  assert.match(html,/function productVan\(gegevens\)\{return\{name:gegevens\.naam,barcode:gegevens\.code,quantity:gegevens\.hoeveelheid,unit:gegevens\.eenheid,aantal:gegevens\.aantal\}\}/);
  assert.match(html,/const gegevens=scanGegevens\(\);\n  try\{\n    await api\('\/api\/products',payload\('POST',productVan\(gegevens\)\)\)/);
  assert.match(html,/await zetInWachtrij\(scanGegevens\(\),'scan'\)/,'een scan gaat als scanregel de wachtrij in');
  assert.equal(/zetInWachtrij\(\{code:\$\('#barcode'\)/.test(html),false,'geen losse velden meer op die plek');
  const wachtrij=require('../public/scanwachtrij.js');
  const regel=wachtrij.schoon({code:'4005556163380',naam:'Tomatensoep',hoeveelheid:400,eenheid:'ml',aantal:2});
  assert.deepEqual([regel.naam,regel.hoeveelheid,regel.eenheid,regel.aantal],['Tomatensoep',400,'ml',2]);
});

test('de service worker houdt de wachtrij bij en stuurt hem later zelf weg',()=>{
  const sw=lees('public/sw.js');
  assert.match(sw,/importScripts\('\/scanwachtrij\.js\?v=1'\)/,'de wachtrij moet ook in de service worker bestaan');
  assert.match(sw,/'voorraadthuis-v22'/);
  assert.match(sw,/\/scanwachtrij\.js\?v=1'/,'en in de app-voorraad voor offline staan');
  assert.match(sw,/addEventListener\('sync',[\s\S]{0,120}event\.tag === 'scanwachtrij'/,'achtergrondsynchronisatie op de juiste naam');
  assert.match(sw,/async function verstuurScan\(regel\)/);
  assert.match(sw,/if \(mislukt\) throw Error/,'wat niet lukt blijft staan voor een nieuwe poging');
  assert.match(sw,/soort: 'scans-verstuurd'/,'de pagina hoort te horen dat het gelukt is');
  assert.match(sw,/const OFFLINE_LEESBAAR = \['\/api\/products', '\/api\/shopping'\]/,'de voorraad en de lijst zijn offline leesbaar');
  assert.match(sw,/'x-voorraadthuis': 'offline'/,'en de pagina kan zien dat het de laatst bekende stand is');
  assert.match(sw,/caches\.match\(request\)/);
});

test('de wachtrij staat in elk installatiescript voor de container',()=>{
  for(const bestand of ['deploy/proxmox/install.sh','deploy/proxmox/create-voorraadthuis-lxc.sh','deploy/proxmox/update-from-github.sh','deploy/proxmox/provision-voorraadthuis.sh']){
    assert.ok(lees(bestand).includes('scanwachtrij.js'),`${bestand} moet scanwachtrij.js meeleveren`);
  }
});
