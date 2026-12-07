// Filter state and the visible sets derived from it.
import { CATEGORIES, REGIONS, type Category, type Dataset, type Place, type Region } from './data';

export interface FilterState {
  regions: Set<Region>;
  categories: Set<Category>;
  showBirthplaces: boolean;
  showSettings: boolean;
  yearMin: number;
  yearMax: number;
}

export interface PlaceCounts {
  place: Place;
  born: string[]; // visible author ids
  books: string[]; // visible work ids
}

export interface VisibleSets {
  authors: Set<string>;
  works: Set<string>;
  places: PlaceCounts[];
}

export function yearBounds(ds: Dataset): [number, number] {
  const ys = [...ds.workYear.values()].filter((y): y is number => y !== null);
  return [Math.min(...ys), Math.max(...ys)];
}

export function defaultFilters(ds: Dataset): FilterState {
  const [min, max] = yearBounds(ds);
  return {
    regions: new Set(REGIONS),
    categories: new Set(CATEGORIES),
    showBirthplaces: true,
    showSettings: true,
    yearMin: min,
    yearMax: max,
  };
}

export function computeVisible(ds: Dataset, f: FilterState): VisibleSets {
  const works = new Set<string>();
  const authors = new Set<string>();
  for (const a of ds.authors) {
    if (!f.regions.has(a.region) || !f.categories.has(a.category)) continue;
    let anyWork = false;
    let anyDated = false;
    for (const w of a.works) {
      const y = ds.workYear.get(w.id) ?? null;
      if (y !== null) anyDated = true;
      if (y === null || (y >= f.yearMin && y <= f.yearMax)) {
        works.add(w.id);
        anyWork = true;
      }
    }
    // Authors with no parseable year stay visible.
    if (anyWork || !anyDated) authors.add(a.id);
  }

  const places: PlaceCounts[] = [];
  for (const p of ds.places) {
    const born = f.showBirthplaces ? p.authors_born_here.filter((id) => authors.has(id)) : [];
    const books = f.showSettings ? p.books_set_here.filter((id) => works.has(id)) : [];
    if (born.length || books.length) places.push({ place: p, born, books });
  }
  return { authors, works, places };
}
