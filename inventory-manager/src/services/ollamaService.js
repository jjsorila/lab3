export function createOllamaService({ fetchImpl = fetch, env = process.env } = {}) {
  return {
    async chat({ messages, tools, modelOverride, signal, temperature = 0.05 }) {
      const response = await fetchImpl(`${env.OLLAMA_BASE_URL || 'http://localhost:11434'}/api/chat`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.any([AbortSignal.timeout(Number(env.OLLAMA_TIMEOUT_MS || 120000)), ...signal ? [signal] : []]),
        body: JSON.stringify({ model: modelOverride || env.INVENTORY_MODEL, messages, stream: false, options: { temperature },
          ...tools?.length ? { tools } : {}, ...env.OLLAMA_DISABLE_THINKING === 'true' ? { think: false } : {} })
      });
      if (!response.ok) throw new Error(`Ollama request failed (${response.status}). Check the configured model is installed.`);
      const data = await response.json();
      if (!data.message || typeof data.message !== 'object') throw new Error('Ollama returned an invalid message.');
      return data.message;
    }
  };
}
