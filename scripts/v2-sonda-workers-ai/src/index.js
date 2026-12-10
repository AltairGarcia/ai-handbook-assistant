// Sonda local: POST {model, inputs} -> env.AI.run(model, inputs). Só para `wrangler dev`; nunca publicada.
export default {
  async fetch(req, env) {
    if (req.method !== 'POST') return new Response('POST {model, inputs}', { status: 405 });
    const { model, inputs } = await req.json();
    const t0 = Date.now();
    try {
      return Response.json({ ms: Date.now() - t0, out: await env.AI.run(model, inputs) });
    } catch (e) {
      return Response.json({ error: String((e && e.message) || e) }, { status: 500 });
    }
  },
};
