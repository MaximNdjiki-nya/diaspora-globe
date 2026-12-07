import './styles.css';
import { CATEGORIES, REGIONS, loadData, type Dataset } from './data';
import { computeVisible, defaultFilters, yearBounds, type FilterState } from './filters';
import { GlobeView } from './globe';
import { ListView } from './listview';
import { Panel } from './panel';
import { checkCountries, computeCoverage, mapName } from './regions';
import { setupSearch } from './search';
import { esc } from './globe';

const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;

async function main() {
  let ds: Dataset;
  try {
    ds = await loadData();
  } catch (e) {
    $('#loading').textContent = 'Could not load the data file.';
    throw e;
  }
  document.title = ds.meta.title;

  let filters: FilterState = defaultFilters(ds);

  const globe = new GlobeView($('#globe'), ds, {
    onPlaceClick: (id) => {
      globe.setSelectedPlace(id);
      panel.openPlace(id);
    },
  });

  const flyToPlace = (id: string, altitude?: number) => {
    const p = ds.placeById.get(id);
    if (p) globe.flyTo(p.lat, p.lng, altitude ?? Math.min(1.3, Math.max(0.8, globe.altitude())));
  };

  const panel = new Panel($('#panel'), ds, {
    onFlyToPlace: (id) => flyToPlace(id),
    onViewChange: (v) => {
      if (document.body.classList.contains('panel-open') !== !!v) {
        document.body.classList.toggle('panel-open', !!v);
        globe.resize(); // re-center the globe in the space left of the drawer
      }
      if (!v) {
        globe.setSelectedAuthor(null);
        globe.setSelectedPlace(null);
        return;
      }
      if (v.type === 'place') {
        globe.setSelectedAuthor(null);
        globe.setSelectedPlace(v.id);
        flyToPlace(v.id);
      } else {
        const a = ds.authorById.get(v.id)!;
        globe.setSelectedAuthor(a);
        globe.setSelectedPlace(a.birthplace.place_id);
        // Pull back far enough to see the arcs fan out.
        flyToPlace(a.birthplace.place_id, 2.1);
      }
    },
  });

  const list = new ListView($('#list-view'), ds, {
    onAuthor: (id) => panel.openAuthor(id),
    onPlace: (id) => {
      globe.setSelectedPlace(id);
      panel.openPlace(id);
    },
  });

  setupSearch($('#search-input'), $('#search-results'), ds, (hit) => {
    if (hit.kind === 'author') panel.openAuthor(hit.id);
    else if (hit.kind === 'work') panel.openAuthor(hit.authorId, hit.id);
    else panel.openPlace(hit.id);
  });

  checkCountries(ds.places.map((p) => p.country));

  // ---------- coverage: % of each region's countries with writers or books ----------
  const coverageEl = $('#coverage');
  const renderCoverage = (places: Parameters<typeof computeCoverage>[0]) => {
    const active = REGIONS.filter((r) => filters.regions.has(r));
    const rows = computeCoverage(places, active);
    globe.setCoveredCountries(new Set(rows.flatMap((r) => r.covered.map(mapName))));
    coverageEl.innerHTML = rows.length
      ? `<p class="coverage-title">Countries with Black women's writing</p>` +
        rows
          .map((r) => {
            const pct = Math.round((r.covered.length / r.total) * 100);
            return `<details class="coverage-row">
              <summary>
                <span class="cov-name">${esc(r.region)}</span>
                <span class="cov-num"><strong>${pct}%</strong> · ${r.covered.length} of ${r.total}</span>
                <span class="cov-bar" aria-hidden="true"><span style="width:${pct}%"></span></span>
              </summary>
              <p class="cov-list">${r.covered.length ? r.covered.map(esc).join(', ') : 'None with the current filters'}</p>
            </details>`;
          })
          .join('')
      : '<p class="coverage-title">Pick a region to see its coverage.</p>';
  };

  // ---------- filters UI ----------

  const apply = () => {
    const vis = computeVisible(ds, filters);
    globe.setPlaces(vis.places, vis.authors, vis.works);
    // Coverage counts every author's books (not just authors from the selected regions), so
    // e.g. a North American author's novel set in Liberia still counts for Africa.
    renderCoverage(computeVisible(ds, { ...filters, regions: new Set(REGIONS) }).places);
    $('#counter').textContent = `Showing ${vis.authors.size} authors · ${vis.works.size} books · ${vis.places.length} places`;
    $('#era-out').textContent = `${filters.yearMin}–${filters.yearMax}`;
    syncControls();
  };

  const chipRow = <T extends string>(el: HTMLElement, values: readonly T[], set: () => Set<T>) => {
    el.innerHTML = values
      .map((v) => `<button type="button" class="chip toggle" aria-pressed="true" data-value="${v}">${v}</button>`)
      .join('');
    el.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-value]');
      if (!b) return;
      const s = set();
      const v = b.dataset.value as T;
      if (s.has(v)) s.delete(v);
      else s.add(v);
      apply();
    });
  };
  chipRow($('#region-chips'), REGIONS, () => filters.regions);
  chipRow($('#category-chips'), CATEGORIES, () => filters.categories);

  const showBorn = $<HTMLInputElement>('#show-born');
  const showSet = $<HTMLInputElement>('#show-set');
  const showAll = $<HTMLInputElement>('#show-all-arcs');
  showBorn.addEventListener('change', () => ((filters.showBirthplaces = showBorn.checked), apply()));
  showSet.addEventListener('change', () => ((filters.showSettings = showSet.checked), apply()));
  showAll.addEventListener('change', () => globe.setShowAll(showAll.checked));

  const [yMin, yMax] = yearBounds(ds);
  const eraMin = $<HTMLInputElement>('#era-min');
  const eraMax = $<HTMLInputElement>('#era-max');
  for (const r of [eraMin, eraMax]) {
    r.min = String(yMin);
    r.max = String(yMax);
    r.step = '1';
  }
  const onEra = (which: 'min' | 'max') => {
    let lo = Number(eraMin.value);
    let hi = Number(eraMax.value);
    if (lo > hi) {
      if (which === 'min') hi = lo;
      else lo = hi;
    }
    filters.yearMin = lo;
    filters.yearMax = hi;
    apply();
  };
  eraMin.addEventListener('input', () => onEra('min'));
  eraMax.addEventListener('input', () => onEra('max'));

  function syncControls() {
    document.querySelectorAll<HTMLButtonElement>('#region-chips button').forEach((b) =>
      b.setAttribute('aria-pressed', String(filters.regions.has(b.dataset.value as never))),
    );
    document.querySelectorAll<HTMLButtonElement>('#category-chips button').forEach((b) =>
      b.setAttribute('aria-pressed', String(filters.categories.has(b.dataset.value as never))),
    );
    showBorn.checked = filters.showBirthplaces;
    showSet.checked = filters.showSettings;
    eraMin.value = String(filters.yearMin);
    eraMax.value = String(filters.yearMax);
    const span = yMax - yMin || 1;
    const range = eraMin.parentElement!;
    range.style.setProperty('--lo', `${((filters.yearMin - yMin) / span) * 100}%`);
    range.style.setProperty('--hi', `${((filters.yearMax - yMin) / span) * 100}%`);
  }

  $('#filters-reset').addEventListener('click', () => {
    filters = defaultFilters(ds);
    apply();
  });

  const filtersToggle = $<HTMLButtonElement>('#filters-toggle');
  filtersToggle.addEventListener('click', () => {
    const f = $('#filters');
    f.hidden = !f.hidden;
    filtersToggle.setAttribute('aria-expanded', String(!f.hidden));
  });
  $('#list-toggle').addEventListener('click', () => list.open());

  // ---------- keyboard ----------
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (list.isOpen) list.close();
    else if (panel.isOpen) panel.close();
    else if (!$('#filters').hidden) filtersToggle.click();
  });

  apply();
  $('#loading').remove();

  // Handy for debugging in the console.
  (window as unknown as { app: object }).app = { ds, globe, panel, list };
}

main();
