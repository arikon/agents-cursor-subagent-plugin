import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { Runtime } from '../scripts/cursor-subagent-mcp.mjs';
import { GROK_BUILD_ADAPTER } from '../scripts/grok-build-adapter.mjs';

const program = fileURLToPath(new URL('./fixtures/fake-grok-build.mjs', import.meta.url));
const cwd = process.cwd();
const profile = { cwd, mode: 'agent', model: 'grok-4.7', effort: 'high', fast: false, context_window: 500000 };

function runtime(t, variant, backend = 'grok-build') {
  const runtime = new Runtime({
    env: {
      ...process.env,
      CURSOR_SUBAGENT_BACKEND: backend,
      GROK_BUILD_COMMAND: process.execPath,
      CURSOR_SUBAGENT_ADAPTER_ARGS: JSON.stringify([program]),
      FAKE_GROK_VARIANT: variant || '',
      XAI_API_KEY: 'synthetic-fixture',
      GROK_API_KEY: 'synthetic-fixture',
      CURSOR_API_KEY: 'synthetic-fixture',
      CURSOR_AUTH_TOKEN: 'synthetic-fixture',
      AGENT_CLI_CREDENTIAL_STORE: 'file',
    },
    roots: [cwd],
    readModelAuth: async () => assert.fail('Grok Build must use its own cached authentication'),
    fetchModels: async () => assert.fail('Grok Build must use the native ACP catalog'),
  });
  t.after(() => runtime.shutdown());
  return runtime;
}

test('Grok Build opens independent sessions with the confirmed profile and supports follow-up controls', async (t) => {
  const r = runtime(t);
  const sessions = await Promise.all([r.start(profile), r.start(profile)]);
  for (const session of sessions) {
    assert.equal(session.session_state, 'live', JSON.stringify(session.terminal_reason));
    assert.deepEqual([session.model, session.effort, session.fast, session.context_window], ['grok-4.7', 'high', false, 500000]);
    assert.equal(session.sandbox, 'workspace');
  }
  assert.notEqual(sessions[0].cursor_session_id, sessions[1].cursor_session_id);
  const turns = await Promise.all(sessions.map(({ session_id }) => r.call('cursor_send_prompt', { session_id, prompt: 'fixture' })));
  const results = await Promise.all(turns.map(({ session_id, turn_id }) => r.call('cursor_wait', { session_id, turn_id })));
  assert.deepEqual(results.map(({ turn_status }) => turn_status), ['completed', 'completed']);
  await r.call('cursor_set_mode', { session_id: sessions[0].session_id, mode: 'plan' });
  await r.call('cursor_set_mode', { session_id: sessions[0].session_id, mode: 'agent' });
  const resumed = await r.resume({ ...profile, mode: 'ask', cursor_session_id: sessions[0].cursor_session_id });
  assert.equal(resumed.session_state, 'live');
});

test('Grok Build discovery uses the session catalog and does not request a model', async (t) => {
  const r = runtime(t);
  const result = await r.call('cursor_list_models', {});
  assert.deepEqual(result.models.map(({ id }) => id), ['grok-4.7', 'grok-4.6']);
});

for (const variant of ['wrong-auth', 'api-key-auth', 'unbilled-auth', 'bad-catalog', 'model-drift', 'missing-model-metadata',
  'context-drift', 'fast-drift', 'effort-drift']) {
  test(`Grok Build refuses ${variant} before any model prompt`, async (t) => {
    const r = runtime(t, variant);
    const handle = await r.call('cursor_delegate', { ...profile, prompt: 'must not run' });
    assert.equal(handle.session_state, 'tombstone');
    assert.equal(handle.failure_kind, 'init');
    assert.equal(handle.active_turn, null);
  });
}

test('Grok Build rejects unsupported model combinations before launch', async (t) => {
  const r = runtime(t);
  await assert.rejects(r.start({ cwd, mode: 'agent', context_window: 500000 }), { error_code: 'invalid_args' });
  await assert.rejects(r.start({ ...profile, context_window: -1 }), { error_code: 'invalid_args' });
  await assert.rejects(r.start({ ...profile, plugin_dirs: [cwd] }), { error_code: 'invalid_args' });
  await assert.rejects(r.start({ cwd, mode: 'agent', model: 'auto-smart', optimize_for: 'cost' }), { error_code: 'invalid_args' });
  const unknown = await r.start({ ...profile, model: 'not-in-the-catalog' });
  assert.equal(unknown.session_state, 'tombstone');
});

test('Cursor Agent keeps its default path and rejects the Grok-only option', async (t) => {
  const r = runtime(t, null, 'cursor-agent');
  await assert.rejects(r.start(profile), { error_code: 'invalid_args' });
  assert.throws(() => runtime(t, null, 'invalid'), { error_code: 'invalid_args' });
});


test('Grok Build uses the native stdio command and supports a model with provider defaults', async (t) => {
  assert.deepEqual(GROK_BUILD_ADAPTER.sessionArgv(), [
    '--no-auto-update', '--sandbox', 'workspace', '--permission-mode', 'acceptEdits', '--no-memory', '--no-subagents', 'agent', 'stdio',
  ]);
  const r = runtime(t, 'minimal-profile');
  const handle = await r.start({ cwd, mode: 'agent', model: 'grok-4.7' });
  assert.equal(handle.session_state, 'live', JSON.stringify(handle));
  assert.equal(handle.fast, null);
  assert.equal(Object.hasOwn(handle, 'context_window'), false);
});

test('Grok Build refuses a load response that reassigns the retained session ID', async (t) => {
  const r = runtime(t, 'bad-load');
  const resumed = await r.resume({ ...profile, cursor_session_id: 'retained-id' });
  assert.equal(resumed.session_state, 'tombstone');
  assert.equal(resumed.cursor_session_id, 'retained-id');
});
