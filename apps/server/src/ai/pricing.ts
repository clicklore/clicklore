/** USD per 1M tokens. DeepSeek V4.1 Flash on Fireworks (serverless), verified 2026-09-19. */
interface Price {
  input: number;
  cachedInput: number;
  output: number;
}

const PRICES: ReadonlyArray<{ match: RegExp; price: Price }> = [
  {
    match: /deepseek-v4(?:p1|\.1)-flash/i,
    price: { input: 0.22, cachedInput: 0.007, output: 0.66 },
  },
];
/** Unknown models are costed at a conservative upper bound rather than as free. */
const FALLBACK: Price = { input: 1, cachedInput: 1, output: 3 };

export interface TokenUsage {
  inputTokens: number;
  /** subset of inputTokens served from the prompt cache */
  cachedTokens: number;
  outputTokens: number;
}

export function costUsd(model: string, usage: TokenUsage): number {
  const price = PRICES.find((p) => p.match.test(model))?.price ?? FALLBACK;
  const fresh = Math.max(0, usage.inputTokens - usage.cachedTokens);
  return (
    (fresh * price.input +
      usage.cachedTokens * price.cachedInput +
      usage.outputTokens * price.output) /
    1_000_000
  );
}
