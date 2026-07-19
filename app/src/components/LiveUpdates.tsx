import { useWebSocketUpdates } from '../api/useWebSocketUpdates';

// Mounted once near the app root (App.tsx). Renders nothing - just
// keeps a live WebSocket connection open and invalidates the right
// TanStack Query keys as events arrive (SPEC.md section 10).
export function LiveUpdates() {
  useWebSocketUpdates();
  return null;
}
