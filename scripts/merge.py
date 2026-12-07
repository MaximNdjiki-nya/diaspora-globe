"""Merge the master file and every source file into all_writers.json.

    python3 merge.py            # writes data/all_writers.json and public/data/all_writers.json

- Reads files in build order (build_source.ORDER) from data/.
- Fails loudly (exit 1) on any duplicate author Wikidata QID, duplicate author name
  (dedupe.same_author), duplicate work title (dedupe.same_title), or duplicate author/work id.
- Rebuilds `places` from scratch: every birthplace and setting is snapped to a merged place
  (within 0.25°), so markers from different files at the same city become one marker.
  Source files are not modified; their own place ids are ignored.
"""
import json, math, os, shutil, sys
from collections import defaultdict
from dedupe import DATA, same_author, same_title, normalize
from build_source import ORDER

HERE = os.path.dirname(os.path.abspath(__file__))
PUBLIC = os.path.join(HERE, '..', 'public', 'data')
CATEGORIES = {'Fiction & Life Writing', 'Essays & Theory'}
REGIONS = {'North America', 'Caribbean', 'Africa', 'Latin America', 'Europe'}


def dist(a, b):
    r = math.pi / 180
    c = math.sin(a[0] * r) * math.sin(b[0] * r) + math.cos(a[0] * r) * math.cos(b[0] * r) * math.cos((a[1] - b[1]) * r)
    return math.acos(max(-1, min(1, c))) / r


def main():
    files = [f for f in ORDER if os.path.exists(os.path.join(DATA, f))]
    missing = [f for f in ORDER if f not in files]
    authors, errors = [], []
    for f in files:
        d = json.load(open(os.path.join(DATA, f)))
        for a in d['authors']:
            a = json.loads(json.dumps(a))
            a['source_file'] = f
            a['birthplace'].pop('precision', None)
            authors.append(a)

    # ---- validation -------------------------------------------------------------------
    ids, wids = defaultdict(list), defaultdict(list)
    for a in authors:
        ids[a['id']].append(a['source_file'])
        if a['category'] not in CATEGORIES:
            errors.append(f"bad category {a['category']!r}: {a['name']} ({a['source_file']})")
        if a['region'] not in REGIONS:
            errors.append(f"bad region {a['region']!r}: {a['name']} ({a['source_file']})")
        if not a['works']:
            errors.append(f"no works: {a['name']} ({a['source_file']})")
        for w in a['works']:
            wids[w['id']].append(a['source_file'])
    errors += [f"duplicate author id {k}: {v}" for k, v in ids.items() if len(v) > 1]
    errors += [f"duplicate work id {k}: {v}" for k, v in wids.items() if len(v) > 1]

    by_qid = defaultdict(list)
    for a in authors:
        if a.get('wikidata'):
            by_qid[a['wikidata']].append(a)
    errors += [f"duplicate QID {q}: " + ', '.join(f"{a['name']} ({a['source_file']})" for a in v)
               for q, v in by_qid.items() if len(v) > 1]

    for i, a in enumerate(authors):
        for b in authors[i + 1:]:
            if same_author(a['name'], b['name']):
                errors.append(f"duplicate name: {a['name']} ({a['source_file']}) ~ {b['name']} ({b['source_file']})")

    works = [(w['title'], a) for a in authors for w in a['works']]
    for i, (t, a) in enumerate(works):
        if len(normalize(t)) < 4:
            continue
        for t2, b in works[i + 1:]:
            if same_title(t, t2):
                errors.append(f"duplicate title: {t!r} by {a['name']} ({a['source_file']}) ~ {t2!r} by {b['name']} ({b['source_file']})")

    if errors:
        print(f'merge FAILED with {len(errors)} problem(s):', file=sys.stderr)
        for e in errors:
            print('  -', e, file=sys.stderr)
        sys.exit(1)

    # ---- rebuild places ---------------------------------------------------------------
    places = []

    def snap(name, country, lat, lng):
        for p in places:
            if dist((p['lat'], p['lng']), (lat, lng)) <= 0.25:
                return p
        p = {'id': f'p{len(places) + 1}', 'name': name, 'country': country, 'lat': lat, 'lng': lng,
             'authors_born_here': [], 'books_set_here': [], '_birth_cities': []}
        places.append(p)
        return p

    # Birthplaces first so merged markers take city names rather than setting labels.
    for a in authors:
        b = a['birthplace']
        p = snap(b['city'].split(' (')[0], b['country'], b['lat'], b['lng'])
        b['place_id'] = p['id']
        p['authors_born_here'].append(a['id'])
        p['_birth_cities'].append(b['city'].split(' (')[0])
    for a in authors:
        for w in a['works']:
            for s in w['settings']:
                p = snap(s['place'], s['country'], s['lat'], s['lng'])
                s['place_id'] = p['id']
                if w['id'] not in p['books_set_here']:
                    p['books_set_here'].append(w['id'])
    for p in places:
        c = p.pop('_birth_cities')
        if c:
            p['name'] = max(set(c), key=c.count)

    out = {
        'meta': {
            'title': 'Black Women Writers of the Diaspora',
            'notes': 'Merged by scripts/merge.py from the master file and the source files listed in sources. '
                     'Places within ~0.25° are merged. Settings with note "fictional" are invented places plotted at the real area they are modeled on.',
            'sources': files,
            'author_count': len(authors),
            'work_count': sum(len(a['works']) for a in authors),
            'place_count': len(places),
        },
        'authors': authors,
        'places': places,
    }
    path = os.path.join(DATA, 'all_writers.json')
    json.dump(out, open(path, 'w'), indent=1, ensure_ascii=False)
    os.makedirs(PUBLIC, exist_ok=True)
    shutil.copy(path, os.path.join(PUBLIC, 'all_writers.json'))
    print(f"all_writers.json: {out['meta']['author_count']} authors, {out['meta']['work_count']} works, "
          f"{out['meta']['place_count']} places from {len(files)} files")
    if missing:
        print('note: missing files skipped:', missing)


if __name__ == '__main__':
    main()
