// Search index across authors, book titles and places, plus the results dropdown.
import type { Dataset } from './data';
import { esc } from './globe';

export type SearchHit =
  | { kind: 'author'; id: string; label: string; sub: string }
  | { kind: 'work'; id: string; authorId: string; label: string; sub: string }
  | { kind: 'place'; id: string; label: string; sub: string };

export function normalize(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[“”‘’"']/g, '')
    .toLowerCase();
}

export function buildIndex(ds: Dataset): (SearchHit & { key: string })[] {
  const idx: (SearchHit & { key: string })[] = [];
  for (const a of ds.authors) {
    idx.push({ kind: 'author', id: a.id, label: a.name, sub: `${a.years} · ${a.region}`, key: normalize(a.name) });
    for (const w of a.works) {
      idx.push({
        kind: 'work',
        id: w.id,
        authorId: a.id,
        label: w.title,
        sub: `${a.name}${w.year ? ' · ' + w.year : ''}`,
        key: normalize(w.title),
      });
    }
  }
  for (const p of ds.places) {
    idx.push({ kind: 'place', id: p.id, label: p.name, sub: p.country, key: normalize(`${p.name} ${p.country}`) });
  }
  return idx;
}

export function search(idx: ReturnType<typeof buildIndex>, q: string, limit = 12): SearchHit[] {
  const n = normalize(q.trim());
  if (!n) return [];
  const scored: { hit: SearchHit; score: number }[] = [];
  for (const e of idx) {
    const i = e.key.indexOf(n);
    if (i < 0) continue;
    // Prefer matches at the start of the string, then at word starts.
    const score = i === 0 ? 0 : /\s|\(/.test(e.key[i - 1]) ? 1 : 2;
    scored.push({ hit: e, score });
  }
  scored.sort((a, b) => a.score - b.score || a.hit.label.length - b.hit.label.length);
  return scored.slice(0, limit).map((s) => s.hit);
}

const KIND_LABEL = { author: 'Author', work: 'Book', place: 'Place' } as const;

export function setupSearch(
  input: HTMLInputElement,
  list: HTMLElement,
  ds: Dataset,
  onSelect: (hit: SearchHit) => void,
) {
  const idx = buildIndex(ds);
  let hits: SearchHit[] = [];
  let active = -1;

  const render = () => {
    if (!input.value.trim()) {
      list.hidden = true;
      input.setAttribute('aria-expanded', 'false');
      return;
    }
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    list.innerHTML = hits.length
      ? hits
          .map(
            (h, i) => `<li role="option" id="sr-${i}" aria-selected="${i === active}" data-i="${i}" class="${i === active ? 'active' : ''}">
              <span class="kind ${h.kind}">${KIND_LABEL[h.kind]}</span>
              <span class="r-label">${esc(h.label)}</span>
              <span class="r-sub">${esc(h.sub)}</span>
            </li>`,
          )
          .join('')
      : '<li class="empty">No matches</li>';
    if (active >= 0) input.setAttribute('aria-activedescendant', `sr-${active}`);
    else input.removeAttribute('aria-activedescendant');
  };

  const choose = (i: number) => {
    const h = hits[i];
    if (!h) return;
    onSelect(h);
    input.value = '';
    hits = [];
    active = -1;
    render();
    input.blur();
  };

  input.addEventListener('input', () => {
    hits = search(idx, input.value);
    active = hits.length ? 0 : -1;
    render();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' && hits.length) {
      e.preventDefault();
      active = (active + 1) % hits.length;
      render();
    } else if (e.key === 'ArrowUp' && hits.length) {
      e.preventDefault();
      active = (active - 1 + hits.length) % hits.length;
      render();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      choose(active);
    } else if (e.key === 'Escape' && input.value) {
      e.stopPropagation();
      input.value = '';
      hits = [];
      render();
    }
  });
  // mousedown so it fires before the input's blur hides the list
  list.addEventListener('mousedown', (e) => {
    const li = (e.target as HTMLElement).closest<HTMLElement>('li[data-i]');
    if (!li) return;
    e.preventDefault();
    choose(Number(li.dataset.i));
  });
  input.addEventListener('blur', () => setTimeout(() => (list.hidden = true), 100));
  input.addEventListener('focus', () => {
    if (input.value.trim()) render();
  });
}
