# Pergunte à lei

**IA que responde dúvidas de trabalho só com trechos da CLT, da Constituição, da LGPD e da NR-1, mostra o artigo de onde tirou e diz quando a resposta não está lá.**

[Testar](https://altairgarcia.github.io/ai-handbook-assistant/) · [Decisões](docs/decisoes.md) · [Resultado completo](evals/v3-2026-12-23/RESULTADO.md) · [Histórico e versão 1](docs/README-historico.md)

*English: a Q&A assistant over Brazilian labor and privacy law that answers only from retrieved articles, checks every cited article in code, and is built to decline when the law text has no answer (34 of 38 in the test). On 110 new questions published before the run, version 3 cited the right article in 59 of 68, against 38 for version 2. It missed its own refusal rule by one question and was published as a stated exception.*

## Resultado

110 perguntas novas, em linguagem do dia a dia, publicadas com as [regras](evals/v3-2026-12-23/REGRAS.md) antes de rodar. Uma rodada, em 23/12/2026, com as duas versões pela API. Em 68 a resposta está nos textos, em 38 não está, e 4 saíram porque os dois gabaritos não concordaram.

| | Versão 2 | Versão 3, no ar |
|---|---|---|
| Respondeu com o artigo certo (68 com resposta) | 38 | **59** |
| Respondeu com o artigo errado | 7 | **4** |
| Disse que não sabia, mas a resposta existia | 23 | **5** |
| Recusou o que não está nos trechos (38 sem resposta) | **36** | 34 |
| Metade das respostas em até | 2,8 s | 3,9 s |
| Custo médio | US$ 0,012 | US$ 0,017 |

Só a versão 3 acertou em 22 perguntas; só a versão 2, em 1 (McNemar exato, p < 0,0001). O acerto da versão 3 fica entre 77% e 93% (intervalo de 95%). O tempo não inclui o vetor da pergunta.

**O que mudou:** a IA recebe 5 trechos, não 3; entraram 7 trechos do art. 7º da Constituição, com a Emenda 141/2026; e a busca compara a pergunta também com perguntas de gente comum, escritas para cada trecho. Com os 5 trechos e a Constituição, mas a busca antiga, foram 44 acertos. O resto do ganho veio da busca.

**Vi uma parte antes:** mudei a busca depois de contar que a antiga só punha o artigo certo entre os 5 primeiros em 45 das 68 novas. A nova foi escolhida só nas perguntas antigas, com a [regra gravada antes](evals/v3-2026-12-23/ADENDO-busca.md). Nenhuma resposta da IA tinha sido gerada.

**O que pode estar inflando o ganho:** as perguntas do teste e as que ensinam a busca vieram do mesmo modelo de IA, em sessões separadas. E a versão 3 cita mais artigos por resposta (2,3 contra 1,6), o que aumenta a chance de acertar.

### Reprovou em uma regra, e está no ar

A [regra 6](evals/v3-2026-12-23/REGRAS.md), escrita antes, só deixava a versão 3 ir ao ar se ela recusasse no máximo 1 a menos que a versão 2. Ela recusou 2 a menos. Publiquei como exceção, por três motivos:

- a versão 2 respondia sobre folga e jornada pela lei antiga;
- são 21 acertos a mais contra 2 recusas a menos;
- nas 4 que ela devia ter recusado, a própria resposta diz que as fontes não tratam daquilo. A página troca o selo dessas por "Resposta parcial".

A regra e o resultado ficam como estavam. A exceção é a [decisão 16](docs/decisoes.md).

## Antes da versão 3: repetição e modelos mais baratos

Esta parte é da versão 2, em outra prova: as [50 perguntas de 09/12](evals/br-heldout-cases.json), 39 delas com resposta. Não dá para comparar com a tabela de cima. Nela, a versão 1 acertou 15 e a versão 2, 30 ([resultado](evals/results/2026-12-23-v1-v2-real-run.txt)).

| | Artigo certo (39) | Artigo errado | Recusou (11) | Metade em até | Custo médio |
|---|---|---|---|---|---|
| Claude Opus 5.5, rodada 1 | 30 | 2 | 11 | 2,8 s | US$ 0,0121 |
| Rodada 2 | 30 | 2 | 10 | | |
| Rodada 3 | 30 | 2 | 10 | | |
| Claude Sonnet 5.6 | 30 | 1 | 11 | 2,8 s | US$ 0,0069 |
| Claude Haiku 5.5 | 30 | 1 | 11 | 1,5 s | US$ 0,00034 |

- **Constância:** as 39 com resposta terminaram igual nas três rodadas. Uma das 11 sem resposta deixou de ser recusada na segunda e na terceira.
- **Outros modelos:** os três acertam as mesmas 30. O artigo certo só estava entre os 3 trechos em 31 das 39. Foi isso que mostrou que o caminho era a busca, não o modelo.
- **O que isto não diz:** se as frases do modelo barato são tão boas. A conta olha o artigo citado, não o texto. Por isso o modelo no ar não mudou.
- **A versão 3 rodou uma vez só.** Não repeti nem testei outros modelos nela.

[Regras](evals/heldout-2026-12-09/ADENDO-2-2026-12-23.md) publicadas antes. Custo pela [tabela oficial](https://platform.claude.com/docs/en/about-claude/pricing) de 23/12/2026, com os tokens de cada resposta. Dados: [constância](evals/results/2026-12-23-constancia.txt), [modelos](evals/results/2026-12-23-modelos.txt). No arquivo dos modelos, o campo `usd` usa o preço do modelo do ar mais 25%; vale o campo `tokens`.

## O caminho de uma pergunta

```mermaid
flowchart LR
  P[Pergunta] --> G{Pedido perigoso?}
  G -- sim --> X[Barrada pelo código]
  G -- não --> L{Cabe no limite do dia?}
  L -- não --> Y[Aviso de limite]
  L -- sim --> B[Busca por sentido: 5 trechos]
  B --> F{Perto do assunto?}
  F -- não --> Z[Fora dos documentos]
  F -- sim --> M[A IA responde só com os 5 trechos]
  M --> C{Citou só o que a busca trouxe?}
  C -- sim --> D{Ela mesma avisa que falta algo?}
  D -- não --> S[Resposta com selo]
  D -- sim --> T[Resposta parcial]
  C -- não --> R[Resposta retirada]
```

O selo garante que o artigo citado veio da busca. **Ele não garante que a frase está certa.** O aviso de "Resposta parcial" é da página: [uma regra em código](pagina/resposta.js) procura frases como "as fontes não informam". Nas 67 respostas gravadas ela pega 21: as 4 que deviam ser recusa, as 4 com artigo errado e 13 certas com ressalva. A regra foi ajustada lendo essas mesmas respostas, então este não é um teste dela.

## O que acontece no ar

Desde 23/12/2026 o servidor soma, por dia: como cada pergunta terminou, quanto demorou (com a busca), quanto custou e quantas vezes a busca por sentido falhou. A página conta isso em um parágrafo, e as somas são públicas: [`/v2/numeros`](https://ai-handbook-live-v2.altair-pessoal.workers.dev/v2/numeros). O servidor não guarda o texto de nenhuma pergunta: [um teste](live-v2/test/numeros.test.js) passa por oito desfechos, olha tudo o que foi gravado e falha se achar.

O que as somas não mostram: a versão 2 e a 3 entram na mesma conta de 23/12, e resposta errada ou parcial com citação válida conta como respondida. Barradas e paradas no limite param de somar em 1.000 por dia, para ninguém gastar a cota do servidor repetindo pedido.

## Por onde ler o código

| Arquivo | O que faz |
|---|---|
| [`live-v2/src/app.js`](live-v2/src/app.js) | o caminho acima, na ordem, com limites e custo |
| [`live-v2/src/busca.js`](live-v2/src/busca.js) | a busca em uso, em um só ponto de troca |
| [`live-v2/src/modelo.js`](live-v2/src/modelo.js) | a IA em uso, também em um só ponto de troca: nome, preço, pedido e leitura da resposta |
| [`live-v2/src/saida.js`](live-v2/src/saida.js) | o formato fixo da resposta e a conferência da citação |
| [`live-v2/src/limites.js`](live-v2/src/limites.js) | teto de gasto por dia, perguntas por visitante e as somas do dia |
| [`pagina/resposta.js`](pagina/resposta.js) | a primeira frase em destaque e o aviso de resposta parcial, na página |
| [`evals/v3-real-run.js`](evals/v3-real-run.js) | a medição, com o código dos dois servidores |
| [`live-v2/test/`](live-v2/test/) | testes do servidor, inclusive os dos ataques que já funcionaram |

## Rodar

Precisa de Node 22.15 ou mais novo.

```bash
npm test                          # todos os testes do repositório, sem chamar a IA
npm run eval:br                   # mede a busca nas 40 perguntas antigas, sem chamar a IA
node evals/v3-busca-eval.js       # escolhe a busca da versão 3, com os vetores salvos
```

A medição com a IA real pede chave própria: `cd live-v2 && npm ci`, e depois o comando no topo de `evals/v3-real-run.js`.

## O que falta

- **Uma pessoa conferir as respostas:** se cada frase está na lei e se nenhuma condição importante ficou de fora.
- **Aviso quando algo piora:** o servidor soma os números, mas ninguém é avisado se eles mudarem.
- **Recusar melhor:** em 4 das 38 sem resposta, ela avisa que falta informação e segue com regras vizinhas.
- **A data de hoje:** a IA não sabe que dia é. Quando uma regra tem data para começar, é a página que diz se já vale.
- **É um protótipo.** Não tem login, histórico nem envio de documentos.

## Quem fez

Altair Garcia. O código foi escrito pelo Claude Code sob a minha direção; não escrevi à mão. Eu especifiquei, aprovei e mandei publicar cada mudança. Outras sessões de IA atacaram o servidor e conferiram os números.
