import type { GameView } from '@game/domain';
import { ArrowRightLeft, HandCoins, PackagePlus, ShoppingBasket } from 'lucide-react';
import { useState } from 'react';
import { ActionDialog, type ActionKind } from '../components/ActionDialogs.tsx';
import { ChainMap } from '../components/ChainMap.tsx';
import { Feed } from '../components/Feed.tsx';
import { Button, ErrorBox, SectionTitle, Spinner } from '../components/ui.tsx';
import { ApiError } from '../lib/api.ts';
import { formatMoney } from '../lib/format.ts';
import { useCommand, useFeed, useProgress, useStock } from '../lib/queries.ts';
import { useSetStore, useStoreId } from '../lib/store-context.tsx';
import { useToast } from '../lib/toast.ts';
import { Scene } from '../scene/Scene.tsx';
import { useCustomers, type Customer } from '../scene/useCustomers.ts';

export function ShopScreen({ game }: { game: GameView }) {
  const storeId = useStoreId();
  const stock = useStock(storeId);
  const feed = useFeed(storeId);
  const [dialog, setDialog] = useState<ActionKind | null>(null);
  const { customers, setMood } = useCustomers(stock.data);
  const command = useCommand();
  const toast = useToast();
  const store = game.stores.find((s) => s.id === storeId);
  const progress = useProgress();
  const setStore = useSetStore();

  const serve = (c: Customer) => {
    const item = stock.data?.find((s) => s.productId === c.productId);
    command.mutate(
      { type: 'sale', storeId, items: [{ productId: c.productId, qty: c.qty }] },
      {
        onSuccess: () => setMood(c.id, 'happy'),
        onError: (e) => {
          setMood(c.id, 'sad');
          toast({
            tone: 'error',
            message:
              e instanceof ApiError && e.code === 'insufficient_stock'
                ? `${e.message} Покупатель ушёл — закажите «${item?.name}» у поставщика.`
                : e.message,
          });
        },
      },
    );
  };

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_22rem] xl:gap-6">
      <div className="flex min-w-0 flex-col gap-4">
        {game.stage === 'chain' && progress.data && progress.data.network.length > 1 && (
          <ChainMap rows={progress.data.network} onPick={setStore} activeId={storeId} />
        )}
        {stock.isPending ? (
          <Spinner />
        ) : stock.isError ? (
          <ErrorBox error={stock.error} onRetry={() => void stock.refetch()} />
        ) : (
          <Scene
            game={game}
            storeId={storeId}
            stock={stock.data}
            customers={customers}
            onServe={serve}
          />
        )}

        <section className="card p-4" aria-label="Действия">
          <SectionTitle
            aside={
              store && (
                <span className="text-xs text-muted">
                  Склад: <b className="num text-ink">{store.unitsOnHand}</b> из {store.capacity} шт.
                  · доставка {formatMoney(game.deliveryFee)}
                </span>
              )
            }
          >
            Что делаем?
          </SectionTitle>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <Button variant="primary" icon={PackagePlus} onClick={() => setDialog('purchase')}>
              Заказать товар
            </Button>
            <Button variant="secondary" icon={ShoppingBasket} onClick={() => setDialog('sale')}>
              Продать
            </Button>
            <Button variant="plum" icon={HandCoins} onClick={() => setDialog('money')}>
              Деньги владельца
            </Button>
            {game.stores.length > 1 && (
              <Button
                variant="secondary"
                icon={ArrowRightLeft}
                onClick={() => setDialog('transfer')}
                className="sm:col-span-3"
              >
                Переместить товар или деньги в другую точку
              </Button>
            )}
          </div>
          <p className="mt-3 text-xs text-muted">
            Покупатели на сцене просят товар — нажмите на покупателя, чтобы продать. Если товара
            нет, он уйдёт ни с чем.
          </p>
        </section>
      </div>

      <section className="card flex max-h-[calc(100dvh-9rem)] min-h-64 flex-col p-4 xl:sticky xl:top-24">
        <SectionTitle>Лента событий</SectionTitle>
        <div className="-mx-1 flex-1 overflow-y-auto px-1">
          {feed.isPending ? (
            <Spinner />
          ) : feed.isError ? (
            <ErrorBox error={feed.error} onRetry={() => void feed.refetch()} />
          ) : (
            <Feed operations={feed.data.rows} />
          )}
        </div>
      </section>

      {stock.data && (
        <ActionDialog
          kind={dialog}
          onClose={() => setDialog(null)}
          game={game}
          storeId={storeId}
          stock={stock.data}
        />
      )}
    </div>
  );
}
