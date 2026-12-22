import type { Answer, AskRequest, Conversation, ConversationSummary, Message } from '@app/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { toAnswerView } from '@/lib/answer-view';
import { api } from '@/lib/api';
import { messageOf } from '@/lib/api-error';

export type Pending = { request: AskRequest; error: string | null };
type Current = Pick<Conversation, 'messages'> & { id: string | null };

const EMPTY: Current = { id: null, messages: [] };

const spoken = (answer: Answer) => {
  const view = toAnswerView(answer);
  return [view.headline, ...view.claims.map((c) => c.text), ...view.notices.map((n) => n.text)]
    .filter(Boolean)
    .join(' ');
};

export function useConversation(enabled: boolean) {
  const [list, setList] = useState<ConversationSummary[]>([]);
  const [current, setCurrent] = useState<Current>(EMPTY);
  const [pending, setPending] = useState<Pending | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [error, setError] = useState<string | null>(null);
  // Bumped on every switch, so a late reply cannot land in a different conversation.
  const view = useRef(0);
  const currentId = useRef<string | null>(null);
  // Bumped on every reply, so a re-read that started earlier is thrown away.
  const replies = useRef(0);
  // The view with a question in flight, so a second click cannot ask twice.
  const asking = useRef<number | null>(null);
  currentId.current = current.id;

  const run = useCallback(async (task: () => Promise<void>) => {
    try {
      setError(null);
      await task();
    } catch (e) {
      setError(messageOf(e));
    }
  }, []);

  const refreshList = useCallback(() => run(async () => setList(await api.conversations())), [run]);

  /** Re-reads what is on screen, because deleting or replacing a document rewrites old answers. */
  const reload = useCallback(async () => {
    const id = currentId.current;
    const at = view.current;
    const seen = replies.current;
    // The screen-reader announcement is a copy of the last answer; it must not outlive a deletion.
    setAnnouncement('');
    await run(async () => {
      setList(await api.conversations());
      if (!id) return;
      const fresh = await api.conversation(id);
      if (view.current === at && replies.current === seen) setCurrent({ id, messages: fresh.messages });
    });
  }, [run]);

  useEffect(() => {
    if (enabled) void refreshList();
  }, [enabled, refreshList]);

  const switchTo = useCallback((next: Current) => {
    view.current += 1;
    setCurrent(next);
    setPending(null);
    setAnnouncement('');
    return view.current;
  }, []);

  const open = useCallback(
    (id: string) => {
      const at = switchTo({ id, messages: [] });
      return run(async () => {
        const found = await api.conversation(id);
        if (view.current === at) setCurrent({ id, messages: found.messages });
      });
    },
    [run, switchTo],
  );

  const ask = useCallback(
    async (request: Omit<AskRequest, 'conversationId'>) => {
      const at = view.current;
      if (asking.current === at) return;
      asking.current = at;
      const full: AskRequest = { ...request, conversationId: currentId.current };
      setPending({ request: full, error: null });
      setAnnouncement('Reading your documents');
      try {
        const response = await api.ask(full);
        if (view.current !== at) return void refreshList();
        replies.current += 1;
        const added: Message[] = [response.question, response.reply];
        setCurrent((c) => ({
          id: response.conversationId,
          messages: [...c.messages.filter((m) => !added.some((a) => a.id === m.id)), ...added],
        }));
        setPending(null);
        if (response.reply.role === 'assistant') setAnnouncement(spoken(response.reply.answer));
        void refreshList();
      } catch (e) {
        if (view.current !== at) return;
        setPending({ request: full, error: messageOf(e) });
        setAnnouncement('');
      } finally {
        if (asking.current === at) asking.current = null;
      }
    },
    [refreshList],
  );

  const remove = useCallback(
    (id: string) =>
      run(async () => {
        await api.removeConversation(id);
        if (currentId.current === id) switchTo(EMPTY);
        setList(await api.conversations());
      }),
    [run, switchTo],
  );

  const startNew = useCallback(() => void switchTo(EMPTY), [switchTo]);

  return { list, current, pending, announcement, error, open, ask, remove, startNew, reload };
}
