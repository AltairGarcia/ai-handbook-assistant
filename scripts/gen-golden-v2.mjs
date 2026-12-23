// Grava o que o servidor da v2 manda à IA e devolve à página, para provar que uma refatoração não mudou nada.
//   node scripts/gen-golden-v2.mjs <pasta live-v2 de referência> <saida.json>
// live-v2/test/v2-pedido-golden.json saiu do código de 498ed75, ANTES de o modelo virar um ponto único de troca (modelo.js).
// live-v2/test/v3-pedido-golden.json é o da versão 3 (5 trechos, corpus com a Constituição).
// SDK e Workers AI falsos: nenhuma chamada de rede. O vetor da pergunta é o do trecho indicado, então a busca é a de verdade.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const CASOS = [
  { pergunta: 'Posso dividir minhas férias em três períodos?', vetorDe: 'clt-art-134' },
  { pergunta: 'O que fazer quando acontece um vazamento de dados?', vetorDe: 'lgpd-art-48' },
  { pergunta: 'Texto com "aspas", <<< sinais >>> e\nquebra de linha sobre hora extra', vetorDe: 'clt-art-59' },
  { pergunta: 'x'.repeat(200), vetorDe: 'nr1-1.5.4.4' },
];

export async function gravar(src, max = '15') {   // o da v2 foi gravado com 18: com 3 trechos cabia
  const imp = (f) => import(pathToFileURL(path.join(src, 'src', f)).href);
  const [A, { VETORES }] = [await imp('app.js'), await imp('vetores.js')];
  const casos = [];
  for (const { pergunta, vetorDe } of CASOS) {
    const pedidos = [];
    const texto = JSON.stringify({ sem_resposta: false, resposta: `Resposta de teste [${vetorDe}].`, citacoes: [vetorDe] });
    const usage = { input_tokens: 900, output_tokens: 150 };
    const criarCliente = () => ({ beta: { messages: { stream(...args) {
      pedidos.push(args);
      return {
        abort() {},
        async *[Symbol.asyncIterator]() {
          yield { type: 'message_start', message: { model: 'claude-opus-5-5', usage: { input_tokens: 900, output_tokens: 1 } } };
          for (const t of texto.match(/.{1,9}/gs)) yield { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: t } };
          yield { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage };
        },
        finalMessage: async () => ({ model: 'claude-opus-5-5', stop_reason: 'end_turn', usage }),
      };
    } } } });
    const contas = [];
    const env = { ORIGENS: 'https://teste.local', TETO_USD_DIA: '1.00', MAX_POR_VISITANTE: max, ANTHROPIC_API_KEY: 'falsa', SAL_VISITANTE: 'falso',
      AI: { run: async () => ({ data: [VETORES.trechos[vetorDe]] }) },
      LIMITES: { idFromName: () => 0, get: () => ({
        reservar: async (d, v, teto, max, usd) => { contas.push({ teto, max, reserva: usd }); return { ok: true, restantes: 1 }; },
        registrar: async (d, usd, reserva) => { contas.push({ usd: +usd.toFixed(6), devolve: reserva }); },
        estado: async () => ({ gasto: 0 }) }) } };
    const promessas = [];
    const app = A.criarApp({ criarCliente, agora: () => 0 });
    const res = await app.fetch(new Request('https://teste.local/v2/perguntar', { method: 'POST', headers: { Origin: 'https://teste.local' }, body: JSON.stringify({ pergunta }) }), env, { waitUntil: (p) => promessas.push(p) });
    const sse = await res.text();
    await Promise.all(promessas);
    casos.push({ pergunta, pedidos, contas, sse });
  }
  const trocado = { model: 'claude-opus-4-8', usage: { input_tokens: 900, output_tokens: 150, iterations: [{ type: 'fallback_message' }] } };
  return { modelo: A.MODEL, max_tokens: A.MAX_TOKENS, reserva_max: A.RESERVA_MAX,
    custo_1000_100: A.custoUsd({ model: A.MODEL, usage: { input_tokens: 1000, output_tokens: 100 } }), custo_modelo_reserva: A.custoUsd(trocado), casos };
}

const [src, saida] = process.argv.slice(2);
if (src && saida && process.argv[1].endsWith('gen-golden-v2.mjs')) fs.writeFileSync(saida, JSON.stringify(await gravar(path.resolve(src)), null, 1) + '\n');
