'use strict';
// <voorraadthuis-kaart> — een eigen kaart voor Home Assistant die de gegevens van
// VoorraadThuis compact toont: voorraad die bijna op is, de open regels van de
// boodschappenlijst, de maaltijden van vandaag en het aantal recepten.
//
// Dit is eigen werk: één zelfgeschreven custom element in platte JavaScript, met
// eigen CSS in een shadow DOM. Geen framework, geen bouwstap en geen hulpbestand
// van buiten. Het idee (een kleine, nette kaart met een kop, regels en een
// statuskleur) is vergeleken met piitaya/lovelace-mushroom en Clooos/Bubble-Card,
// maar er is niets overgenomen — geen code, geen tekst en geen asset.
//
// Gebruik in Home Assistant (Lovelace, YAML):
//   type: custom:voorraadthuis-kaart
//   url: /api/homeassistant/kaart        # of het volledige adres van de app
//   token: <het token uit de instellingen>   # alleen als je er een hebt gezet
//   titel: VoorraadThuis
//   app_url: /                            # waar een tik naartoe gaat
//
// Zonder Home Assistant is de kaart ook te bekijken: open /homeassistant-kaart.html
// in de app, of zet het attribuut `demo` op de kaart — dan toont hij vaste
// voorbeeldgegevens en is er geen server nodig.
(function () {
  // De eigen opmaak, helemaal binnen de shadow DOM zodat hij niets van de
  // omringende pagina overneemt (en er ook niets aan verandert). Alles met het
  // prefix vt- (VoorraadThuis).
  const CSS = [
    ':host{display:block;--vt-groen:#2e7d32;--vt-oranje:#e08a00;--vt-rood:#c62828;--vt-blauw:#1565c0;--vt-rand:#e0e4e8;--vt-grijs:#5f6b76;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#1c2530}',
    '.vt-kaart{background:#fff;border:1px solid var(--vt-rand);border-radius:16px;padding:14px 16px;box-shadow:0 1px 3px rgba(16,24,40,.06);box-sizing:border-box}',
    '.vt-kop{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:10px}',
    '.vt-titel{font-size:1.05rem;font-weight:700;letter-spacing:.2px}',
    '.vt-status{font-size:.8rem;font-weight:600;padding:3px 10px;border-radius:999px;color:#fff;white-space:nowrap}',
    '.vt-status-rustig{background:var(--vt-groen)}',
    '.vt-status-actie{background:var(--vt-blauw)}',
    '.vt-status-waarschuwing{background:var(--vt-oranje)}',
    '.vt-raster{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}',
    '.vt-blok{border:1px solid var(--vt-rand);border-radius:12px;padding:10px 12px;background:#fafbfc}',
    '.vt-blok-kop{display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin-bottom:6px}',
    '.vt-blok-titel{font-size:.82rem;font-weight:600;color:var(--vt-grijs);text-transform:uppercase;letter-spacing:.4px}',
    '.vt-getal{font-size:1.35rem;font-weight:700;line-height:1}',
    '.vt-lijst{margin:0;padding:0;list-style:none}',
    '.vt-regel{display:flex;justify-content:space-between;gap:8px;font-size:.9rem;padding:2px 0;border-bottom:1px dashed #eef1f4}',
    '.vt-regel:last-child{border-bottom:0}',
    '.vt-regel-naam{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.vt-regel-waarde{color:var(--vt-grijs);white-space:nowrap;font-variant-numeric:tabular-nums}',
    '.vt-leeg{font-size:.9rem;color:var(--vt-grijs);font-style:italic}',
    '.vt-week{grid-column:1 / -1}',
    '.vt-maaltijd{display:flex;justify-content:space-between;gap:8px;font-size:.9rem;padding:3px 0;border-bottom:1px dashed #eef1f4}',
    '.vt-maaltijd:last-child{border-bottom:0}',
    '.vt-maaltijd-leeg{color:var(--vt-grijs)}',
    '.vt-voet{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:10px;font-size:.78rem;color:var(--vt-grijs)}',
    '.vt-open{color:var(--vt-blauw);text-decoration:none;font-weight:600}',
    '.vt-open:hover{text-decoration:underline}',
    '.vt-melding{font-size:.9rem;color:var(--vt-rood)}',
    '@media (max-width:420px){.vt-raster{grid-template-columns:1fr}}',
  ].join('');

  function escapeHtml(tekst) {
    const tekens = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    return String(tekst ?? '').replace(/[&<>"']/g, c => tekens[c]);
  }

  // Getallen leesbaar zoals in de app: 9807 -> 9.807.
  function metPuntjes(getal) {
    const n = Number(getal);
    if (!Number.isFinite(n)) return '0';
    return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }

  const MAALTIJD_NAAM = { ontbijt: 'Ontbijt', lunch: 'Lunch', diner: 'Diner' };

  // De statuskleur van de kaart: waarschuwing als er voorraad bijna op is, anders
  // actie als er iets op de boodschappenlijst staat, anders rustig.
  function bepaalStatus(data) {
    if ((data?.voorraadBijnaOp?.aantal || 0) > 0) return { id: 'waarschuwing', tekst: 'Voorraad bijna op' };
    if ((data?.boodschappen?.aantal || 0) > 0) return { id: 'actie', tekst: 'Op de lijst' };
    return { id: 'rustig', tekst: 'Alles op orde' };
  }

  // Een blok met een kop (titel + groot getal) en een lijst regels.
  function blok(recept, regels, leegTekst, extraKlasse) {
    const lijst = regels.length
      ? `<ul class="vt-lijst">${regels.join('')}</ul>`
      : `<div class="vt-leeg">${escapeHtml(leegTekst)}</div>`;
    return `<section class="vt-blok${extraKlasse ? ' ' + extraKlasse : ''}">
      <div class="vt-blok-kop"><span class="vt-blok-titel">${escapeHtml(recept)}</span><span class="vt-getal">${metPuntjes(regels.length)}</span></div>
      ${lijst}
    </section>`;
  }

  // Bouwt de volledige inhoud van de kaart als HTML-tekst. Puur rekenwerk, zonder
  // DOM — daardoor ook los te controleren in een test met nagebootste gegevens.
  function bouwKaart(data, opties = {}) {
    if (!data || typeof data !== 'object') {
      return `<div class="vt-kaart"><div class="vt-melding">Geen gegevens ontvangen van VoorraadThuis.</div></div>`;
    }
    const titel = opties.titel || 'VoorraadThuis';
    const appUrl = opties.appUrl || '';
    const status = bepaalStatus(data);

    const bijna = (data.voorraadBijnaOp?.items || []).map(item =>
      `<li class="vt-regel"><span class="vt-regel-naam">${escapeHtml(item.naam)}</span><span class="vt-regel-waarde">${escapeHtml(item.aantal)} ${escapeHtml(item.eenheid || 'stuks')}</span></li>`);

    const boodschappen = (data.boodschappen?.items || []).map(item =>
      `<li class="vt-regel"><span class="vt-regel-naam">${escapeHtml(item.naam)}</span><span class="vt-regel-waarde">${escapeHtml(item.hoeveelheid || '')}</span></li>`);

    const maaltijden = (data.weekplannerVandaag?.maaltijden || []).map(m => {
      const naam = m.naam || MAALTIJD_NAAM[m.id] || m.id;
      const recept = m.recept || 'nog niets gepland';
      const waarde = m.porties != null ? `${escapeHtml(m.porties)} p.` : '';
      return `<div class="vt-maaltijd${m.recept ? '' : ' vt-maaltijd-leeg'}"><span>${escapeHtml(naam)}: ${escapeHtml(recept)}</span><span class="vt-regel-waarde">${waarde}</span></div>`;
    }).join('');

    const bijgewerkt = data.updated ? new Date(data.updated) : null;
    const tijd = bijgewerkt && Number.isFinite(bijgewerkt.getTime())
      ? bijgewerkt.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })
      : '';

    const voet = [
      `<span>${metPuntjes(data.aantalRecepten || 0)} recepten${tijd ? ' · bijgewerkt ' + escapeHtml(tijd) : ''}</span>`,
      appUrl ? `<a class="vt-open" href="${escapeHtml(appUrl)}">Open de app</a>` : '',
    ].join('');

    const week = data.weekplannerVandaag || {};
    return `<div class="vt-kaart"${appUrl ? ` data-app-url="${escapeHtml(appUrl)}"` : ''}>
      <header class="vt-kop">
        <span class="vt-titel">${escapeHtml(titel)}</span>
        <span class="vt-status vt-status-${status.id}">${escapeHtml(status.tekst)}</span>
      </header>
      <div class="vt-raster">
        ${blok('Voorraad bijna op', bijna, 'Niets bijna op', '')}
        ${blok('Boodschappen', boodschappen, 'Lijst is leeg', '')}
      </div>
      <section class="vt-blok vt-week">
        <div class="vt-blok-kop"><span class="vt-blok-titel">Vandaag</span><span class="vt-getal">${metPuntjes(week.aantalGepland || 0)}</span></div>
        ${maaltijden || '<div class="vt-leeg">Nog niets gepland voor vandaag</div>'}
      </section>
      <footer class="vt-voet">${voet}</footer>
    </div>`;
  }

  // Vaste voorbeeldgegevens, zodat de kaart zonder server te bekijken is.
  const VOORBEELD = {
    app: 'VoorraadThuis',
    updated: '2026-12-31T12:00:00.000Z',
    aantalRecepten: 9807,
    voorraadBijnaOp: { aantal: 2, items: [{ id: 1, naam: 'Halfvolle melk', aantal: 1, eenheid: 'pak' }, { id: 2, naam: 'Eieren', aantal: 1, eenheid: 'stuks' }] },
    boodschappen: { aantal: 2, items: [{ id: 1, naam: 'Volkorenbrood', hoeveelheid: '1 stuks' }, { id: 2, naam: 'Tomaten', hoeveelheid: '400 gram' }] },
    weekplannerVandaag: { datum: '2026-12-31', aantalGepland: 2, maaltijden: [
      { id: 'ontbijt', naam: 'Ontbijt', receptId: 1, recept: 'Pasta pesto', porties: 2 },
      { id: 'lunch', naam: 'Lunch', receptId: null, recept: null, porties: null },
      { id: 'diner', naam: 'Diner', receptId: 5, recept: 'Boerenkoolstamppot', porties: 4 },
    ] },
  };

  function haalGegevens(url, token) {
    const koppen = token ? { authorization: `Bearer ${token}` } : {};
    return fetch(url, { headers: koppen }).then(antwoord => {
      if (!antwoord.ok) throw new Error('De app antwoordde met status ' + antwoord.status + '.');
      return antwoord.json();
    });
  }

  if (typeof customElements !== 'undefined' && typeof HTMLElement !== 'undefined') {
    class VoorraadThuisKaart extends HTMLElement {
      constructor() {
        super();
        this.attachShadow({ mode: 'open' });
        this._bezig = false;
        this._config = {};
      }
      // Home Assistant zet de kaartconfig hier neer (type, url, token, titel, app_url).
      setConfig(config) {
        this._config = config || {};
        this._bezig = false;
        if (this.isConnected) this.connectedCallback();
      }
      // Een ruwe maat voor de hoogte, zodat het dashboard de kaart netjes indeelt.
      getCardSize() {
        return 4;
      }
      // Een instelling uit de kaartconfig of anders uit de attributen halen, zodat
      // de kaart zowel in Home Assistant als op de eigen testpagina werkt.
      _optie(...namen) {
        for (const naam of namen) {
          const waarde = this._config[naam];
          if (waarde != null && waarde !== '') return waarde;
        }
        for (const naam of namen) {
          const waarde = this.getAttribute(naam) || this.getAttribute(naam.replace(/_/g, '-'));
          if (waarde != null && waarde !== '') return waarde;
        }
        return '';
      }
      _isDemo() {
        return this._config.demo === true || this.hasAttribute('demo');
      }
      connectedCallback() {
        if (this._bezig) return;
        this._bezig = true;
        this._teken();
        if (this._isDemo()) {
          this._toon(VOORBEELD);
          return;
        }
        const url = this._optie('url') || '/api/homeassistant/kaart';
        const token = this._optie('token');
        haalGegevens(url, token)
          .then(data => this._toon(data))
          .catch(fout => this._fout(fout));
      }
      _teken(inhoud) {
        this.shadowRoot.innerHTML = `<style>${CSS}</style>${inhoud || '<div class="vt-kaart"><div class="vt-leeg">Bezig met laden…</div></div>'}`;
      }
      _toon(data) {
        const appUrl = this._optie('app_url', 'app-url');
        this._teken(bouwKaart(data, { titel: this._optie('titel') || 'VoorraadThuis', appUrl }));
        const link = this.shadowRoot.querySelector('.vt-open');
        const kaart = this.shadowRoot.querySelector('.vt-kaart');
        if (!link && appUrl && kaart) kaart.addEventListener('click', () => { window.location.href = appUrl; });
      }
      _fout(fout) {
        this._teken(`<div class="vt-kaart"><div class="vt-melding">De gegevens van VoorraadThuis konden niet worden opgehaald: ${escapeHtml(fout.message || fout)}</div></div>`);
      }
    }
    if (!customElements.get('voorraadthuis-kaart')) customElements.define('voorraadthuis-kaart', VoorraadThuisKaart);
  }

  // Voor de tests: de rekenkern is ook buiten de browser te gebruiken.
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { bouwKaart, bepaalStatus, escapeHtml, metPuntjes, VOORBEELD };
  }
})();
