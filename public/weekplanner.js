// Eigen weekplanner-pagina: per dag ontbijt, lunch en diner vullen met een recept
// uit het eigen boek, met een portie-aantal en de verschaling erbij. De keuzes en
// het samenvoegen van de week gebeuren op de server (weekplanner.js), zodat de
// pagina alleen tekent en doorgeeft. Eigen werk — zie README → Herkomst van onderdelen.
(function () {
  const MAALTIJDEN = [['ontbijt', 'Ontbijt'], ['lunch', 'Lunch'], ['diner', 'Diner']];
  const wp = {van: '', tot: '', week: [], opties: new Map(), zoek: '', scaling: new Map(), zoekTimer: null};
  const $ = (s) => document.querySelector(s);
  const veilig = (s) => (typeof esc === 'function' ? esc(s) : String(s ?? ''));

  function maandagVan(datum) {
    const d = new Date(datum + 'T12:00:00');
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return localDate(d);
  }
  function plusDagen(datum, n) {
    const d = new Date(datum + 'T12:00:00');
    d.setDate(d.getDate() + n);
    return localDate(d);
  }

  // Recepten om uit te kiezen: alleen wat de zoekvraag teruggeeft, plus de al
  // geplande recepten, zodat een keuze nooit uit het menu verdwijnt.
  async function laadOpties() {
    const data = await api('/api/recipes?compact=1&aantal=50' + (wp.zoek ? `&q=${encodeURIComponent(wp.zoek)}` : ''));
    for (const r of data.items) wp.opties.set(String(r.id), {name: r.name, cuisine: r.cuisine});
    const hint = $('#weekZoekHint');
    if (hint) hint.textContent = wp.zoek ? `${data.totaal} recepten gevonden.` : `${data.totaal} recepten; typ hierboven om te zoeken.`;
  }

  function scalingVoor(id, porties) {
    const sleutel = `${id}|${porties ?? ''}`;
    if (!wp.scaling.has(sleutel)) {
      wp.scaling.set(sleutel, api(`/api/weekplanner/recept?recept=${encodeURIComponent(id)}${porties ? '&porties=' + encodeURIComponent(porties) : ''}`).then(r => r.ingredienten).catch(() => []));
    }
    return wp.scaling.get(sleutel);
  }

  async function laadWeek() {
    const data = await api(`/api/weekplanner?van=${wp.van}&tot=${wp.tot}`);
    wp.week = data.dagen;
    for (const dag of wp.week) for (const [id] of MAALTIJDEN) {
      const slot = dag[id];
      if (slot && slot.recipeId && !wp.opties.has(String(slot.recipeId))) {
        try { const r = await api(`/api/recipes/${slot.recipeId}`); wp.opties.set(String(r.id), {name: r.name, cuisine: r.cuisine}); } catch { /* past niet meer */ }
      }
    }
    render();
  }

  function optiesHtml(gekozen) {
    const gekozenStr = gekozen == null ? '' : String(gekozen);
    return '<option value="">— leeg —</option>' + [...wp.opties.entries()]
      .map(([id, r]) => `<option value="${veilig(id)}"${gekozenStr === id ? ' selected' : ''}>${veilig(r.name)} · ${veilig(r.cuisine)}</option>`).join('');
  }

  function render() {
    const vandaag = localDate(new Date());
    if (wp.week.length) {
      const eerste = new Date(wp.week[0].datum + 'T12:00:00'), laatste = new Date(wp.week[wp.week.length - 1].datum + 'T12:00:00');
      const kort = new Intl.DateTimeFormat('nl-NL', {day: 'numeric', month: 'short'});
      $('#weekTitle').textContent = `${kort.format(eerste)} – ${new Intl.DateTimeFormat('nl-NL', {day: 'numeric', month: 'short', year: 'numeric'}).format(laatste)}`;
    }
    $('#weekGrid').innerHTML = wp.week.map((dag) => {
      const kop = new Intl.DateTimeFormat('nl-NL', {weekday: 'short', day: 'numeric', month: 'short'}).format(new Date(dag.datum + 'T12:00:00'));
      const slots = MAALTIJDEN.map(([id, naam]) => {
        const slot = dag[id] || {};
        const heeftRecept = Boolean(slot.recipeId);
        return `<div class="weekSlot"><span class="mLabel">${veilig(naam)}</span>`
          + `<select data-week-select="${dag.datum}" data-maaltijd="${id}" aria-label="${veilig(naam)} op ${dag.datum}">${optiesHtml(slot.recipeId)}</select>`
          + `<div class="weekPorties"><input type="number" min="1" max="24" step="1" placeholder="porties" value="${slot.porties ?? ''}" data-week-porties="${dag.datum}" data-maaltijd="${id}" aria-label="Porties ${veilig(naam)}"${heeftRecept ? '' : ' disabled'}><span>porties</span></div>`
          + `<div class="ing" id="weekIng-${dag.datum}-${id}"></div></div>`;
      }).join('');
      return `<article class="weekDag ${dag.datum === vandaag ? 'today' : ''}"><h3><span>${veilig(kop.split(' ').slice(0, 2).join(' '))}</span><span class="dagnum">${Number(dag.datum.slice(8))}</span></h3>${slots}</article>`;
    }).join('');
    for (const dag of wp.week) for (const [id] of MAALTIJDEN) {
      const slot = dag[id];
      const vak = $(`#weekIng-${dag.datum}-${id}`);
      if (!vak) continue;
      if (!slot || !slot.recipeId) { vak.textContent = ''; continue; }
      scalingVoor(slot.recipeId, slot.porties).then((ing) => { vak.textContent = ing.map((i) => i.tekst).join(', '); }).catch(() => {});
    }
    const gevuld = wp.week.reduce((n, dag) => n + MAALTIJDEN.filter(([id]) => dag[id] && dag[id].recipeId).length, 0);
    $('#weekPlannerStand').textContent = `${gevuld} ${gevuld === 1 ? 'maaltijd' : 'maaltijden'} gepland in deze week.`;
  }

  function renderPreview(regels) {
    $('#weekPreview').innerHTML = regels && regels.length ? regels.map((r) => {
      const bronnen = r.uit && r.uit.length ? [...new Set(r.uit.map((u) => u.name))].join(', ') : '';
      return `<article class="row"><div class="icon">🛒</div><div class="info"><strong>${veilig(r.name)}</strong><div class="muted">${veilig(r.tekst || '')}${bronnen ? ` · van: ${veilig(bronnen)}` : ''}</div></div></article>`;
    }).join('') : '<div class="empty">Deze week heeft nog geen geplande maaltijden.</div>';
  }

  async function bewaarMoment(datum, maaltijd, recipeId, porties) {
    try {
      await api(`/api/weekplanner/${datum}/${maaltijd}`, payload('PUT', {recipeId: recipeId || null, porties: porties || null}));
      $('#weekPlannerNotice').textContent = 'Weekplanning opgeslagen.';
      wp.scaling.clear();
      await laadWeek();
    } catch (fout) {
      $('#weekPlannerNotice').textContent = fout.message;
    }
  }

  $('#weekGrid').addEventListener('change', (event) => {
    const veld = event.target.closest('[data-week-select],[data-week-porties]');
    if (!veld) return;
    const datum = veld.dataset.weekSelect || veld.dataset.weekPorties;
    const maaltijd = veld.dataset.maaltijd;
    const kaart = veld.closest('.weekDag');
    const select = kaart.querySelector(`[data-week-select="${datum}"][data-maaltijd="${maaltijd}"]`);
    const nummer = kaart.querySelector(`[data-week-porties="${datum}"][data-maaltijd="${maaltijd}"]`);
    bewaarMoment(datum, maaltijd, select.value, nummer.value);
  });

  $('#weekPrev').onclick = () => { wp.van = plusDagen(wp.van, -7); wp.tot = plusDagen(wp.tot, -7); laadWeek(); };
  $('#weekNext').onclick = () => { wp.van = plusDagen(wp.van, 7); wp.tot = plusDagen(wp.tot, 7); laadWeek(); };
  $('#weekNu').onclick = () => { const m = maandagVan(localDate(new Date())); wp.van = m; wp.tot = plusDagen(m, 6); laadWeek(); };

  $('#weekZoek').addEventListener('input', () => {
    clearTimeout(wp.zoekTimer);
    wp.zoekTimer = setTimeout(async () => {
      wp.zoek = $('#weekZoek').value.trim().toLowerCase();
      await laadOpties();
      render();
    }, 250);
  });

  $('#weekNaarLijst').onclick = async () => {
    const knop = $('#weekNaarLijst');
    knop.disabled = true;
    $('#weekPlannerNotice').textContent = 'Bezig…';
    try {
      const r = await api('/api/weekplanner/boodschappen', payload('POST', {van: wp.van, tot: wp.tot}));
      $('#weekPlannerNotice').textContent = r.aantalRegels
        ? `${r.aantalRegels} regels van ${r.aantalRecepten} recepten over ${r.aantalMaaltijden} maaltijden op je boodschappenlijst gezet.`
        : 'In deze week staat nog geen maaltijd gepland.';
      renderPreview(r.regels);
      if (typeof refresh === 'function') await refresh();
    } catch (fout) {
      $('#weekPlannerNotice').textContent = fout.message;
    } finally {
      knop.disabled = false;
    }
  };

  function open() {
    if (!wp.van) { const m = maandagVan(localDate(new Date())); wp.van = m; wp.tot = plusDagen(m, 6); }
    Promise.resolve().then(async () => {
      if (!wp.opties.size) await laadOpties();
      await laadWeek();
    }).catch(() => { $('#weekPlannerNotice').textContent = 'De weekplanner kon niet geladen worden.'; });
  }

  window.Weekplanner = { open };
})();
