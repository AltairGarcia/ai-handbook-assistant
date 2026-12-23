# Decisões

O que foi decidido, por quê e o que mudaria a decisão. Mais recente primeiro.

## 12. A versão 2 virou a página principal · 23/12/2026
- **Decisão:** o endereço principal agora abre a versão 2. A versão 1 continua inteira em [`/v1/`](https://altairgarcia.github.io/ai-handbook-assistant/v1/), com link no topo.
- **Por quê:** quem recebe o link deve ver a melhor versão. Isto substitui a decisão 6.
- **Custo:** quem já tinha o link vê outra página. O topo diz qual versão é e leva à anterior.

## 11. O amarelo marca a lei, não a pergunta · 23/12/2026
- **Problema:** a página marcava no artigo as palavras da pergunta. Não ajudava a conferir a resposta.
- **Decisão:** dividir o artigo em caput, parágrafos, incisos e alíneas, e marcar a parte mais parecida com a frase que cita. O artigo comprido abre recolhido, com o começo e essa parte.
- **Como:** conta de palavras no navegador, sem IA e sem custo. Palavra rara vale mais; número por extenso vale o mesmo que em algarismo.
- **Limite:** mostra onde olhar, não prova que a frase está certa. Quando nada se parece o bastante, a página diz isso. Na revisão de 200 frases reais, uma marca estava errada e 47 vinham incompletas, quase sempre em listas; depois disso, 25 dessas ganharam os itens que faltavam.
- **Por que não a citação exata da API:** ela não funciona junto com a [saída em formato fixo](https://platform.claude.com/docs/en/build-with-claude/citations), que sustenta a conferência.

## 10. Não trocar ainda para o modelo mais barato · 23/12/2026
- **Medido:** nas 50 perguntas novas, Claude Opus 5.5 (no ar), Sonnet 5.6 e Haiku 5.5 acertaram o artigo nas mesmas 30 de 39. O Haiku custou cerca de 35 vezes menos e levou perto da metade do tempo.
- **Decisão:** manter o modelo no ar.
- **Por quê:** a conta olha só o artigo citado. Não sei se as frases do modelo barato são tão boas. E as regras, publicadas antes, dizem que estas perguntas não servem para escolher.
- **O que aprendi:** o artigo certo só estava entre os 3 trechos em 31 das 39. Para acertar mais, o caminho é a busca, não um modelo mais caro.
- **Revejo se:** uma pessoa conferir as frases dos dois e 50 perguntas novas derem o mesmo resultado.

## 9. Contar o que acontece no ar, sem guardar pergunta · 23/12/2026
- **Problema:** eu sabia medir a IA uma vez, mas não sabia dizer o que ela fez ontem.
- **Decisão:** o acompanhamento guarda uma linha por dia, só com somas: desfechos, tempo, custo e quedas da busca.
- **Por quê:** o texto da pergunta pode ter dado pessoal, e para operar bastam as somas. O tempo entra em faixas de meio segundo, então dá a mediana aproximada sem guardar cada medida.
- **Custo:** quando uma resposta sai ruim, não tenho a pergunta para investigar. E se ela sai errada com citação válida, nenhum número muda.
- **Revejo se:** precisar investigar caso a caso. Aí o caminho é pedir permissão a quem pergunta, não gravar calado.

## 8. A IA em um só ponto de troca · 23/12/2026
- **Problema:** o nome, o preço e o formato da API estavam espalhados pelo servidor. Trocar de modelo era mexer em tudo.
- **Decisão:** [`modelo.js`](../live-v2/src/modelo.js) concentra nome, preço, pedido e leitura da resposta. O `app.js`, que conduz a pergunta, não conhece nenhum campo da API; só a linha que cria o cliente fica no `index.js`.
- **Como sei que nada mudou:** gravei o pedido, a reserva, o custo e a resposta de 4 perguntas antes da mudança. [O teste](../live-v2/test/modelo.test.js) compara com os de depois; o pedido, byte a byte.
- **Limite:** o teste de troca usa um modelo de mentira. Nenhum outro fornecedor foi ligado de verdade, e trocar o que está no ar pede 50 perguntas novas.

## 7. O filtro de "fora do assunto" olha o sentido · 23/12/2026
- **Problema:** o filtro contava palavras iguais e barrou "Trabalho de noite, ganho a mais por isso?". A resposta está no art. 73 da CLT.
- **Decisão:** barrar quando a semelhança do primeiro trecho fica abaixo de 0,44.
- **Por quê:** nas 40 perguntas antigas, as fora do assunto sem trecho útil iam até 0,413 e as com resposta começavam em 0,462. Conferido depois nas 50 novas: até 0,404 e desde 0,458.
- **Limite:** o corte se apoia em poucos casos. Uma pergunta sobre o refeitório, também sem resposta, fica em 0,538 e passa; quem recusa é a IA.
- **Custo:** a busca roda antes do filtro, então pergunta fora do assunto conta no limite do visitante.
- **Revejo se:** o modelo de busca ou o texto da lei mudar. O número só vale para este par.

## 6. A versão 1 continua como página principal · 23/12/2026
*Substituída pela decisão 12, no mesmo dia.*
- **Decisão:** a versão 2 ganhou, mas o link já enviado continua abrindo a versão 1, com a 2 no menu.
- **Por quê:** não mudar às escondidas o conteúdo de um link que alguém já recebeu.

## 5. Perguntas e regras publicadas antes de rodar · 09 e 23/12/2026
- **Decisão:** 50 perguntas novas, escritas por uma sessão que não viu resultados, com gabarito de duas sessões independentes. Para o resultado, cada versão roda uma vez.
- **Por quê:** as 40 antigas ajudaram a escolher a busca. Medir nelas favorece a versão nova.
- **Limite:** depois de usadas, elas não servem para escolher a próxima versão. Vou precisar de outras.

## 4. Reservar o pior custo antes de chamar a IA · 10/12/2026
- **Decisão:** cada pergunta reserva US$ 0,0503 antes da chamada e devolve a sobra depois. Teto de US$ 1 por dia. Sem configuração válida, a IA não é chamada.
- **Por quê:** muitas perguntas ao mesmo tempo passariam do teto se a conta viesse só no fim.

## 3. Resposta em formato fixo e selo só no fim · 10/12/2026
- **Decisão:** a IA devolve três campos: se há resposta, o texto e os artigos citados. O texto aparece enquanto é escrito, e o selo só vem depois que o código confere a resposta inteira.
- **Por quê:** a citação só pode ser conferida quando a resposta termina.
- **Custo:** às vezes uma resposta aparece e some.

## 2. Busca só por sentido, sem misturar com palavra · 10/12/2026
- **Opções medidas** nas 30 antigas com resposta (artigo certo entre os 3 primeiros): palavra 22 · sentido **29** · mistura meio a meio 26 · mistura com peso maior no sentido 28 · mistura reordenada por outro modelo 23.
- **Decisão:** só sentido (bge-m3). A regra de escolha foi escrita antes de medir.
- **Risco:** termo exato, como número de artigo, não foi testado à parte. Se a busca por sentido cair, entra a por palavra.
- Medição: [`evals/results/2026-12-10-v2-busca-40-antigas.txt`](../evals/results/2026-12-10-v2-busca-40-antigas.txt)

## 1. Um trecho por artigo · 08/12/2026
- **Decisão:** cada trecho é um artigo da CLT ou da LGPD, ou um item da NR-1.
- **Por quê:** a citação aponta para o lugar que uma pessoa procuraria. Pedaços de 60 e de 120 palavras deram diferença de 1 ou 2 perguntas em 30, pequena demais para decidir.

## Em aberto
- **Por que 3 trechos?** Veio da versão 1 e não foi medido. Em 8 dos 9 erros da versão 2, o artigo certo não estava entre os 3. Para testar 5, preciso de perguntas novas.
