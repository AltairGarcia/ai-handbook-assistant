#!/bin/bash
# Rebuilds docs/corpus-br/ from the official sources. Needs curl, python3 and pdftotext (poppler).
set -euo pipefail
cd "$(dirname "$0")/../.."
SRC=.corpus-src; TMP=$(mktemp -d); mkdir -p "$SRC"
[ -f "$SRC/lgpd.htm" ] || curl -sL -o "$SRC/lgpd.htm" https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm
[ -f "$SRC/clt.htm" ]  || curl -sL -o "$SRC/clt.htm"  https://www.planalto.gov.br/ccivil_03/decreto-lei/del5452.htm
[ -f "$SRC/nr01.pdf" ] || curl -sL -o "$SRC/nr01.pdf" https://www.gov.br/trabalho-e-emprego/pt-br/acesso-a-informacao/participacao-social/conselhos-e-orgaos-colegiados/comissao-tripartite-partitaria-permanente/normas-regulamentadora/normas-regulamentadoras-vigentes/nr-01-atualizada-2025-i-3.pdf
python3 -I scripts/corpus-br/parse_planalto.py "$SRC/lgpd.htm" "1-22,37-52" > "$TMP/lgpd.md"
python3 -I scripts/corpus-br/parse_planalto.py "$SRC/clt.htm" "58-75,129-145" > "$TMP/clt.md"
pdftotext -layout "$SRC/nr01.pdf" "$TMP/nr01.txt"
python3 -I scripts/corpus-br/parse_nr01.py "$TMP/nr01.txt" > "$TMP/nr01.md"
python3 -I scripts/corpus-br/write_corpus.py "$TMP" docs/corpus-br
echo "rebuilt: $(grep -c '^## ' docs/corpus-br/*.md | tr '\n' ' ')"
