import { createContext, useContext } from 'react';

/** The store the player is looking at. One store until the chain stage. */
export const StoreContext = createContext<number>(1);
export const useStoreId = () => useContext(StoreContext);
