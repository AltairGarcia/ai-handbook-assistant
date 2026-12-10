// Gera os vetores bge-m3 dos 133 trechos do corpus PT para a busca da v2: data/v2-vetores-<provedor>.json.
//   node scripts/v2-vetores.js ollama        (Ollama local com bge-m3; num_ctx 8192, truncate=false)
//   node scripts/v2-vetores.js workers-ai    (@cf/baai/bge-m3 pela sonda local: scripts/v2-sonda-workers-ai)
// Um texto por chamada, para guardar a contagem de tokens de cada trecho e ver se algum foi cortado em silêncio.
// O texto é o mesmo que o BM25 indexa (título + texto da seção). Vetores com 5 casas decimais.
import fs from 'node:fs';
import { CORPUS_BR } from '../br.js';
import { adaptadorOllama, adaptadorWorkersAI, arquivoVetores, textoDoTrecho } from '../busca-v2.js';
import { aiPorHttp } from './v2-sonda-workers-ai/cliente.js';

const provedor = process.argv[2];
const adapt = provedor === 'ollama' ? adaptadorOllama() : provedor === 'workers-ai' ? adaptadorWorkersAI(aiPorHttp()) : null;
if (!adapt) { console.error('uso: node scripts/v2-vetores.js ollama|workers-ai'); process.exit(2); }

const r5 = (v) => v.map((x) => +x.toFixed(5));
const trechos = {}, tokens = {};
for (const c of CORPUS_BR.chunks) {
  const { vetor, tokens: n } = await adapt.detalhe(textoDoTrecho(c));
  trechos[c.id] = r5(vetor);
  tokens[c.id] = n;
}
const dims = new Set(Object.values(trechos).map((v) => v.length));
if (dims.size !== 1) throw new Error(`dimensões diferentes: ${[...dims]}`);
const out = {
  provedor, modelo: adapt.modelo, dim: [...dims][0], corpus_version: CORPUS_BR.version, n: CORPUS_BR.chunks.length,
  texto: 'heading + " " + text (o mesmo do BM25)', prefixo: 'nenhum (bge-m3)', arredondamento: '5 casas',
  contexto: provedor === 'ollama' ? 'num_ctx 8192, truncate=false' : 'padrão do Workers AI', gerado_em: new Date().toISOString().slice(0, 10),
  tokens_max: Math.max(...Object.values(tokens).map((n) => n ?? 0)), tokens, trechos,
};
fs.writeFileSync(arquivoVetores(provedor), JSON.stringify(out) + '\n');
console.log(`${arquivoVetores(provedor)}: ${out.n} trechos, dim ${out.dim}, corpus ${out.corpus_version}, modelo ${out.modelo}, maior trecho ${out.tokens_max} tokens`);
