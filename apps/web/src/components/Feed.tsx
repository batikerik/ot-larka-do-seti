import type { OperationType, OperationView } from '@game/domain';
import {
  ArrowLeftRight,
  Ban,
  Coins,
  HandCoins,
  PiggyBank,
  Receipt,
  ScrollText,
  ShoppingBasket,
  Tag,
  Truck,
  TrendingUp,
  UserX,
  type LucideIcon,
} from 'lucide-react';
import { EXPENSE_LABELS, OPERATION_LABELS, SOURCE_LABELS, formatMoney } from '../lib/format.ts';
import { Badge, Empty, Money, cx } from './ui.tsx';

export const OPERATION_ICONS: Record<OperationType, LucideIcon> = {
  capital: Coins,
  purchase: Truck,
  sale: ShoppingBasket,
  sale_missed: UserX,
  expense: Receipt,
  withdrawal: HandCoins,
  deposit: PiggyBank,
  transfer: ArrowLeftRight,
  upgrade: TrendingUp,
  order_rejected: Ban,
  price_change: Tag,
};

export function operationTitle(op: OperationView): string {
  if (op.type === 'expense' && op.expenseKind)
    return `Расход: ${EXPENSE_LABELS[op.expenseKind].toLowerCase()}`;
  return OPERATION_LABELS[op.type];
}

/** Event feed: every operation in plain words with what it changed (before → after). */
export function Feed({ operations }: { operations: OperationView[] }) {
  if (operations.length === 0) {
    return (
      <Empty icon={ScrollText} title="Пока ничего не произошло">
        Закажите товар у поставщика — поставка появится здесь.
      </Empty>
    );
  }
  return (
    <ol className="flex flex-col gap-2" aria-label="Лента событий">
      {operations.map((op) => (
        <FeedItem key={op.id} op={op} />
      ))}
    </ol>
  );
}

function FeedItem({ op }: { op: OperationView }) {
  const Icon = OPERATION_ICONS[op.type];
  const refused = op.type === 'order_rejected' || op.type === 'sale_missed';
  return (
    <li
      className={cx(
        'rounded-xl p-3 ring-1',
        refused ? 'bg-loss-soft/50 ring-loss/20' : 'bg-card ring-line',
      )}
    >
      <div className="flex items-start gap-3">
        <span
          className={cx(
            'grid size-8 shrink-0 place-items-center rounded-lg',
            op.cashDelta > 0
              ? 'bg-bottle-soft text-bottle'
              : op.cashDelta < 0
                ? 'bg-terra-soft text-terra-dark'
                : 'bg-paper-2 text-ink-2',
          )}
        >
          <Icon className="size-4" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline justify-between gap-x-2">
            <p className="text-sm font-bold">{operationTitle(op)}</p>
            {op.cashDelta !== 0 && (
              <Money value={op.cashDelta} signed className="text-sm font-extrabold" />
            )}
          </div>
          <p className="text-xs text-muted">
            День {op.day} · #{op.id}{' '}
            {op.source !== 'player' && (
              <Badge tone={op.source === 'automation' ? 'plum' : 'neutral'} className="ml-1">
                {SOURCE_LABELS[op.source]}
              </Badge>
            )}
          </p>
          {op.note && op.type !== 'sale' && <p className="mt-1 text-xs text-ink-2">{op.note}</p>}
          <ul className="mt-1.5 flex flex-col gap-0.5 text-xs">
            {op.lines.map((l) => (
              <li key={l.productId} className="num flex flex-wrap gap-x-2 text-ink-2">
                <span className="font-semibold text-ink">
                  {l.productName} ×{l.qty}
                </span>
                {l.qtyDelta !== 0 ? (
                  <span>
                    остаток {l.qtyBefore} → <b className="text-ink">{l.qtyAfter}</b>
                  </span>
                ) : op.type === 'price_change' ? (
                  <span>новая цена {formatMoney(l.unitPrice)}</span>
                ) : (
                  <span>остаток не изменился ({l.qtyAfter})</span>
                )}
              </li>
            ))}
            {op.cashDelta !== 0 && (
              <li className="num text-ink-2">
                касса {formatMoney(op.cashBefore)} →{' '}
                <b className="text-ink">{formatMoney(op.cashAfter)}</b>
              </li>
            )}
            {op.ownerDelta !== 0 && (
              <li className="num text-plum">
                кошелёк владельца {formatMoney(op.ownerAfter - op.ownerDelta)} →{' '}
                <b>{formatMoney(op.ownerAfter)}</b>
              </li>
            )}
          </ul>
        </div>
      </div>
    </li>
  );
}
