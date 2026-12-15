import { CircleAlert, LoaderCircle, type LucideIcon } from 'lucide-react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { formatMoney } from '../lib/format.ts';

export function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(' ');
}

type Variant = 'primary' | 'secondary' | 'ghost' | 'plum' | 'danger';
const VARIANTS: Record<Variant, string> = {
  primary: 'bg-terra text-white hover:bg-terra-dark shadow-[0_2px_0_#8a3422]',
  secondary: 'bg-card text-ink ring-1 ring-line hover:bg-paper-2',
  ghost: 'text-ink-2 hover:bg-paper-2',
  plum: 'bg-plum text-white hover:brightness-110 shadow-[0_2px_0_#3f3463]',
  danger: 'bg-loss text-white hover:brightness-110',
};

/** Button look, also for links that act as buttons (a file download). */
export function buttonClass(variant: Variant = 'secondary', className?: string) {
  return cx(
    'inline-flex min-h-10 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition',
    'disabled:cursor-not-allowed disabled:opacity-50 active:translate-y-px',
    VARIANTS[variant],
    className,
  );
}

export function Button({
  variant = 'secondary',
  icon: Icon,
  loading,
  className,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  icon?: LucideIcon;
  loading?: boolean;
}) {
  return (
    <button
      type="button"
      {...props}
      disabled={props.disabled || loading}
      className={buttonClass(variant, className)}
    >
      {loading ? (
        <LoaderCircle className="size-4 animate-spin" aria-hidden />
      ) : (
        Icon && <Icon className="size-4" aria-hidden />
      )}
      {children}
    </button>
  );
}

/** Money with colour by sign: green in, red out. */
export function Money({
  value,
  signed,
  className,
}: {
  value: number;
  signed?: boolean;
  className?: string;
}) {
  const tone = !signed || value === 0 ? '' : value > 0 ? 'text-bottle' : 'text-loss';
  return (
    <span className={cx('num whitespace-nowrap', tone, className)}>
      {formatMoney(value, { sign: signed })}
    </span>
  );
}

export function Spinner({ label = 'Загрузка…' }: { label?: string }) {
  return (
    <div role="status" className="flex items-center justify-center gap-2 p-8 text-muted">
      <LoaderCircle className="size-5 animate-spin" aria-hidden />
      <span>{label}</span>
    </div>
  );
}

export function ErrorBox({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const message = error instanceof Error ? error.message : 'Что-то пошло не так.';
  return (
    <div
      role="alert"
      className="flex flex-wrap items-start gap-3 rounded-2xl bg-loss-soft p-4 text-loss"
    >
      <CircleAlert className="mt-0.5 size-5 shrink-0" aria-hidden />
      <p className="flex-1 font-semibold">{message}</p>
      {onRetry && (
        <Button variant="secondary" onClick={onRetry}>
          Повторить
        </Button>
      )}
    </div>
  );
}

export function Empty({
  icon: Icon,
  title,
  children,
}: {
  icon: LucideIcon;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-10 text-center text-muted">
      <Icon className="size-10 text-line" aria-hidden />
      <p className="font-display text-sm text-ink-2">{title}</p>
      {children && <div className="max-w-sm text-sm">{children}</div>}
    </div>
  );
}

export function Badge({
  tone = 'neutral',
  children,
  className,
}: {
  tone?: 'neutral' | 'terra' | 'bottle' | 'plum' | 'mustard' | 'loss';
  children: ReactNode;
  className?: string;
}) {
  const tones = {
    neutral: 'bg-paper-2 text-ink-2',
    terra: 'bg-terra-soft text-terra-dark',
    bottle: 'bg-bottle-soft text-bottle',
    plum: 'bg-plum-soft text-plum',
    mustard: 'bg-mustard-soft text-ink',
    loss: 'bg-loss-soft text-loss',
  };
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold whitespace-nowrap',
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function SectionTitle({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-display text-base font-semibold">{children}</h2>
      {aside}
    </div>
  );
}
