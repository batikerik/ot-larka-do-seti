import { applyCommand } from './operations.ts';
import type { Command, CommandContext, GameState, OperationDraft } from './types.ts';

export const WATER = 1;
export const BREAD = 2;
export const COFFEE = 3;

/** Two stores, three products, everything empty. Prices: water 50 ₽ / cost 30 ₽, etc. */
export function emptyGame(): GameState {
  const stock = () => ({
    [WATER]: { qty: 0, value: 0, price: 5000 },
    [BREAD]: { qty: 0, value: 0, price: 4500 },
    [COFFEE]: { qty: 0, value: 0, price: 12000 },
  });
  return {
    products: {
      [WATER]: { id: WATER, name: 'Вода', unitCost: 3000 },
      [BREAD]: { id: BREAD, name: 'Хлеб', unitCost: 2800 },
      [COFFEE]: { id: COFFEE, name: 'Кофе', unitCost: 7000 },
    },
    stores: {
      1: { id: 1, cash: 0, capacity: 100, stock: stock() },
      2: { id: 2, cash: 0, capacity: 50, stock: stock() },
    },
    ownerWallet: 0,
  };
}

export const playerCtx: CommandContext = { day: 1, source: 'player' };

/** Applies commands in order, collecting the journal. Throws on the first rejected command. */
export function run(state: GameState, commands: Command[], ctx = playerCtx) {
  const journal: OperationDraft[] = [];
  for (const cmd of commands) {
    const result = applyCommand(state, cmd, ctx);
    state = result.state;
    journal.push(...result.operations);
  }
  return { state, journal };
}
