// Typed loader and lookups for black_women_writers.json.
// The JSON file is the single source of truth; nothing here mutates it.

export type Region = 'North America' | 'Caribbean' | 'Africa' | 'Latin America' | 'Europe';
export type Category = 'Fiction & Life Writing' | 'Essays & Theory';

export const REGIONS: Region[] = ['North America', 'Caribbean', 'Africa', 'Latin America', 'Europe'];
export const CATEGORIES: Category[] = ['Fiction & Life Writing', 'Essays & Theory'];

export interface Birthplace {
  city: string;
  state: string;
  country: string;
  lat: number;
  lng: number;
  place_id: string;
}

export interface Setting {
  place: string;
  country: string;
  lat: number;
  lng: number;
  note: string;
  place_id: string;
}

export interface Work {
  id: string;
  title: string;
  year: string;
  description: string;
  settings: Setting[];
}

export interface Author {
  id: string;
  name: string;
  years: string;
  region: Region;
  category: Category;
  birthplace: Birthplace;
  bio: string;
  works: Work[];
}

export interface Place {
  id: string;
  name: string;
  country: string;
  lat: number;
  lng: number;
  authors_born_here: string[];
  books_set_here: string[];
}

export interface Meta {
  title: string;
  notes: string;
  author_count: number;
  work_count: number;
  place_count: number;
}

export interface RawData {
  meta: Meta;
  authors: Author[];
  places: Place[];
}

export interface Dataset extends RawData {
  authorById: Map<string, Author>;
  workById: Map<string, Work>;
  placeById: Map<string, Place>;
  authorOfWork: Map<string, Author>;
  /** First 4-digit year in work.year, or null when none (e.g. ""). */
  workYear: Map<string, number | null>;
}

export function parseYear(s: string): number | null {
  const m = s.match(/\d{4}/);
  return m ? Number(m[0]) : null;
}

export function isFictional(note: string): boolean {
  return /fictional/i.test(note);
}

export async function loadData(url = `${import.meta.env.BASE_URL}data/all_writers.json`): Promise<Dataset> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to load data: ${res.status}`);
  const raw = (await res.json()) as RawData;

  const authorById = new Map<string, Author>();
  const workById = new Map<string, Work>();
  const authorOfWork = new Map<string, Author>();
  const workYear = new Map<string, number | null>();
  for (const a of raw.authors) {
    authorById.set(a.id, a);
    for (const w of a.works) {
      workById.set(w.id, w);
      authorOfWork.set(w.id, a);
      workYear.set(w.id, parseYear(w.year));
    }
  }
  const placeById = new Map(raw.places.map((p) => [p.id, p]));

  const ds: Dataset = { ...raw, authorById, workById, placeById, authorOfWork, workYear };
  validate(ds);
  return ds;
}

/** Log any dangling references so data edits are easy to debug. */
function validate(ds: Dataset): void {
  const problems: string[] = [];
  for (const a of ds.authors) {
    if (!ds.placeById.has(a.birthplace.place_id)) {
      problems.push(`Author ${a.id} (${a.name}): birthplace place_id ${a.birthplace.place_id} not in places`);
    }
    for (const w of a.works) {
      for (const s of w.settings) {
        if (!ds.placeById.has(s.place_id)) {
          problems.push(`Work ${w.id} (${w.title}): setting place_id ${s.place_id} not in places`);
        }
      }
    }
  }
  for (const p of ds.places) {
    for (const id of p.authors_born_here) if (!ds.authorById.has(id)) problems.push(`Place ${p.id}: unknown author ${id}`);
    for (const id of p.books_set_here) if (!ds.workById.has(id)) problems.push(`Place ${p.id}: unknown work ${id}`);
  }
  if (problems.length) {
    console.warn(`[data] ${problems.length} reference problem(s):\n` + problems.join('\n'));
  } else {
    console.info(`[data] OK: ${ds.authors.length} authors, ${ds.workById.size} works, ${ds.places.length} places`);
  }
}
