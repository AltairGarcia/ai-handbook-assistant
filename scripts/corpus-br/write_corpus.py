# Writes docs/corpus-br/*.md from the parsed sections: one "## " section per article / NR item,
# with the official source URL. Cleanup runs per section, so it can never cross a heading.
import re, sys
src, dst = sys.argv[1], sys.argv[2]
meta = {
 'lgpd': ('LGPD — Lei nº 13.709/2018 (arts. 1–22 e 37–52)', 'https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm'),
 'clt': ('CLT — Decreto-Lei nº 5.452/1943 (duração do trabalho, arts. 58–75; férias, arts. 129–145)', 'https://www.planalto.gov.br/ccivil_03/decreto-lei/del5452.htm'),
 'nr01': ('NR-1 — Disposições gerais e gerenciamento de riscos ocupacionais (itens 1.4, 1.5 e 1.7; redação vigente desde 26/05/2026)', 'https://www.gov.br/trabalho-e-emprego/pt-br/acesso-a-informacao/participacao-social/conselhos-e-orgaos-colegiados/comissao-tripartite-partitaria-permanente/normas-regulamentadora/normas-regulamentadoras-vigentes/nr-01-atualizada-2025-i-3.pdf'),
}
ANN = re.compile(r'\s*\((?:Redação dada|Incluíd[oa]|Vide|Vigência|Revogad[oa]|Acrescentad[oa]|Renumerad[oa]|Produção de efeito|Alterad[oa])[^()\n]{0,220}\)?', re.I)
for k, (title, url) in meta.items():
    t = open(f'{src}/{k}.md', encoding='utf-8').read()
    out = [f'# {title}', '', f'Fonte oficial: {url} (obtido em 08/12/2026). Texto de ato oficial, sem proteção de direito autoral (Lei nº 9.610/1998, art. 8º, IV). Trechos selecionados; anotações de alteração removidas.', '']
    for p in re.split(r'^## ', t, flags=re.M)[1:]:
        head, *body = p.split('\n')
        b = ' '.join(x.strip() for x in body if x.strip())
        b = re.sub(r'^-\s*', '', b)
        b = ANN.sub('', b)
        b = re.sub(r'\s*Vigência\s*$', '', b)
        b = re.sub(r'\s+', ' ', b).strip()
        if len(b) < 15: continue
        out += [f'## {head.strip()}', b, '']
    open(f'{dst}/{k}.md', 'w', encoding='utf-8').write('\n'.join(out))
