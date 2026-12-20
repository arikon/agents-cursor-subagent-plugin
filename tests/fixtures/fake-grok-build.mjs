import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

if (process.argv.includes('--version')) {
  console.log('grok 2.0.25 [unified]');
  process.exit(0);
}
assert.deepEqual(process.argv.slice(2), [
  '--no-auto-update', '--sandbox', 'workspace', '--permission-mode', 'acceptEdits', '--no-memory', '--no-subagents',
]);
for (const key of ['XAI_API_KEY', 'GROK_API_KEY', 'CURSOR_API_KEY', 'CURSOR_AUTH_TOKEN', 'AGENT_CLI_CREDENTIAL_STORE']) {
  assert.equal(process.env[key], undefined);
}

const golden = JSON.parse(readFileSync(new URL('./grok-build-v2.0.25.golden.json', import.meta.url), 'utf8'));
const variant = process.env.FAKE_GROK_VARIANT;
const sessionId = `synthetic-worker-${process.pid}`;
let authenticated = false;
const write = (value) => console.log(JSON.stringify({ jsonrpc: '2.0', ...value }));
for await (const line of createInterface({ input: process.stdin })) {
  const { id, method, params } = JSON.parse(line);
  let result = {};
  if (method === 'initialize') {
    result = golden.initialize;
    if (variant === 'wrong-auth') result.authMethods = [{ id: 'grok.com' }];
  } else if (method === 'authenticate') {
    assert.deepEqual(params, { methodId: 'cached_token' });
    authenticated = true;
    result = golden.authenticate;
    if (variant === 'api-key-auth') result._meta.auth_mode = 'ApiKey';
    if (variant === 'unbilled-auth') result._meta.backend_billed = false;
  } else {
    assert(authenticated);
    if (method === 'session/new') {
      result = { sessionId, ...golden.session };
      if (variant === 'bad-catalog') delete result.models;
    } else if (method === 'session/load') {
      result = variant === 'bad-load' ? { sessionId, ...golden.session } : golden.session;
    } else if (method === 'session/set_mode') {
      assert(['default', 'ask', 'plan'].includes(params.modeId));
    } else if (method === 'session/set_model') {
      const requested = variant === 'minimal-profile'
        ? { modelId: 'grok-4.7', _meta: {} }
        : { modelId: 'grok-4.7[fast=false]', _meta: { reasoningEffort: 'high', contextWindow: 500000 } };
      assert.deepEqual(params, { sessionId: params.sessionId, ...requested });
      result = golden.setModel;
      if (variant === 'model-drift') result._meta.modelState.currentModelId = 'grok-4.6';
      if (variant === 'missing-model-metadata') delete result._meta.modelState.availableModels[0]._meta;
      if (variant === 'context-drift') result._meta.modelState.availableModels[0]._meta.contextWindow = 256000;
      if (variant === 'fast-drift') result._meta.modelState.availableModels[0]._meta.modelOptions[0].currentValue = 'true';
      if (variant === 'effort-drift') result._meta.modelState.availableModels[0]._meta.reasoningEffort = 'low';
    } else if (method === 'session/prompt') {
      write({ method: 'session/update', params: {
        sessionId, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'synthetic Grok result' } },
      } });
      result = { stopReason: 'end_turn' };
    } else {
      assert.fail(`Unexpected ACP request ${method}`);
    }
  }
  write({ id, result });
}
