// Accessible list view: every author, alphabetical, grouped region → country → city.
import { REGIONS, type Author, type Dataset } from './data';
import { esc } from './globe';
import { normalize } from './search';

export interface ListHandlers {
  onAuthor: (authorId: string) => void;
  onPlace: (placeId: string) => void;
}

export class ListView {
  private input: HTMLInputElement;
  private body: HTMLElement;
  private lastFocus: HTMLElement | null = null;

  constructor(
    private root: HTMLElement,
    private ds: Dataset,
    private handlers: ListHandlers,
  ) {
    root.innerHTML = `
      <div class="list-inner">
        <div class="list-head">
          <h2 id="list-title">All authors</h2>
          <button type="button" class="icon-btn list-close" aria-label="Close list view">✕ Close</button>
        </div>
        <label class="sr-only" for="list-filter">Filter the list</label>
        <input id="list-filter" type="search" placeholder="Filter by author, book or city…" autocomplete="off" />
        <div class="list-body" aria-live="polite"></div>
      </div>`;
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'list-title');
    this.input = root.querySelector('#list-filter')!;
    this.body = root.querySelector('.list-body')!;
    this.input.addEventListener('input', () => this.render());
    root.querySelector('.list-close')!.addEventListener('click', () => this.close());
    this.body.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>('[data-action]');
      if (!t?.dataset.id) return;
      const { action, id } = t.dataset;
      this.close(false);
      if (action === 'author') this.handlers.onAuthor(id);
      else this.handlers.onPlace(id);
    });
    this.render();
  }

  get isOpen() {
    return !this.root.hidden;
  }

  open() {
    this.lastFocus = document.activeElement as HTMLElement | null;
    this.root.hidden = false;
    this.input.focus();
  }

  close(restoreFocus = true) {
    this.root.hidden = true;
    if (restoreFocus) this.lastFocus?.focus?.();
  }

  private matches(a: Author, q: string): boolean {
    if (!q) return true;
    const hay = normalize(
      [a.name, a.birthplace.city, a.birthplace.country, ...a.works.map((w) => w.title)].join(' '),
    );
    return hay.includes(q);
  }

  private render() {
    const q = normalize(this.input.value.trim());
    // region → country → place_id → authors
    const tree = new Map<string, Map<string, Map<string, Author[]>>>();
    for (const a of this.ds.authors) {
      if (!this.matches(a, q)) continue;
      const r = tree.get(a.region) ?? new Map();
      tree.set(a.region, r);
      const c = r.get(a.birthplace.country) ?? new Map();
      r.set(a.birthplace.country, c);
      const list = c.get(a.birthplace.place_id) ?? [];
      c.set(a.birthplace.place_id, list);
      list.push(a);
    }
    const byName = (x: string, y: string) => x.localeCompare(y);
    const sortKey = (a: Author) => a.name;

    let html = '';
    let count = 0;
    for (const region of REGIONS) {
      const countries = tree.get(region);
      if (!countries) continue;
      html += `<section><h3>${esc(region)}</h3>`;
      for (const country of [...countries.keys()].sort(byName)) {
        html += `<h4>${esc(country)}</h4><ul class="list-places">`;
        const places = countries.get(country)!;
        const placeIds = [...places.keys()].sort((x, y) =>
          byName(this.ds.placeById.get(x)?.name ?? '', this.ds.placeById.get(y)?.name ?? ''),
        );
        for (const pid of placeIds) {
          const p = this.ds.placeById.get(pid);
          const authors = places.get(pid)!.sort((x, y) => byName(sortKey(x), sortKey(y)));
          count += authors.length;
          html += `<li><button type="button" class="list-city" data-action="place" data-id="${pid}">${esc(p?.name ?? pid)}</button>
            <ul>${authors
              .map(
                (a) =>
                  `<li><button type="button" class="list-author" data-action="author" data-id="${a.id}">${esc(a.name)}</button> <span class="list-years">${esc(a.years)}</span></li>`,
              )
              .join('')}</ul></li>`;
        }
        html += '</ul>';
      }
      html += '</section>';
    }
    this.body.innerHTML = count
      ? `<p class="list-count">${count} author${count === 1 ? '' : 's'}</p>${html}`
      : '<p class="list-count">No authors match.</p>';
  }
}
