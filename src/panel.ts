// Side panel: place view, author view, and a back stack.
import { isFictional, type Author, type Dataset, type Setting } from './data';
import { countText, esc } from './globe';

type View = { type: 'place'; id: string } | { type: 'author'; id: string; workId?: string };

export interface PanelHandlers {
  /** Called whenever the shown view changes (null = panel closed). */
  onViewChange: (view: View | null) => void;
  onFlyToPlace: (placeId: string, altitude?: number) => void;
}

export class Panel {
  private stack: View[] = [];
  private el: HTMLElement;
  private body: HTMLElement;
  private backBtn: HTMLButtonElement;
  private lastFocus: HTMLElement | null = null;

  constructor(
    root: HTMLElement,
    private ds: Dataset,
    private handlers: PanelHandlers,
  ) {
    this.el = root;
    this.el.innerHTML = `
      <div class="panel-grip" aria-hidden="true"></div>
      <div class="panel-head">
        <button type="button" class="icon-btn back" aria-label="Back">← Back</button>
        <button type="button" class="icon-btn close" aria-label="Close panel">✕</button>
      </div>
      <div class="panel-body" tabindex="-1"></div>`;
    this.body = this.el.querySelector('.panel-body')!;
    this.backBtn = this.el.querySelector('.back')!;
    this.backBtn.addEventListener('click', () => this.back());
    this.el.querySelector('.close')!.addEventListener('click', () => this.close());

    // Delegate clicks on cards and chips.
    this.body.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>('[data-action]');
      if (!t) return;
      const { action, id, work } = t.dataset;
      if (action === 'author' && id) this.openAuthor(id, work);
      if (action === 'place' && id) this.handlers.onFlyToPlace(id);
      if (action === 'open-place' && id) {
        this.handlers.onFlyToPlace(id);
        this.openPlace(id);
      }
    });
  }

  get isOpen() {
    return this.stack.length > 0;
  }

  openPlace(id: string) {
    this.push({ type: 'place', id });
  }

  openAuthor(id: string, workId?: string) {
    this.push({ type: 'author', id, workId });
  }

  private push(v: View) {
    const top = this.stack[this.stack.length - 1];
    if (top && top.type === v.type && top.id === v.id) {
      this.stack[this.stack.length - 1] = v; // same view: just update (e.g. new work to scroll to)
    } else {
      this.stack.push(v);
    }
    this.render();
  }

  back() {
    if (this.stack.length > 1) {
      this.stack.pop();
      this.render();
    } else {
      this.close();
    }
  }

  close() {
    if (!this.stack.length) return;
    this.stack = [];
    this.el.classList.remove('open');
    this.el.setAttribute('aria-hidden', 'true');
    this.handlers.onViewChange(null);
    this.lastFocus?.focus?.();
  }

  private render() {
    const v = this.stack[this.stack.length - 1];
    if (!this.el.classList.contains('open')) {
      this.lastFocus = document.activeElement as HTMLElement | null;
    }
    this.el.classList.add('open');
    this.el.setAttribute('aria-hidden', 'false');
    this.backBtn.hidden = this.stack.length < 2;
    this.body.innerHTML = v.type === 'place' ? this.placeHtml(v.id) : this.authorHtml(v.id);
    this.body.scrollTop = 0;
    if (v.type === 'author' && v.workId) {
      const target = this.body.querySelector<HTMLElement>(`[data-work-id="${v.workId}"]`);
      if (target) {
        target.classList.add('highlight');
        requestAnimationFrame(() => target.scrollIntoView({ block: 'start', behavior: 'smooth' }));
      }
    }
    this.body.focus({ preventScroll: true });
    this.handlers.onViewChange(v);
  }

  // ---------- views ----------

  private placeHtml(id: string): string {
    const p = this.ds.placeById.get(id);
    if (!p) return '<p>Unknown place.</p>';
    const born = p.authors_born_here.map((a) => this.ds.authorById.get(a)!).filter(Boolean);
    const books = p.books_set_here.map((w) => this.ds.workById.get(w)!).filter(Boolean);

    const bornHtml = born.length
      ? `<section><h3>Born here</h3><ul class="cards">${born
          .map(
            (a) => `<li><button type="button" class="card" data-action="author" data-id="${a.id}">
              <span class="card-title">${esc(a.name)}</span>
              <span class="card-meta">${esc(a.years)}</span>
              ${badge(a)}
            </button></li>`,
          )
          .join('')}</ul></section>`
      : '';

    const booksHtml = books.length
      ? `<section><h3>Books set here</h3><ul class="cards">${books
          .map((w) => {
            const a = this.ds.authorOfWork.get(w.id)!;
            const setting = w.settings.find((s) => s.place_id === id);
            const note = setting ? settingNote(setting, true) : '';
            return `<li><button type="button" class="card" data-action="author" data-id="${a.id}" data-work="${w.id}">
              <span class="card-title book">${esc(w.title)}</span>
              <span class="card-meta">${w.year ? esc(w.year) + ' · ' : ''}${esc(a.name)}</span>
              ${note ? `<span class="card-note">${note}</span>` : ''}
            </button></li>`;
          })
          .join('')}</ul></section>`
      : '';

    return `<header class="view-head">
        <p class="eyebrow">Place</p>
        <h2>${esc(p.name)}</h2>
        <p class="sub">${esc(p.country)}</p>
        <p class="counts">${countText(born.length, books.length)}</p>
      </header>${bornHtml}${booksHtml}`;
  }

  private authorHtml(id: string): string {
    const a = this.ds.authorById.get(id);
    if (!a) return '<p>Unknown author.</p>';
    const bp = a.birthplace;
    const bpText = [bp.city, bp.state, bp.country].filter(Boolean).join(', ');
    const works = a.works
      .map((w) => {
        const chips = w.settings.length
          ? `<ul class="chips">${w.settings
              .map(
                (s) =>
                  `<li><button type="button" class="chip" data-action="place" data-id="${s.place_id}" title="Fly to ${esc(s.place)}">
                    <span aria-hidden="true">◎</span> ${esc(s.place)}${settingNote(s, false)}
                  </button></li>`,
              )
              .join('')}</ul>`
          : '<p class="no-setting">No specific setting</p>';
        return `<article class="work" data-work-id="${w.id}">
            <h4>${esc(w.title)}${w.year ? ` <span class="year">${esc(w.year)}</span>` : ''}</h4>
            <p>${esc(w.description)}</p>
            ${chips}
          </article>`;
      })
      .join('');

    return `<header class="view-head">
        <p class="eyebrow">Author · ${esc(a.region)}</p>
        <h2>${esc(a.name)}</h2>
        <p class="sub">${esc(a.years)}</p>
        ${badge(a)}
        <p class="birthplace">Born in
          <button type="button" class="link" data-action="open-place" data-id="${bp.place_id}">${esc(bpText)}</button>
        </p>
      </header>
      <p class="bio">${esc(a.bio)}</p>
      <section><h3>Works</h3>${works}</section>
      ${a.works.some((w) => w.settings.some((s) => s.place_id !== bp.place_id)) ? '<p class="arc-hint"><span class="arc-swatch"></span> Arcs on the globe trace her birthplace to each setting.</p>' : ''}`;
  }
}

function badge(a: Author): string {
  const cls = a.category === 'Essays & Theory' ? 'theory' : 'fiction';
  return `<span class="badge ${cls}">${esc(a.category)}</span>`;
}

function settingNote(s: Setting, long: boolean): string {
  if (!s.note) return '';
  if (isFictional(s.note)) {
    const rest = s.note.replace(/fictional[,;]?\s*/i, '').trim();
    const label = long ? `${esc(s.place)} — fictional town` : ' — fictional';
    return `<span class="fictional">${label}${rest ? ` (${esc(rest)})` : ''}</span>`;
  }
  return long ? esc(s.note) : ` <span class="note">(${esc(s.note)})</span>`;
}
