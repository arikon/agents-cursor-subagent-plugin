// Grok Build 2.0.25 unified ACP. Keep this wire contract separate from Cursor Agent.
export const GROK_BUILD_ADAPTER = Object.freeze({
  fixturePolicyArgv: ['--no-auto-update', '--sandbox', 'workspace', '--permission-mode', 'acceptEdits', '--no-memory', '--no-subagents'],
  modelArgv: () => [],
  pluginArgv: () => [],
  sessionArgv() { return [...this.fixturePolicyArgv, 'agent', 'stdio']; },
  admitInitialize: (result) => result?.protocolVersion === 1
    && result.agentCapabilities?.loadSession === true
    && Array.isArray(result.authMethods)
    && result.authMethods.some((method) => method?.id === 'cached_token'),
  admitAuthentication: (result) => result?._meta?.auth_mode === 'Oidc' && result._meta.backend_billed === true,
  modeId: (mode) => mode === 'agent' ? 'default' : mode,
  admitModeState(result) {
    const modes = result?.modes;
    return ['default', 'plan', 'ask'].includes(modes?.currentModeId)
      && Array.isArray(modes.availableModes)
      && ['default', 'plan', 'ask'].every((id) => modes.availableModes.some((entry) => entry?.id === id));
  },
  admitLoadResult(result) { return !Object.hasOwn(result || {}, 'sessionId') && this.admitModeState(result); },
  childEnvironment(env) {
    const result = { ...env };
    for (const key of ['XAI_API_KEY', 'GROK_API_KEY', 'CURSOR_API_KEY', 'CURSOR_AUTH_TOKEN', 'AGENT_CLI_CREDENTIAL_STORE']) delete result[key];
    return result;
  },
  modelParams(sessionId, selection) {
    const meta = {};
    if (selection.effort !== null) meta.reasoningEffort = selection.effort;
    if (selection.context_window !== null) meta.contextWindow = selection.context_window;
    const suffix = selection.fast === null ? '' : `[fast=${selection.fast}]`;
    return { sessionId, modelId: selection.model + suffix, _meta: meta };
  },
  confirmsModel(result, requested) {
    const state = result?._meta?.modelState;
    if (state?.currentModelId !== requested.model || !Array.isArray(state.availableModels)) return false;
    const selected = state.availableModels.find((item) => item?.modelId === requested.model)?._meta;
    if (!selected) return false;
    const fast = Array.isArray(selected.modelOptions) && selected.modelOptions.find((option) => option?.id === 'fast');
    return (requested.effort === null || selected.reasoningEffort === requested.effort)
      && (requested.fast === null || fast?.currentValue === String(requested.fast))
      && (requested.context_window === null || selected.contextWindow === requested.context_window);
  },
  models(result) {
    const models = result?.models?.availableModels;
    if (!Array.isArray(models) || !models.length || models.some((item) =>
      typeof item?.modelId !== 'string' || !item.modelId || typeof item.name !== 'string' || !item.name)) return null;
    return models.map((item) => ({ id: item.modelId, name: item.name }));
  },
});
