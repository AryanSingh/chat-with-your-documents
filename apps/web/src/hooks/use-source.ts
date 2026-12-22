import type { Citation } from '@app/shared';
import { useCallback, useEffect, useRef, useState } from 'react';

/** Below this width the source covers the whole screen. Keep in step with Tailwind's `lg`. */
const COVERS = '(max-width: 1023.98px)';

export function useSource() {
  const [citation, setCitation] = useState<Citation | null>(null);
  const [narrow, setNarrow] = useState(false);
  const opener = useRef<Element | null>(null);

  useEffect(() => {
    const query = window.matchMedia(COVERS);
    const update = () => setNarrow(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

  const open = useCallback((next: Citation) => {
    // Clicking a second chip keeps the first opener only if focus is inside the viewer itself.
    if (!document.activeElement?.closest('aside')) opener.current = document.activeElement;
    setCitation(next);
  }, []);

  const close = useCallback(() => {
    setCitation(null);
    // Wait a frame: the opener is inert until the viewer has gone.
    requestAnimationFrame(() => {
      if (opener.current instanceof HTMLElement) opener.current.focus();
    });
  }, []);

  return { citation, open, close, covering: narrow && citation !== null };
}
