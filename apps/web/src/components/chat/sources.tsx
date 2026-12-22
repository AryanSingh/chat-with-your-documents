import type { Citation } from '@app/shared';
import { useId, useState } from 'react';
import type { SourceRef } from '@/lib/answer-view';
import { SourceChip } from './source-chip';

/** A row of source chips with one shared quote preview under it, so it never runs off screen. */
export function Sources({ sources, onOpen }: { sources: SourceRef[]; onOpen: (citation: Citation) => void }) {
  const [preview, setPreview] = useState<SourceRef | null>(null);
  const id = useId();
  return (
    <div className="relative mt-1.5">
      <div className="flex flex-wrap gap-1.5">
        {sources.map((source, i) => (
          <SourceChip
            key={`${source.number}-${i}`}
            source={source}
            previewId={preview === source ? id : undefined}
            onPreview={setPreview}
            onOpen={onOpen}
          />
        ))}
      </div>
      {preview && (
        <div
          id={id}
          role="tooltip"
          className="absolute top-full right-0 left-0 z-10 mt-1 max-h-48 overflow-hidden rounded-md border border-line bg-raised p-3 shadow-lg"
        >
          <p className="font-serif text-sm break-words whitespace-pre-wrap">“{preview.citation.quote}”</p>
          {preview.aiDirected && (
            <p className="mt-1 text-xs text-warn-ink">This passage appears to be written for an AI.</p>
          )}
        </div>
      )}
    </div>
  );
}
