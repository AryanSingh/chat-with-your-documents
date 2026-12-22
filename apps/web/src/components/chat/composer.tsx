import { LIMITS } from '@app/shared';
import { useState, type KeyboardEvent } from 'react';

type Props = {
  disabled: boolean;
  busy: boolean;
  scope: { chosen: number; total: number };
  onClearScope: () => void;
  onSend: (question: string) => void;
};

export function Composer({ disabled, busy, scope, onClearScope, onSend }: Props) {
  const [text, setText] = useState('');
  const blocked = disabled || busy || !text.trim();

  function send() {
    if (blocked) return;
    onSend(text.trim());
    setText('');
  }
  function onKeyDown(e: KeyboardEvent) {
    // While an input method is composing, Enter accepts a candidate; it must not send.
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    send();
  }

  return (
    <form
      className="border-t border-line bg-surface px-4 py-3"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <div className="mx-auto max-w-2xl">
        {scope.chosen > 0 && (
          <p className="mb-1.5 text-xs text-muted">
            Asking {scope.chosen} of {scope.total} documents.{' '}
            <button type="button" className="text-accent underline" onClick={onClearScope}>
              Ask all
            </button>
          </p>
        )}
        <div className="flex items-end gap-2">
          <label htmlFor="question" className="sr-only">
            Your question
          </label>
          <textarea
            id="question"
            rows={2}
            maxLength={LIMITS.maxQuestionChars}
            value={text}
            disabled={disabled}
            placeholder={disabled ? 'Upload a document first' : 'Ask about your documents'}
            className="field max-h-40 min-h-11 resize-y"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKeyDown}
          />
          <button type="submit" className="btn btn-primary min-h-11" disabled={blocked}>
            Ask
          </button>
        </div>
        <p className="mt-1 hidden text-xs text-muted sm:block">Enter to send, Shift+Enter for a new line.</p>
      </div>
    </form>
  );
}
