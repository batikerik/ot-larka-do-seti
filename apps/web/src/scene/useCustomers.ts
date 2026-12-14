import type { StockRow } from '@game/domain';
import { useCallback, useEffect, useRef, useState } from 'react';

export type Mood = 'waiting' | 'happy' | 'sad';

export interface Customer {
  id: number;
  productId: number;
  qty: number;
  mood: Mood;
  look: { skin: string; shirt: string; hair: string };
}

const SKINS = ['#f1c7a3', '#d9a27a', '#a8714f', '#7a4e33', '#f5d9c0'];
const SHIRTS = ['#2f5d50', '#5b4b8a', '#c8553d', '#e0a526', '#3d6f9e', '#8a5a44'];
const HAIRS = ['#2b2118', '#6b4a2b', '#c99b5a', '#a7412b', '#888079'];

const MAX_WAITING = 3;
const PATIENCE_MS = 25_000;
const pick = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)]!;

/**
 * Walk-in customers of the scene. They are a visual, interactive layer: each one wants a product
 * and the player serves them with a click (a real sale through the API). Nothing is recorded
 * until the player acts; the deterministic, recorded customer flow comes from the day simulation.
 */
export function useCustomers(stock: StockRow[] | undefined) {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const nextId = useRef(1);
  const stockRef = useRef(stock);
  const customersRef = useRef(customers);
  useEffect(() => {
    stockRef.current = stock;
    customersRef.current = customers;
  });

  const remove = useCallback((id: number) => {
    setCustomers((list) => list.filter((c) => c.id !== id));
  }, []);

  const setMood = useCallback(
    (id: number, mood: Mood) => {
      setCustomers((list) => list.map((c) => (c.id === id ? { ...c, mood } : c)));
      if (mood !== 'waiting') setTimeout(() => remove(id), 1600);
    },
    [remove],
  );

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      timer = setTimeout(spawn, 3500 + Math.random() * 3500);
    };
    const spawn = () => {
      const products = stockRef.current;
      const waiting = customersRef.current.filter((c) => c.mood === 'waiting').length;
      if (products?.length && document.visibilityState === 'visible' && waiting < MAX_WAITING) {
        const customer: Customer = {
          id: nextId.current++,
          productId: pick(products).productId,
          qty: Math.random() < 0.7 ? 1 : 2,
          mood: 'waiting',
          look: { skin: pick(SKINS), shirt: pick(SHIRTS), hair: pick(HAIRS) },
        };
        setCustomers((list) => [...list, customer]);
        // Out of patience: leaves unhappy unless served by then.
        setTimeout(() => {
          setCustomers((list) =>
            list.map((c) =>
              c.id === customer.id && c.mood === 'waiting' ? { ...c, mood: 'sad' } : c,
            ),
          );
          setTimeout(() => remove(customer.id), 1600);
        }, PATIENCE_MS);
      }
      schedule();
    };
    timer = setTimeout(spawn, 800);
    return () => clearTimeout(timer);
  }, [remove]);

  return { customers, setMood };
}
