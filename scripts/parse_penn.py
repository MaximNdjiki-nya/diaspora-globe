"""Parse a Penn 'Celebration of Women Writers' _generate page into a list of entries.
Usage: python3 -I parse_penn.py page.html out.json"""
import json, re, sys
from html.parser import HTMLParser

class P(HTMLParser):
    def __init__(self):
        super().__init__()
        self.depth = 0          # <ul> depth
        self.entries = []
        self.cur = None         # current top-level entry
        self.text = []          # text of current top-level li (outside nested ul)
        self.in_cite = False
        self.book = None
        self.in_li = 0
    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == 'ul':
            self.depth += 1
        elif tag == 'li':
            if self.depth == 1:
                self.cur = {'raw': '', 'links': [], 'books': []}
                self.text = []
                self.entries.append(self.cur)
            elif self.depth >= 2 and self.cur is not None:
                self.book = {'title': '', 'raw': ''}
                self.cur['books'].append(self.book)
        elif tag == 'a' and self.cur is not None and self.depth == 1:
            self.cur['links'].append(a.get('href', ''))
        elif tag == 'cite':
            self.in_cite = True
    def handle_endtag(self, tag):
        if tag == 'ul':
            self.depth -= 1
        elif tag == 'cite':
            self.in_cite = False
        elif tag == 'li':
            if self.depth == 1 and self.cur is not None:
                self.cur['raw'] = re.sub(r'\s+', ' ', ''.join(self.text)).strip()
            elif self.depth >= 2:
                self.book = None
    def handle_data(self, d):
        if self.cur is None:
            return
        if self.depth == 1:
            self.text.append(d)
        elif self.book is not None:
            self.book['raw'] += d
            if self.in_cite:
                self.book['title'] += d

p = P()
p.feed(open(sys.argv[1], encoding='utf-8', errors='replace').read())
out = []
for e in p.entries:
    raw = e['raw']
    name = raw.split(' (')[0].split(' [aka')[0].split(' ;')[0].strip()
    qid = next((re.search(r'(Q\d+)', l).group(1) for l in e['links'] if 'wikidata.org' in l), None)
    wp = next((l for l in e['links'] if 'wikipedia.org/wiki/' in l), None)
    out.append({'name': name, 'raw': raw, 'qid': qid, 'wikipedia': wp,
                'books': [re.sub(r'\s+', ' ', b['title']).strip() for b in e['books'] if b['title'].strip()]})
json.dump(out, open(sys.argv[2], 'w'), indent=1, ensure_ascii=False)
print('entries:', len(out))
print('first:', out[0]['name'], '| last:', out[-1]['name'])
