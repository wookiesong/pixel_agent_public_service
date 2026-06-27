/**
 * OpenRouter API provider: ApiProvider implementation that calls OpenRouter directly.
 *
 * Reads configuration from environment variables:
 *   OPENROUTER_API_ENDPOINT - API endpoint (default: https://openrouter.ai/api/v1/chat/completions)
 *   OPENROUTER_MODEL        - Model identifier (default: anthropic/claude-sonnet-4)
 *   OPENROUTER_API_KEY      - API key (required)
 */

import type { ApiProvider } from '../../../../../core/src/apiProvider.js';
import type { AgentEvent } from '../../../../../core/src/provider.js';
import { OpenRouterConversation } from './conversation.js';

// Tool names used for classification
const READ_TOOLS = new Set(['Read', 'Glob', 'Grep']);
const EXEMPT_TOOLS = new Set(['Read', 'Glob', 'Grep']);

class OpenRouterProvider implements ApiProvider {
  readonly kind = 'api' as const;
  readonly id = 'openrouter';
  readonly displayName = 'OpenRouter';
  readonly permissionExemptTools = EXEMPT_TOOLS;
  readonly readingTools = READ_TOOLS;

  private conversations = new Map<string, OpenRouterConversation>();

  private get endpoint(): string {
    return process.env['OPENROUTER_API_ENDPOINT'] ?? '';
  }
  private get model(): string {
    return process.env['OPENROUTER_MODEL'] ?? '';
  }
  private get apiKey(): string {
    return process.env['OPENROUTER_API_KEY'] ?? '';
  }

  isConfigured(): boolean {
    return !!this.apiKey;
  }

  startSession(opts: {
    cwd: string;
    onEvent: (event: AgentEvent) => void;
    onMessage?: (text: string) => void;
    systemPrompt?: string;
    toolNames?: string[];
  }): string {
    const sessionId = `openrouter-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    const conversation = new OpenRouterConversation({
      endpoint: this.endpoint,
      model: this.model,
      apiKey: this.apiKey,
      cwd: opts.cwd,
      onEvent: opts.onEvent,
      onMessage: opts.onMessage,
      systemPrompt: opts.systemPrompt,
      toolNames: opts.toolNames,
    });

    this.conversations.set(sessionId, conversation);

    return sessionId;
  }

  async sendMessage(sessionId: string, message: string): Promise<void> {
    const conversation = this.conversations.get(sessionId);
    if (!conversation) {
      console.error(`[OpenRouter] Unknown session: ${sessionId}`);
      return;
    }
    await conversation.run(message);
  }

  abortSession(sessionId: string): void {
    const conversation = this.conversations.get(sessionId);
    if (conversation) {
      conversation.abort();
    }
  }

  endSession(sessionId: string): void {
    const conversation = this.conversations.get(sessionId);
    if (conversation) {
      conversation.abort();
      conversation.reset();
      this.conversations.delete(sessionId);
    }
  }

  formatToolStatus(toolName: string, input?: unknown): string {
    const conversation = this.conversations.values().next().value;
    if (conversation) {
      return conversation.formatToolStatus(toolName, input);
    }
    return toolName;
  }
}

/** Singleton OpenRouter provider instance. */
export const openRouterProvider = new OpenRouterProvider();
