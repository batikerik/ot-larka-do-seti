import { CircleAlert, CircleCheck, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useState, type ReactNode } from 'react';
import { ToastContext, type Toast } from '../lib/toast.ts';
import { cx } from './ui.tsx';

let nextId = 1;

/** Short messages after each action, announced to screen readers via aria-live. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<(Toast & { id: number })[]>([]);
  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const push = useCallback(
    (toast: Toast) => {
      const id = nextId++;
      setToasts((t) => [...t.slice(-3), { ...toast, id }]);
      setTimeout(() => dismiss(id), toast.tone === 'error' ? 7000 : 4000);
    },
    [dismiss],
  );

  return (
    <ToastContext.Provider value={push}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-20 z-50 flex flex-col items-center gap-2 px-3 lg:bottom-6"
      >
        <AnimatePresence>
          {toasts.map((t) => (
            <motion.div
              key={t.id}
              layout
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              role={t.tone === 'error' ? 'alert' : 'status'}
              className={cx(
                'pointer-events-auto flex w-full max-w-md items-start gap-3 rounded-2xl px-4 py-3 shadow-lg',
                t.tone === 'error' ? 'bg-loss text-white' : 'bg-ink text-paper',
              )}
            >
              {t.tone === 'error' ? (
                <CircleAlert className="mt-0.5 size-5 shrink-0" aria-hidden />
              ) : (
                <CircleCheck className="mt-0.5 size-5 shrink-0 text-mustard" aria-hidden />
              )}
              <p className="flex-1 text-sm font-semibold">{t.message}</p>
              <button
                type="button"
                onClick={() => dismiss(t.id)}
                aria-label="Скрыть сообщение"
                className="rounded-full p-0.5 opacity-70 hover:opacity-100"
              >
                <X className="size-4" aria-hidden />
              </button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}
