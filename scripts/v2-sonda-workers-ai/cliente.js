// Objeto com run(modelo, entrada), igual ao binding env.AI, que fala com a sonda local (wrangler dev).
// Assim o mesmo adaptador de busca-v2.js roda no Worker (env.AI) e aqui (sonda).
export function aiPorHttp(url = process.env.V2_SONDA_URL || 'http://127.0.0.1:8799') {
  return {
    async run(model, inputs) {
      const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model, inputs }) });
      const j = await res.json();
      if (!res.ok || j.error) throw new Error(`sonda Workers AI ${res.status}: ${j.error || JSON.stringify(j).slice(0, 200)}`);
      return j.out;
    },
  };
}
