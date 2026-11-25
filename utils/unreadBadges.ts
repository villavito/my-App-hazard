// Lets a screen ask the tab bar to recount its unread badges right away
// (after reading or deleting a message), instead of waiting for the
// once-a-minute check.
type Listener = () => void;

const listeners = new Set<Listener>();

export function refreshUnreadBadges() {
  listeners.forEach((listener) => listener());
}

export function onRefreshUnreadBadges(listener: Listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
