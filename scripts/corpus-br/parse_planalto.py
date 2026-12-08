import re, html, sys
src, keep = sys.argv[1], sys.argv[2]  # keep like "1-22,37-52"
raw = open(src, 'rb').read()
for enc in ('utf-8', 'cp1252', 'latin-1'):
    try: t = raw.decode(enc); break
    except UnicodeDecodeError: pass
t = re.sub(r'(?is)<(strike|s|del)\b.*?</\1>', ' ', t)          # revoked text
t = re.sub(r'(?is)<script.*?</script>|<style.*?</style>', ' ', t)
t = re.sub(r'(?i)<br\s*/?>|</p>|</div>|</h\d>', '\n', t)
t = html.unescape(re.sub(r'<[^>]+>', ' ', t))
t = t.replace('\xa0', ' ')
t = re.sub(r'\((?:Redação dada|Incluído|Incluída|Vide|Vigência|Revogado|Acrescentado|Renumerado)[^)\n]{0,200}\)', '', t)
lines = [re.sub(r'[ \t]+', ' ', l).strip() for l in t.split('\n')]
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
