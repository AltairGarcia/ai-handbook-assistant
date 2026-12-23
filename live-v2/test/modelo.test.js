// O modelo em um ponto único de troca (src/modelo.js): o que vai à IA não mudou, e trocar o objeto basta.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gravar } from '../../scripts/gen-golden-v2.mjs';
import { criarApp, RESERVA_MAX } from '../src/app.js';
import { MODELO } from '../src/modelo.js';
import { VETORES } from '../src/vetores.js';

const GOLDEN = JSON.parse(fs.readFileSync(new URL('./v2-pedido-golden.json', import.meta.url), 'utf8'));

test('o pedido à IA, a reserva, o custo e o que a página recebe são idênticos aos de antes da separação (gravado em 498ed75)', async () => {
  const agora = JSON.parse(JSON.stringify(await gravar(fileURLToPath(new URL('..', import.meta.url)))));
  assert.equal(GOLDEN.casos.length, 4);
  for (const [i, c] of agora.casos.entries()) assert.equal(JSON.stringify(c.pedidos), JSON.stringify(GOLDEN.casos[i].pedidos), c.pergunta);   // byte a byte, com a ordem dos campos
  assert.deepEqual(agora, GOLDEN);
});

test('app.js não conhece a API de nenhum fornecedor', () => {
  const app = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8').replace(/(^|\s)\/\/.*$/gm, '');
  for (const campo of ['claude-', 'max_tokens', 'content_block', 'stop_reason', 'output_config', 'finalMessage', 'input_tokens', 'ANTHROPIC']) assert.ok(!app.includes(campo), campo);
});

function preparar({ teto = '1.00', max = '15' } = {}) {
  const contas = [];
  const limites = { reservar: async (d, v, t, m, usd) => { contas.push(['reserva', usd]); return { ok: true }; }, registrar: async (d, usd, r) => { contas.push(['gasto', usd, r]); }, estado: async () => ({ gasto: 0 }) };
  const env = { ORIGENS: 'https://teste.local', TETO_USD_DIA: teto, MAX_POR_VISITANTE: max, ANTHROPIC_API_KEY: 'falsa', SAL_VISITANTE: 'falso',
    AI: { run: async () => ({ data: [VETORES.trechos['clt-art-134']] }) }, LIMITES: { idFromName: () => 0, get: () => limites } };
  return { env, contas };
}
async function perguntar(app, env) {
  const esperas = [];
  const res = await app.fetch(new Request('https://teste.local/v2/perguntar', { method: 'POST', headers: { Origin: 'https://teste.local' }, body: JSON.stringify({ pergunta: 'Posso dividir minhas férias?' }) }), env, { waitUntil: (p) => esperas.push(p) });
  const txt = await res.text();
  await Promise.all(esperas);
  return JSON.parse(/event: final\ndata: (.*)/.exec(txt)[1]);
}

test('outro modelo, de outro fornecedor, entra só trocando o objeto: nome, reserva, custo e conferência seguem funcionando', async () => {
  const vistos = [];
  const outro = {
    nome: 'outro-modelo',
    chave: 'OUTRA_CHAVE',
    reserva: () => 0.01,
    abrir: (cliente, prompt) => {
      vistos.push([cliente, prompt]);
      return { cortar() {}, custoDaFalha: () => 0.002, ler: async (aoEscrever) => { aoEscrever('Sim'); return { saida: cliente.saida, recusou: false, usd: 0.001, modelo: 'outro-modelo' }; } };
    },
  };
  const { env, contas } = preparar({ max: '50' });
  delete env.ANTHROPIC_API_KEY;
  env.OUTRA_CHAVE = 'falsa';   // com a reserva menor, 50 perguntas cabem no mesmo teto; com o modelo do ar não caberiam
  const certo = await perguntar(criarApp({ modelo: outro, criarCliente: () => ({ saida: { sem_resposta: false, resposta: 'Sim [clt-art-134].', citacoes: ['clt-art-134'] } }) }), env);
  assert.deepEqual([certo.outcome, certo.modelo, certo.usd], ['grounded', 'outro-modelo', 0.001]);
  assert.deepEqual(contas, [['reserva', 0.01], ['gasto', 0.001, 0.01]]);
  assert.match(vistos[0][1], /Posso dividir minhas férias\?/);
  const inventou = await perguntar(criarApp({ modelo: outro, criarCliente: () => ({ saida: { sem_resposta: false, resposta: 'Sim [clt-art-999].', citacoes: [] } }) }), env);
  assert.deepEqual([inventou.outcome, inventou.motivo], ['citation_failed', 'fora_da_busca']);
  const saude = async (modelo) => (await criarApp({ modelo, criarCliente: () => ({}) }).fetch(new Request('https://teste.local/v2/saude'), env, {})).json();
  assert.deepEqual([(await saude(outro)).modelo, (await saude(outro)).config_ok], ['outro-modelo', true]);
  assert.equal((await saude(MODELO)).config_ok, false, `com reserva de US$ ${RESERVA_MAX}, 50 por visitante não cabem em US$ 1`);
});
