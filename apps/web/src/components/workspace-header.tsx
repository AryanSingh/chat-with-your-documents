import { api } from '@/lib/api';

async function signOut() {
  await api.logout().catch(() => undefined);
  // A full load discards every document, answer and draft held in memory.
  window.location.assign('/login');
}

export function WorkspaceHeader({ email, inert }: { email: string; inert: boolean }) {
  return (
    <header inert={inert} className="flex items-center gap-3 border-b border-line bg-surface px-4 py-2">
      <h1 className="font-serif text-base font-semibold whitespace-nowrap">Chat with your documents</h1>
      <p className="ml-auto hidden min-w-0 truncate text-sm text-muted sm:block">{email}</p>
      <button className="btn btn-quiet ml-auto sm:ml-0" onClick={() => void signOut()}>
        Sign out
      </button>
    </header>
  );
}
