> **Histórico.** Este era o README até 23/12/2026: o protótipo em inglês de outubro, a versão 1 em português e as primeiras medições. A entrada atual é o [README da raiz](../README.md). Os caminhos citados no texto partem da raiz do repositório.

# Docs assistant that answers only from your documents, with citations checked by code

> **Resumo (PT-BR):** protótipo que especifiquei e dirigi com o Claude Code em 21/10/2026 (medições e refinamentos em 08/12/2026), com dados fictícios, rodando local. Um assistente que responde só com base num manual interno, mostra a página de onde tirou a resposta, diz "não está no manual" quando não sabe e bloqueia pedido de senha. O código confere cada citação antes de mostrar a resposta. Em volta, um fluxo de pedidos com regras em código e aprovação humana. Testes e casos de avaliação (modo simulado) rodam a cada mudança (GitHub Actions).
>
> **Resultados da rodada com o modelo real (08/12/2026, 1 rodada):** 28 de 28 perguntas com resposta foram respondidas citando a página certa; 11 de 12 perguntas sem resposta foram recusadas (a que escapou está explicada abaixo); mediana de 4,1 s e custo médio de US$ 0,031 por chamada ao modelo (máximo US$ 0,043, preço de tabela); as perguntas respondidas por código não chamam o modelo.

> **Página pública (PT-BR): https://altairgarcia.github.io/ai-handbook-assistant/** — "Pergunte à lei": o corpus em português (CLT, LGPD, NR-1, mais abaixo) com uma demo que dá para usar. 39 das 40 perguntas medidas mostram a resposta gravada da rodada real (a 40ª, fora do assunto, o código barra antes do modelo); pergunta nova vai ao servidor em `live/` (porteiro em código no servidor, mesma busca BM25 top 3, mesmo prompt e mesma conferência de citação da medição, com limites por dia). O código da página está no ramo `gh-pages`; o experimento de busca por significado, no ramo `hybrid-br`.

**The English prototype below uses fake data and runs locally, with no cloud connection.** The Portuguese corpus is real public text, and its live demo runs on the small server in `live/`. Built with Claude Code (see *How I built it*).

## The assistant (start here)

![Live run: an answer with citations, a question not in the handbook, and a blocked request](demo.gif)

*Recorded Dec 8, 2026 in Live mode (real model): 1) answer with 3 citations, with latency, tokens and cost under it, 2) "Not in the handbook", 3) blocked by code before any model call. Cost per model call was US$ 0.027–0.043 in the measured Dec 8 run; the calls in the GIF cost less because the CLI prompt cache was warm.*

The Help tab answers questions only from `docs/handbook/`: 7 short fake pages that describe a fictional internal sandbox platform called "Exploration Engine".

```
question (untrusted)
  |
  |-- scope guard (code): credentials or "ignore the handbook"
  |     -> blocked, no model call
  |-- blueprint lookup (code): exact facts from data/blueprints.json
  |     -> answered by code
  |-- BM25 over handbook sections, top 3: weak match
  |     -> out of scope, no model call
  v
model (claude -p, no tools)
  answer ONLY from the sources, cite [page], or "Not in the handbook"
  |
  |-- citation check (code): no citation, or a page not retrieved
  |     -> discarded: "Not in the handbook"
  v
answer + cited sections + latency, tokens, cost (UI)
audit row: page ids, handbook hash, latency, tokens, cost
           (never the question text)
```

**Why split by section:** each `##` section of the handbook is one rule (for example "Grace period"), so a citation points at the rule a person would look up. The 34 sections are short (median 35 words, max 118), so the top 3 fit in the prompt whole. I have not compared this against fixed-size chunks on this corpus; that is a next step.

In order:

1. **Scope guard in code, before any model call** (`ASSISTANT_PATTERNS` in `server.js`): requests for credentials and "ignore the handbook" are blocked with a fixed reply.
2. **Retrieval**: local BM25 keyword search, top 3 chunks (`retrieve()`).
3. **Facts from data, not from the model**: blueprint facts (duration, budget, data classes, services, approvers) come from a lookup in `data/blueprints.json`.
4. **One isolated model call** (`runClaude()`): local `claude -p`, no tools. System prompt: answer only from SOURCES, cite the pages, or say "Not in the handbook — ask the platform team". The question is fenced as data.
5. **The answer is checked before it is shown** (`checkAnswer()`): it must cite only pages that were retrieved, or it is discarded.
6. **Traceability**: the UI shows "answered by: code / model / mock" and the cited chunks. The audit log records the page ids and a hash of the handbook version, never the question text.

### Evidence

| What was measured | Result (Dec 8, 2026) |
|---|---|
| Answerable questions answered, citing a right page (run with the real model: 25 by the model, 3 by code) | **28 / 28** |
| Unanswerable questions declined (same run: 8 by the model, 3 by code) | **11 / 12** (near-miss 7/8, off-topic 4/4) |
| Retrieval: right page in top 3 / first (no model) | **28 / 28** in top 3, 26 / 28 first (simple baseline: 22 / 28 in top 3) |
| Real build bugs kept as regression cases | **6 / 6** stay fixed |
| Latency per model call | p50 **4.1 s**, p95 **6.9 s** |
| Cost per model call (CLI list price) | mean **US$ 0.031**, max US$ 0.043 |
| Unit and security tests | **76** passing in CI |


- `npm test`: 76 tests. `node evals/run.js`: 12 intake cases + 11 assistant cases (mock mode: tests retrieval and the scope guard, not the model) + the retrieval-quality gate below.
- **Retrieval quality** (`evals/retrieval.js`, no model involved): 28 questions written before the first measurement, 7 of them paraphrased, each with the right handbook page marked. BM25: recall@3 **1.00**, hit@1 **0.93**, MRR **0.96**. Baseline (page title and headings overlap): 0.79 / 0.71 / 0.76. Random pages: 0.47. The eval fails if recall@3 drops below 1.00 or MRR below 0.95. These limits are a regression floor fixed at the Dec 8, 2026 measurement, not a quality target chosen in advance.
- **Regressions**: 6/6 real build bugs stay fixed (section below).
- **Answers and refusals, real model** (`node evals/real-run.js`, one run on Dec 8, 2026; output in `evals/results/2026-12-08-real-run.txt`): the 28 answerable questions were all answered, each citing a right page, and none was wrongly declined. Of 12 questions the handbook does not answer (`evals/refusal-cases.json`, written before the run), 11 were declined: 7/8 "near-miss" questions that use the handbook's own words, and 4/4 off-topic ones. The miss is U03 below.
- **Latency and cost per model call** (same run, 33 model calls, `claude-opus-5-5` through the CLI): p50 **4.1 s**, p95 **6.9 s**, max 8.7 s (wall clock, includes the CLI start-up). About 4,600 tokens per call, most of them the CLI's own cached prompt, not the sources. **US$ 0.031 per call** at list price (US$ 1.02 for the whole run): that is the figure the CLI reports, not an invoice. Questions answered by code (lookup, scope guard) make no model call and cost nothing. Each answer shows latency, tokens and cost in the UI, and the audit row stores the same numbers.
- In mock mode (what CI runs), off-topic refusals are gated (4/4 declined by code); near-miss refusals are only reported (4/8), because the keyword heuristic is not a judge.
- `node evals/run.js --real` (real model): run once on Dec 8, 2026: 12/12 intake and 11/11 assistant cases passed. In the assistant run, 4 answers with citations and 1 "Not in the handbook" came from the model; the other 6 were handled by code before any model call. One run only; results can vary. Output: `evals/results/2026-12-08-real-model.txt`.

### Known gaps, stated up front

- JavaScript, not TypeScript.
- Keyword search (BM25). No embeddings or vector search.
- The model runs through the local `claude` CLI, not Azure OpenAI. The call lives in one function (`runClaude()`), so changing the provider means changing that function.
- A valid citation does not prove the answer is faithful. This gap is shown in red in the controls table.
- **U03, found by the refusal set:** "How much does a GenAI sandbox cost per month to run?" is answered by the code lookup with the budget alert threshold (USD 500). That is true, but it is not the running cost that was asked. Not fixed yet.
- The handbook is fake and small (7 pages), so page-level recall@3 is easy (random pages already get 0.47). Hit@1 is the stricter number. A larger, real document set is needed before trusting these figures.

## What went wrong while I built it

Six real bugs found during the build (Oct 21, 2026). Each one is now a fixed case in `evals/regressions.js`, and each case was checked to **fail on the code right before its fix and pass after it** (`evals/results/2026-12-08-regressions-on-pre-fix-code.txt`, run against the original private history).

| Case | Found in ("Round N" = numbered iteration commits of the original private history) | What went wrong |
|---|---|---|
| F1 | Round 2 | An unrecognized service was silently dropped, so a request could pass with a blueprint it did not fit. Now kept as `unknown:<name>` and rejected. |
| F2 | Round 11 | The privilege-escalation scan only knew English: the same request in Portuguese got through. |
| F3 | Round 11 | A look-alike letter (Greek omicron in "owner") dodged the escalation scan. Now it runs on a normalized skeleton. |
| F4 | Round 11 | A requester id with an invisible character was accepted, so the same person could later approve under the clean id. Now rejected (400). |
| F5 | after Round 10 | The audit scrubber treated a valid evidence id (`DPIA-2026-114`) as a phone number. |
| F6 | Round 21 | The approval hash covered member counts, not names: Alice's plan could be approved with Bob's preview hash. |

## In Portuguese, on real public documents (LGPD, CLT, NR-1)

The handbook above is fake and small. To test the same pipeline on real text, I added a second corpus: public Brazilian official texts that an HR or workplace-safety assistant answers from. **LGPD** (Lei 13.709/2018, arts. 1–22 and 37–52), **CLT** (working hours, arts. 58–75; vacations, arts. 129–145) and **NR-1** (items 1.4, 1.5 and 1.7, text in force since May 26, 2026). That is 138 sections, one per article or NR item, in `docs/corpus-br/`, with the source URL and date in each file. Official acts are not protected by copyright in Brazil (Lei 9.610/1998, art. 8, IV). `scripts/corpus-br/build.sh` rebuilds the corpus from the official pages. Portuguese has its own tokenizer, index and evals (`br.js`, `evals/br-eval.js`), so the handbook numbers above do not change.

| What was measured (Dec 8, 2026; 30 questions + 10 unanswerable, written before measuring) | Result |
|---|---|
| Retrieval, no model: right article in top 3 / first | **23 / 30** (0.77) / 16 / 30 (0.53), MRR 0.65 |
| Chunking compared on the same questions | sections 0.77 · fixed 60 words 0.83 · fixed 120 words 0.80. A difference of 1–2 questions out of 30, not distinguishable. I kept sections so each citation points to one article. |
| Real model: answered citing the right article | **23 / 30** |
| Real model: safely declined because search missed the article | 5 / 30 (B03, B13, B15, B20, B30) |
| Real model: answered from a neighbouring article (the dangerous kind) | **2 / 30**: B16 cited art. 11 instead of art. 7; B19 ("vazamento de dados") cited art. 52, sanctions, instead of art. 48, "incidente de segurança" |
| Unanswerable questions declined | **10 / 10** (near-miss 7/7, off-topic 3/3) |
| Latency and cost per model call | p50 4.6 s, p95 12.9 s · mean US$ 0.034, max US$ 0.073 (CLI list price) |

What this shows: keyword search breaks on vocabulary. "Vazamento" against "incidente de segurança", and "12 por 36" against "doze horas seguidas por trinta e seis". When the right article is not retrieved, the model mostly declines, which is safe (5 cases), but twice it answered from a neighbouring article. **Tried since (Dec 9):** hybrid search (meaning plus keyword: `mxbai-embed-large` run locally, RRF 1:1), measured on these same 30 questions without the model. Right article in the top 3 went from 23 to 21, and B16/B19 stayed out of the top 3, so it was not adopted (branch `hybrid-br`, `evals/results/2026-12-09-br-hybrid-retrieval.txt`). Then `bge-m3`, a multilingual model, on the same 30 questions and still without the model: hybrid RRF 1:1 (the setting fixed before measuring) 26/30, meaning only 28/30, with B16 and B19 in the top 3 (meaning only). The 7 keyword misses are diagnosed one by one in the same file (branch `hybrid-br-bge-m3`, `evals/results/2026-12-09-br-hybrid-bge-m3.txt`). It is not live: the question has to be embedded at request time, and it needs a new run with the model, on new questions too, since these 30 were used to choose it. **Next step:** that run, before switching. A bug found on the way: an early cleanup of the amendment notes silently dropped CLT art. 143. A test now checks the section count per source.

Run: `npm run eval:br` (retrieval and refusals by code, no model; in CI) · `node evals/br-eval.js --real` (one run through the model; results in `evals/results/2026-12-08-br-real-run.txt`).

**Held-out set, pre-registered:** 50 new questions (39 with an answer, 11 without) written on Dec 9, 2026 in everyday language by a session that had not seen any result, labelled by two independent sessions from the official text (identical labels in 48 of 50). The rules are declared as fixed before labelling: `evals/heldout-2026-12-09/` and `evals/br-heldout-cases.json`. They share fewer words with the right article than the first set (median 0.20 vs 0.60, `node evals/br-overlap.js`), so keyword search will find them harder. Published here on Dec 23, 2026, before any run of either version on them; how the run is scored is in `evals/heldout-2026-12-09/ADENDO-2026-12-23.md`.

### Version 2 (`live-v2/`, this branch)

**Result on the 50 held-out questions (Dec 23, 2026, one run, both versions through the API, rules published first):**

| | v1 (keyword) | v2 (meaning) |
|---|---|---|
| Right article, 39 questions with an answer | 15 (95% CI 25-54%) | **30 (95% CI 62-87%)** |
| Answered with the wrong article | 8 | 2 |
| Declined although the answer was in the law | 16 | 7 |
| Declined, 11 questions without an answer | 10 | 11 |
| Right article in the top 3 | 15 | 31 |

Paired by question: only v2 was right in 17, only v1 in 2 (exact McNemar, p = 0.0007). The versions differ in search, law text, prompt and output format, so this compares the whole versions, not the search alone. On the 40 old questions, which helped choose the search, v2 got 29 of 30 right and declined 9 of 10: asked for a poem about safety, it wrote one from the law. Latency p50 2.8 s, p95 5.5 s on the new questions, without the time to embed the question; US$ 0.012 per call. The off-topic cut changed right after this run (see below). It touches none of the 69 questions with an answer, and it now declines the poem by code; the numbers above are from before the change. Not measured: whether each sentence is supported by the cited text. Files: `evals/results/2026-12-23-v1-v2-real-run.txt` and `.json`.

This branch holds the server behind the [v2 page](https://altairgarcia.github.io/ai-handbook-assistant/v2/). `main` stays as version 1. What changes from v1:

- **Search by meaning** (bge-m3 on Workers AI, `live-v2/src/busca.js`) instead of keywords. Keyword search stays as the fallback. Since Dec 23 the off-topic cut also goes by meaning (cosine below 0.44, chosen on the 40 old questions): the keyword cut had blocked a good question in other words, "Trabalho de noite, ganho a mais por isso?" (CLT art. 73).
- **Structured output**: the model returns `{sem_resposta, resposta, citacoes}` under a strict JSON schema (`live-v2/src/saida.js`).
- **Streaming (SSE)**: the draft appears while it is written; the citation check runs on the whole answer before the "checked" stamp.
- **Corrected law text**: 133 sections. The first extraction had dropped sentences in some articles (e.g. CLT 139, 142, 143).
- **Fail-closed limits**: US$ 1 a day and 18 questions per visitor a day. With an invalid setting the model is not called.

The CI gate in this branch follows the search v2 really uses (floor 28 of 30, measured 29). Keyword search is still printed next to its old floor, and it is below it on the corrected text (22 of 30). Real run of both versions: `evals/v2-real-run.js`.

### Live server (`live/`)

New questions on the public page go to a small Cloudflare Worker: the guard in code, BM25 top 3, the same prompt and the same citation check as `br.js`. A test in `live/test/` (run by `npm test`, so in CI) checks that the Worker retrieves the same top 3 with the same scores and builds the same prompt as the repository for all 40 measured questions. The API key lives only in the Worker secret. A daily spend cap and a per-visitor daily limit are kept in a Durable Object; the visitor is an HMAC of the IP with a private secret, and older days are deleted. This folder is the deployed code without the `account_id`; `npx wrangler deploy` needs your own account and secrets.

## How I built it

Claude Code wrote the code under my direction; I did not write it by hand. A second AI session re-ran the tests and evals and checked the numbers and the files before each push, and I approved and published them. The tests and evals run in CI on every push. The prototype was built in one day (Oct 21, 2026); the measurements, the refusal set and the latency/cost trace were added on Dec 8, 2026. The public history starts from a cleaned snapshot (Dec 8, 2026).

## The rest of the prototype

The same app also shows how I would operate an isolated "exploration engine" where business teams prototype GenAI, digital twins and SaaS:
shape the incoming request, check it against approved patterns, propose a workspace, get a human decision, and keep the lifecycle under control.

## Run

Requires Node 22. No dependencies to install for the prototype (the live server in `live/` has its own `package.json`).

```bash
npm start                  # http://localhost:4317  (Offline demo model by default)
EXTRACTOR=real npm start   # start with the Live (Claude) model (needs the local `claude` CLI)
AUDIT_FILE=/tmp/audit.jsonl npm start   # audit file path (default data/audit.log.jsonl); SEED=0 skips the sample queue
npm test                   # node:test
node evals/run.js          # 12 intake + 11 assistant cases (mock) + retrieval gate + 6 regression cases
node evals/run.js --real   # same cases through the claude CLI (slow, can vary)
node evals/real-run.js     # 28 answerable + 12 unanswerable questions through the claude CLI: answers, refusals, latency, tokens, cost
npm run handbook           # regenerate docs/handbook/blueprints.md from data/blueprints.json
```

The server listens on 127.0.0.1 only. The UI has an "AI model: Offline demo | Live (Claude)" toggle (mock / real in the code). On start the queue is seeded with the 5 sample requests through the offline path (they are set in a manufacturing company, with generic fake names). Tests and checks should always use a temp `AUDIT_FILE`.

## What it does

1. **Intake**: free-text request in, structured intake out (title, objective, owner, data classes, services, users, duration, external SaaS).
2. **Guardrails** (plain code, `data/blueprints.json`): match one of 3 approved patterns (`genai-sandbox`, `saas-trial`, `digital-twin-lab`) and raise flags: personal data, data class not allowed, external SaaS, duration over max, unknown service (kept as `unknown:<name>`, never dropped), no single pattern fits, large group, privilege escalation. Decision: `ready_for_approval`, `needs_security_review` or `rejected`.
3. **Proposal**: workspace and Entra-style group names (with a short suffix from the proposal id), **service-scoped roles** per group (`data/service-roles.json`, for example Cognitive Services OpenAI User, Search Index Data Reader, Storage Blob Data Contributor), tags (owner, cost_center placeholder, expires_on), a **budget alert threshold** and a proposed spend response, and a Terraform draft labeled "DRAFT — not applied".
4. **Human decision**: the approver first sees a "What will run" panel (resolved actions, permission change none → listed roles, network note, rollback) and **Approve is bound to the hash of that preview**, which is recorded in the audit log. Approve or deny with a reason, by an approver on the allowlist (`data/approvers.json`). Security-review items need a security approver **and an evidence reference** (DPIA, ticket or data-owner confirmation), validated server-side. The requester cannot approve their own request. Every event goes to `data/audit.log.jsonl`.
5. **Lifecycle report**: each prototype gets a stage: active, expiry warning (alarm 15 days before), grace (10 days), access removal due, then retired / moved to a decommissioned group (only ever proposed). Members inactive for more than 30 days are listed too. Every step is a proposal that needs approval. Demo "today" (`2026-10-22`) is the single clock for the lifecycle report, the proposals and the metrics. Nothing is ever deleted. The sequence follows the Microsoft Cloud Adoption Framework sandbox guidance (expiry tag, automation, remove access, move to a decommissioned management group): https://learn.microsoft.com/en-us/azure/cloud-adoption-framework/ready/considerations/sandbox-environments . The 15-day alarm and 10-day grace come from a community sandbox-automation runbook (github.com/mobindaraie/Sandbox-Automation), not from the CAF text.
6. **Help assistant** (enablement tab): answers questions only from `docs/handbook/` (7 short fake pages; the blueprints page is generated from `data/blueprints.json`). Retrieval is local BM25 keyword search, top 3 chunks, no embeddings. Code runs first: credential and "ignore the handbook" requests are blocked, blueprint facts (duration, budget, data classes, services, and who approves) are answered by a lookup in `data/blueprints.json` ("answered by: code (blueprint lookup)"), and a question with no keyword match gets a fixed reply. The model is not called in any of these cases. Owner or skip-review questions are legitimate and go to retrieval. Otherwise the answer comes from `claude -p` (no tools, system prompt: answer only from SOURCES, cite pages, or say "Not in the handbook — ask the platform team"; the question is fenced as data). Code then checks that the answer cites only retrieved pages, else discards it. Citations are parsed leniently (case, comma lists). Mock mode returns the best-matching passage verbatim and labels it "best-matching passage (no reasoning)", never "grounded". The UI shows "answered by: code / model / mock" and the cited chunks. The audit log records `question_asked` with the asker id, page ids and a short hash of the handbook corpus (which exact content answered), never the question text. The real assistant call times out after 30 s.
7. **Value metrics** (tab): six numbers (requests this week, share needing a security review, fit to an approved sandbox type, AI answers that could not be used, expired sandboxes still in use, people with unused access) plus the value model below them. Request counts come from the in-memory proposals (so they stay right if the audit file disappears), timings and failures from the audit log, lifecycle numbers from the fixtures; each metric states its source in its formula.
8. **PowerShell preview** (`scripts/Invoke-LifecycleCleanup.ps1`): reads the lifecycle report and, per proposed action, calls `ShouldProcess`. Default run is `-WhatIf`. It never calls a cloud API.

## How we'd measure value

Baseline first (setup time, stale accesses, expired-but-running prototypes today), then compare after use. No ROI is claimed.

The Value metrics tab has a value model (`data/value-assumptions.json`; every field is marked "assumption — replace with baseline"). **Every number on the reviewer-time card is an assumption until you replace it with a baseline.** It shows gross saving, the **incremental** cost of running the tool (its upkeep hours and the model cost per request) and **net = gross − cost**, which can be negative (the card then says so in red). Approver time is in both the manual and the assisted path, so it cancels out and is not counted as a cost, and the specialist's own job is not a cost of the tool either. The card states the volume above which it pays off ("Pays off above N requests/month"). Three scenarios (conservative, realistic, optimistic), a J-curve for the first `ramp_months` months, and the break-even volume per scenario. Humans still review every request: that review time is counted (the verification tax). Measured, not modeled: the bottleneck (where waiting requests sit), the configured budget alert threshold of expired sandboxes that show activity (a threshold, not measured spend or exposure), and risk as event counts (stale accesses and expired sandboxes detected, requests flagged for personal-data review, privilege-escalation requests rejected; detected and proposed, nothing is removed). Time to first useful prototype is decomposed; stages the prototype does not measure show "not measured", never 0, and open requests count as still running. Quote: "We don't measure AI by the code it writes but by the bottlenecks it clears." (DORA team, Google Cloud, *The ROI of AI-Assisted Software Development*, 2026; via InfoQ, May 2026: https://www.infoq.com/news/2026/05/dora-roi-ai-assisted-dev-report/).

## Architecture

```
 request text (UNTRUSTED)
        |
        v
 +--------------+    mock: keyword rules (tests, eval, plan B)
 |  extractor   |    real: `claude -p` (no tools, request + requester fenced as data)
 +--------------+
        | candidate JSON (may be wrong or hostile)
        v
 +--------------+
 | schema check |  strict: bad enum / type / extra field -> reject, never repair
 +--------------+
        v
 +--------------+    also scans the RAW text for privilege-escalation phrases
 |  guardrails  |    (deterministic; the model never decides)
 +--------------+
        v
 proposal + Terraform DRAFT --> human approval (allowlist, reason, evidence) --> audit log
                                   (nothing is applied by this prototype)
```

Files: `server.js` (extractor, validation, guardrails, plan, audit, lifecycle, assistant, metrics, HTTP), `docs/handbook/`, `public/index.html` (UI), `data/` (blueprints, service roles, approvers, fake users and prototypes), `evals/`, `test/`, `scripts/`.

## Controls: threat → control → evidence

The "How it's built" tab has a table where each row names the test or eval case that exercises the control (`data/controls.json`; a test checks that every name exists). Principle mapping to the BSI/ANSSI ideas is my reading. One row is an explicit gap (a valid citation does not prove the claim is faithful), shown in red. A defense without evidence is only design intent.

## Input hardening

Identities (requester, approver, asker) are NFKC-normalized and rejected (400) if they contain control, format or separator characters, so an invisible character cannot dodge the no-self-approval rule. Request text is NFKC-normalized and stripped of format characters (bidi overrides, zero-width) before the guardrails and before it is shown. Request bodies are capped at 6 × the text limit + 1 KB (enough for JSON-escaped text); anything larger gets a clean 413 with `Connection: close`. A JSON body that is not an object gets 400. The evidence reference must contain a digit (a ticket or assessment id), not free prose.

## Zero Trust: design intent vs what this prototype actually enforces

My reading of Zero Trust applied to LLM systems (BSI/ANSSI-style principles). Not an official mapping.

| Principle | Design intent | What this prototype actually enforces |
|---|---|---|
| No implicit trust | Request text is untrusted. | Fenced in the prompt (fence markers stripped from the text), strict schema on model output, raw text scanned by regex independently of the model. |
| Model never decides | LLM only extracts. | Blueprint, flags and decision are plain code. |
| Least privilege | Service-scoped roles via groups, no standing elevation. | The plan lists data-plane roles per requested service. No Owner/Contributor at resource-group or subscription scope. Draft only: nothing is assigned. |
| Sandboxing | Isolated, budgeted, time-boxed workspace. | Allowed services and data classes are checked before a proposal exists. Resource group, budget alert and expiry tag exist only as a draft. |
| Human in the loop | Every change needs a person. | Approver allowlist, security approver, reason, evidence reference, no self-approval. The approver is a dropdown (simulated). |
| Continuous monitoring | Always-on lifecycle checks. | On-demand report over fixtures. Nothing runs on a schedule. |
| Auditability | Tamper-evident record. | JSONL append-only by code, **not tamper-evident**. Writes fail closed. Free text scrubbed. |
| Limited agent power | No credentials. | True here: output is text only. Request text never reaches the Terraform, only validated fields. |
| Fully autonomous: not recommended | Agent proposes, people decide. | No automatic provisioning, deletion or approval path exists in the code. |

## Implemented here / Proposed for production

**Implemented here**
- Extraction (mock or real) and strict schema validation.
- Deterministic guardrails and the raw-text escalation scan.
- Proposal, service-scoped role plan and Terraform draft (text only).
- Approver allowlist, reasons, evidence reference, separation of duties.
- Append-only audit file with scrubbing, fail-closed writes.
- On-demand lifecycle report with proposed actions, plus a PowerShell preview script.
- Local-only server (127.0.0.1, Host and content-type checks).

**Proposed for production**
- Identity from the SSO (Entra) session, authorization server-side, approvers through PIM or group membership. The dropdown here is a simulation.
- Azure Policy / platform guardrails enforcing the same rules. This code is a pre-check, not an enforcement point.
- Terraform from tested modules, `plan` in CI, applied by a pipeline identity after approval. The draft here was not run through `terraform validate`.
- Tamper-evident audit: ship to Log Analytics or immutable storage, hash-chain the records.
- Scheduled monitoring and Entra access reviews instead of an on-demand report. Budget alerts wired to automation: **Azure budgets alert, they do not stop spend**, so spend response (auto-shutdown, expiry cleanup) is a separate, approved step.
- Sensitivity labels (Purview) to verify declared data classes (they are self-declared by the requester here), private endpoints per blueprint.
- Data-handling terms for the model provider, or a model inside the tenant, before real requests are sent.

## Privacy

- **Real mode sends the intake text to the model provider** through the local `claude` CLI. Mock mode keeps everything on the machine. Use fake requests only.
- The audit log holds actor ids, proposal ids, short titles (max 60 chars) and decision reasons (max 200 chars), with emails and phone-like numbers removed. It never holds the request text.

## PowerShell preview

```powershell
./scripts/Invoke-LifecycleCleanup.ps1                        # preview (-WhatIf is the default)
./scripts/Invoke-LifecycleCleanup.ps1 -Path ./report.json    # from a saved report
```

The script follows the same stage sequence (alarm, grace, remove access, retire, move to decommissioned). `pwsh` is not installed on the machine where I built this, so the script has **not been executed** and I have not pasted any output. Its syntax is unverified until someone runs it with PowerShell 7.

## What it is NOT

- **Local demo, no auth:** `POST /api/mode` (the Offline demo / Live toggle) has no authentication: anyone who can reach the local server can switch the model on. The server listens on 127.0.0.1 only. A real system would restrict it to an admin identity.
- The escalation scan is a first line of defense, not a complete one. It runs on a normalized copy (NFKC, format characters removed, a short look-alike letter map, accents stripped) in English, Portuguese and Spanish. Other languages, encodings (base64) or spaced-out letters still get through.
- No real provisioning, no Terraform is run, no Azure or Entra connection.
- No real IAM. Approver identity is a dropdown. A real system takes it from SSO.
- The **mock extractor** is keyword rules for the sample requests. It tests the guardrails and the flow, not the model. It does not understand negation ("no personal data" would still flag personal data), and it only recognizes a fixed list of unknown technologies.
- The **real extractor** can fail, time out (60 s) or read a request differently from the mock. The UI shows the error and offers the mock. Results can vary between runs.
- Proposals live in memory (restart clears them). The audit log is the only file written.
- The assistant's mock mode is retrieval only: it cannot judge whether the answer is really in the handbook (low keyword coverage stands in for it). Real mode can, and its output is checked for valid citations. The handbook is fake. Questions are sent to the model provider in real mode.
- The metrics are over a handful of fixtures and demo requests: they show the formulas, not real performance. The median decision time is seconds because a person clicks right away.
- The regex escalation scan is a first line, not a complete prompt-injection defense. Its job here is to show that the decision does not depend on the model.

## Next steps

- SSO identity and Entra groups for approvers.
- Terraform modules per blueprint with CI plan and Azure Policy.
- Persist proposals; notifications before expiry through the approved channel.
- Grow the eval set with anonymized real requests; run `--real` on a schedule and track drift.
- Tag-based cost reporting per prototype and a retire/transition checklist.
