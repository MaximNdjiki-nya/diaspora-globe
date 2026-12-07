// Which countries belong to each region, used for the "countries covered" percentage.
// Lists follow the UN geoscheme (Northern America, Caribbean, Central + South America,
// Africa, Europe), including the territories that appear in the dataset.
// Names match the `country` field in black_women_writers.json.
import type { Region } from './data';
import type { PlaceCounts } from './filters';

export const REGION_COUNTRIES: Record<Region, string[]> = {
  'North America': ['United States', 'Canada', 'Bermuda', 'Greenland'],
  Caribbean: [
    'Anguilla', 'Antigua and Barbuda', 'Aruba', 'Bahamas', 'Barbados', 'British Virgin Islands',
    'Caribbean Netherlands', 'Cayman Islands', 'Cuba', 'Curaçao', 'Dominica', 'Dominican Republic',
    'Grenada', 'Guadeloupe', 'Haiti', 'Jamaica', 'Martinique', 'Montserrat', 'Puerto Rico',
    'Saint Barthélemy', 'Saint Kitts and Nevis', 'Saint Lucia', 'Saint Martin',
    'Saint Vincent and the Grenadines', 'Sint Maarten', 'Trinidad and Tobago', 'Turks and Caicos',
    'U.S. Virgin Islands',
  ],
  'Latin America': [
    'Mexico', 'Belize', 'Costa Rica', 'El Salvador', 'Guatemala', 'Honduras', 'Nicaragua', 'Panama',
    'Argentina', 'Bolivia', 'Brazil', 'Chile', 'Colombia', 'Ecuador', 'French Guiana', 'Guyana',
    'Paraguay', 'Peru', 'Suriname', 'Uruguay', 'Venezuela',
  ],
  Africa: [
    'Algeria', 'Angola', 'Benin', 'Botswana', 'Burkina Faso', 'Burundi', 'Cabo Verde', 'Cameroon',
    'Central African Republic', 'Chad', 'Comoros', 'Democratic Republic of the Congo',
    'Republic of the Congo', "Côte d'Ivoire", 'Djibouti', 'Egypt', 'Equatorial Guinea', 'Eritrea',
    'Eswatini', 'Ethiopia', 'Gabon', 'Gambia', 'Ghana', 'Guinea', 'Guinea-Bissau', 'Kenya',
    'Lesotho', 'Liberia', 'Libya', 'Madagascar', 'Malawi', 'Mali', 'Mauritania', 'Mauritius',
    'Morocco', 'Mozambique', 'Namibia', 'Niger', 'Nigeria', 'Rwanda', 'São Tomé and Príncipe',
    'Senegal', 'Seychelles', 'Sierra Leone', 'Somalia', 'South Africa', 'South Sudan', 'Sudan',
    'Tanzania', 'Togo', 'Tunisia', 'Uganda', 'Zambia', 'Zimbabwe',
  ],
  Europe: [
    'Albania', 'Andorra', 'Austria', 'Belarus', 'Belgium', 'Bosnia and Herzegovina', 'Bulgaria',
    'Croatia', 'Czechia', 'Denmark', 'Estonia', 'Finland', 'France', 'Germany', 'Greece', 'Hungary',
    'Iceland', 'Ireland', 'Italy', 'Latvia', 'Liechtenstein', 'Lithuania', 'Luxembourg', 'Malta',
    'Moldova', 'Monaco', 'Montenegro', 'Netherlands', 'North Macedonia', 'Norway', 'Poland',
    'Portugal', 'Romania', 'Russia', 'San Marino', 'Serbia', 'Slovakia', 'Slovenia', 'Spain',
    'Sweden', 'Switzerland', 'Ukraine', 'United Kingdom', 'Vatican City',
  ],
};

/** Dataset country name → name used in countries-110m.json, where they differ. */
const MAP_ALIASES: Record<string, string> = {
  'United States': 'United States of America',
  'Dominican Republic': 'Dominican Rep.',
  'Central African Republic': 'Central African Rep.',
  'Democratic Republic of the Congo': 'Dem. Rep. Congo',
  'Republic of the Congo': 'Congo',
  'Equatorial Guinea': 'Eq. Guinea',
  Eswatini: 'eSwatini',
  'South Sudan': 'S. Sudan',
  'Bosnia and Herzegovina': 'Bosnia and Herz.',
  'North Macedonia': 'Macedonia',
};

export function mapName(country: string): string {
  return MAP_ALIASES[country] ?? country;
}

const regionOf = new Map<string, Region>();
for (const [r, list] of Object.entries(REGION_COUNTRIES) as [Region, string[]][]) {
  for (const c of list) regionOf.set(c, r);
}

export interface RegionCoverage {
  region: Region;
  total: number;
  covered: string[]; // country names, sorted
}

/**
 * For each active region: how many of its countries have at least one visible
 * author born there or visible book set there (so it follows the other filters).
 */
export function computeCoverage(places: PlaceCounts[], active: Iterable<Region>): RegionCoverage[] {
  const present = new Set(places.map((p) => p.place.country));
  return [...active].map((region) => {
    const list = REGION_COUNTRIES[region];
    return { region, total: list.length, covered: list.filter((c) => present.has(c)).sort() };
  });
}

/** Warn about dataset countries missing from the region lists, so new data stays counted. */
export function checkCountries(countries: Iterable<string>): void {
  const missing = [...new Set(countries)].filter((c) => !regionOf.has(c));
  if (missing.length) console.warn('[regions] countries not in any region list:', missing);
}
