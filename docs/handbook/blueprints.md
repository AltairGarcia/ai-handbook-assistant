# Blueprints

This page is generated from data/blueprints.json. Run `npm run handbook` to refresh the file.

## genai-sandbox
Isolated GenAI/LLM experimentation: model endpoint, retrieval index, small storage.
Allowed services: azure-openai, ai-search, storage-account, key-vault, log-analytics, app-service.
Allowed data classes: public, internal.
Maximum duration: 30 days.
Monthly budget alert threshold: USD 500. Budgets alert, they do not stop spend.
Role groups: contributors, readers.

## saas-trial
Time-boxed trial of an external SaaS product, wired to Entra ID (SSO) only.
Allowed services: saas-tenant, entra-enterprise-app, key-vault.
Allowed data classes: public, internal.
Maximum duration: 45 days.
Monthly budget alert threshold: USD 300. Budgets alert, they do not stop spend.
Role groups: users, app-admins.

## digital-twin-lab
Digital twin experiments: twin models, simulated IoT ingestion, dashboards.
Allowed services: digital-twins, iot-hub, storage-account, key-vault, log-analytics, power-bi.
Allowed data classes: public, internal, confidential.
Maximum duration: 60 days.
Monthly budget alert threshold: USD 800. Budgets alert, they do not stop spend.
Role groups: contributors, readers.

