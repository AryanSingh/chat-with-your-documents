'use client';

import type { ConversationSummary, DocumentSummary, Me } from '@app/shared';
import { useCallback, useEffect, useState } from 'react';
import { useConversation } from '@/hooks/use-conversation';
import { useDocuments } from '@/hooks/use-documents';
import { useDropTarget } from '@/hooks/use-drop-target';
import { useSource } from '@/hooks/use-source';
import { useUploads } from '@/hooks/use-uploads';
import { api } from '@/lib/api';
import { messageOf } from '@/lib/api-error';
import { scopeIds } from '@/lib/documents';
import { Composer } from './chat/composer';
import { ConversationBar } from './chat/conversation-bar';
import { EmptyState } from './chat/empty-state';
import { MessageList } from './chat/message-list';
import { ConflictDialog } from './documents/conflict-dialog';
import { DeleteDialog } from './documents/delete-dialog';
import { DocumentsPanel } from './documents/documents-panel';
import { Dialog } from './ui/dialog';
import { SourceViewer } from './viewer/source-viewer';
import { WorkspaceHeader } from './workspace-header';

type Tab = 'documents' | 'chat';

function useMe() {
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.me().then(setMe, (e) => setError(messageOf(e)));
  }, []);
  return { me, error };
}

export function Workspace() {
  const { me, error } = useMe();
  if (!me) {
    return (
      <p role="status" className="p-6 text-sm text-muted">
        {error ?? 'Loading your workspace…'}
      </p>
    );
  }
  return <SignedIn me={me} />;
}

function SignedIn({ me }: { me: Me }) {
  const { documents, error, refresh } = useDocuments(true);
  const chat = useConversation(true);
  const [tab, setTab] = useState<Tab>('chat');
  const source = useSource();
  const { citation, covering } = source;
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [doomed, setDoomed] = useState<DocumentSummary | null>(null);
  const [doomedChat, setDoomedChat] = useState<ConversationSummary | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const { reload } = chat;
  const changed = useCallback(() => {
    void refresh();
    void reload();
  }, [refresh, reload]);
  const uploads = useUploads(changed);
  const drop = useDropTarget((files) => {
    setTab('documents');
    uploads.add(files);
  });
  // Back after sign-out must not revive a snapshot of this screen.
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => e.persisted && window.location.reload();
    window.addEventListener('pageshow', onShow);
    return () => window.removeEventListener('pageshow', onShow);
  }, []);

  async function act(task: () => Promise<unknown>) {
    setActionError(null);
    try {
      await task();
    } catch (e) {
      setActionError(messageOf(e));
    }
    changed();
  }

  const docs = documents ?? [];
  const scope = scopeIds(chosen, docs);
  const busy = chat.pending !== null && chat.pending.error === null;

  function overview(doc: DocumentSummary) {
    setTab('chat');
    void chat.ask({ question: `What’s in ${doc.name}?`, documentIds: [doc.id], mode: 'overview' });
  }
  function choose(id: string, on: boolean) {
    const next = new Set(chosen);
    if (on) next.add(id);
    else next.delete(id);
    setChosen(next);
  }

  return (
    <div className="flex h-dvh flex-col" {...drop.handlers}>
      <WorkspaceHeader email={me.email} inert={covering} />
      {!me.answersEnabled && (
        <p className="bg-warn-soft px-4 py-1.5 text-sm text-warn-ink">
          No AI model is configured. Questions return matching passages, not written answers.
        </p>
      )}
      {actionError && (
        <p role="alert" className="bg-warn-soft px-4 py-1.5 text-sm text-danger">
          {actionError}
        </p>
      )}
      <div
        className={`grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[19rem_minmax(0,1fr)] ${citation ? 'lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] xl:grid-cols-[18rem_minmax(26rem,1fr)_minmax(22rem,36rem)]' : ''}`}
      >
        <div
          inert={covering}
          className={`min-h-0 md:block md:border-r md:border-line ${tab === 'documents' ? '' : 'hidden'} ${citation ? 'lg:hidden xl:block' : ''}`}>
          <DocumentsPanel
            documents={documents}
            error={error}
            chosen={chosen}
            uploads={uploads.items}
            dragging={drop.over}
            onFiles={uploads.add}
            onDismissUpload={uploads.dismiss}
            onChoose={choose}
            onNewVersion={uploads.addVersion}
            onOverview={overview}
            onDelete={setDoomed}
            onRestore={(id) => void act(() => api.restore(id))}
          />
        </div>
        <main
          inert={covering}
          className={`min-h-0 min-w-0 flex-col md:flex ${tab === 'chat' ? 'flex' : 'hidden'}`}>
          <ConversationBar
            list={chat.list}
            currentId={chat.current.id}
            onOpen={(id) => void chat.open(id)}
            onNew={chat.startNew}
            onDelete={setDoomedChat}
          />
          {chat.error && (
            <p role="alert" className="px-4 py-2 text-sm text-danger">
              {chat.error}
            </p>
          )}
          <MessageList
            messages={chat.current.messages}
            pending={chat.pending}
            empty={<EmptyState hasDocuments={docs.length > 0} />}
            onOpen={source.open}
            onRetry={() => chat.pending && void chat.ask(chat.pending.request)}
          />
          <p className="sr-only" aria-live="polite" data-testid="announcer">
            {chat.announcement}
          </p>
          <Composer
            disabled={docs.length === 0}
            busy={busy}
            scope={{ chosen: scope?.length ?? 0, total: docs.length }}
            onClearScope={() => setChosen(new Set())}
            onSend={(question) => void chat.ask({ question, documentIds: scope })}
          />
        </main>
        {citation && <SourceViewer citation={citation} documents={docs} onClose={source.close} />}
      </div>
      <nav inert={covering} aria-label="Views" className="grid grid-cols-2 border-t border-line bg-surface md:hidden">
        {(['documents', 'chat'] as const).map((name) => (
          <button
            key={name}
            aria-current={tab === name ? 'page' : undefined}
            className="min-h-12 text-sm text-muted aria-[current]:font-semibold aria-[current]:text-accent aria-[current]:shadow-[inset_0_2px_0_var(--accent)]"
            onClick={() => setTab(name)}
          >
            {name === 'documents' ? `Documents (${docs.length})` : 'Chat'}
          </button>
        ))}
      </nav>
      {uploads.conflict && <ConflictDialog conflict={uploads.conflict} />}
      {doomed && (
        <DeleteDialog
          name={doomed.name}
          onCancel={() => setDoomed(null)}
          onConfirm={async () => {
            if (citation?.documentId === doomed.id) source.close();
            await act(() => api.remove(doomed.id));
            setDoomed(null);
          }}
        />
      )}
      {doomedChat && (
        <Dialog title="Delete this conversation?" onClose={() => setDoomedChat(null)}>
          <p className="mt-2 text-sm break-words">
            “{doomedChat.title}” and its answers will be erased. Your documents stay.
          </p>
          <div className="mt-4 flex justify-end gap-2">
            <button className="btn" onClick={() => setDoomedChat(null)} autoFocus>
              Cancel
            </button>
            <button
              className="btn btn-danger"
              onClick={() => {
                void chat.remove(doomedChat.id);
                setDoomedChat(null);
              }}
            >
              Delete
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
