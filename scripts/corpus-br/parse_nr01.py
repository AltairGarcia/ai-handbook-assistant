import re, sys
lines = open(sys.argv[1], encoding='utf-8', errors='replace').read().split('\n')
# body starts at the 2nd "1.4 Direitos e deveres", ends before "1.6 Da prestação" body (we keep 1.4, 1.5, 1.7)
starts = [i for i, l in enumerate(lines) if re.match(r'^\s*1\.4 Direitos e deveres', l)]
body = lines[starts[1]:]
out, cur, keep, seen = [], None, False, set()
noise = re.compile(r'^\s*(NR-?0?1\b.*|Redação dada.*|Entra em vigor.*|\d+\s*$|Portaria .*\d{4}\)?\s*$)')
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
for num, *txt in out:
    body = re.sub(r'\s+', ' ', ' '.join(txt)).strip()
    body = re.sub(r'(\w)- (\w)', r'\1\2', body)
    print(f'## NR-1 item {num}\n{body}\n')
