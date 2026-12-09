// IA ao vivo do portfólio "Pergunte à lei": responde perguntas que não estão entre as 40 gravadas.
// Mesmo fluxo da medição: porteiro em código → BM25 top 3 → modelo (claude-opus-5-5) só com esses trechos → a resposta só pode citar o que a busca trouxe.
// Proteções: a chave fica só no segredo do Worker (ANTHROPIC_API_KEY); limite por visitante por dia; teto de gasto por dia (US$) para todo mundo.
import Anthropic from '@anthropic-ai/sdk';
import { DurableObject } from 'cloudflare:workers';
import { retrieveBr, guardBr, askPromptBr, checkAnswerBr, SYSTEM_BR, NOT_IN_BR, OUT_OF_SCOPE_BR, BLOCKED_BR, MIN_SCORE_BR, displayName } from './br.js';

const MODEL = 'claude-opus-5-5';
const PRECO = { in: 4 / 1e6, out: 20 / 1e6 };   // US$ por token, tabela de 09/12/2026 (Claude Opus 5.5: $4 / $20 por milhão)
const MAX_TOKENS = 4000;
const MAX_PERGUNTA = 200;
const FATOR_FALLBACK = 1.25;                        // se a resposta veio do modelo de reserva (ex.: Opus 4.8, US$ 5/25), o preço sobe ~25%
// Reserva antes de chamar = pior caso: entrada estimada (≈ 3 caracteres por token, por cima) + todos os tokens de saída permitidos.
const reservaPara = (prompt) => +((Math.ceil((SYSTEM_BR.length + prompt.length) / 3) * PRECO.in + MAX_TOKENS * PRECO.out) * FATOR_FALLBACK).toFixed(4);

const dia = () => new Date().toISOString().slice(0, 10);

// Contadores: um único Durable Object guarda o gasto do dia e as perguntas de cada visitante (por hash do IP, nunca o IP).
export class Limites extends DurableObject {
  // Contagem por visitante só do dia: os dias anteriores são apagados na 1ª pergunta de cada dia (LGPD: guardar o mínimo pelo menor tempo).
  async limpar(d) {
    if ((await this.ctx.storage.get('limpo')) === d) return;
    const velhos = [...(await this.ctx.storage.list({ prefix: 'v:' })).keys()].filter((k) => !k.startsWith(`v:${d}:`));
    const reservas = [...(await this.ctx.storage.list({ prefix: 'reserva:' })).keys()].filter((k) => k !== `reserva:${d}`);
    for (let i = 0; i < velhos.length + reservas.length; i += 128) await this.ctx.storage.delete([...velhos, ...reservas].slice(i, i + 128));
    await this.ctx.storage.put('limpo', d);
  }
  async reservar(d, visitante, tetoUsd, maxPorVisitante, reservaUsd) {
    await this.limpar(d);
    const gasto = (await this.ctx.storage.get(`gasto:${d}`)) || 0;
    const reservado = (await this.ctx.storage.get(`reserva:${d}`)) || 0;
    if (gasto + reservado + reservaUsd > tetoUsd) return { ok: false, motivo: 'teto' };
    const k = `v:${d}:${visitante}`;
    const n = (await this.ctx.storage.get(k)) || 0;
    if (n >= maxPorVisitante) return { ok: false, motivo: 'visitante' };
    await this.ctx.storage.put({ [k]: n + 1, [`reserva:${d}`]: +(reservado + reservaUsd).toFixed(6) });
    return { ok: true, restantes: maxPorVisitante - n - 1 };
  }
  async registrar(d, usd, reservaUsd) {
    const gasto = (await this.ctx.storage.get(`gasto:${d}`)) || 0;
    const reservado = (await this.ctx.storage.get(`reserva:${d}`)) || 0;
    await this.ctx.storage.put({ [`gasto:${d}`]: +(gasto + usd).toFixed(6), [`reserva:${d}`]: Math.max(0, +(reservado - reservaUsd).toFixed(6)) });
  }
  async estado(d) {
    return { gasto: (await this.ctx.storage.get(`gasto:${d}`)) || 0 };
  }
}

function cors(req, env) {
  const origem = req.headers.get('Origin') || '';
  const permitidas = String(env.ORIGENS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const ok = permitidas.includes(origem);
  return {
    ok,
    headers: {
      'Access-Control-Allow-Origin': ok ? origem : permitidas[0] || 'null',
      'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin',
    },
  };
}
const json = (obj, status, headers) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers } });

// HMAC com segredo próprio (SAL_VISITANTE): sem o segredo, o código guardado não volta ao IP nem por força bruta.
async function hashVisitante(ip, d, sal) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(sal), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(`${d}|${ip}`));
  return [...new Uint8Array(mac)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const c = cors(req, env);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: c.headers });

    const limites = env.LIMITES.get(env.LIMITES.idFromName('global'));
    const teto = Number(env.TETO_USD_DIA || 2);
    const maxVis = Number(env.MAX_POR_VISITANTE || 8);

    if (url.pathname === '/saude' && req.method === 'GET') {
      const { gasto } = await limites.estado(dia());
      return json({ ok: true, modelo: MODEL, chave: Boolean(env.ANTHROPIC_API_KEY), sal: Boolean(env.SAL_VISITANTE), teto_usd_dia: teto, disponivel_hoje: gasto + 0.12 <= teto }, 200, c.headers);
    }
    if (url.pathname !== '/perguntar' || req.method !== 'POST') return json({ erro: 'não encontrado' }, 404, c.headers);
    if (!c.ok) return json({ erro: 'origem não permitida' }, 403, c.headers);

    let pergunta = '';
    try { pergunta = String((await req.json()).pergunta || '').trim(); } catch { /* corpo inválido */ }
    if (!pergunta || pergunta.length > MAX_PERGUNTA) return json({ erro: `pergunta vazia ou com mais de ${MAX_PERGUNTA} caracteres` }, 400, c.headers);

    // 1) porteiro em código: nem chega ao modelo, custo zero
    const barrou = guardBr(pergunta);
    if (barrou) return json({ outcome: 'blocked', answered_by: 'code', answer: BLOCKED_BR, detail: barrou, hits: [] }, 200, c.headers);

    // 2) busca por palavra: sem trecho parecido o bastante, recusa sem chamar o modelo
    const hits = retrieveBr(pergunta);
    const achados = hits.map((h) => ({ id: h.id, nome: displayName(h.id), score: h.score }));
    if (!hits.length || hits[0].score < MIN_SCORE_BR) return json({ outcome: 'out_of_scope', answered_by: 'code', answer: OUT_OF_SCOPE_BR, hits: achados }, 200, c.headers);

    // 3) limites antes de gastar: por visitante e teto do dia
    if (!env.ANTHROPIC_API_KEY || !env.SAL_VISITANTE) return json({ outcome: 'indisponivel', motivo: !env.ANTHROPIC_API_KEY ? 'sem chave' : 'sem sal', hits: achados }, 503, c.headers);
    const d = dia();
    const ip = req.headers.get('CF-Connecting-IP') || 'desconhecido';
    const prompt = askPromptBr(pergunta, hits);
    const reservaUsd = reservaPara(prompt);
    const reserva = await limites.reservar(d, await hashVisitante(ip, d, env.SAL_VISITANTE), teto, maxVis, reservaUsd);
    if (!reserva.ok) return json({ outcome: 'limite', motivo: reserva.motivo, hits: achados }, 429, c.headers);

    // 4) o modelo responde só com os 3 trechos; 5) a resposta só pode citar o que a busca trouxe
    // sem nova tentativa automática: uma pergunta = no máximo uma cobrança
    const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, timeout: 45_000, maxRetries: 0 });
    const t0 = Date.now();
    let usd = reservaUsd;   // se algo falhar no meio, conta o pior caso (a cobrança pode ter acontecido)
    try {
      const msg = await client.beta.messages.create({
        model: MODEL,
        max_tokens: MAX_TOKENS,
        system: SYSTEM_BR,
        messages: [{ role: 'user', content: prompt }],
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
      });
      const ms = Date.now() - t0;
      const reservaRodou = msg.model !== MODEL || (msg.usage?.iterations ?? []).some((e) => e.type === 'fallback_message');
      usd = ((msg.usage?.input_tokens || 0) * PRECO.in + (msg.usage?.output_tokens || 0) * PRECO.out) * (reservaRodou ? FATOR_FALLBACK : 1);
      if (msg.stop_reason === 'refusal') return json({ outcome: 'not_in_documents', answered_by: 'code', answer: NOT_IN_BR, detail: 'o modelo recusou', hits: achados, ms, usd: +usd.toFixed(4), restantes: reserva.restantes }, 200, c.headers);
      const texto = msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
      const v = checkAnswerBr(texto, hits.map((h) => h.id));
      if (!v.ok) return json({ outcome: 'not_in_documents', answered_by: 'code', answer: NOT_IN_BR, detail: `resposta descartada: ${v.why}`, hits: achados, ms, usd: +usd.toFixed(4), restantes: reserva.restantes }, 200, c.headers);
      return json({ outcome: v.outcome, answered_by: 'model', answer: v.answer, model: msg.model, hits: achados, ms, usd: +usd.toFixed(4), restantes: reserva.restantes }, 200, c.headers);
    } catch (e) {
      const status = e instanceof Anthropic.RateLimitError ? 429 : 502;
      return json({ outcome: 'erro', motivo: status === 429 ? 'limite do provedor' : 'falha ao chamar o modelo', hits: achados }, status, c.headers);
    } finally {
      await limites.registrar(d, usd, reservaUsd);
    }
  },
};
