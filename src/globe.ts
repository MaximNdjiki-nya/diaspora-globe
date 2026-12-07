// Globe setup: markers, labels, arcs, camera moves.
import Globe, { type GlobeInstance } from 'globe.gl';
import { feature } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import type { Author, Dataset } from './data';
import type { PlaceCounts } from './filters';

const BASE = import.meta.env.BASE_URL;
const AMBER = '#f2b134';
const TEAL = '#35c6b5';
const MAJOR_LABEL_COUNT = 12;
const ZOOM_LABEL_ALTITUDE = 0.6;
const LABEL_MIN_SEPARATION_DEG = 7;

interface MarkerDatum {
  id: string;
  lat: number;
  lng: number;
  counts: PlaceCounts;
}

interface ArcDatum {
  startLat: number;
  startLng: number;
  endLat: number;
  endLng: number;
  highlight: boolean;
}

export interface GlobeHandlers {
  onPlaceClick: (placeId: string) => void;
}

export class GlobeView {
  private globe: GlobeInstance;
  private markerEls = new Map<string, HTMLElement>();
  private tooltip: HTMLElement;
  private selectedAuthor: Author | null = null;
  private showAll = false;
  private visibleWorks = new Set<string>();
  private visibleAuthors = new Set<string>();
  private selectedPlace: string | null = null;

  constructor(
    private container: HTMLElement,
    private ds: Dataset,
    private handlers: GlobeHandlers,
  ) {
    this.tooltip = document.createElement('div');
    this.tooltip.className = 'globe-tooltip';
    this.tooltip.setAttribute('role', 'tooltip');
    document.body.appendChild(this.tooltip);

    this.globe = new Globe(container, { animateIn: true })
      .globeImageUrl(`${BASE}textures/earth-blue-marble.jpg`)
      .bumpImageUrl(`${BASE}textures/earth-topology.png`)
      .backgroundImageUrl(`${BASE}textures/night-sky.png`)
      .showAtmosphere(true)
      .atmosphereColor('#8fb8ff')
      .atmosphereAltitude(0.18)
      // Markers are HTML so they can carry rings, labels and hover states cheaply.
      .htmlElementsData([])
      .htmlLat((d) => (d as MarkerDatum).lat)
      .htmlLng((d) => (d as MarkerDatum).lng)
      .htmlAltitude(0.005)
      .htmlElement((d) => this.markerElement(d as MarkerDatum))
      .htmlElementVisibilityModifier((el, visible) => {
        el.style.opacity = visible ? '1' : '0';
        el.style.pointerEvents = visible ? 'auto' : 'none';
      })
      // Arcs: birthplace → settings.
      .arcsData([])
      .arcStartLat('startLat')
      .arcStartLng('startLng')
      .arcEndLat('endLat')
      .arcEndLng('endLng')
      .arcColor((d: object) =>
        (d as ArcDatum).highlight
          ? [AMBER, TEAL]
          : ['rgba(242,177,52,0.18)', 'rgba(53,198,181,0.18)'],
      )
      .arcStroke((d) => ((d as ArcDatum).highlight ? 0.9 : 0.35))
      .arcDashLength((d) => ((d as ArcDatum).highlight ? 0.45 : 1))
      .arcDashGap((d) => ((d as ArcDatum).highlight ? 0.15 : 0))
      .arcDashInitialGap((d) => ((d as ArcDatum).highlight ? 1 : 0))
      .arcDashAnimateTime((d) => ((d as ArcDatum).highlight ? 2200 : 0))
      .arcAltitudeAutoScale(0.42)
      .arcsTransitionDuration(600)
      // Country borders.
      .polygonCapColor((d) => this.capColor(d))
      .polygonSideColor(() => 'rgba(0,0,0,0)')
      .polygonStrokeColor((d) => (this.isCovered(d) ? 'rgba(242,177,52,0.85)' : 'rgba(255,255,255,0.28)'))
      .polygonAltitude(0.002)
      .onZoom((pov) => {
        container.classList.toggle('zoomed', pov.altitude < ZOOM_LABEL_ALTITUDE);
      });

    this.globe.pointOfView({ lat: 22, lng: -40, altitude: 2.4 });

    const controls = this.globe.controls();
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.autoRotate = true;
    controls.autoRotateSpeed = 0.35;
    // Stop on the first interaction and stay stopped.
    controls.addEventListener('start', () => this.stopRotation());

    this.loadBorders();
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  private async loadBorders() {
    try {
      const topo = (await (await fetch(`${BASE}geo/countries-110m.json`)).json()) as Topology<{
        countries: GeometryCollection;
      }>;
      const countries = feature(topo, topo.objects.countries);
      this.globe.polygonsData(countries.features);
    } catch (e) {
      console.warn('Could not load country borders', e);
    }
  }

  resize() {
    this.globe.width(this.container.clientWidth).height(this.container.clientHeight);
  }

  private covered = new Set<string>();

  private isCovered(d: object): boolean {
    return this.covered.has((d as { properties?: { name?: string } }).properties?.name ?? '');
  }

  private capColor(d: object): string {
    return this.isCovered(d) ? 'rgba(242,177,52,0.38)' : 'rgba(0,0,0,0)';
  }

  /** Lightly shade countries (by countries-110m name) that have writers or books. */
  setCoveredCountries(names: Set<string>) {
    if (names.size === this.covered.size && [...names].every((n) => this.covered.has(n))) return;
    this.covered = names;
    // re-set accessors to repaint
    this.globe
      .polygonCapColor((d) => this.capColor(d))
      .polygonStrokeColor((d) => (this.isCovered(d) ? 'rgba(242,177,52,0.85)' : 'rgba(255,255,255,0.28)'));
  }

  stopRotation() {
    this.globe.controls().autoRotate = false;
  }

  // ---------- markers ----------

  setPlaces(places: PlaceCounts[], visibleAuthors: Set<string>, visibleWorks: Set<string>) {
    this.visibleAuthors = visibleAuthors;
    this.visibleWorks = visibleWorks;
    const ranked = [...places].sort(
      (a, b) => b.born.length + b.books.length - (a.born.length + a.books.length),
    );
    // Greedily label the biggest places, skipping ones too close to an existing label.
    const major = new Set<string>();
    const chosen: PlaceCounts[] = [];
    for (const c of ranked) {
      if (chosen.length >= MAJOR_LABEL_COUNT) break;
      if (chosen.some((o) => angularDistance(o.place, c.place) < LABEL_MIN_SEPARATION_DEG)) continue;
      chosen.push(c);
      major.add(c.place.id);
    }
    const data: MarkerDatum[] = places.map((c) => ({ id: c.place.id, lat: c.place.lat, lng: c.place.lng, counts: c }));
    for (const d of data) {
      const el = this.markerElement(d);
      this.updateMarker(el, d.counts, major.has(d.id));
    }
    this.globe.htmlElementsData(data);
    this.refreshArcs();
  }

  private markerElement(d: MarkerDatum): HTMLElement {
    let el = this.markerEls.get(d.id);
    if (el) return el;
    const btn = document.createElement('button');
    btn.type = 'button';
    el = btn;
    el.className = 'marker';
    el.innerHTML = '<span class="dot"></span><span class="label"></span>';
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      this.hideTooltip();
      this.handlers.onPlaceClick(d.id);
    });
    el.addEventListener('pointerenter', (e) => this.showTooltip(d.id, e));
    el.addEventListener('pointermove', (e) => this.moveTooltip(e));
    el.addEventListener('pointerleave', () => this.hideTooltip());
    el.addEventListener('focus', () => {
      const r = el!.getBoundingClientRect();
      this.showTooltip(d.id, { clientX: r.right, clientY: r.top } as PointerEvent);
    });
    el.addEventListener('blur', () => this.hideTooltip());
    this.markerEls.set(d.id, el);
    return el;
  }

  private updateMarker(el: HTMLElement, c: PlaceCounts, major: boolean) {
    const born = c.born.length;
    const books = c.books.length;
    const kind = born && books ? 'both' : born ? 'born' : 'set';
    const size = Math.round(Math.min(26, Math.max(11, 8 + 4 * Math.sqrt(born + books))));
    el.dataset.kind = kind;
    el.style.setProperty('--size', `${size}px`);
    el.classList.toggle('major', major);
    el.classList.toggle('selected', c.place.id === this.selectedPlace);
    (el.querySelector('.label') as HTMLElement).textContent = c.place.name;
    el.setAttribute('aria-label', `${c.place.name}, ${c.place.country}: ${countText(born, books)}`);
    (el as HTMLElement & { _counts?: PlaceCounts })._counts = c;
  }

  setSelectedPlace(id: string | null) {
    if (this.selectedPlace) this.markerEls.get(this.selectedPlace)?.classList.remove('selected');
    this.selectedPlace = id;
    if (id) this.markerEls.get(id)?.classList.add('selected');
  }

  // ---------- tooltip ----------

  private showTooltip(id: string, e: PointerEvent) {
    const el = this.markerEls.get(id) as (HTMLElement & { _counts?: PlaceCounts }) | undefined;
    const c = el?._counts;
    if (!c) return;
    this.tooltip.innerHTML = `<strong>${esc(c.place.name)}</strong><span>${esc(c.place.country)}</span><em>${countText(c.born.length, c.books.length)}</em>`;
    this.tooltip.classList.add('show');
    this.moveTooltip(e);
  }

  private moveTooltip(e: { clientX: number; clientY: number }) {
    const pad = 14;
    const r = this.tooltip.getBoundingClientRect();
    let x = e.clientX + pad;
    let y = e.clientY + pad;
    if (x + r.width > window.innerWidth - 8) x = e.clientX - r.width - pad;
    if (y + r.height > window.innerHeight - 8) y = e.clientY - r.height - pad;
    this.tooltip.style.transform = `translate(${x}px, ${y}px)`;
  }

  private hideTooltip() {
    this.tooltip.classList.remove('show');
  }

  // ---------- arcs ----------

  setSelectedAuthor(author: Author | null) {
    this.selectedAuthor = author;
    this.refreshArcs();
  }

  setShowAll(on: boolean) {
    this.showAll = on;
    this.refreshArcs();
  }

  private arcsFor(a: Author, highlight: boolean, onlyVisible: boolean): ArcDatum[] {
    const from = this.ds.placeById.get(a.birthplace.place_id);
    if (!from) return [];
    const seen = new Set<string>();
    const out: ArcDatum[] = [];
    for (const w of a.works) {
      if (onlyVisible && !this.visibleWorks.has(w.id)) continue;
      for (const s of w.settings) {
        if (s.place_id === from.id || seen.has(s.place_id)) continue;
        const to = this.ds.placeById.get(s.place_id);
        if (!to) continue;
        seen.add(s.place_id);
        out.push({ startLat: from.lat, startLng: from.lng, endLat: to.lat, endLng: to.lng, highlight });
      }
    }
    return out;
  }

  private refreshArcs() {
    const arcs: ArcDatum[] = [];
    if (this.showAll) {
      for (const a of this.ds.authors) {
        if (a === this.selectedAuthor || !this.visibleAuthors.has(a.id)) continue;
        arcs.push(...this.arcsFor(a, false, true));
      }
    }
    // The selected author's arcs ignore filters: her journey is always shown in full.
    if (this.selectedAuthor) arcs.push(...this.arcsFor(this.selectedAuthor, true, false));
    this.globe.arcsData(arcs);
  }

  // ---------- camera ----------

  flyTo(lat: number, lng: number, altitude = 1.1, ms = 1400) {
    this.stopRotation();
    this.globe.pointOfView({ lat, lng, altitude }, ms);
  }

  altitude(): number {
    return this.globe.pointOfView().altitude;
  }
}

function angularDistance(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const r = Math.PI / 180;
  const cos =
    Math.sin(a.lat * r) * Math.sin(b.lat * r) +
    Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.cos((a.lng - b.lng) * r);
  return Math.acos(Math.min(1, Math.max(-1, cos))) / r;
}

export function countText(born: number, books: number): string {
  const parts: string[] = [];
  if (born) parts.push(`${born} author${born === 1 ? '' : 's'} born here`);
  if (books) parts.push(`${books} book${books === 1 ? '' : 's'} set here`);
  return parts.join(' · ');
}

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
