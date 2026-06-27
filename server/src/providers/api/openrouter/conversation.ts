/**
 * OpenRouterConversation: manages one chat session with an OpenRouter API model.
 *
 * Maintains message history, streams responses, executes tool calls, and emits
 * normalized AgentEvents into the pixel-agents dispatch pipeline.
 */

import type { AgentEvent } from '../../../../../core/src/provider.js';
import {
  MAX_TOOL_ITERATIONS,
  OPENROUTER_DEFAULT_ENDPOINT,
  OPENROUTER_DEFAULT_MODEL,
  OPENROUTER_MAX_TOKENS,
} from './constants.js';
import { executeTool, getToolDefinitions, TOOL_DEFINITIONS } from './tools.js';
import type { ChatMessage, ToolCall } from './types.js';

const debug = process.env.PIXEL_AGENTS_DEBUG !== '0';

export class OpenRouterConversation {
  private messages: ChatMessage[] = [];
  private abortController: AbortController | null = null;

  private endpoint: string;
  private model: string;
  private apiKey: string;
  private cwd: string;
  private onEvent: (event: AgentEvent) => void;
  private onMessage?: (text: string) => void;
  private systemPrompt?: string;
  private toolNames?: string[];

  /** Counter for generating unique tool IDs. */
  private toolIdCounter = 0;

  constructor(opts: {
    endpoint: string;
    model: string;
    apiKey: string;
    cwd: string;
    onEvent: (event: AgentEvent) => void;
    onMessage?: (text: string) => void;
    systemPrompt?: string;
    toolNames?: string[];
  }) {
    this.endpoint = opts.endpoint || OPENROUTER_DEFAULT_ENDPOINT;
    this.model = opts.model || OPENROUTER_DEFAULT_MODEL;
    this.apiKey = opts.apiKey;
    this.cwd = opts.cwd;
    this.onEvent = opts.onEvent;
    this.onMessage = opts.onMessage;
    this.systemPrompt = opts.systemPrompt;
    this.toolNames = opts.toolNames;
  }

  /** Run the conversation loop with a new user message. */
  async run(userMessage: string): Promise<void> {
    this.messages.push({ role: 'user', content: userMessage });
    this.abortController = new AbortController();

    try {
      await this.conversationLoop();
    } catch (err) {
      if (this.abortController.signal.aborted) {
        if (debug) console.log('[OpenRouter] Conversation aborted');
      } else {
        const msg = err instanceof Error ? err.message : String(err);
        console.error(`[OpenRouter] Error: ${msg}`);
      }
    } finally {
      this.abortController = null;
    }
  }

  /** Abort the current API call. */
  abort(): void {
    this.abortController?.abort();
  }

  /** Clear message history. */
  reset(): void {
    this.messages = [];
  }

  /** Get accumulated token usage. */
  getTokenUsage(): { input: number; output: number } {
    return { input: 0, output: 0 }; // TODO: track from API responses
  }

  // ── Conversation loop ──────────────────────────────────────

  private async conversationLoop(): Promise<void> {
    for (let iteration = 0; iteration < MAX_TOOL_ITERATIONS; iteration++) {
      const response = await this.callApi();
      if (!response) break;

      const assistantMessage: ChatMessage = {
        role: 'assistant',
        content: response.text || null,
        tool_calls: response.toolCalls.length > 0 ? response.toolCalls : undefined,
      };
      this.messages.push(assistantMessage);

      // If no tool calls, we're done — the model produced a final text response.
      if (response.toolCalls.length === 0) {
        if (response.text) {
          this.onMessage?.(response.text);
        }
        this.onEvent({ kind: 'turnEnd', awaitingInput: true });
        return;
      }

      // Execute each tool call and add results as user messages.
      for (const toolCall of response.toolCalls) {
        const toolId = `api-tool-${++this.toolIdCounter}`;
        let args: Record<string, unknown> = {};
        try {
          args = JSON.parse(toolCall.function.arguments);
        } catch {
          // malformed arguments
        }

        const toolName = toolCall.function.name;

        // Emit toolStart
        this.onEvent({
          kind: 'toolStart',
          toolId,
          toolName,
          input: args,
        });

        if (debug)
          console.log(`[OpenRouter] Tool: ${toolName}(${JSON.stringify(args).slice(0, 100)})`);

        // Execute the tool
        const result = await executeTool(toolName, args, this.cwd);

        // Emit toolEnd
        this.onEvent({ kind: 'toolEnd', toolId });

        if (debug) console.log(`[OpenRouter] Tool result: ${result.slice(0, 200)}`);

        // Add tool result as a message
        this.messages.push({
          role: 'tool',
          content: result,
          tool_call_id: toolCall.id,
        });
      }
    }

    // If we exhausted iterations, emit turnEnd anyway
    this.onEvent({ kind: 'turnEnd', awaitingInput: true });
  }

  // ── API call with streaming ────────────────────────────────

  private async callApi(): Promise<{
    text: string;
    toolCalls: ToolCall[];
  } | null> {
    if (!this.abortController) return null;

    const body = {
      model: this.model,
      messages: this.systemPrompt
        ? [{ role: 'system' as const, content: this.systemPrompt }, ...this.messages]
        : this.messages,
      tools: this.toolNames ? getToolDefinitions(this.toolNames) : TOOL_DEFINITIONS,
      stream: true,
      max_tokens: OPENROUTER_MAX_TOKENS,
    };

    const response = await fetch(this.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
        'HTTP-Referer': 'https://github.com/pixel-agents/pixel-agents',
        'X-Title': 'Pixel Agents',
      },
      body: JSON.stringify(body),
      signal: this.abortController.signal,
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => 'unknown');
      throw new Error(`OpenRouter API error ${response.status}: ${errorText}`);
    }

    // Parse SSE streaming response
    const reader = response.body?.getReader();
    if (!reader) throw new Error('No response body');

    const decoder = new TextDecoder();
    let text = '';
    const toolCalls: Map<number, { id: string; name: string; arguments: string }> = new Map();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const line of lines) {
        if (!line.startsWith('data: ')) continue;
        const data = line.slice(6).trim();
        if (data === '[DONE]') continue;

        let chunk;
        try {
          chunk = JSON.parse(data);
        } catch {
          continue;
        }

        const choice = chunk.choices?.[0];
        if (!choice) continue;

        // Accumulate text content
        if (choice.delta?.content) {
          text += choice.delta.content;
          this.onMessage?.(choice.delta.content);
        }

        // Accumulate tool call deltas
        if (choice.delta?.tool_calls) {
          for (const delta of choice.delta.tool_calls) {
            const idx = delta.index;
            if (!toolCalls.has(idx)) {
              toolCalls.set(idx, {
                id: delta.id ?? '',
                name: delta.function?.name ?? '',
                arguments: delta.function?.arguments ?? '',
              });
            } else {
              const tc = toolCalls.get(idx)!;
              if (delta.id) tc.id = delta.id;
              if (delta.function?.name) tc.name = delta.function.name;
              if (delta.function?.arguments) tc.arguments += delta.function.arguments;
            }
          }
        }
      }
    }

    // Convert accumulated tool calls to the ToolCall format
    const resultToolCalls: ToolCall[] = [];
    for (const [, tc] of toolCalls) {
      if (tc.name) {
        resultToolCalls.push({
          id: tc.id || `call_${Date.now()}`,
          type: 'function',
          function: {
            name: tc.name,
            arguments: tc.arguments,
          },
        });
      }
    }

    return { text, toolCalls: resultToolCalls };
  }

  // ── Tool status formatting ─────────────────────────────────

  formatToolStatus(toolName: string, input?: unknown): string {
    const args = (input ?? {}) as Record<string, unknown>;
    switch (toolName) {
      case 'Read':
        return `Reading ${basename(args.file_path as string)}`;
      case 'Write':
        return `Writing ${basename(args.file_path as string)}`;
      case 'Edit':
        return `Editing ${basename(args.file_path as string)}`;
      case 'Bash':
        return `Running: ${(args.command as string)?.slice(0, 40) ?? '...'}`;
      case 'Glob':
        return `Searching ${args.pattern ?? ''}`;
      case 'Grep':
        return `Grep: ${args.pattern ?? ''}`;
      default:
        return toolName;
    }
  }
}

// ── Helpers ──────────────────────────────────────────────────

function basename(filePath: string): string {
  if (!filePath) return '';
  const parts = filePath.split('/');
  return parts[parts.length - 1] ?? filePath;
}
