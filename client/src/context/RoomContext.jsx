import { createContext, useContext } from 'react';

/**
 * Room context — the single place a page reads its room from.
 *
 * Both the TV and the phone render from the same shape, so components like the
 * queue list and the now-playing banner are written once and used on either
 * surface.
 */
const RoomContext = createContext(null);

export const RoomProvider = RoomContext.Provider;

export const useRoom = () => {
  const ctx = useContext(RoomContext);
  if (!ctx) {
    throw new Error('useRoom must be used inside a RoomProvider');
  }
  return ctx;
};

export default RoomContext;
