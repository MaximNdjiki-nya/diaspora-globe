"""Build one source file (same schema as black_women_writers.json) from a curated spec.

    python3 build_source.py specs/penn_lz.json

The spec holds the hand-curated choices: who is in, their works, descriptions and settings
(settings name a Wikipedia article for the place; coordinates come from Wikidata P625).
Birthplaces come from Wikidata P19 -> P625 unless the spec overrides them.
Every author and work is checked against all earlier files (see dedupe.py); duplicates are
skipped and logged in meta.duplicates_skipped.
"""
import json, math, os, sys, time, urllib.parse, urllib.request, urllib.error
from dedupe import Index, DATA

HERE = os.path.dirname(os.path.abspath(__file__))
UA = 'diaspora-globe-data-script/0.1 (educational dataset builder)'
GEO_CACHE = os.path.join(DATA, '_geo_cache.json')
ORDER = [  # build order; each file treats every earlier one as existing
    'black_women_writers.json', 'penn_african_american_A-K.json', 'penn_african_american_L-Z.json',
    'penn_african_american_additions.json', 'penn_west_indies.json', 'schomburg_19th_century.json', 'wikipedia_nigeria.json', 'wikipedia_ghana.json',
    'wikipedia_cameroon.json', 'wikipedia_south_africa.json', 'wikipedia_jamaica.json',
    'wikipedia_trinidad_tobago.json', 'literafro_brazil.json',
]


def http_json(url, params):
    req = urllib.request.Request(url + '?' + urllib.parse.urlencode({**params, 'format': 'json'}),
                                 headers={'User-Agent': UA})
    for attempt in range(6):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code != 429 or attempt == 5:
                raise
            time.sleep(min(90, int(e.headers.get('Retry-After') or 0) or 5 * 2 ** attempt))


def wd_entities(ids, props):
    out = {}
    for i in range(0, len(ids), 50):
        out.update(http_json('https://www.wikidata.org/w/api.php', {
            'action': 'wbgetentities', 'ids': '|'.join(ids[i:i + 50]), 'props': props, 'languages': 'en'})['entities'])
        time.sleep(0.4)
    return out


def claim(e, p):
    for c in e.get('claims', {}).get(p, []):
        if c['mainsnak'].get('snaktype') == 'value':
            return c['mainsnak']['datavalue']['value']
    return None


def current_claim(e, p):
    """The present-day value: preferred rank first, else the last claim without an end time (P582)."""
    cs = [c for c in e.get('claims', {}).get(p, []) if c['mainsnak'].get('snaktype') == 'value']
    pref = [c for c in cs if c.get('rank') == 'preferred']
    live = [c for c in cs if 'P582' not in c.get('qualifiers', {})]
    pick = (pref or live or cs or [None])[-1]
    return pick['mainsnak']['datavalue']['value'] if pick else None


def label(e):
    return e.get('labels', {}).get('en', {}).get('value')


class Geo:
    """Resolve place names (Wikipedia titles) and person QIDs to coordinates via Wikidata, with a cache."""

    def __init__(self):
        self.cache = json.load(open(GEO_CACHE)) if os.path.exists(GEO_CACHE) else {'titles': {}, 'people': {}}

    def save(self):
        json.dump(self.cache, open(GEO_CACHE, 'w'), indent=1, ensure_ascii=False, sort_keys=True)

    def titles(self, titles):
        todo = [t for t in dict.fromkeys(titles) if t not in self.cache['titles']]
        for i in range(0, len(todo), 20):
            chunk = todo[i:i + 20]
            d = http_json('https://en.wikipedia.org/w/api.php', {
                'action': 'query', 'titles': '|'.join(chunk), 'redirects': 1, 'prop': 'pageprops',
                'ppprop': 'wikibase_item', 'formatversion': 2})['query']
            back = {}
            for r in d.get('normalized', []) + d.get('redirects', []):
                back[r['to']] = back.get(r['from'], r['from'])
            qids = {}
            for pg in d['pages']:
                q = pg.get('pageprops', {}).get('wikibase_item')
                if q:
                    qids[back.get(pg['title'], pg['title'])] = q
            ents = wd_entities(list(qids.values()), 'claims|labels') if qids else {}
            for t in chunk:
                q = qids.get(t)
                co = claim(ents.get(q, {}), 'P625') if q else None
                self.cache['titles'][t] = {'qid': q, 'lat': round(co['latitude'], 2), 'lng': round(co['longitude'], 2)} if co else None
            time.sleep(0.4)
        return {t: self.cache['titles'].get(t) for t in titles}

    def people(self, qids):
        todo = [q for q in dict.fromkeys(qids) if q and q not in self.cache['people']]
        if todo:
            ents = wd_entities(todo, 'claims|labels')
            bps = {q: (claim(e, 'P19') or {}).get('id') for q, e in ents.items()}
            places = wd_entities([b for b in set(bps.values()) if b], 'claims|labels')
            ctry = wd_entities(list({(current_claim(p, 'P17') or {}).get('id') for p in places.values()} - {None}), 'labels')
            for q, e in ents.items():
                b = places.get(bps.get(q) or '', {})
                co = claim(b, 'P625')
                y = lambda p: (claim(e, p) or {}).get('time', '')[1:5] or None
                self.cache['people'][q] = {
                    'birth': y('P569'), 'death': y('P570'),
                    'birthplace': {'qid': bps.get(q), 'label': label(b),
                                   'country': label(ctry.get((current_claim(b, 'P17') or {}).get('id'), {})),
                                   'lat': round(co['latitude'], 2) if co else None,
                                   'lng': round(co['longitude'], 2) if co else None} if bps.get(q) else None}
        return {q: self.cache['people'].get(q) for q in qids if q}


def dist(a, b):
    r = math.pi / 180
    c = math.sin(a[0] * r) * math.sin(b[0] * r) + math.cos(a[0] * r) * math.cos(b[0] * r) * math.cos((a[1] - b[1]) * r)
    return math.acos(max(-1, min(1, c))) / r


def main(spec_path):
    spec = json.load(open(spec_path))
    out_name, pre = spec['file'], spec['prefix']
    earlier = ORDER[:ORDER.index(out_name)]
    idx = Index([f for f in earlier if os.path.exists(os.path.join(DATA, f))])
    geo = Geo()

    people = geo.people([a.get('qid') for a in spec['authors']])
    setting_titles = [s['wiki'] for a in spec['authors'] for w in a['works'] for s in w.get('settings', []) if s.get('wiki')]
    setting_titles += [a['birthplace']['wiki'] for a in spec['authors'] if a.get('birthplace', {}).get('wiki')]
    coords = geo.titles(setting_titles)
    geo.save()

    dups = list(spec.get('duplicates_skipped', []))
    problems = []
    authors = []
    places = []  # {id,name,country,lat,lng,authors_born_here,books_set_here}

    def place_id(name, country, lat, lng):
        for p in places:
            if dist((p['lat'], p['lng']), (lat, lng)) <= 0.25:
                return p
        p = {'id': f'{pre}_p{len(places) + 1}', 'name': name, 'country': country, 'lat': lat, 'lng': lng,
             'authors_born_here': [], 'books_set_here': []}
        places.append(p)
        return p

    for a in spec['authors']:
        hit = idx.author(a['name'], a.get('qid'))
        if hit:
            dups.append({'name': a['name'], 'reason': f'already listed as {hit[0]} in {hit[1]}'})
            continue
        n = len(authors) + 1
        aid = f'{pre}_a{n}'
        wd = people.get(a.get('qid')) or {}
        bpo = a.get('birthplace') or {}
        bpw = wd.get('birthplace') or {}
        if bpo.get('wiki'):
            c = coords.get(bpo['wiki'])
            if not c:
                problems.append(f"{a['name']}: no coordinates for birthplace article {bpo['wiki']}")
                continue
            lat, lng = c['lat'], c['lng']
        else:
            lat, lng = bpo.get('lat', bpw.get('lat')), bpo.get('lng', bpw.get('lng'))
        if lat is None:
            problems.append(f"{a['name']}: no birthplace coordinates")
            continue
        city = bpo.get('city') or bpw.get('label')
        country = bpo.get('country') or bpw.get('country')
        years = a.get('years') or (f"{wd.get('birth')}–{wd['death']}" if wd.get('death') else (f"b. {wd['birth']}" if wd.get('birth') else 'Contemporary'))
        bp_place = place_id(city.split(' (')[0], country, lat, lng)
        bp_place['authors_born_here'].append(aid)
        works = []
        for w in a['works']:
            th = idx.title(w['title'])
            if th:
                dups.append({'name': a['name'], 'title': w['title'], 'reason': f'title matches "{th[0]}" by {th[1]} in {th[2]}'})
                continue
            wid = f'{aid}w{len(works) + 1}'
            settings = []
            for s in w.get('settings', []):
                c = coords.get(s['wiki']) if s.get('wiki') else ({'lat': s['lat'], 'lng': s['lng']} if 'lat' in s else None)
                if not c:
                    problems.append(f"{a['name']} / {w['title']}: no coordinates for setting {s.get('wiki') or s['place']}")
                    continue
                p = place_id(s['place'], s['country'], c['lat'], c['lng'])
                if wid not in p['books_set_here']:
                    p['books_set_here'].append(wid)
                settings.append({'place': s['place'], 'country': s['country'], 'lat': c['lat'], 'lng': c['lng'],
                                 'note': s.get('note', ''), 'place_id': p['id']})
            works.append({'id': wid, 'title': w['title'], 'year': w.get('year', ''), 'description': w['description'],
                          'settings': settings})
        if not works:
            dups.append({'name': a['name'], 'reason': 'all selected works already listed elsewhere'})
            bp_place['authors_born_here'].remove(aid)
            continue
        authors.append({'id': aid, 'name': a['name'], 'years': years, 'region': a['region'], 'category': a['category'],
                        'birthplace': {'city': city, 'state': bpo.get('state', ''), 'country': country,
                                       'lat': lat, 'lng': lng, 'place_id': bp_place['id']},
                        'bio': a['bio'], 'wikidata': a.get('qid'), 'works': works})
        idx.add(out_name, [{'name': a['name'], 'wikidata': a.get('qid'), 'works': works}])

    places = [p for p in places if p['authors_born_here'] or p['books_set_here']]
    # A merged marker that holds birthplaces is named after the most common birth city in it,
    # so a setting label (e.g. a college) never names a city where authors were born.
    by_id = {a['id']: a for a in authors}
    for p in places:
        if p['authors_born_here']:
            cities = [by_id[x]['birthplace']['city'].split(' (')[0] for x in p['authors_born_here'] if x in by_id]
            if cities:
                p['name'] = max(set(cities), key=cities.count)
    meta = {**spec['meta'],
            'author_count': len(authors), 'work_count': sum(len(a['works']) for a in authors),
            'place_count': len(places), 'duplicates_skipped': dups,
            'excluded': spec.get('excluded', []), 'needs_review': spec.get('needs_review', [])}
    json.dump({'meta': meta, 'authors': authors, 'places': places},
              open(os.path.join(DATA, out_name), 'w'), indent=2, ensure_ascii=False)
    print(f"{out_name}: {meta['author_count']} authors, {meta['work_count']} works, {meta['place_count']} places; "
          f"{len(dups)} duplicates skipped, {len(meta['excluded'])} excluded, {len(meta['needs_review'])} need review")
    for p in problems:
        print('PROBLEM:', p)


if __name__ == '__main__':
    main(sys.argv[1])
