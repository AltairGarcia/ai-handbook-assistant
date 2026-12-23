# Pergunte à lei

**IA que responde dúvidas de trabalho só com trechos da CLT, da LGPD e da NR-1, mostra o artigo de onde tirou e diz quando a resposta não está lá.**

[Testar a versão 2](https://altairgarcia.github.io/ai-handbook-assistant/v2/) · [Decisões](docs/decisoes.md) · [Resultado completo](evals/results/2026-12-23-v1-v2-real-run.txt) · [Histórico e versão 1](docs/README-historico.md)

*English: a Q&A assistant over Brazilian labor and privacy law that answers only from retrieved articles, checks every cited article in code, and declines when the law text has no answer. On 50 held-out questions published before the run, v2 cited the right article in 30 of 39, against 15 for v1.*

## Resultado

50 perguntas novas, em linguagem do dia a dia, publicadas com as regras antes de rodar. Uma rodada, em 23/12/2026, com as duas versões pela API.

| | Versão 1 | Versão 2 |
|---|---|---|
| Respondeu com o artigo certo (39 com resposta) | 15 | **30** |
| Respondeu com o artigo errado | 8 | **2** |
| Disse que não sabia, mas a resposta existia | 16 | 7 |
| Recusou o que não está nos trechos (11 sem resposta) | 10 | **11** |

Só a versão 2 acertou em 17 perguntas; só a versão 1, em 2 (McNemar exato, p = 0,0007). O acerto da versão 2 fica entre 62% e 87% (intervalo de 95%). As versões diferem na busca, no texto da lei, no prompt e no formato da resposta: a comparação é entre as versões inteiras. Metade das respostas saiu em até 2,8 s, sem contar o vetor da pergunta, a US$ 0,012 em média.

Depois da rodada, a única mudança que mexe em resposta foi o filtro de fora do assunto. Ele não barra nenhuma das 39.

## O caminho de uma pergunta

```mermaid
flowchart LR
  P[Pergunta] --> G{Pedido perigoso?}
  G -- sim --> X[Barrada pelo código]
  G -- não --> L{Cabe no limite do dia?}
  L -- não --> Y[Aviso de limite]
  L -- sim --> B[Busca por sentido: 3 trechos]
  B --> F{Perto do assunto?}
  F -- não --> Z[Fora dos documentos]
  F -- sim --> M[A IA responde só com os 3 trechos]
  M --> C{Citou só o que a busca trouxe?}
  C -- sim --> S[Resposta com selo]
  C -- não --> R[Resposta retirada]
```

O selo garante que o artigo citado veio da busca. **Ele não garante que a frase está certa.**

## O que acontece no ar

Desde 23/12/2026 o servidor soma, por dia: como cada pergunta terminou, quanto demorou (com a busca), quanto custou e quantas vezes a busca por sentido falhou. A página conta isso em um parágrafo, e as somas são públicas: [`/v2/numeros`](https://ai-handbook-live-v2.altair-pessoal.workers.dev/v2/numeros). O servidor não guarda o texto de nenhuma pergunta: [um teste](live-v2/test/numeros.test.js) passa por oito desfechos, olha tudo o que foi gravado e falha se achar.

O que as somas não mostram: resposta errada com citação válida conta como respondida. Barradas e paradas no limite param de somar em 1.000 por dia, para ninguém gastar a cota do servidor repetindo pedido.

## Por onde ler o código

| Arquivo | O que faz |
|---|---|
| [`live-v2/src/app.js`](live-v2/src/app.js) | o caminho acima, na ordem, com limites e custo |
| [`live-v2/src/busca.js`](live-v2/src/busca.js) | a busca em uso, em um só ponto de troca |
| [`live-v2/src/modelo.js`](live-v2/src/modelo.js) | a IA em uso, também em um só ponto de troca: nome, preço, pedido e leitura da resposta |
| [`live-v2/src/saida.js`](live-v2/src/saida.js) | o formato fixo da resposta e a conferência da citação |
| [`live-v2/src/limites.js`](live-v2/src/limites.js) | teto de gasto por dia, perguntas por visitante e as somas do dia |
| [`evals/v2-real-run.js`](evals/v2-real-run.js) | a medição, com o código dos dois servidores |
| [`live-v2/test/`](live-v2/test/) | testes do servidor, inclusive os dos ataques que já funcionaram |

## Rodar

Precisa de Node 22.15 ou mais novo.

```bash
npm test                          # todos os testes do repositório, sem chamar a IA
npm run eval:br                   # mede a busca nas 40 perguntas antigas, sem chamar a IA
node evals/v2-busca-eval.js       # compara 5 formas de buscar, com os vetores salvos
```

A medição com a IA real pede chave própria: `cd live-v2 && npm ci`, e depois o comando no topo de `evals/v2-real-run.js`.

## O que falta

- **Uma pessoa conferir as respostas:** se cada frase está na lei e se nenhuma condição importante ficou de fora.
- **Constância:** foi uma rodada só. Não medi se repetir dá o mesmo resultado.
- **Aviso quando algo piora:** o servidor soma os números, mas ninguém é avisado se eles mudarem.
- **A busca ainda perde artigos:** em 8 dos 9 erros, o artigo certo não estava entre os 3 trechos.
- **É um protótipo.** Não tem login, histórico nem envio de documentos.

## Quem fez

Altair Garcia. O código foi escrito pelo Claude Code sob a minha direção; não escrevi à mão. Eu especifiquei, aprovei e mandei publicar cada mudança. Outras sessões de IA atacaram o servidor e conferiram os números.
