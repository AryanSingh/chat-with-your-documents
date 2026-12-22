import type { Citation, Message } from '@app/shared';
import { useEffect, useRef, type ReactNode } from 'react';
import type { Pending } from '@/hooks/use-conversation';
import { AnswerBlock } from './answer';
import { Waiting } from './waiting';

type Props = {
  messages: Message[];
  pending: Pending | null;
  empty: ReactNode;
  onOpen: (citation: Citation) => void;
  onRetry: () => void;
};

function Question({ text }: { text: string }) {
  return (
    <h2 className="ml-auto w-fit max-w-[85%] rounded-lg bg-accent-soft px-3 py-2 text-sm font-medium break-words whitespace-pre-wrap">
      {text}
    </h2>
  );
}

export function MessageList({ messages, pending, empty, onOpen, onRetry }: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const count = messages.length + (pending ? 1 : 0);
  // Bring the newest question to the top, so a long answer is read from its start.
  useEffect(() => {
    const headings = scroller.current?.querySelectorAll('h2');
    headings?.[headings.length - 1]?.scrollIntoView({ block: 'start' });
  }, [count, messages]);

  return (
    <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex max-w-2xl flex-col gap-6 px-4 py-6">
        {count === 0 && empty}
        {messages.map((m) =>
          m.role === 'user' ? (
            <Question key={m.id} text={m.text} />
          ) : (
            <AnswerBlock key={m.id} answer={m.answer} onOpen={onOpen} />
          ),
        )}
        {pending && (
          <>
            <Question text={pending.request.question} />
            {pending.error ? (
              <div role="alert" className="flex flex-wrap items-center gap-3 text-sm">
                <p className="text-danger">{pending.error}</p>
                <button className="btn" onClick={onRetry}>
                  Try again
                </button>
              </div>
            ) : (
              <Waiting />
            )}
          </>
        )}
      </div>
    </div>
  );
}
