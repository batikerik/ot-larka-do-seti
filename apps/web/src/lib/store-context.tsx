import { createContext, useContext } from 'react';

interface StoreSelection {
  storeId: number;
  setStoreId: (id: number) => void;
}

/** The store the player is looking at. One store until the chain stage. */
export const StoreContext = createContext<StoreSelection>({ storeId: 1, setStoreId: () => {} });
export const useStoreId = () => useContext(StoreContext).storeId;
export const useSetStore = () => useContext(StoreContext).setStoreId;
