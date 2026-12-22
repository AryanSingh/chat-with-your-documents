import type { Answer, Citation } from '@app/shared';
import { toAnswerView } from '@/lib/answer-view';
import { Sources } from './sources';

export function AnswerBlock({ answer, onOpen }: { answer: Answer; onOpen: (citation: Citation) => void }) {
  const view = toAnswerView(answer);
  return (
    <article aria-label="Answer" className="flex flex-col gap-3">
      {view.headline && <p className="font-medium">{view.headline}</p>}
      {view.claims.length > 0 && (
        <ul className="flex flex-col gap-4">
          {view.claims.map((claim, i) => (
            <li key={i}>
              <p className="font-serif text-lg leading-relaxed break-words whitespace-pre-wrap">{claim.text}</p>
              <Sources sources={claim.sources} onOpen={onOpen} />
            </li>
          ))}
        </ul>
      )}
      {view.related.length > 0 && (
        <section aria-label={view.relatedTitle ?? undefined} className="border-l-2 border-line pl-3">
          <h3 className="text-xs font-semibold text-muted">{view.relatedTitle}</h3>
          <ul className="mt-2 flex flex-col gap-3">
            {view.related.map((source, i) => (
              <li key={i}>
                <p className="line-clamp-3 font-serif text-sm break-words text-muted">“{source.citation.quote}”</p>
                <Sources sources={[source]} onOpen={onOpen} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {view.notices.map((notice) => (
        <p
          key={notice.text}
          className={`rounded-md px-3 py-1.5 text-sm ${notice.tone === 'warn' ? 'bg-warn-soft text-warn-ink' : 'bg-accent-soft'}`}
        >
          {notice.text}
        </p>
      ))}
    </article>
  );
}
