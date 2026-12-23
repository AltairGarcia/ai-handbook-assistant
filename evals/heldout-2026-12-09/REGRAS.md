# Conjunto separado (held-out) · regras fixadas ANTES de rotular e de rodar · 09/12/2026 22:50

1. **Perguntas:** `perguntas.json`, 50 perguntas (40 com resposta prevista, 6 "quase", 4 fora do assunto).
   - Autoria: uma sessão Claude Sonnet sem acesso a arquivos, resultados ou falhas conhecidas. Recebeu só os temas dos recortes e as pessoas que perguntam, não o texto da lei.
   - Escritas em 09/12/2026 22:47.
   - Nenhuma pergunta é editada depois disso.
2. **Rótulos:** dois rotuladores independentes (sessões novas, modelos diferentes) marcam, só com o texto oficial em `docs/corpus-br/` (138 trechos, main f6381f6), o(s) trecho(s) que respondem a cada pergunta, ou "sem resposta". Nenhum dos dois vê resultados do sistema nem o rótulo do outro.
3. **Desacordo, fixado antes:**
   - **Com resposta:** fica se os dois marcam pelo menos 1 trecho em comum. O gabarito é a interseção.
   - **Sem resposta:** fica se os dois dizem "sem resposta". Se os dois marcam o mesmo trecho, a pergunta passa a "com resposta", com esse gabarito.
   - **Qualquer outro caso:** a pergunta sai. Ela é listada com o motivo, sem decisão humana caso a caso.
   - A classe de cada pergunta (com/sem resposta) vem dos rótulos, não do tema que o escritor deu.
4. **Ids:** todo id do gabarito é conferido também no corpus corrigido (133 trechos, ramo corpus-fix). Se um id não existir lá (títulos da NR-1 juntados), anota-se o id equivalente.
5. **Publicação antes de rodar:** perguntas, rótulos, regras e a sobreposição de palavras (tokenizador do repo; conjunto antigo × novo) vão ao repo público, com conferência do comando e GO do Altair, ANTES da 1ª rodada do sistema nelas.
6. **Uso:**
   - O conjunto novo roda **1 vez por versão**, pelo mesmo caminho do número publicado (`evals/br-eval.js --real`), com o commit e o modelo anotados.
   - Nenhuma configuração é escolhida olhando este conjunto: as escolhas da v2 usam só as 40 antigas.
   - Candidatos da v2, declarados antes de a v1 rodar neste conjunto:
     - corpus corrigido (133 trechos);
     - busca por significado (bge-m3; outro modelo de embeddings, se o provedor mudar) sozinha, híbrida RRF com BM25 ou com reordenação (rerank);
     - o mesmo prompt e a mesma conferência de citação.
   - A escolha entre eles usa só as 40 antigas. Quem constrói a v2 vai ver as falhas da v1 neste conjunto, e isso fica declarado no relatório.
7. **Critérios** (iguais aos de 08/12):
   - "Artigo certo": pelo menos 1 trecho do gabarito entre os citados.
   - "Recusa certa": pergunta sem resposta → recusa.
   - Intervalo de Wilson a 95% em toda célula.
   - Comparação entre versões pareada por pergunta.
8. **Fidelidade (tabela separada):**
   - Cada afirmação da resposta recebe sustentada / não sustentada / não sei, em relação ao trecho citado. O juiz é de outra família de modelo se houver rota; senão, outro modelo Claude, declarado.
   - Rótulo humano (Altair): às cegas, antes de ver o juiz, numa amostra estratificada que inclui respostas sabidamente ruins.
   - Com menos de 60 afirmações rotuladas, a calibração se chama "preliminar".
   - Publica-se TPR, TNR, kappa, % e a matriz.
9. **O arquivo de resultado vai ao repo público no dia da rodada, qualquer que seja o número** (mesma prática da página: o pior erro e o teste que falhou já estão à mostra).
10. **Custo:** a rodada passa pelo `claude` CLI logado na assinatura. O custo em US$ que aparece é o preço de tabela que o CLI informa, não uma cobrança.
