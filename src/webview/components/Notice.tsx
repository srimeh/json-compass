import { useCallback, useEffect, useState } from 'react';
import { Check } from 'lucide-react';

/** A short message that disappears by itself. */
export function useNotice() {
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 2500);
    return () => clearTimeout(t);
  }, [notice]);
  const flash = useCallback((message: string) => setNotice(message), []);
  const element = (
    <div role="status" className="pointer-events-none absolute inset-x-0 bottom-6 z-20 flex justify-center">
      {notice && (
        <span className="flex items-center gap-1.5 rounded-full bg-zinc-900 px-4 py-2 text-white shadow-lg dark:bg-zinc-100 dark:text-zinc-900">
          <Check size={14} /> {notice}
        </span>
      )}
    </div>
  );
  return { flash, element };
}
