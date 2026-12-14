import type { OperationView } from '@game/domain';
import { useEffect, useRef } from 'react';

type Listener = (ops: OperationView[]) => void;
const listeners = new Set<Listener>();

/** Broadcasts freshly committed operations so the scene can animate them (+₽, −шт., truck). */
export function emitOperations(ops: OperationView[]) {
  for (const l of listeners) l(ops);
}

export function useOperationEvents(listener: Listener) {
  const ref = useRef(listener);
  useEffect(() => {
    ref.current = listener;
  });
  useEffect(() => {
    const l: Listener = (ops) => ref.current(ops);
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, []);
}
