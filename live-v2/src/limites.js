// Regras dos contadores, iguais às da v1 (live/src/index.js, classe Limites), separadas do Durable Object para dar teste sem Cloudflare.
// Guardam o gasto do dia, as perguntas de cada visitante (por HMAC do IP, nunca o IP) e as somas do acompanhamento (op:<dia>).
// Antes de chamar o modelo, reserva o pior caso; depois, troca a reserva pelo gasto medido.

// Acompanhamento: uma linha por dia, só com somas. Nunca entra texto de pergunta, IP nem código de visitante, então as linhas não são apagadas.
//   desfechos   { respondida, sem_resposta, retirada, erro, saiu, fora_do_assunto, barrada, limite, desligada }; saiu = a pessoa fechou a página e a resposta não terminou
//   tempos      quantas perguntas terminaram em cada faixa de 0,5 s ("9" = de 4,0 a 4,5 s; a última é 30 s ou mais): dá a mediana sem guardar cada tempo
//   usd         o mesmo valor que entra no gasto do dia: o medido ou, se a chamada caiu no meio, a reserva inteira
//   quedas      quantas vezes a busca por sentido falhou e entrou a por palavra
export const DESFECHOS = ['respondida', 'sem_resposta', 'retirada', 'erro', 'saiu', 'fora_do_assunto', 'barrada', 'limite', 'desligada'];
export const FAIXA_MS = 500;
const ULTIMA_FAIXA = 60;
// Barrada, limite e desligada não gastam reserva, então nada segura quem repetir: a contagem para aqui, para não gastar a cota de escrita do dia.
export const MAX_SEM_RESERVA = 1000;

const vazio = () => ({ desfechos: {}, tempos: {}, usd: 0, quedas: 0 });
function somar(op, { desfecho, ms, quedaBusca }, usd) {
  const o = { ...vazio(), ...op };
  if (!DESFECHOS.includes(desfecho)) return o;
  o.desfechos = { ...o.desfechos, [desfecho]: (o.desfechos[desfecho] || 0) + 1 };
  if (Number.isFinite(ms) && ms >= 0) {
    const faixa = Math.min(ULTIMA_FAIXA, Math.max(1, Math.ceil(ms / FAIXA_MS)));
    o.tempos = { ...o.tempos, [faixa]: (o.tempos[faixa] || 0) + 1 };
  }
  o.usd = +(o.usd + usd).toFixed(6);
  if (quedaBusca) o.quedas += 1;
  return o;
}
// O limite de cima da faixa onde cai o percentil, em ms ("metade saiu em até X").
function ate(tempos, q) {
  const faixas = Object.entries(tempos).map(([f, n]) => [Number(f), n]).sort((a, b) => a[0] - b[0]);
  const alvo = Math.ceil(q * faixas.reduce((s, [, n]) => s + n, 0));
  let soma = 0;
  for (const [f, n] of faixas) { soma += n; if (soma >= alvo) return f * FAIXA_MS; }
  return null;
}
function resumir(op) {
  const n = (k) => op.desfechos[k] || 0;
  return {
    perguntas: DESFECHOS.reduce((s, k) => s + n(k), 0),
    desfechos: Object.fromEntries(DESFECHOS.map((k) => [k, n(k)])),
    tempo: { medidas: Object.values(op.tempos).reduce((s, v) => s + v, 0), metade_ate_ms: ate(op.tempos, .5), p95_ate_ms: ate(op.tempos, .95) },
    usd: +op.usd.toFixed(4),
    quedas_da_busca: op.quedas,
  };
}

export class RegrasLimites {
  constructor(storage) {
    this.storage = storage;
  }
  // Contagem por visitante só do dia: os dias anteriores são apagados na 1ª pergunta de cada dia (LGPD: guardar o mínimo pelo menor tempo).
  async limpar(d) {
    if (((await this.storage.get('limpo')) ?? '') >= d) return;   // >=: um pedido de antes da meia-noite que chega depois não apaga o dia novo
    const velhos = [...(await this.storage.list({ prefix: 'v:' })).keys()].filter((k) => !k.startsWith(`v:${d}:`));
    const reservas = [...(await this.storage.list({ prefix: 'reserva:' })).keys()].filter((k) => k !== `reserva:${d}`);
    for (let i = 0; i < velhos.length + reservas.length; i += 128) await this.storage.delete([...velhos, ...reservas].slice(i, i + 128));
    await this.storage.put('limpo', d);
  }
  async reservar(d, visitante, tetoUsd, maxPorVisitante, reservaUsd) {
    await this.limpar(d);
    const gasto = (await this.storage.get(`gasto:${d}`)) || 0;
    const reservado = (await this.storage.get(`reserva:${d}`)) || 0;
    if (gasto + reservado + reservaUsd > tetoUsd) return { ok: false, motivo: 'teto' };
    const k = `v:${d}:${visitante}`;
    const n = (await this.storage.get(k)) || 0;
    if (n >= maxPorVisitante) return { ok: false, motivo: 'visitante' };
    await this.storage.put({ [k]: n + 1, [`reserva:${d}`]: +(reservado + reservaUsd).toFixed(6) });
    return { ok: true, restantes: maxPorVisitante - n - 1 };
  }
  // `nota` = o que aconteceu com a pergunta, para as somas do dia. Vai na mesma gravação do gasto; se a soma falhar, o gasto e a reserva são acertados igual.
  async registrar(d, usd, reservaUsd, nota = null) {
    const gasto = (await this.storage.get(`gasto:${d}`)) || 0;
    const reservado = (await this.storage.get(`reserva:${d}`)) || 0;
    let op = {};
    if (nota) { try { op = { [`op:${d}`]: somar(await this.storage.get(`op:${d}`), nota, usd) }; } catch { /* contar é opcional */ } }
    await this.storage.put({ [`gasto:${d}`]: +(gasto + usd).toFixed(6), [`reserva:${d}`]: Math.max(0, +(reservado - reservaUsd).toFixed(6)), ...op });
  }
  // Pergunta que terminou sem reserva (barrada pelo porteiro, no limite ou com a IA desligada).
  async anotar(d, nota) {
    const op = await this.storage.get(`op:${d}`);
    if ((op?.desfechos?.[nota.desfecho] || 0) >= MAX_SEM_RESERVA) return;
    await this.storage.put(`op:${d}`, somar(op, nota, 0));
  }
  async numeros() {
    const dias = [...(await this.storage.list({ prefix: 'op:' }))].sort(([a], [b]) => a.localeCompare(b));
    const total = vazio();
    for (const [, op] of dias) {
      for (const k of ['desfechos', 'tempos']) for (const [x, n] of Object.entries(op[k])) total[k][x] = (total[k][x] || 0) + n;
      total.usd += op.usd;
      total.quedas += op.quedas;
    }
    return { total: resumir(total), dias: dias.slice(-30).map(([k, op]) => ({ dia: k.slice(3), ...resumir(op) })) };
  }
  async estado(d) {
    return { gasto: (await this.storage.get(`gasto:${d}`)) || 0 };
  }
}
