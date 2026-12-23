// Duas regras da tela, em código e sem IA. A página usa uma cópia idêntica (assets/resposta.js no ramo gh-pages).
// 1. corte(texto): onde termina a primeira frase, para ela aparecer em destaque e o resto ficar em «ver mais».
// 2. parcial(texto): a própria resposta diz que as fontes não tratam de uma parte da pergunta? Então o selo vira «Resposta parcial».
// Nenhuma das duas muda o que a IA escreveu nem o que o servidor confere.
(function (raiz) {
  // ponto que não termina frase: "art. 7º", "nº. 141", "ex. 3", e a letra ou o algarismo romano de um inciso
  const ABREVIA = /(?:^|[\s(])(?:arts?|n[ºo]?|incs?|al|ex|p|pp|sr|sra|dr|dra|min|máx|aprox|obs|cap|[a-z]|[IVXL]+)$/i;
  const CURTA = 25;   // "Sim." ou "Não." sozinhos não respondem: a frase seguinte vem junto

  // devolve o índice onde a primeira frase acaba (com a citação que vem depois dela), ou o tamanho do texto
  function corte(texto) {
    const t = String(texto || '');
    for (const m of t.matchAll(/[.!?](?:\s*\[[^\]\n]{1,200}\])*(?=\s+["“(]?[\p{Lu}\d])/gu)) {
      const antes = t.slice(0, m.index);
      if (m[0][0] === '.' && ABREVIA.test(antes)) continue;
      if (antes.replace(/\[[^\]]*\]/g, '').trim().length < CURTA) continue;
      return m.index + m[0].length;
    }
    return t.length;
  }

  // Os verbos foram ajustados lendo as 67 respostas da rodada de 23/12/2026: nas próximas, algum aviso pode escapar.
  const FALTA = /\b(as )?(fontes|trechos|documentos)( dispon[ií]veis)?,?( porém,?)? (não|nao) (\w+ )?(informa|trata|traz|estabelece|define|fixa|diz|especifica|menciona|dete?rmina|prev|cobr|indica|esclarece|cita|detalha|classifica)/i;
  const parcial = (texto) => FALTA.test(String(texto || ''));

  raiz.RESPOSTA = { corte, parcial };
})(typeof window === 'undefined' ? globalThis : window);
