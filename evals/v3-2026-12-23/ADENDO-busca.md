# Adendo · melhorar a busca antes da rodada paga · 23/12/2026

**O que eu já vi nas 110 novas:** depois de fechar o gabarito, só a contagem da busca atual: artigo certo entre os 3 primeiros em 40 de 68, entre os 5 em 45, entre os 10 em 51 (com a Constituição). Vi também que 3 das com resposta seriam barradas pelo corte de fora do assunto (K036, K039, K088). Isso mostrou que 5 trechos não bastam. Nenhuma resposta da IA foi gerada.

**O que vou testar:** a pessoa fala "botina" e a lei diz "equipamento de proteção". Para cada trecho, uma sessão de IA que só vê aquele texto escreve 8 perguntas que uma pessoa comum faria e que o trecho responde. Elas entram só na busca, geradas uma vez. A IA que responde continua lendo só a lei.

**Como escolho:** só nas perguntas já usadas (30 + 39 com resposta, 21 sem). As 110 novas não entram na escolha.
- Candidatas: `lei` (hoje) · `media` = vetor da lei somado à média das perguntas, peso 0,3, 0,5 ou 0,7 · `max` = maior semelhança entre a lei e cada pergunta.
- Ganha a que tiver mais artigos certos entre os 5 primeiros nas 69. Empate: maior MRR; depois, a mais simples (`lei`, `media`, `max`).
- Só troca se ganhar pelo menos 2 perguntas de `lei`.
- O corte de fora do assunto é refeito com a busca escolhida: o meio do caminho entre a pergunta fora do assunto mais parecida (sem contar a do refeitório, N08) e a com resposta menos parecida, nas antigas. Se as duas se cruzarem, o corte fica logo abaixo da com resposta menos parecida: melhor a IA recusar do que o código barrar pergunta boa.

**Depois da escolha:** a busca escolhida entra no sistema `v3`. `v3k3` sai da lista e entra `v3lei` = 5 trechos com a busca de hoje, para separar o efeito das perguntas geradas. A regra 6 não muda.

---

## Resultado da escolha (gravado antes da rodada com a IA)

Nas 69 antigas com resposta: `lei` 66 no top 5, MRR 0,784 · **`media 0,5` 68, MRR 0,865** · `media 0,3` 67 · `media 0,7` 67 · `max` 66. Pela regra, fica `media 0,5`. Corte de fora do assunto: 0,575. Saída: `evals/results/2026-12-23-v3-busca-escolha.txt`.

Depois da escolha gravada (commit 145f287), a contagem nas 110 novas: artigo certo no top 5 em 62 de 68, contra 45 com a busca de hoje; no top 3, 60 contra 40. Duas com resposta seriam barradas pelo corte (K036 e K039). Nada foi mudado depois de ver isto.

**O que pode estar inflando o ganho:** as 110 perguntas e as perguntas por trecho foram escritas por sessões diferentes, que não viram uma à outra, mas do mesmo modelo de IA (Claude Sonnet). Perguntas de pessoas de verdade podem se parecer menos.

**Um visitante passa a ter 15 perguntas por dia, não 18:** com 5 trechos, o pior custo por pergunta sobe de US$ 0,0503 para US$ 0,06, e o teto continua US$ 1 por dia.
