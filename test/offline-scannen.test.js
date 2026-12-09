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

test('de drie soorten scans gaan elk naar hun eigen tab',()=>{
  assert.deepEqual(Object.keys(wachtrij.SOORTEN).sort(),['plaat','product','puzzel']);
  assert.equal(wachtrij.soortVan('plaat'),'plaat');
  assert.equal(wachtrij.soortVan('onzin'),'product','een onbekende soort wordt een voorraadproduct');
  assert.equal(wachtrij.labelVan('puzzel'),'Puzzel');
  assert.equal(wachtrij.SOORTEN.product.pad,'/api/products');
  assert.equal(wachtrij.SOORTEN.plaat.pad,'/api/platen');
  assert.equal(wachtrij.SOORTEN.puzzel.pad,'/api/puzzels');
  assert.equal(wachtrij.SOORTEN.plaat.zoek('12345678'),'/api/platen/zoek?code=12345678');
  assert.equal(wachtrij.SOORTEN.puzzel.zoek('12345678'),'/api/puzzels/zoek?code=12345678');
  assert.equal(wachtrij.SOORTEN.product.zoek('12345678'),'/api/barcode/12345678');
});

test('wat je invulde blijft leidend, de rest krijgt een verstandige standaard',()=>{
  const regel=wachtrij.schoon({soort:'product',code:'4005 5551 6633 80',naam:'  Havermelk   Zoet ',aantal:'3',
    velden:{name:'Havermelk Zoet',quantity:'1,5',unit:'liter'}});
  assert.equal(regel.soort,'product');
  assert.equal(regel.code,'40055551663380');
  assert.equal(regel.naam,'Havermelk Zoet','spaties opgeruimd');
  assert.equal(regel.velden.quantity,'1,5','de waarde blijft zoals je hem typte');
  assert.equal(regel.velden.unit,'liter');
  assert.equal(regel.velden.barcode,'40055551663380','de barcode staat ook in de velden');
  assert.equal(regel.aantal,3);
  assert.equal(regel.velden.aantal,3);
  assert.ok(regel.moment>0);
  assert.equal(regel.sleutel,`product#40055551663380#${regel.moment}`);
  const kaal=wachtrij.schoon({code:'12345678'});
  assert.equal(kaal.naam,'','geen naam is goed: die zoekt de app op bij het versturen');
  assert.equal(kaal.aantal,1);
  assert.equal(wachtrij.schoon({code:'12345678',aantal:'0'}).aantal,1,'nooit nul stuks');
  assert.equal(wachtrij.schoon({code:'12345678',naam:'x'.repeat(400)}).naam.length,120,'de naam wordt afgekapt');
  const puzzel=wachtrij.schoon({soort:'puzzel',code:'4005556163380'});
  assert.equal(puzzel.velden.code,'4005556163380','een puzzel werkt met code in plaats van barcode');
  assert.equal(puzzel.velden.barcode,undefined);
  // Rare dingen in de velden mogen de server later niet laten struikelen.
  const raar=wachtrij.schoon({code:'12345678',velden:{titel:'x'.repeat(900),onzin:()=>1,ja:true,drie:3,leeg:null}});
  assert.equal(raar.velden.titel.length,500);
  assert.equal(raar.velden.onzin,undefined);
  assert.equal(raar.velden.ja,true);
  assert.equal(raar.velden.drie,3);
  assert.equal(raar.velden.leeg,undefined);
});

test('twee keer dezelfde scan wordt één regel met een hoger aantal',()=>{
  const scan=(moment)=>({soort:'plaat',code:'4005556163380',aantal:1,moment,onbevestigd:true});
  let regels=wachtrij.voegSamen([],scan(1)).regels;
  regels=wachtrij.voegSamen(regels,scan(2)).regels;
  assert.equal(regels.length,1);
  assert.equal(regels[0].aantal,2,'twee keer scannen is twee stuks');
  assert.equal(regels[0].onbevestigd,true);
  // Dezelfde barcode in een andere tab is wél een eigen regel.
  const twee=wachtrij.voegSamen(regels,{soort:'product',code:'4005556163380',aantal:1,moment:3});
  assert.equal(twee.regels.length,2,'een plaat en een product met dezelfde barcode staan los');
  const puzzels=wachtrij.voegSamen(wachtrij.voegSamen([],{soort:'puzzel',code:'4005556163380',moment:1}).regels,{soort:'puzzel',code:'4005556163380',moment:2});
  assert.equal(puzzels.regels.length,1,'twee keer dezelfde puzzel telt op');
  assert.equal(puzzels.regels[0].aantal,2);
  const naam=wachtrij.voegSamen(puzzels.regels,{soort:'puzzel',code:'4005556163380',naam:'Van Gogh',moment:3});
  assert.equal(naam.regels[0].naam,'Van Gogh','een naam die later komt vult de regel aan');
  assert.equal(naam.regels[0].aantal,3);
});

test('een scan die je daarna invult wordt bijgewerkt, niet dubbel geteld',()=>{
  const scan=(moment)=>({code:'4005556163380',aantal:1,moment,onbevestigd:true});
  let regels=wachtrij.voegSamen([],scan(1)).regels;
  regels=wachtrij.voegSamen(regels,scan(2)).regels;
  assert.equal(regels[0].aantal,2);
  const bevestigd=wachtrij.voegSamen(regels,{code:'4005556163380',naam:'Tomatensoep',aantal:2,moment:3,
    velden:{name:'Tomatensoep',quantity:400,unit:'ml'}});
  assert.equal(bevestigd.bevestigd,true);
  assert.equal(bevestigd.regels.length,1,'geen tweede regel voor hetzelfde product');
  assert.equal(bevestigd.regels[0].naam,'Tomatensoep');
  assert.equal(bevestigd.regels[0].velden.quantity,400,'met wat je zelf invulde');
  assert.equal(bevestigd.regels[0].velden.unit,'ml');
  assert.equal(bevestigd.regels[0].aantal,2,'en nog steeds twee stuks, niet drie');
  assert.equal(bevestigd.regels[0].onbevestigd,false);
  const nog=wachtrij.voegSamen(bevestigd.regels,{code:'4005556163380',naam:'Tomatensoep',aantal:1,moment:4});
  assert.equal(nog.regels.length,1);
  assert.equal(nog.regels[0].aantal,3);
});

test('de samenvatting, de zin erboven en het resultaat kloppen',()=>{
  let regels=wachtrij.voegSamen([],{soort:'product',code:'4005556163380',aantal:2,moment:1}).regels;
  regels=wachtrij.voegSamen(regels,{soort:'plaat',code:'8712345678906',aantal:1,moment:2}).regels;
  regels=wachtrij.voegSamen(regels,{soort:'puzzel',code:'8712345678906',aantal:1,moment:3}).regels;
  const som=wachtrij.samenvatting(regels);
  assert.equal(som.aantal,3);
  assert.equal(som.stuks,4);
  assert.equal(som.zonderNaam,3);
  assert.deepEqual(som.perSoort,{product:1,plaat:1,puzzel:1});
  assert.deepEqual(som.soorten,['product','plaat','puzzel']);
  assert.equal(wachtrij.wachtrijTekst(0),'Geen scans in de wachtrij.');
  assert.equal(wachtrij.wachtrijTekst(1),'Nog 1 scan wacht op internet.');
  assert.equal(wachtrij.wachtrijTekst(3),'Nog 3 scans wachten op internet.');
  assert.equal(wachtrij.samenvattingZin({gelukt:2,perSoort:{product:1,plaat:1}}),'1 product, 1 plaat uit de wachtrij toegevoegd.');
  assert.equal(wachtrij.samenvattingZin({gelukt:3,perSoort:{product:2,puzzel:1}}),'2 producten, 1 puzzel uit de wachtrij toegevoegd.');
  assert.equal(wachtrij.samenvattingZin({gelukt:0,perSoort:{}}),'');
});

test('de opgezochte gegevens vullen alleen wat nog leeg is',()=>{
  const product=wachtrij.schoon({code:'8712345678906',velden:{name:'',quantity:2,unit:'pakken'}});
  const bericht=wachtrij.bericht(product,{found:true,name:'Havermelk',quantity:1000,unit:'ml'});
  assert.equal(bericht.name,'Havermelk','de naam werd opgezocht');
  assert.equal(bericht.quantity,2,'jouw hoeveelheid blijft staan');
  assert.equal(bericht.unit,'pakken');
  assert.equal(bericht.barcode,'8712345678906');
  const plaat=wachtrij.schoon({soort:'plaat',code:'8712345678906',velden:{titel:'',artiest:'',jaar:'',locatie:'Kast woonkamer'}});
  const plaatBericht=wachtrij.bericht(plaat,{gevonden:true,titel:'Rumours',artiest:'Fleetwood Mac',jaar:'1977',genre:'Rock'});
  assert.equal(plaatBericht.titel,'Rumours');
  assert.equal(plaatBericht.artiest,'Fleetwood Mac');
  assert.equal(plaatBericht.genre,'Rock');
  assert.equal(plaatBericht.locatie,'Kast woonkamer','je eigen plek blijft staan');
  const puzzel=wachtrij.schoon({soort:'puzzel',code:'4005556163380',velden:{titel:'',merk:'',stukken:''}});
  const puzzelBericht=wachtrij.bericht(puzzel,{voorstel:{titel:'Van Gogh',merk:'Ravensburger',stukken:1500}});
  assert.equal(puzzelBericht.titel,'Van Gogh');
  assert.equal(puzzelBericht.merk,'Ravensburger');
  assert.equal(puzzelBericht.stukken,'1500','de waarde komt als tekst uit de databank');
});

test('versturen gaat naar de juiste route, met de opgezochte gegevens erbij',async()=>{
  const gedaan=[];
  const haal=async(url,opties={})=>{
    gedaan.push({url,opties});
    if(url.includes('/api/puzzels/zoek'))return{ok:true,json:async()=>({voorstel:{titel:'Van Gogh',merk:'Ravensburger',stukken:1500}})};
    if(url.includes('/zoek')||url.includes('/api/barcode/'))return{ok:true,json:async()=>({gevonden:true,titel:'Rumours',artiest:'Fleetwood Mac',found:true,name:'Havermelk'})};
    return{ok:true,json:async()=>({plaat:{titel:'Rumours'}})};
  };
  const plaat=wachtrij.schoon({soort:'plaat',code:'8712345678906',velden:{titel:'',artiest:'',locatie:'Zolder'}});
  await wachtrij.verstuur(plaat,haal);
  const post=gedaan.find((x)=>x.opties.method==='POST');
  assert.equal(post.url,'/api/platen','een plaat gaat naar de platenroute');
  assert.equal(post.opties.headers['x-voorraadthuis'],'scanwachtrij','zodat de server ziet waar het vandaan komt');
  const lichaam=JSON.parse(post.opties.body);
  assert.equal(lichaam.titel,'Rumours');
  assert.equal(lichaam.barcode,'8712345678906');
  assert.equal(lichaam.locatie,'Zolder');
  const puzzel=wachtrij.schoon({soort:'puzzel',code:'4005556163380',velden:{titel:'',merk:''}});
  await wachtrij.verstuur(puzzel,haal);
  const laatste=gedaan.filter((x)=>x.opties.method==='POST').pop();
  assert.equal(laatste.url,'/api/puzzels','en een puzzel naar de puzzelroute');
  assert.equal(JSON.parse(laatste.opties.body).merk,'Ravensburger');
  await assert.rejects(()=>wachtrij.verstuur(plaat,async()=>({ok:false,json:async()=>({error:'naam ontbreekt'})})),/naam ontbreekt/);
});

test('alles versturen laat staan wat niet lukt',async()=>{
  const rijen=[];
  // Node heeft geen IndexedDB, dus de opslaglaag wordt hier nagedaan. Precies dat doet de
  // service worker bij een echte poging: hij verstuurt en haalt alleen weg wat gelukt is.
  const opslag={
    alle:async()=>rijen.slice(),
    verwijder:async(sleutel)=>{const i=rijen.findIndex((r)=>r.sleutel===sleutel);if(i>=0)rijen.splice(i,1)},
    aantal:async()=>rijen.length,
  };
  rijen.push(wachtrij.schoon({soort:'product',code:'8712345678906',naam:'Havermelk'}));
  rijen.push(wachtrij.schoon({soort:'puzzel',code:'4005556163380',naam:'Van Gogh'}));
  const haal=async(url)=>({ok:!url.endsWith('/api/puzzels'),json:async()=>({error:'mislukt'})});
  const uitkomst=await wachtrij.verstuurAlles(null,haal,opslag);
  assert.equal(uitkomst.gelukt,1,'de voorraad ging eruit');
  assert.equal(uitkomst.mislukt,1,'de puzzel bleef staan');
  assert.equal(uitkomst.over,1);
  assert.deepEqual(uitkomst.perSoort,{product:1});
  assert.equal(rijen.length,1);
  assert.equal(rijen[0].soort,'puzzel','en die staat er nog, voor de volgende poging');
});

test('de pagina laadt de wachtrij, bovenaan zodat elke tab hem ziet',()=>{
  const html=lees('public/index.html');
  assert.match(html,/<script src="scanwachtrij\.js\?v=1"><\/script>/,'de wachtrij hoort geladen te worden');
  // Het paneel staat meteen in de pagina zelf, niet in één tab: scannen kan overal.
  const main=html.indexOf('<main class="wrap">');
  const paneel=html.indexOf('id="scanWachtrij"');
  const eersteTab=html.indexOf('id="page-stock"');
  assert.ok(main>0&&paneel>main&&paneel<eersteTab,'de wachtrij hoort boven de tabbladen te staan');
  for(const stuk of ['id="offlineHint"','id="scanWachtrijList"','id="scanWachtrijHint"','id="wachtrijNotice"']){
    assert.ok(html.includes(stuk),`de pagina hoort ${stuk} te bevatten`);
  }
  assert.match(html,/id="scanWachtrijProbeer">Nu versturen</);
  assert.match(html,/#scanWachtrij\[hidden\],#offlineHint\[hidden\]\{display:none!important\}/,'verbergen moet ook echt verbergen');
  assert.match(html,/const zacht=werk=>Promise\.resolve\(\)\.then\(werk\)\.catch\(\(\)=>null\)/);
  assert.match(html,/isNetwerkfout/,'een netwerkfout wordt herkend, een echte fout niet');
  assert.match(html,/await zetInWachtrij\(gegevens,'toevoegen'\)/,'opslaan zonder internet gaat naar de wachtrij');
  assert.match(html,/if\(ScanQ&&isNetwerkfout\(fout\)\)\{await zetInWachtrij\(scanGegevens\(\),'scan'\)/,'scannen zonder internet ook');
  assert.match(html,/function leegNaScan\(\)\{\$\('#name'\)\.value=''/,'na een offline scan blijft de barcode staan');
  assert.match(html,/window\.WachtrijScan=\{isNetwerkfout,zetInWachtrij,werkWachtrijBij,ScanQ\}/,'de andere tabbladen gebruiken dezelfde wachtrij');
  assert.match(html,/const uitkomst=await ScanQ\.verstuurAlles\(\)/,'en alles gaat via de wachtrij zelf naar de juiste route');
  assert.match(html,/window\.addEventListener\('online'/,'bij verbinding probeert de pagina het opnieuw');
  assert.match(html,/r\.sync\.register\('scanwachtrij'\)/,'en vraagt de browser om achtergrondsynchronisatie');
});

test('platen en puzzels scannen net zo goed offline',()=>{
  const platen=lees('public/platen.js');
  assert.match(platen,/function plaatVelden\(code, gewenst\)/,'met dezelfde velden als naar de server');
  assert.match(platen,/window\.WachtrijScan\.isNetwerkfout\(fout\)[\s\S]{0,200}soort: 'plaat'/,'een plaat gaat de wachtrij in als opzoeken niet lukt');
  assert.match(platen,/window\.WachtrijScan\.zetInWachtrij\(\{soort: 'plaat', code: gegevens\.barcode/,'en bewaren zonder verbinding ook');
  const puzzels=lees('public/puzzels.js');
  assert.match(puzzels,/window\.WachtrijScan\.isNetwerkfout\(fout\) && code[\s\S]{0,200}soort: 'puzzel'/,'een puzzel gaat de wachtrij in als opzoeken niet lukt');
  assert.match(puzzels,/!staat\.bewerken && window\.WachtrijScan[\s\S]{0,200}soort: 'puzzel'/,'en bewaren zonder verbinding ook');
  assert.match(puzzels,/Wijzigen kan alleen met verbinding/,'wijzigen kan niet offline, en dat zegt de app eerlijk');
  // De zoekroutes die de wachtrij zelf gebruikt moeten ook echt bestaan.
  assert.match(lees('platen.js'),/\/api\/platen\/zoek/,'de platenmodule kent de zoekroute');
  assert.match(lees('puzzels.js'),/\/api\/puzzels\/zoek/,'de puzzelmodule kent de zoekroute');
  const server=lees('server.js');
  assert.ok(server.includes('createPlaten')&&server.includes('createPuzzels'));
});

test('het formulier levert dezelfde velden aan de wachtrij als aan de server',()=>{
  const html=lees('public/index.html');
  // De wachtrij werkt met Nederlandse veldnamen; de server wil name/barcode/quantity/unit.
  // Wie die door elkaar haalt, bewaart een scan zonder naam en zonder hoeveelheid.
  assert.match(html,/function scanGegevens\(\)\{return\{soort:'product',naam:\$\('#name'\)\.value,code:\$\('#barcode'\)\.value,aantal:\$\('#aantal'\)\.value,velden:\{/);
  assert.match(html,/function productVan\(gegevens\)\{return\{name:gegevens\.naam,barcode:gegevens\.code,quantity:gegevens\.velden\.quantity,unit:gegevens\.velden\.unit,aantal:gegevens\.aantal\}\}/);
  assert.match(html,/await api\('\/api\/products',payload\('POST',productVan\(gegevens\)\)\)/);
  assert.match(html,/await zetInWachtrij\(scanGegevens\(\),'scan'\)/,'een scan gaat als scanregel de wachtrij in');
  assert.equal(/zetInWachtrij\(\{code:\$\('#barcode'\)/.test(html),false,'geen losse velden meer op die plek');
});

test('de service worker houdt de wachtrij bij en stuurt hem later zelf weg',()=>{
  const sw=lees('public/sw.js');
  assert.match(sw,/importScripts\('\/scanwachtrij\.js\?v=1'\)/,'de wachtrij moet ook in de service worker bestaan');
  const cache = sw.match(/'voorraadthuis-v(\d+)'/);
  assert.ok(Number(cache[1]) >= 24, 'de cachenaam is opgehoogd sinds de offline functies');
  assert.match(sw,/\/scanwachtrij\.js\?v=1'/,'en in de app-voorraad voor offline staan');
  assert.match(sw,/addEventListener\('sync',[\s\S]{0,120}event\.tag === 'scanwachtrij'/,'achtergrondsynchronisatie op de juiste naam');
  assert.match(sw,/await wachtrij\.verstuurAlles\(\)/,'de service worker verstuurt alles via de wachtrij zelf');
  assert.match(sw,/if \(uitkomst\.mislukt\) throw Error/,'wat niet lukt blijft staan voor een nieuwe poging');
  assert.match(sw,/soort: 'scans-verstuurd'/,'de pagina hoort te horen dat het gelukt is');
  assert.match(sw,/const OFFLINE_LEESBAAR = \['\/api\/products', '\/api\/shopping', '\/api\/platen', '\/api\/puzzels'\]/,'voorraad, lijst, platen en puzzels zijn offline leesbaar');
  assert.match(sw,/'x-voorraadthuis': 'offline'/,'en de pagina kan zien dat het het laatst bekende moment is');
  assert.match(sw,/caches\.match\(request\)/);
});

test('de wachtrij staat in elk installatiescript voor de container',()=>{
  for(const bestand of ['deploy/proxmox/install.sh','deploy/proxmox/create-voorraadthuis-lxc.sh','deploy/proxmox/update-from-github.sh','deploy/proxmox/provision-voorraadthuis.sh']){
    assert.ok(lees(bestand).includes('scanwachtrij.js'),`${bestand} moet scanwachtrij.js meeleveren`);
  }
});
