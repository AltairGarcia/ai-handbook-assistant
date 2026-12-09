"""Planalto HTML (CLT, LGPD) -> "## Art. N" sections of clean text.

Reads the page as a tree of tags instead of regexing the raw HTML. Three things in the Planalto markup broke the
old regex pipeline:
  1. The ordinal sign is a superscript "o" (<sup>o</sup>, <sup><u>o</u></sup>): it came out as " o". Now "º".
  2. Amendment notes are links "(Redação dada pela Lei nº ...)". Some have no closing ")" inside the link (the
     page is malformed), so a text regex for "(...)" ate the real text up to the next parenthesis (CLT arts. 139,
     142, 143 lost whole sentences). Here a note is dropped as a link, together with the stray ")" after it.
  3. Superseded text is struck through: <strike>/<s>/<del> or a span with text-decoration:line-through.
A revoked provision keeps the official "(Revogado)" marker; only the note naming the amending law is dropped.
"""
import re, sys
from html.parser import HTMLParser

src, keep = sys.argv[1], sys.argv[2]  # keep like "1-22,37-52"
raw = open(src, 'rb').read()
for enc in ('utf-8', 'cp1252', 'latin-1'):
    try: t = raw.decode(enc); break
    except UnicodeDecodeError: pass

t = re.sub(r'(?is)<sup>\s*(?:<u>)?\s*o\s*(?:</u>)?\s*</sup>', 'º', t)

NOTE = re.compile(
    r'^\(?\s*(?:Reda[çc][ãa]o|Inclu[ií]d|Incuíd|Vide\b|Vig[eê]ncia|Revogad[oa]\s+\S|Acrescentad|Renumerad|Produ[çc][ãa]o|Alterad|'
    r'Par[áa]grafo\s+(?:inclu|único)|Inciso\s+inclu|Al[ií]nea\s+inclu|Suprimid|Restaurad|Restabelecid|Extint|Convertid|Promulga|'
    r'Regulamento)', re.I)
BLOCK = {'p', 'div', 'br', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'tr', 'table', 'blockquote', 'center', 'hr'}
VOID = {'br', 'hr', 'img', 'meta', 'link', 'input', 'col', 'area', 'base', 'wbr'}
STRIKE = {'strike', 's', 'del'}

class P(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack, self.out, self.anchor = [], [], None
        self.eat_paren = False  # a dropped note had no ")" inside its link: eat the one right after it
        self.dropped = []
    def struck(self): return any(s for _, s in self.stack)
    def hidden(self): return any(n in ('script', 'style') for n, _ in self.stack)
    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag in BLOCK: self.out.append('\n')
        if tag in VOID: return
        s = tag in STRIKE or 'line-through' in (a.get('style') or '').replace(' ', '')
        self.stack.append((tag, s))
        if tag == 'a' and a.get('href') is not None and self.anchor is None: self.anchor = []
    def handle_startendtag(self, tag, attrs):
        if tag in BLOCK: self.out.append('\n')
    def handle_endtag(self, tag):
        if tag in BLOCK: self.out.append('\n')
        if tag in VOID or tag not in [n for n, _ in self.stack]: return
        while self.stack:
            n, _ = self.stack.pop()
            if n == tag: break
        if tag == 'a' and self.anchor is not None:
            parts, self.anchor = self.anchor, None
            raw_a = ''.join(d for d, struck in parts)
            text = re.sub(r'\s+', ' ', raw_a.replace('\xa0', ' ')).strip()
            if NOTE.match(text):
                self.dropped.append(text)
                self.eat_paren = text.startswith('(') and text.count('(') > text.count(')')
            else:  # link text that is real law text (e.g. "art. 132 desta Consolidação"); a struck span INSIDE the link counts
                self.out.append(''.join(d for d, struck in parts if not struck))
    def handle_data(self, d):
        if self.anchor is not None:
            self.anchor.append((d, self.struck() or self.hidden())); return
        if self.eat_paren:
            if not d.strip('\xa0 \t\r\n'): return
            self.eat_paren = False
            d = re.sub(r'^[\xa0 \t\r\n]*\)', '', d, count=1)
        if not self.struck() and not self.hidden(): self.out.append(d)

p = P(); p.feed(t); p.close()
text = ''.join(p.out).replace('\xa0', ' ')
# ("(VETADO)" is likewise the official marker of a vetoed provision, not a note, and stays)
# notes that are plain text, not links (balanced only; "(Revogado)" alone is real text and stays)
text = re.sub(r'\((?:Redação dada|Incluíd[oa]|Vide|Vigência|Revogad[oa]\s+[^()\n]+|Acrescentad[oa]|Renumerad[oa])[^()\n]{0,200}\)', '', text)
lines = [re.sub(r'[ \t]+', ' ', l).strip() for l in text.split('\n')]
lines = [l for l in lines if l]
ranges = []
for part in keep.split(','):
    a, b = part.split('-'); ranges.append((int(a), int(b)))
arts, cur = {}, None
for l in lines:
    m = re.match(r'^Art\.\s*(\d+)(?:º|o|°)?(?:-([A-Z]))?\.?\s*(.*)$', l)
    if m:
        n = int(m.group(1)); suf = m.group(2) or ''
        key = f'{n}{("-" + suf) if suf else ""}'
        cur = key if any(a <= n <= b for a, b in ranges) and key not in arts else None
        if cur: arts[cur] = [m.group(3)]
        continue
    if cur:
        if re.match(r'^(CAPÍTULO|Seção|SEÇÃO|TÍTULO|Brasília,)', l): cur = None; continue
        arts[cur].append(l)
for k, v in arts.items():
    body = ' '.join(x for x in v if x).strip()
    body = re.sub(r'\s+', ' ', body)
    print(f'## Art. {k}\n{body}\n')
