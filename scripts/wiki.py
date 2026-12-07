"""Wikipedia helpers. Usage:
  python3 -I wiki.py intros titles.json out.json     -> {title: intro text}
  python3 -I wiki.py full   titles.json outdir/      -> one .txt per article (full plain text)
  python3 -I wiki.py qids   titles.json out.json     -> {title: QID} (follows redirects)
  python3 -I wiki.py cats   titles.json out.json     -> {title: [categories]}"""
import json, urllib.error, os, re, sys, time, urllib.parse, urllib.request

UA = 'diaspora-globe-data-script/0.1 (educational dataset builder)'
API = 'https://en.wikipedia.org/w/api.php'

def call(params):
    params = {**params, 'format': 'json', 'formatversion': '2'}
    req = urllib.request.Request(API + '?' + urllib.parse.urlencode(params), headers={'User-Agent': UA})
    for attempt in range(6):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code != 429 or attempt == 5: raise
            wait = int(e.headers.get('Retry-After') or 0) or 5 * 2 ** attempt
            print(f'429, waiting {wait}s', file=sys.stderr); time.sleep(min(wait, 90))

mode, titles = sys.argv[1], json.load(open(sys.argv[2]))
out = {}
if mode in ('intros', 'qids', 'cats'):
    for i in range(0, len(titles), 20):
        chunk = titles[i:i + 20]
        p = {'action': 'query', 'titles': '|'.join(chunk), 'redirects': 1}
        if mode == 'intros':
            p.update(prop='extracts', exintro=1, explaintext=1, exlimit='max')
        elif mode == 'cats':
            p.update(prop='categories', clshow='!hidden', cllimit='max')
        else:
            p.update(prop='pageprops', ppprop='wikibase_item')
        d = call(p)['query']
        back = {}
        for r in d.get('normalized', []) + d.get('redirects', []):
            back[r['to']] = back.get(r['from'], r['from'])
        for pg in d.get('pages', []):
            src = back.get(pg['title'], pg['title'])
            if mode == 'intros':
                out[src] = pg.get('extract', '')
            elif mode == 'cats':
                out[src] = [c['title'][9:] for c in pg.get('categories', [])]
            else:
                out[src] = pg.get('pageprops', {}).get('wikibase_item')
        time.sleep(0.3)
    json.dump(out, open(sys.argv[3], 'w'), indent=1, ensure_ascii=False)
    print(mode, len(out))
else:
    os.makedirs(sys.argv[3], exist_ok=True)
    for t in titles:
        d = call({'action': 'query', 'titles': t, 'redirects': 1, 'prop': 'extracts', 'explaintext': 1})
        txt = d['query']['pages'][0].get('extract', '')
        open(os.path.join(sys.argv[3], re.sub(r'[^\w]+', '_', t) + '.txt'), 'w').write(txt)
        time.sleep(0.3)
    print('full', len(titles))
