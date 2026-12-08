// Mounted only into the disposable local Compose builder. No HTTPS client.
require('reflect-metadata');
const { createHash } = require('node:crypto');
const { Test } = require('@nestjs/testing');
const { AppModule } = require('./dist/app.module');
const { configureApplication } = require('./dist/app.setup');
const { DEV_LIVE_HTTP } = require('./dist/inference/dev-live-pilot.service');
const disclosure = require('./dist/inference/approved-guidance-input');
const { PRODUCT_GUIDANCE_CATALOG } = require('./dist/inference/demo-guidance');
const { serializeOpenAiResponsesBody } = require('./dist/inference/openai-responses.adapter');

async function main() {
  const {
    DATABASE_URL,
    DEPLOY_ENV,
    AI_DEV_OPENAI_API_KEY,
    LOCAL_AI_FIXTURE_TENANT_ID,
    LOCAL_AI_FIXTURE_USER_ID,
  } = process.env;
  if (
    DEPLOY_ENV !== 'dev' ||
    DATABASE_URL !==
      'postgresql://fixture:local-fixture-db@postgres:5432/workphelo_local?schema=ai' ||
    AI_DEV_OPENAI_API_KEY !== 'local-offline-fixture' ||
    !LOCAL_AI_FIXTURE_TENANT_ID ||
    !LOCAL_AI_FIXTURE_USER_ID
  ) {
    throw Error('Local fixture configuration required');
  }

  const { version, entries } = PRODUCT_GUIDANCE_CATALOG;
  const { id, question, answer } = entries.find((entry) => entry.id === 'getting-started');
  const input = { question, answer };
  const expiresAtMs = Date.now() + 3600_000;
  const digest = (value) => createHash('sha256').update(value).digest('hex');
  const body = serializeOpenAiResponsesBody(input, 128, true);
  process.env.AI_DEV_LIVE_PILOT_POLICY = JSON.stringify({
    revision: 1,
    validFromMs: Date.now() - 1000,
    expiresAtMs,
    budgetMicros: 2176,
    principals: [{ tenantId: LOCAL_AI_FIXTURE_TENANT_ID, userId: LOCAL_AI_FIXTURE_USER_ID }],
    entries: [{ entryId: id, envelopeSha256: digest(body) }],
  });
  disclosure.authorizeGuidance = (value, now = Date.now()) =>
    value === question && now < expiresAtMs
      ? {
          binding: {
            catalogVersion: version,
            entryId: id,
            purpose: 'external-product-guidance',
            contentSha256: digest(JSON.stringify(input)),
          },
          expiresAtMs,
          input,
        }
      : undefined;

  const module = await Test.createTestingModule({
    imports: [AppModule.register({ ignoreEnvFile: true })],
  })
    .overrideProvider(DEV_LIVE_HTTP)
    .useValue(async (url, init) => {
      if (
        url !== 'https://api.openai.com/v1/responses' ||
        init?.body !== body ||
        init?.signal?.aborted
      ) {
        throw Error('Unexpected fixture request');
      }
      console.info('Offline fixture accepted one submission');
      return Response.json(
        {
          object: 'response',
          model: 'gpt-6-luna',
          status: 'completed',
          id: 'resp_local_browser_fixture',
          usage: { input_tokens: 147, output_tokens: 12, total_tokens: 159 },
          output: [
            {
              type: 'message',
              role: 'assistant',
              status: 'completed',
              content: [
                {
                  type: 'output_text',
                  text: JSON.stringify({
                    answer:
                      'Offline fixture: sign in to your workspace and open an enabled module.',
                  }),
                  annotations: [],
                },
              ],
            },
          ],
        },
        { headers: { 'x-request-id': 'req_local_browser_fixture' } },
      );
    })
    .compile();
  const app = module.createNestApplication({ bodyParser: false, logger: false });
  configureApplication(app, undefined, true);
  app.enableShutdownHooks();
  await app.listen(4011);
}

main().catch(() => {
  console.error('Local browser fixture could not start');
  process.exitCode = 1;
});
