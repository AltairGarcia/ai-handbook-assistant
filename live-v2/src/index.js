// Worker ai-handbook-live-v2: liga o servidor da v2 (app.js) ao SDK da Anthropic e ao Durable Object dos contadores.
// Rotas: GET /v2/saude e POST /v2/perguntar (SSE). A v1 (live/) segue intacta, com Worker, chave e contadores próprios.
// Proteções: a chave fica só no segredo do Worker (ANTHROPIC_API_KEY); limite por visitante por dia; teto de gasto por dia (US$) para todo mundo.
import Anthropic from '@anthropic-ai/sdk';
import { DurableObject } from 'cloudflare:workers';
import { criarApp } from './app.js';
import { RegrasLimites } from './limites.js';

// Contadores: um único Durable Object guarda o gasto do dia e as perguntas de cada visitante (por hash do IP, nunca o IP).
export class LimitesV2 extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.regras = new RegrasLimites(ctx.storage);
  }
  reservar(d, visitante, tetoUsd, maxPorVisitante, reservaUsd) { return this.regras.reservar(d, visitante, tetoUsd, maxPorVisitante, reservaUsd); }
  registrar(d, usd, reservaUsd) { return this.regras.registrar(d, usd, reservaUsd); }
  estado(d) { return this.regras.estado(d); }
}

// sem nova tentativa automática (maxRetries 0): uma pergunta = no máximo uma cobrança
export default criarApp({
  criarCliente: (env) => new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, timeout: 45_000, maxRetries: 0 }),
});
