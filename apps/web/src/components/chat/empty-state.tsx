export function EmptyState({ hasDocuments }: { hasDocuments: boolean }) {
  if (hasDocuments) {
    return (
      <div className="py-8">
        <h2 className="font-serif text-2xl font-semibold">Ask a question</h2>
        <p className="mt-2 max-w-md text-sm text-muted">
          Each statement in an answer links to the passage it came from. If no passage proves an answer,
          you’ll be told that.
        </p>
      </div>
    );
  }
  return (
    <div className="py-8">
      <h2 className="font-serif text-2xl font-semibold">Start with a document</h2>
      <ol className="mt-3 flex max-w-md list-decimal flex-col gap-1.5 pl-5 text-sm">
        <li>Upload a PDF, Word, text or Markdown file.</li>
        <li>Wait a moment while it is read.</li>
        <li>Ask a question, then open a source to check the answer against the page.</li>
      </ol>
      <p className="mt-3 max-w-md text-sm text-muted">Scanned pages can’t be read yet.</p>
    </div>
  );
}
