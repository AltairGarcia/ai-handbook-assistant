# Decisões

O que foi decidido, por quê e o que mudaria a decisão. Mais recente primeiro.

## 7. O filtro de "fora do assunto" olha o sentido · 23/12/2026
- **Problema:** o filtro contava palavras iguais e barrou "Trabalho de noite, ganho a mais por isso?". A resposta está no art. 73 da CLT.
- **Decisão:** barrar quando a semelhança do primeiro trecho fica abaixo de 0,44.
- **Por quê:** nas 40 perguntas antigas, as fora do assunto sem trecho útil iam até 0,413 e as com resposta começavam em 0,462. Conferido depois nas 50 novas: até 0,404 e desde 0,458.
- **Custo:** a busca roda antes do filtro, então pergunta fora do assunto conta no limite do visitante.
- **Revejo se:** o modelo de busca ou o texto da lei mudar. O número só vale para este par.

## 6. A versão 1 continua como página principal · 23/12/2026
- **Decisão:** a versão 2 ganhou, mas o link já enviado continua abrindo a versão 1, com a 2 no menu.
- **Por quê:** não mudar às escondidas o conteúdo de um link que alguém já recebeu.

## 5. Perguntas e regras publicadas antes de rodar · 09 e 23/12/2026
- **Decisão:** 50 perguntas novas, escritas por uma sessão que não viu resultados, com gabarito de duas sessões independentes. Cada versão roda uma vez.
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
