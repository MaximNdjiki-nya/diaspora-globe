"""Fetch birthplace (P19) + its coords (P625), dates, gender, notable works (P800) and enwiki
title for a list of QIDs via the Wikidata wbgetentities API (SPARQL is rate-limited).
Usage: python3 -I wikidata.py in.json out.json   (in.json: list of QIDs)"""
import json, urllib.error, sys, time, urllib.parse, urllib.request

UA = 'diaspora-globe-data-script/0.1 (educational dataset builder)'
API = 'https://www.wikidata.org/w/api.php'

def get(ids, props='labels|descriptions|claims|sitelinks'):
    out = {}
    ids = list(dict.fromkeys(ids))
    for i in range(0, len(ids), 50):
        q = {'action': 'wbgetentities', 'ids': '|'.join(ids[i:i + 50]), 'props': props,
             'languages': 'en', 'sitefilter': 'enwiki', 'format': 'json'}
        req = urllib.request.Request(API + '?' + urllib.parse.urlencode(q), headers={'User-Agent': UA})
        for attempt in range(6):
            try:
                with urllib.request.urlopen(req, timeout=60) as r:
                    out.update(json.load(r).get('entities', {}))
                break
            except urllib.error.HTTPError as e:
                if e.code != 429 or attempt == 5: raise
                time.sleep(min(90, int(e.headers.get('Retry-After') or 0) or 5 * 2 ** attempt))
        time.sleep(0.5)
    return out

def vals(e, p):
    return [c['mainsnak'].get('datavalue', {}).get('value') for c in e.get('claims', {}).get(p, [])
            if c['mainsnak'].get('snaktype') == 'value']

def label(e):
    return e.get('labels', {}).get('en', {}).get('value')

def year(t):
    if not t: return None
    s = t['time']
    return ('-' if s.startswith('-') else '') + s[1:5]

if __name__ == '__main__':
    qids = json.load(open(sys.argv[1]))
    people = get(qids)
    refs = set()
    for e in people.values():
        for p in ('P19', 'P21', 'P800', 'P27'):
            refs.update(v['id'] for v in vals(e, p) if isinstance(v, dict) and 'id' in v)
    linked = get(list(refs), 'labels|claims')
    countries = set()
    for e in linked.values():
        countries.update(v['id'] for v in vals(e, 'P17') if isinstance(v, dict))
    linked.update(get([c for c in countries if c not in linked], 'labels'))
    out = {}
    for q, e in people.items():
        if 'missing' in e: continue
        bps = []
        for v in vals(e, 'P19'):
            b = linked.get(v['id'], {})
            co = (vals(b, 'P625') or [None])[0]
            ctry = [label(linked.get(c['id'], {})) for c in vals(b, 'P17')]
            bps.append({'qid': v['id'], 'label': label(b), 'country': ctry[-1] if ctry else None,
                        'lat': round(co['latitude'], 2) if co else None, 'lng': round(co['longitude'], 2) if co else None})
        out[q] = {
            'qid': q, 'label': label(e), 'desc': e.get('descriptions', {}).get('en', {}).get('value'),
            'gender': [label(linked.get(v['id'], {})) for v in vals(e, 'P21')],
            'birth': year((vals(e, 'P569') or [None])[0]), 'death': year((vals(e, 'P570') or [None])[0]),
            'citizenship': [label(linked.get(v['id'], {})) for v in vals(e, 'P27')],
            'birthplaces': bps,
            'works': [label(linked.get(v['id'], {})) for v in vals(e, 'P800')],
            'enwiki': e.get('sitelinks', {}).get('enwiki', {}).get('title'),
        }
    json.dump(out, open(sys.argv[2], 'w'), indent=1, ensure_ascii=False)
    print('fetched', len(out), 'of', len(qids))
