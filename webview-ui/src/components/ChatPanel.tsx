import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { ChatMessage, ComplaintSample } from '../hooks/useExtensionMessages.js';

interface ChatPanelProps {
  agentIds: number[];
  folderNames: Record<number, string>;
  sampleComplaints: ComplaintSample[];
  chatMessages: Record<number, ChatMessage[]>;
  agentStatuses: Record<number, string>;
  onSend: (agentId: number, content: string) => void;
}

// ── JSON field labels for structured display ────────────────

const FIELD_LABELS: Record<string, Record<string, string>> = {
  classify: {
    department: '담당부처',
    type: '유형',
    keywords: '키워드',
    priority: '우선순위',
    reasoning: '근거',
  },
  search: {
    laws: '관련법령',
    similar_cases: '유사사례',
    notes: '참고사항',
  },
  draft: {
    draft: '답변초안',
    citations: '인용',
  },
  review: {
    checks: '평가항목',
    overall_score: '종합점수',
    final_draft: '최종답변',
  },
};

// ── Structured JSON renderer ────────────────────────────────

function StructuredJson({
  json,
  agentLabel,
}: {
  json: Record<string, unknown>;
  agentLabel: string;
}) {
  // Detect agent type from label
  const agentType = Object.keys(FIELD_LABELS).find((k) => agentLabel.includes(k)) ?? '';
  const labels = FIELD_LABELS[agentType] ?? {};

  return (
    <div className="text-sm space-y-3">
      <div className="text-text-muted text-xs font-bold mb-2">[{agentLabel}]</div>
      {Object.entries(json).map(([key, value]) => {
        const label = labels[key] ?? key;
        if (Array.isArray(value)) {
          return (
            <div key={key} className="border-l-2 border-accent pl-3">
              <div className="text-accent font-bold text-xs">{label}</div>
              {value.map((item, i) => {
                if (typeof item === 'object' && item !== null) {
                  return (
                    <div key={i} className="text-text mt-1">
                      {Object.entries(item as Record<string, unknown>).map(([k, v]) => (
                        <div key={k} className="ml-2">
                          <span className="text-text-muted">{k}: </span>
                          <span>{String(v ?? '')}</span>
                        </div>
                      ))}
                    </div>
                  );
                }
                return (
                  <div key={i} className="text-text mt-1 ml-2">
                    {String(item)}
                  </div>
                );
              })}
            </div>
          );
        }
        if (typeof value === 'object' && value !== null) {
          return (
            <div key={key} className="border-l-2 border-accent pl-3">
              <div className="text-accent font-bold text-xs">{label}</div>
              {Object.entries(value as Record<string, unknown>).map(([k, v]) => {
                const subLabel = k;
                if (typeof v === 'object' && v !== null) {
                  return (
                    <div key={k} className="text-text mt-1 ml-2">
                      <span className="text-text-muted font-bold">{subLabel}: </span>
                      {Object.entries(v as Record<string, unknown>).map(([sk, sv]) => (
                        <span key={sk} className="ml-2">
                          <span className="text-text-muted">
                            {sk}={String(sv ?? '')}
                          </span>
                        </span>
                      ))}
                    </div>
                  );
                }
                return (
                  <div key={k} className="text-text mt-1 ml-2">
                    <span className="text-text-muted font-bold">{subLabel}: </span>
                    <span>{String(v ?? '')}</span>
                  </div>
                );
              })}
            </div>
          );
        }
        return (
          <div key={key} className="border-l-2 border-border pl-3">
            <span className="text-accent font-bold text-xs">{label}: </span>
            <span className="text-text">{String(value ?? '')}</span>
          </div>
        );
      })}
    </div>
  );
}

// ── Message renderer ────────────────────────────────────────

function MessageBubble({ msg, agentLabel }: { msg: ChatMessage; agentLabel?: string }) {
  if (msg.role === 'user') {
    return (
      <div className="px-6 py-3 text-sm border-b border-border text-accent">
        <div className="font-bold text-xs mb-1">You</div>
        <div className="whitespace-pre-wrap">{msg.content}</div>
      </div>
    );
  }

  // Try to parse JSON for structured display
  const trimmed = msg.content.trim();
  const isJson =
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('```{') && trimmed.endsWith('}```'));

  let parsedJson: Record<string, unknown> | null = null;
  if (isJson) {
    try {
      const jsonStr = trimmed.replace(/^```json?\n?/, '').replace(/\n?```$/, '');
      const parsed = JSON.parse(jsonStr);
      if (typeof parsed === 'object' && parsed !== null) {
        parsedJson = parsed;
      }
    } catch {
      // Not valid JSON, fall through to text display
    }
  }

  if (parsedJson) {
    return (
      <div className="px-6 py-3 text-sm border-b border-border">
        <StructuredJson json={parsedJson} agentLabel={agentLabel ?? 'Agent'} />
      </div>
    );
  }

  return (
    <div className="px-6 py-3 text-sm border-b border-border text-text">
      <div className="font-bold text-xs mb-1">{agentLabel ?? 'Agent'}</div>
      <div className="whitespace-pre-wrap">{msg.content}</div>
    </div>
  );
}

// ── Main ChatPanel component ────────────────────────────────

export function ChatPanel({
  agentIds,
  folderNames,
  sampleComplaints,
  chatMessages,
  agentStatuses,
  onSend,
}: ChatPanelProps) {
  const [activeTab, setActiveTab] = useState<number>(agentIds[0] ?? 0);
  const [input, setInput] = useState('');
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (agentIds.length > 0 && !agentIds.includes(activeTab)) {
      setActiveTab(agentIds[0]);
    }
  }, [agentIds, activeTab]);

  const messages = useMemo(() => chatMessages[activeTab] ?? [], [chatMessages, activeTab]);
  const isWaiting = agentStatuses[activeTab] === 'active';

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  useEffect(() => {
    inputRef.current?.focus();
  }, [activeTab]);

  const handleSubmit = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      const text = input.trim();
      if (!text || isWaiting) return;
      onSend(activeTab, text);
      setInput('');
    },
    [input, isWaiting, activeTab, onSend],
  );

  const handleSampleSelect = useCallback(
    (e: React.ChangeEvent<HTMLSelectElement>) => {
      const idx = parseInt(e.target.value, 10);
      if (isNaN(idx)) return;
      const sample = sampleComplaints[idx];
      if (sample) {
        setInput(`${sample.title}\n\n${sample.body}`);
      }
      // Reset select to placeholder
      e.target.value = '';
    },
    [sampleComplaints],
  );

  if (agentIds.length === 0) return null;

  return (
    <div
      className="absolute right-0 top-1/2 -translate-y-1/2 z-20 flex flex-col"
      style={{ width: 380, maxHeight: '80vh' }}
    >
      {/* Tabs */}
      {agentIds.length > 1 && (
        <div className="flex border-b-2 border-border bg-bg">
          {agentIds.map((id) => {
            const label = folderNames[id] ?? `Agent ${id}`;
            const isActive = id === activeTab;
            const hasResponse = (chatMessages[id] ?? []).some((m) => m.role === 'assistant');
            return (
              <button
                key={id}
                onClick={() => setActiveTab(id)}
                className={`flex-1 px-4 py-3 text-xs font-bold border-b-2 cursor-pointer transition-colors ${
                  isActive
                    ? 'border-accent text-accent bg-bg'
                    : 'border-transparent text-text-muted hover:text-text'
                }`}
              >
                {label}
                {hasResponse && !isActive && (
                  <span className="ml-1 inline-block w-2 h-2 rounded-full bg-accent" />
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Messages */}
      <div
        className="bg-bg border-2 border-border shadow-pixel overflow-y-auto mb-2"
        style={{ maxHeight: 320, minHeight: 120 }}
      >
        {messages.length === 0 && (
          <div className="text-text-muted text-sm text-center py-16 px-8">
            {agentIds.length > 1
              ? 'Select a tab and type a message to start.'
              : 'Type a message to start chatting with this agent.'}
          </div>
        )}
        {messages.map((msg, i) => (
          <MessageBubble key={i} msg={msg} agentLabel={folderNames[activeTab]} />
        ))}
        <div ref={messagesEndRef} />
      </div>

      {/* Sample complaint selector */}
      {sampleComplaints.length > 0 && (
        <select
          onChange={handleSampleSelect}
          defaultValue=""
          className="w-full bg-bg border-2 border-border text-text text-xs px-4 py-2 mb-2 outline-none cursor-pointer"
        >
          <option value="" disabled>
            -- 샘플 민원 선택 ({sampleComplaints.length}건) --
          </option>
          {sampleComplaints.map((sample, i) => (
            <option key={i} value={i}>
              {sample.title.length > 50 ? sample.title.slice(0, 50) + '...' : sample.title}
            </option>
          ))}
        </select>
      )}

      {/* Input */}
      <form onSubmit={handleSubmit} className="flex gap-0">
        <input
          ref={inputRef}
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={isWaiting}
          placeholder={isWaiting ? 'Agent is thinking...' : 'Type a message...'}
          className="flex-1 bg-bg border-2 border-border text-text text-sm px-8 py-4 outline-none placeholder:text-text-muted disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={isWaiting || !input.trim()}
          className="bg-accent text-white border-2 border-accent px-12 py-4 text-sm font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        >
          Send
        </button>
      </form>
    </div>
  );
}
