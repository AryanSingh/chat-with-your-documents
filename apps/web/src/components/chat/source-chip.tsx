import type { Citation } from '@app/shared';
import type { SourceRef } from '@/lib/answer-view';

type Props = {
  source: SourceRef;
  previewId: string | undefined;
  onPreview: (source: SourceRef | null) => void;
  onOpen: (citation: Citation) => void;
};

export function SourceChip({ source, previewId, onPreview, onOpen }: Props) {
  return (
    <button
      type="button"
      aria-label={`Source ${source.number}: ${source.label}`}
      aria-describedby={previewId}
      className="inline-flex min-h-7 max-w-full items-center gap-1.5 rounded border border-line bg-raised pr-2 text-left text-xs text-muted hover:border-accent hover:text-ink"
      onClick={() => onOpen(source.citation)}
      onMouseEnter={() => onPreview(source)}
      onMouseLeave={() => onPreview(null)}
      onFocus={() => onPreview(source)}
      onBlur={() => onPreview(null)}
      onKeyDown={(e) => e.key === 'Escape' && onPreview(null)}
    >
      <span className="flex min-w-6 items-center justify-center self-stretch rounded-l bg-accent-soft font-semibold text-accent tabular-nums">
        {source.number}
      </span>
      <span className="truncate">{source.label}</span>
    </button>
  );
}
