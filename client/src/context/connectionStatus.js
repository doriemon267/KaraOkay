/**
 * The three states every networked screen needs to render honestly, in one
 * place, so no page has to invent its own spinner logic.
 */

export const Status = {
  IDLE: 'idle',
  CONNECTING: 'connecting',
  JOINING: 'joining',
  JOINED: 'joined',
  ERROR: 'error',
};

export const statusLabel = (status) => {
  switch (status) {
    case Status.CONNECTING:
      return 'Connecting to the room…';
    case Status.JOINING:
      return 'Joining…';
    case Status.JOINED:
      return 'Live';
    case Status.ERROR:
      return 'Offline';
    default:
      return 'Not connected';
  }
};

export const statusColor = (status) => {
  switch (status) {
    case Status.JOINED:
      return 'success';
    case Status.ERROR:
      return 'error';
    case Status.CONNECTING:
    case Status.JOINING:
      return 'warning';
    default:
      return 'default';
  }
};

export default Status;
