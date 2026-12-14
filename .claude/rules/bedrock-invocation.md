---
paths:
  - "src/server/aws/**"
  - "src/server/receipts/**"
  - "src/server/transactions/transaction-reconcile.service.ts"
  - "src/server/**/*.worker.module.ts"
  - "infrastructure/**"
---

# Bedrock invocation

- **Invoke by inference-profile id, never a bare model id.** `au.anthropic.claude-sonnet-4-6` works; `anthropic.claude-sonnet-4-6` does not — Claude on Bedrock is only invocable through an inference profile. Use `au.`, not `apac.`: `au.` keeps inference in Australia, `apac.` may route elsewhere. Exception: the embedding model (`amazon.titan-embed-text-v2:0`) has no profile, so it is invoked and granted by its bare in-region id.
- **The model id is data, not code.** It reaches the app as `BEDROCK_RECEIPT_MODEL` (Vercel env var written by Terraform; `src/env.ts` default locally). To switch models edit `bedrock_receipt_model`, `bedrock_foundation_model` **and** `bedrock_pricing_model_name` in `infrastructure/locals.tf` — IAM grants the profile ARN *and* the foundation-model wildcard it resolves to, gated by `bedrock:InferenceProfileArn`; `pricing.tf` looks up the token prices by the Price List display name — then push (`deploy.yml` applies). The embedding model is `BEDROCK_EMBEDDING_MODEL` from `bedrock_embedding_model`; switching it re-embeds every description, since the cache is keyed by model id. Never hardcode a model id in `src/`.
- **No default credential chain.** `@ai-sdk/amazon-bedrock` reads only `AWS_ACCESS_KEY_ID/SECRET/SESSION_TOKEN` or the `credentialProvider` we pass. On Vercel that is the OIDC → `AWS_ROLE_ARN` exchange (`src/server/aws/credentials.ts`, gated on `VERCEL`, not on `VERCEL_OIDC_TOKEN`). Locally run `assume <profile>` first — `AWS_PROFILE` alone does nothing.
- **Payload caps are Bedrock's.** Converse: 3.75 MB per image, 4.5 MB per document, 100 PDF pages. Uploads accept 10 MB (`MAX_UPLOAD_BYTES` in `receipts.service.ts`), so `receipt-extraction.service.ts` refuses oversize bytes before the call with a "too large" message. Keep that guard in step with any change to the upload limit.
- **Receipts tier stays provider-agnostic.** `ReceiptExtractionService` takes an injected `languageModel: LanguageModel` dep; the Bedrock provider (`bedrock(env.BEDROCK_RECEIPT_MODEL)`) is bound once in `src/server/receipts/receipts.worker.module.ts`. No other file under `src/server/receipts/` imports `~/server/aws/bedrock` — the tests construct the service with a stub model and import it without env.
- **Reconcile stays provider-agnostic too.** `TransactionReconcileService` takes an injected `embeddingModel` dep; `bedrock.embedding(env.BEDROCK_EMBEDDING_MODEL)` is bound once in `src/server/transactions/transactions.worker.module.ts`.
- **Only a worker module imports `~/server/aws/`** (`*.worker.module.ts`, adr033). `architecture.test.ts` rule 10 enforces it, so the AWS SDK stays out of the tRPC and route bundles. `src/server/aws/` may import its own files.
