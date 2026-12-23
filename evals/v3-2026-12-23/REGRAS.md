# Versão 3 · regras fixadas antes de rotular e de rodar · 23/12/2026

**O que muda da versão 2 para a 3:** (1) a IA recebe 5 trechos em vez de 3; (2) entram 7 trechos do art. 7º da Constituição, já com a Emenda 141/2026. O prompt, o modelo, a busca por sentido, o formato e a conferência são os mesmos.

**De onde veio a ideia:** nas 39 perguntas de 09/12, já usadas, o artigo certo está entre os 3 primeiros em 31 e entre os 5 primeiros em 36. Isso é diagnóstico, não prova. Por isso, perguntas novas.

1. **Perguntas:** `perguntas.json`, 110, escritas em 23/12/2026 por uma sessão de IA que não leu arquivo, resultado nem lei. Não são editadas depois disso.
2. **Gabarito:** duas sessões independentes, de modelos diferentes, leem só `docs/corpus-br/` (140 trechos) e marcam os trechos que respondem, ou "sem resposta". Nenhuma vê a outra, nem a busca, nem resultado.
3. **Desacordo:** com resposta = as duas marcam pelo menos um trecho em comum, e o gabarito é a interseção. Sem resposta = as duas dizem "sem resposta". Qualquer outro caso sai, listado com o motivo.
4. **Três sistemas, uma rodada cada, nas mesmas perguntas:**
   - `v2`: o que está no ar (3 trechos, sem a Constituição);
   - `v3k3`: com a Constituição, 3 trechos;
   - `v3`: com a Constituição, 5 trechos.
5. **Comparação principal:** `v3` × `v2`, artigo certo, pareada por pergunta (McNemar exato). `v3` × `v3k3` separa o efeito dos 5 trechos do efeito do texto novo.
6. **A versão 3 só vai ao ar se**, contra a versão 2: acertar mais; recusar no máximo 1 a menos das sem resposta; e citar artigo errado no máximo 1 vez a mais.
7. **Contra o acerto por excesso:** citar mais artigos aumenta a chance de acertar. Publica-se também quantos artigos cada resposta cita e que parte deles está no gabarito.
8. **"Artigo certo"** = pelo menos um trecho do gabarito entre os citados. Isso não diz se a frase está certa.
9. **Publicado qualquer que seja o resultado.** Erro de transporte: 1 nova tentativa.
