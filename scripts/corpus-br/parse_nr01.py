import re, sys
lines = open(sys.argv[1], encoding='utf-8', errors='replace').read().split('\n')
# body starts at the 2nd "1.4 Direitos e deveres", ends before "1.6 Da prestação" body (we keep 1.4, 1.5, 1.7)
starts = [i for i, l in enumerate(lines) if re.match(r'^\s*1\.4 Direitos e deveres', l)]
body = lines[starts[1]:]
out, cur, keep, seen = [], None, False, set()
# Not noise: a line "Portaria ... 2022)" is the second half of a note that breaks across lines; dropping it left the note
# unclosed and write_corpus ate the next ")" (the "a)" label of item 1.4.1.1). The whole note is removed there instead.
noise = re.compile(r'^\s*(NR-?0?1\b.*|Redação dada.*|Entra em vigor.*|Este texto não substitui o publicado no DOU.*|\d+\s*$)')
for l in body:
    s = l.strip()
    if not s or noise.match(s): continue
    if re.match(r'^1\.8\b', s): break
    m = re.match(r'^(1\.[4-7](?:\.\d+){1,2})\s+(.*)$', s)
    if m and (m.group(1) in seen or m.group(2)[:1].islower()) and keep and cur is not None:
        cur.append(s); continue
    if m:
        num = m.group(1); seen.add(num)
        keep = not num.startswith('1.6')
        if keep:
            cur = [num, m.group(2)]; out.append(cur)
        continue
    m2 = re.match(r'^(1\.[4-7])\s+(.*)$', s)
    if m2: keep = m2.group(1) != '1.6'; cur = None; continue
    if keep and cur is not None: cur.append(s)
# Heading-only items ("1.5.3 Responsabilidades", whose text is in 1.5.3.1, 1.5.3.2 ...) are not answers: as their own
# section they only compete in the search with a few words. The heading goes in front of the first sub-item instead.
items = [(num, re.sub(r'\s+', ' ', ' '.join(txt)).strip()) for num, *txt in out]
pending = None
for i, (num, body) in enumerate(items):
    child = i + 1 < len(items) and items[i + 1][0].startswith(num + '.')
    if child and len(body.split()) <= 12 and not re.search(r'[.:;]$', body):
        pending = body if pending is None else f'{pending} - {body}'
        continue
    if pending: body, pending = f'{pending}: {body}', None
    # PDF line breaks: "informa- ção" -> "informação", but "NR- 16" is "NR-16" (an abbreviation, not a hyphenated word)
    body = re.sub(r'(\w+)- (\w)', lambda m: f'{m.group(1)}-{m.group(2)}' if m.group(1).isupper() else m.group(1) + m.group(2), body)
    print(f'## NR-1 item {num}\n{body}\n')
