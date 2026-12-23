// Worker ai-handbook-live-v2: liga o servidor da v2 (app.js) ao SDK da Anthropic e ao Durable Object dos contadores.
// Rotas: GET /v2/saude, GET /v2/numeros (somas por dia) e POST /v2/perguntar (SSE). A v1 (live/) segue intacta, com Worker, chave e contadores próprios.
// Proteções: a chave fica só no segredo do Worker (ANTHROPIC_API_KEY); limite por visitante por dia; teto de gasto por dia (US$) para todo mundo.
import Anthropic from '@anthropic-ai/sdk';
import { DurableObject } from 'cloudflare:workers';
import { criarApp } from './app.js';
import { RegrasLimites } from './limites.js';

// Contadores: um único Durable Object guarda o gasto do dia, as perguntas de cada visitante (por hash do IP, nunca o IP) e as somas do acompanhamento.
export class LimitesV2 extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.regras = new RegrasLimites(ctx.storage);
  }
  reservar(d, visitante, tetoUsd, maxPorVisitante, reservaUsd) { return this.regras.reservar(d, visitante, tetoUsd, maxPorVisitante, reservaUsd); }
  registrar(d, usd, reservaUsd, nota) { return this.regras.registrar(d, usd, reservaUsd, nota); }
  anotar(d, nota) { return this.regras.anotar(d, nota); }
  numeros() { return this.regras.numeros(); }
  estado(d) { return this.regras.estado(d); }
}

// sem nova tentativa automática (maxRetries 0): uma pergunta = no máximo uma cobrança.
// timeout 25 s: no SDK ele vale até chegarem os cabeçalhos da resposta; o stream inteiro tem o próprio prazo em app.js
// (PRAZO_MODELO_MS, 25 s, e 22 s depois que o visitante sai, dentro dos 30 s que o waitUntil dá).
export default criarApp({
  criarCliente: (env) => new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, timeout: 25_000, maxRetries: 0 }),
});
