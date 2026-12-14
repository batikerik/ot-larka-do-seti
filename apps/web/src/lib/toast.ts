import { createContext, useContext } from 'react';

export interface Toast {
  message: string;
  tone?: 'info' | 'error';
}

export const ToastContext = createContext<(toast: Toast) => void>(() => {});
export const useToast = () => useContext(ToastContext);
