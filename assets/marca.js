// O marca-texto da folha: divide o artigo em partes (caput, §, inciso, alínea, subitem) e acha as que mais se parecem com uma frase da resposta.
// É conta de palavras no navegador, não é a IA e não prova que a frase está certa: mostra onde olhar.
(function (raiz) {
  const fold = (w) => String(w).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  // começo de parte, só depois de fim de frase ou de "; e" / "; ou": "o § 2º deste artigo" no meio da frase não quebra.
  // Sem lookbehind, que falta em Safari antigo: o que vem antes do corte entra na captura e fica na parte anterior.
  const INICIO = /([.;:)] |[.;,] (?:e|ou) )(?=§ ?\d+|Parágrafo único|[IVXL]+ ?[-–—.] |[a-z]\) |1\.\d\.\d+[\d.]* |Emenda Constitucional nº \d+, publicada|(?:Art|art)\. \d+[ºo.]? ?\p{Lu})|(\p{L} )(?=1\.\d\.\d+\.\d+[\d.]* \p{Lu})/gu;
  function nivel(t) {
    if (/^[a-z]\) /.test(t)) return 2;
    if (/^[IVXL]+ ?[-–—] /.test(t)) return 1;
    if (/^[IVXL]+\. /.test(t)) return 3;   // na NR-1, I. II. III. ficam dentro da alínea
    return 0;
  }
  function dividir(texto) {
    const cortes = [0]; for (const m of texto.matchAll(INICIO)) cortes.push(m.index + m[0].length);
    return cortes.map((c, i) => texto.slice(c, cortes[i + 1])).filter((t) => t.trim()).map((t) => ({ t, nivel: nivel(t) }));
  }

  const VAZIAS = new Set(('a o as os um uma de do da dos das em no na nos nas por pelo pela pelos pelas para com sem e ou que se ao aos ser sera sao foi esta estao ter tem como mais muito ' +
    'qual quando esse essa isso este esta isto seu sua seus suas nao sim ja tambem so entre ate sobre art lei inciso paragrafo item caso regra geral artigo desde haja cada deve devem pode podem podera poderao devera deverao').split(' '));
  const NUM = { dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, onze: 11, doze: 12, quatorze: 14, catorze: 14, quinze: 15, dezoito: 18, vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50, sessenta: 60 };
  function radical(w) {
    if (NUM[w]) return String(NUM[w]);
    if (/^\d+$/.test(w)) return String(+w);
    return w.length > 6 ? w.slice(0, 6) : w.replace(/s$/, '');   // seis letras juntam "remuneração" e "remunerado"
  }
  const palavras = (t) => new Set(fold(t).split(/[^a-z0-9]+/).filter((w) => (w.length > 2 || /^\d+$/.test(w)) && !VAZIAS.has(w)).map(radical));

  // peso: palavra que aparece em poucas partes da lei vale mais
  function pesos(textos) {
    const df = new Map(); let n = 0;
    for (const t of textos) for (const p of dividir(t)) { n++; palavras(p.t).forEach((w) => df.set(w, (df.get(w) || 0) + 1)); }
    return (w) => Math.log(1 + n / (1 + (df.get(w) || 0)));
  }
  const ITEM = 0.55;   // quanto do item de lista precisa estar na frase para ele entrar
  const soma = (it, peso) => { let s = 0; for (const w of it) s += peso(w); return s; };

  // devolve os índices das partes a marcar, ou [] quando nenhuma se parece o bastante.
  // Regra: até 3 partes, cada uma com um bom pedaço da frase. Se nenhuma sozinha basta, a frase pode ser o resumo de uma lista
  // ("deve conter a, b e c"): aí valem até 7 partes, desde que juntas cubram quase metade da frase.
  function achar(frase, partes, peso) {
    const f = palavras(frase), total = soma(f, peso); if (!total) return [];
    const ps = partes.map((p) => palavras(p.t));
    const tentar = (max, minimo, primeiro) => {
      const falta = new Set(f), esc = []; let cobriu = 0;
      while (esc.length < max) {
        let melhor = -1, nota = 0, ganho = 0;
        ps.forEach((p, i) => {
          if (esc.includes(i)) return;
          const comuns = [...falta].filter((w) => p.has(w)), g = soma(comuns, peso), n = g / Math.sqrt(total * soma(p, peso) || 1);
          if (comuns.length >= 2 && n > nota) { melhor = i; nota = n; ganho = g; }
        });
        if (melhor < 0 || ganho / total < (esc.length ? minimo : primeiro)) break;
        esc.push(melhor); cobriu += ganho; ps[melhor].forEach((w) => falta.delete(w));
      }
      return { esc: esc.sort((a, b) => a - b), cobriu: cobriu / total };
    };
    let esc = tentar(3, 0.22, 0.2).esc;
    const direto = esc.length > 0;
    if (!direto) { const l = tentar(7, 0.05, 0.05); if (l.cobriu < 0.45) return []; esc = l.esc; }
    // Listas ("nas seguintes hipóteses: I…; II…"): a frase costuma resumir vários itens. Se a abertura ou um item já foi escolhido,
    // entram os outros itens da mesma lista que também estão na frase.
    const saida = new Set(esc);
    const listas = partes.map((p, a) => {
      if (!/:\s*$/.test(p.t)) return null;
      let fim = a + 1; while (fim < partes.length && partes[fim].nivel > p.nivel) fim++;
      const itens = []; for (let x = a + 1; x < fim; x++) { const c = [...ps[x]].filter((w) => f.has(w)); if (c.length && soma(c, peso) / (soma(ps[x], peso) || 1) >= ITEM) itens.push(x); }
      return { a, fim, itens, tem: esc.filter((x) => x >= a && x < fim).length };
    }).filter((l) => l && l.tem && l.itens.length >= 2);
    listas.forEach((l) => l.itens.forEach((x) => saida.add(x)));
    // resumo de lista: fica a lista com mais itens; um item solto de outra lista é coincidência de palavra
    if (!direto && listas.length > 1) { const m = listas.reduce((x, y) => (y.itens.length > x.itens.length ? y : x)); listas.forEach((l) => { if (l !== m) for (let x = l.a; x < l.fim; x++) if (x < m.a || x >= m.fim) saida.delete(x); }); }
    return [...saida].sort((x, y) => x - y);
  }
  // a resposta em frases, uma por citação: o texto desde a citação anterior
  function frases(resposta) {
    const out = []; let ini = 0;
    for (const m of resposta.matchAll(/\[([^\]\n]{1,200})\]/g)) { out.push({ frase: resposta.slice(ini, m.index).replace(/^[\s.,;]+/, ''), ids: m[1].split(',').map((s) => s.trim().toLowerCase()) }); ini = m.index + m[0].length; }
    out.forEach((x, i) => { if (i && !/\p{L}{3}/u.test(x.frase)) x.frase = out[i - 1].frase; });   // [a] [b] colados: a mesma frase vale para os dois
    return out;
  }
  raiz.MARCA = { dividir, achar, pesos, frases };
})(typeof window === 'undefined' ? globalThis : window);
