// Impressões digitais do que está no ar, para GET /v2/saude: SHA-256 (16 primeiros hex) do corpus e dos vetores
// exatamente como o Worker os carrega (o Worker não tem os arquivos para fazer o hash deles).
//   corpus  = sha256(JSON.stringify(SECS))            ← SECS = [{id, h, t}] de corpus.js (o mesmo que br.js da raiz carrega de docs/corpus-br)
//   vetores = sha256(JSON.stringify(VETORES.trechos)) ← os vetores bge-m3 por id, os mesmos de data/v2-vetores-workers-ai.json
// Para conferir na máquina, da raiz do repositório:
//   node --input-type=module -e "console.log(await (await import('./live-v2/src/impressoes.js')).impressoes())"
// e comparar com `curl -s <worker>/v2/saude`.
import { SECS } from './corpus.js';
import { VETORES } from './vetores.js';

const sha256 = async (texto) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto)))]
  .map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 16);

let calculadas = null;   // uma vez por isolate: ~1 MB de vetores
export function impressoes() {
  calculadas ??= Promise.all([sha256(JSON.stringify(SECS)), sha256(JSON.stringify(VETORES.trechos))]).then(([corpus, vetores]) => ({ corpus, vetores }));
  return calculadas;
}
