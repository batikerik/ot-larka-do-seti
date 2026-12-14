import type { Customer } from './useCustomers.ts';

/** A simple, original SVG shopper. */
export function CustomerFigure({ look, walking }: { look: Customer['look']; walking?: boolean }) {
  return (
    <svg viewBox="0 0 40 84" className="h-full w-auto overflow-visible" aria-hidden>
      <g className={walking ? 'animate-[bob_0.45s_ease-in-out_infinite]' : undefined}>
        <rect x="11" y="60" width="7" height="22" rx="3.5" fill="#3b3026" />
        <rect x="22" y="60" width="7" height="22" rx="3.5" fill="#3b3026" />
        <rect x="5" y="27" width="30" height="38" rx="13" fill={look.shirt} />
        <circle cx="20" cy="15" r="11" fill={look.skin} />
        <path d="M9 14a11 11 0 0 1 22 0c-3-4-8-5-11-5s-8 1-11 5z" fill={look.hair} />
        <circle cx="16" cy="16" r="1.3" fill="#2b2118" />
        <circle cx="24" cy="16" r="1.3" fill="#2b2118" />
      </g>
    </svg>
  );
}
