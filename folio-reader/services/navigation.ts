import type { Href, Router } from 'expo-router';

/**
 * Back that always lands somewhere useful. After a reload or a deep link the
 * history stack is empty and `router.back()` is a no-op, so fall back to the
 * given route (the screen's logical parent) instead.
 */
export function goBack(router: Router, fallback: Href): void {
  if (router.canGoBack()) router.back();
  else router.replace(fallback);
}
