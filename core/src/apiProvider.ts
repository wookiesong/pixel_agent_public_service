/**
 * ApiProvider: provider interface for API-based LLM agents.
 *
 * Unlike HookProvider (which observes external CLI tools via hooks),
 * ApiProvider owns the conversation loop and calls LLM APIs directly.
 * Events are emitted as normalized AgentEvent objects for reuse with
 * the existing HookEventHandler dispatch pipeline.
 */

import type { AgentEvent } from './provider.js';

export interface ApiProvider {
  readonly kind: 'api';
  readonly id: string;
  readonly displayName: string;

  /** Start a new conversation session. Returns a synthetic session ID. */
  startSession(opts: {
    cwd: string;
    onEvent: (event: AgentEvent) => void;
    onMessage?: (text: string) => void;
    systemPrompt?: string;
    toolNames?: string[];
  }): string;

  /** Send a user message and run the conversation loop until the model responds. */
  sendMessage(sessionId: string, message: string): Promise<void>;

  /** Abort a running conversation. */
  abortSession(sessionId: string): void;

  /** End a session and clean up resources. */
  endSession(sessionId: string): void;

  /** Format tool status for display (e.g., "Read" -> "Reading foo.ts"). */
  formatToolStatus(toolName: string, input?: unknown): string;

  /** Tools that don't trigger permission timers */
  readonly permissionExemptTools: ReadonlySet<string>;
  /** Tools that should show the "reading" animation instead of "typing". */
  readonly readingTools: ReadonlySet<string>;
}
