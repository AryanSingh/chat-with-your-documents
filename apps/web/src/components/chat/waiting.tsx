import { useEffect, useState } from 'react';

const CHECKING_AFTER_MS = 4000;

/** Answers are checked before they are shown, so there is nothing to stream; say what is happening. */
export function Waiting() {
  const [checking, setChecking] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setChecking(true), CHECKING_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <p role="status" className="text-sm text-muted motion-safe:animate-pulse">
      {checking ? 'Checking every statement against its source…' : 'Reading your documents…'}
    </p>
  );
}
