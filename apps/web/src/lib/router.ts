import { useEffect, useState } from 'react';

export const ROUTES = [
  'shop',
  'stock',
  'journal',
  'automation',
  'analytics',
  'reconciliation',
  'growth',
] as const;
export type Route = (typeof ROUTES)[number];

function read(): Route {
  const hash = window.location.hash.replace(/^#\/?/, '');
  return (ROUTES as readonly string[]).includes(hash) ? (hash as Route) : 'shop';
}

/** Minimal hash router: screens get shareable URLs (#/journal) without a routing library. */
export function useRoute(): [Route, (r: Route) => void] {
  const [route, setRoute] = useState<Route>(read);
  useEffect(() => {
    const onChange = () => setRoute(read());
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return [route, (r) => (window.location.hash = `/${r}`)];
}
