/** Default OpenRouter API endpoint. */
export const OPENROUTER_DEFAULT_ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions';

/** Default model when OPENROUTER_MODEL is not set. */
export const OPENROUTER_DEFAULT_MODEL = 'anthropic/claude-sonnet-4';

/** Max tokens for the completion. */
export const OPENROUTER_MAX_TOKENS = 8192;

/** Timeout for a single API call (ms). */
export const OPENROUTER_TIMEOUT_MS = 120_000;

/** Max tool-call iterations per turn (prevents infinite loops). */
export const MAX_TOOL_ITERATIONS = 30;
