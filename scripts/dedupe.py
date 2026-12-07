"""De-duplication rules shared by every source build and merge.py.

Authors are duplicates if:
  * Wikidata QIDs match, or
  * normalized full names are >= 0.88 similar (difflib ratio), or
  * surnames match and first names are >= 0.8 similar, or one first name is just an initial.
Titles are duplicates if normalized titles are >= 0.9 similar.
"""
import difflib, json, os, re, unicodedata

DATA = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data')
ARTICLES = {'the', 'a', 'an', 'le', 'la', 'les'}

def normalize(s: str) -> str:
    s = unicodedata.normalize('NFD', s)
    s = ''.join(c for c in s if unicodedata.category(c) != 'Mn').lower()
    s = re.sub(r'\([^)]*\)', ' ', s)            # anything in parentheses
    s = re.sub(r"[^\w\s]", ' ', s)              # punctuation
    return ' '.join(w for w in s.split() if w not in ARTICLES)

def split_name(n: str):
    w = normalize(n).split()
    return (w[0] if w else '', w[-1] if w else '')

def same_author(a: str, b: str) -> bool:
    na, nb = normalize(a), normalize(b)
    if difflib.SequenceMatcher(None, na, nb).ratio() >= 0.88:
        return True
    (fa, la), (fb, lb) = split_name(a), split_name(b)
    if la and la == lb and fa and fb and na.split() != [la] and nb.split() != [lb]:
        if len(fa) == 1 or len(fb) == 1:
            return fa[0] == fb[0]
        return difflib.SequenceMatcher(None, fa, fb).ratio() >= 0.8
    return False

def same_title(a: str, b: str) -> bool:
    return difflib.SequenceMatcher(None, normalize(a), normalize(b)).ratio() >= 0.9

class Index:
    """Everything already recorded, across all existing files."""
    def __init__(self, files):
        self.authors = []   # (name, qid, file)
        self.titles = []    # (title, author name, file)
        master_qids = {}
        p = os.path.join(DATA, '_master_qids.json')
        if os.path.exists(p):
            master_qids = json.load(open(p))
        for f in files:
            d = json.load(open(os.path.join(DATA, f)))
            for a in d['authors']:
                qid = a.get('wikidata') or (master_qids.get(a['name']) if f == 'black_women_writers.json' else None)
                self.authors.append((a['name'], qid, f))
                for w in a['works']:
                    self.titles.append((w['title'], a['name'], f))

    def author(self, name, qid=None):
        for n, q, f in self.authors:
            if (qid and q and qid == q) or same_author(name, n):
                return n, f
        return None

    def title(self, t):
        for x, a, f in self.titles:
            if same_title(t, x):
                return x, a, f
        return None

    def add(self, file, authors):
        for a in authors:
            self.authors.append((a['name'], a.get('wikidata'), file))
            for w in a['works']:
                self.titles.append((w['title'], a['name'], file))
