/* Uitgaven: dezelfde tool als het scherm Uitgaven in de Homebase-app, maar dan in deze
   app. Per maand het totaal en de lijst, een maandbudget per categorie met een balk
   (oranje vanaf tachtig procent, rood over het budget) en een jaaroverzicht met de
   maanden, het gemiddelde, de grootste uitgave en de verdeling over winkels. */
(function () {
  const $ = (kies) => document.querySelector(kies);
  const esc = (tekst) => String(tekst == null ? '' : tekst).replace(/[&<>"']/g, (t) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[t]));
  const geld = (bedrag) => `€ ${new Intl.NumberFormat('nl-NL', {minimumFractionDigits: 2, maximumFractionDigits: 2}).format(Math.round((Number(bedrag) || 0) * 100) / 100)}`;
  const staat = {maand: null, jaar: null, gegevens: null, jaarGegevens: null, bewerken: null, gestart: false};

  async function api(pad, opties = {}) {
    const antwoord = await fetch(pad, opties);
    const gegevens = await antwoord.json().catch(() => ({}));
    if (!antwoord.ok) throw Error(gegevens.error || 'Er ging iets mis.');
    return gegevens;
  }

  const meld = (tekst, fout) => {
    const vak = $('#uitgaveNotice');
    vak.textContent = tekst || '';
    vak.className = fout ? 'notice fout' : 'notice';
  };

  function maandTitel(maand) {
    const datum = new Date(`${maand}-01T12:00:00`);
    return datum.toLocaleDateString('nl-NL', {month: 'long', year: 'numeric'});
  }

  function datumMooi(datum) {
    const d = new Date(`${datum}T12:00:00`);
    if (Number.isNaN(d.getTime())) return datum;
    return d.toLocaleDateString('nl-NL', {day: 'numeric', month: 'short'});
  }

  async function laad(maand) {
    staat.gegevens = await api(`/api/uitgaven${maand ? `?maand=${encodeURIComponent(maand)}` : ''}`);
    staat.maand = staat.gegevens.maand;
    if (!staat.jaar) staat.jaar = Number(staat.maand.slice(0, 4));
    tekenMaand();
    await laadJaar();
  }

  async function laadJaar() {
    try {
      staat.jaarGegevens = await api(`/api/uitgaven/jaar?jaar=${staat.jaar}`);
      tekenJaar();
    } catch (fout) { meld(fout.message, true); }
  }

  function vulKeuzelijst(kies, namen) {
    const vak = $(kies);
    const lijst = namen && namen.length ? namen : [];
    vak.innerHTML = lijst.map((naam) => `<option value="${esc(naam)}"></option>`).join('');
  }

  function tekenMaand() {
    const gegevens = staat.gegevens;
    const s = gegevens.suggesties || {categorieën: [], winkels: [], standaardCategorieën: []};

    $('#uitgaveMaandTitel').textContent = maandTitel(gegevens.maand);
    $('#uitgaveTotaal').textContent = `${gegevens.totaalTekst} · ${gegevens.aantal} ${gegevens.aantal === 1 ? 'uitgave' : 'uitgaven'}`;
    $('#uitgaveDeze').hidden = gegevens.maand === gegevens.vandaag.slice(0, 7);
    $('#uitgavePrint').href = `/api/uitgaven/lijst?maand=${encodeURIComponent(gegevens.maand)}`;
    $('#uitgaveCsv').href = `/api/uitgaven/lijst.csv?maand=${encodeURIComponent(gegevens.maand)}`;
    $('#uitgaveDatum').value = $('#uitgaveDatum').value || gegevens.vandaag;

    const eigenCategorieën = [...new Set([...(s.standaardCategorieën || []), ...(s.categorieën || []).map((c) => c.naam)])];
    vulKeuzelijst('#uitgaveCategorieen', eigenCategorieën);
    vulKeuzelijst('#uitgaveWinkels', (s.winkels || []).map((w) => w.naam));

    // De lijst van deze maand, nieuwste eerst.
    $('#uitgaveLijst').innerHTML = gegevens.uitgaven.length
      ? gegevens.uitgaven.map((rij) => `<div class="uitgaveRij">
          <span class="bedrag">${rij.bedragTekst}</span>
          <span class="wat">${esc(datumMooi(rij.datum))} · ${esc(rij.categorieNaam)}${rij.winkel ? ` · ${esc(rij.winkel)}` : ''}${rij.notitie ? `<small>${esc(rij.notitie)}</small>` : ''}</span>
          <span class="bediening"><button type="button" data-bewerk="${rij.id}" title="Bewerken">✎</button><button type="button" data-weg="${rij.id}" title="Weghalen">✕</button></span>
        </div>`).join('')
      : '<p class="uitgaveLeeg">Nog geen uitgaven deze maand. Vul hiernaast het eerste bedrag in.</p>';

    // Het budget per categorie: balk, percentage, wat er nog over is en het maandbudget.
    const budget = gegevens.budget;
    $('#uitgaveBudgetTotaal').textContent = budget.totaal.budget > 0
      ? `${budget.totaal.besteedTekst} van ${budget.totaal.budgetTekst}`
      : `${budget.totaal.besteedTekst} besteed`;
    $('#uitgaveBudgetRest').innerHTML = budget.totaal.budget > 0
      ? (budget.totaal.teVeel
        ? `<span class="teVeel">${budget.totaal.resterendTekst} te veel</span>`
        : `<span class="muted">Nog ${budget.totaal.resterendTekst} van het budget over</span>`)
      : '';

    $('#uitgaveBudget').innerHTML = budget.categorieën.length
      ? budget.categorieën.map((rij) => {
        const gevuld = rij.percentage == null ? 0 : Math.min(100, Math.max(0, rij.percentage));
        const klasse = rij.status === 'over' ? ' over' : rij.status === 'waarschuwing' ? ' warn' : '';
        const signaal = rij.status === 'over' ? '<p class="budgetSignaal over">Budget overschreden</p>'
          : rij.status === 'waarschuwing' ? '<p class="budgetSignaal warn">Meer dan 80% van dit budget besteed</p>' : '';
        const rest = rij.budget <= 0 ? '<span class="muted">Nog geen budget ingesteld</span>'
          : rij.teVeel ? `<span class="teVeel">${rij.resterendTekst} te veel</span>`
            : `<span class="muted">Nog ${rij.resterendTekst}</span>`;
        return `<div class="budgetRij${klasse}">
          <div class="budgetKop"><strong>${esc(rij.categorie)}</strong><span class="muted">Besteed ${rij.besteedTekst}${rij.budget > 0 ? ` van ${rij.budgetTekst}` : ''}</span></div>
          <span class="budgetBalk"><i style="width:${gevuld}%"></i></span>
          <div class="budgetVoet"><span class="pct">${rij.percentage == null ? '' : `${rij.percentage}%`}</span>${rest}
            <label class="budgetZet"><span class="muted">Maandbudget</span><input type="text" inputmode="decimal" value="${rij.budget > 0 ? rij.budget : ''}" placeholder="0" data-budget="${esc(rij.categorie)}"></label>
          </div>${signaal}
        </div>`;
      }).join('')
      : '<p class="uitgaveLeeg">Nog geen uitgaven of budgetten deze maand. Vul een bedrag in en zet daarna een maandbudget per categorie.</p>';
  }

  function tekenJaar() {
    const jaar = staat.jaarGegevens;
    if (!jaar) return;
    $('#uitgaveJaarTitel').textContent = String(jaar.jaar);
    const top = Math.max(0, ...jaar.maanden.map((m) => m.bedrag));
    // De balken zijn kolommen: de hoogte in pixels, dus niet een breedte (dan teken je niets).
    const balken = jaar.maanden.map((m) => {
      const hoogte = top > 0 ? Math.max(2, Math.round((m.bedrag / top) * 116)) : 2;
      const naam = new Date(`${m.maand}-01T12:00:00`).toLocaleDateString('nl-NL', {month: 'short'});
      return `<div class="jaarKolom" title="${esc(naam)} ${esc(m.bedragTekst)}"><span class="jaarBedrag">${m.bedrag > 0 ? geld(m.bedrag) : ''}</span><i style="height:${hoogte}px"></i><span class="jaarNaam">${esc(naam.replace('.', ''))}</span></div>`;
    }).join('');
    const winkels = jaar.winkels.length
      ? jaar.winkels.map((w) => `<div class="jaarRij"><span>${esc(w.winkel)}</span><span class="muted">${w.aantal}×</span><strong>${w.bedragTekst}</strong></div>`).join('')
      : '<p class="uitgaveLeeg">Geen uitgaven met een winkel dit jaar.</p>';
    $('#uitgaveJaar').innerHTML = `<div><div class="jaarBalken">${balken}</div>
        <div class="jaarStats"><div class="stat">Totaal dit jaar<strong>${jaar.totaalTekst}</strong><span class="muted">${jaar.aantal} ${jaar.aantal === 1 ? 'uitgave' : 'uitgaven'}</span></div>
        <div class="stat">Gemiddeld per maand<strong>${jaar.gemiddeldeTekst}</strong><span class="muted">over ${jaar.jaar}</span></div>
        <div class="stat">Grootste uitgave<strong>${jaar.grootste ? jaar.grootste.bedragTekst : '—'}</strong><span class="muted">${jaar.grootste ? `${esc(jaar.grootste.categorieNaam)}${jaar.grootste.winkel ? ` · ${esc(jaar.grootste.winkel)}` : ''}` : 'nog geen uitgaven'}</span></div></div></div>
      <div><h3>Waar het meest heen ging</h3>${winkels}</div>`;
  }

  function leegFormulier() {
    staat.bewerken = null;
    $('#uitgaveForm').reset();
    $('#uitgaveDatum').value = (staat.gegevens && staat.gegevens.vandaag) || '';
    $('#uitgaveFormTitel').textContent = 'Uitgave toevoegen';
    $('#uitgaveOpslaan').textContent = 'Toevoegen';
    $('#uitgaveAnnuleren').hidden = true;
  }

  function koppel() {
    $('#uitgaveForm').addEventListener('submit', async (gebeurtenis) => {
      gebeurtenis.preventDefault();
      const gegevens = {
        bedrag: $('#uitgaveBedrag').value,
        datum: $('#uitgaveDatum').value,
        categorie: $('#uitgaveCategorie').value,
        winkel: $('#uitgaveWinkel').value,
        notitie: $('#uitgaveNotitie').value,
      };
      try {
        if (staat.bewerken) {
          await api(`/api/uitgaven/${staat.bewerken}`, {method: 'PATCH', headers: {'content-type': 'application/json'}, body: JSON.stringify(gegevens)});
          meld('De uitgave is aangepast.');
        } else {
          await api('/api/uitgaven', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(gegevens)});
          meld(`Toegevoegd: ${gegevens.bedrag}.`);
        }
        leegFormulier();
        await laad(staat.maand);
      } catch (fout) { meld(fout.message, true); }
    });

    $('#uitgaveAnnuleren').addEventListener('click', () => {
      leegFormulier();
      meld('');
    });

    $('#uitgaveLijst').addEventListener('click', async (gebeurtenis) => {
      const bewerk = gebeurtenis.target.closest('[data-bewerk]');
      const weg = gebeurtenis.target.closest('[data-weg]');
      if (bewerk) {
        const id = Number(bewerk.dataset.bewerk);
        const rij = staat.gegevens.uitgaven.find((u) => u.id === id);
        if (!rij) return;
        staat.bewerken = id;
        $('#uitgaveBedrag').value = String(rij.bedrag).replace('.', ',');
        $('#uitgaveDatum').value = rij.datum;
        $('#uitgaveCategorie').value = rij.categorie;
        $('#uitgaveWinkel').value = rij.winkel;
        $('#uitgaveNotitie').value = rij.notitie;
        $('#uitgaveFormTitel').textContent = `Uitgave aanpassen (${rij.bedragTekst})`;
        $('#uitgaveOpslaan').textContent = 'Wijziging opslaan';
        $('#uitgaveAnnuleren').hidden = false;
        $('#uitgaveBedrag').focus();
        meld('Je past een bestaande uitgave aan.');
        return;
      }
      if (weg) {
        const id = Number(weg.dataset.weg);
        const rij = staat.gegevens.uitgaven.find((u) => u.id === id);
        if (!rij) return;
        if (!confirm(`${rij.bedragTekst} van ${datumMooi(rij.datum)} weghalen?`)) return;
        try {
          await api(`/api/uitgaven/${id}`, {method: 'DELETE'});
          meld('De uitgave is weggehaald.');
          if (staat.bewerken === id) leegFormulier();
          await laad(staat.maand);
        } catch (fout) { meld(fout.message, true); }
      }
    });

    // Het maandbudget per categorie: leeg of nul betekent dat het budget vervalt.
    $('#uitgaveBudget').addEventListener('change', async (gebeurtenis) => {
      const veld = gebeurtenis.target.closest('[data-budget]');
      if (!veld) return;
      try {
        await api('/api/uitgaven/budget', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({categorie: veld.dataset.budget, bedrag: veld.value})});
        meld(`Maandbudget voor ${veld.dataset.budget} bijgewerkt.`);
        await laad(staat.maand);
      } catch (fout) { meld(fout.message, true); }
    });

    $('#uitgaveVorige').addEventListener('click', () => laad(staat.gegevens.vorigeMaand).catch((f) => meld(f.message, true)));
    $('#uitgaveVolgende').addEventListener('click', () => laad(staat.gegevens.volgendeMaand).catch((f) => meld(f.message, true)));
    $('#uitgaveDeze').addEventListener('click', () => laad(staat.gegevens.vandaag.slice(0, 7)).catch((f) => meld(f.message, true)));
    $('#uitgaveJaarVorige').addEventListener('click', () => { staat.jaar -= 1; laadJaar(); });
    $('#uitgaveJaarVolgende').addEventListener('click', () => { staat.jaar += 1; laadJaar(); });
  }

  window.UitgavenPagina = {
    toon() {
      if (!staat.gestart) { staat.gestart = true; koppel(); }
      return laad(staat.maand);
    },
  };
})();
