export type DomainErrorCode =
  | 'invalid_input'
  | 'unknown_store'
  | 'unknown_product'
  | 'insufficient_stock'
  | 'insufficient_cash'
  | 'insufficient_owner_funds'
  | 'capacity_exceeded'
  | 'stage_locked';

/**
 * A rule of the game was violated. `message` is shown to the player as is (Russian);
 * `details` carries the numbers so the UI and API clients can react without parsing text.
 */
export class DomainError extends Error {
  constructor(
    readonly code: DomainErrorCode,
    message: string,
    readonly details: Record<string, number | string> = {},
  ) {
    super(message);
    this.name = 'DomainError';
  }
}
