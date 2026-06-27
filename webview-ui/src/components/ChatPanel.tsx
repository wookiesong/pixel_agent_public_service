import { useCallback, useEffect, useRef, useState } from 'react';

import type { ChatMessage } from '../hooks/useExtensionMessages.js';

interface ChatPanelProps {
  agentIds: number[];
  folderNames: Record<number, string>;
  chatMessages: Record<number, ChatMessage[]>;
  agentStatuses: Record<number, string>;
  onSend: (agentId: number, content: string) => void;
}

export function ChatPanel({
  agentIds,
  folderNames,
  chatMessages,
  agentStatuses,
  onSend,
}: ChatPanelProps) {
  const [activeTab, setActiveTab] = useState<number>(agentIds[0] ?? 0);
  const [input, setInput] = useState('');
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Sync activeTab when agentIds change (e.g., agents created after mount)
  useEffect(() => {
    if (agentIds.length > 0 && !agentIds.includes(activeTab)) {
      setActiveTab(agentIds[0]);
    }
  }, [agentIds, activeTab]);

  const messages = chatMessages[activeTab] ?? [];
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
          <div
            key={i}
            className={`px-8 py-4 text-sm border-b border-border ${
              msg.role === 'user' ? 'text-accent' : 'text-text'
            }`}
          >
            <span className="font-bold">{msg.role === 'user' ? 'You' : 'Agent'}:</span>{' '}
            {msg.content}
          </div>
        ))}
        <div ref={messagesEndRef} />
      </div>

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
