import { Component, type ErrorInfo, type ReactNode } from 'react';
import { ErrorBox } from './ui.tsx';

/**
 * Catches a render error so one broken screen shows a message instead of a blank page
 * (without it React unmounts the whole app). Give it a `key` that changes on navigation:
 * moving to another screen then starts clean.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error, info.componentStack);
  }

  override render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="mx-auto max-w-2xl p-4">
        <ErrorBox
          error={
            new Error(
              `Этот экран не смог отрисоваться: ${this.state.error.message}. Данные игры не пострадали — журнал и кассы хранятся на сервере.`,
            )
          }
          onRetry={() => this.setState({ error: null })}
        />
        <p className="mt-3 text-sm text-ink-2">
          Если ошибка повторяется, обновите страницу или откройте другой раздел.
        </p>
      </div>
    );
  }
}
