import { useCallback, useEffect, useRef, useState } from 'react';

import type { ChatMessage } from '../hooks/useExtensionMessages.js';

interface ChatPanelProps {
  agentId: number;
  messages: ChatMessage[];
  onSend: (agentId: number, content: string) => void;
  isWaiting: boolean;
}

export function ChatPanel({ agentId, messages, onSend, isWaiting }: ChatPanelProps) {
  const [input, setInput] = useState('');
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  useEffect(() => {
    inputRef.current?.focus();
  }, [agentId]);

  const handleSubmit = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      const text = input.trim();
      if (!text || isWaiting) return;
      onSend(agentId, text);
      setInput('');
    },
    [input, isWaiting, agentId, onSend],
  );

  return (
    <div
      className="absolute right-0 top-1/2 -translate-y-1/2 z-20 flex flex-col"
      style={{ width: 360, maxHeight: '80vh' }}
    >
      {/* Messages */}
      <div
        className="bg-bg border-2 border-border shadow-pixel overflow-y-auto mb-2"
        style={{ maxHeight: 320, minHeight: 120 }}
      >
        {messages.length === 0 && (
          <div className="text-text-muted text-sm text-center py-16 px-8">
            Type a message to start chatting with this agent.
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
