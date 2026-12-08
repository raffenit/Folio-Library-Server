/**
 * App-wide feedback channel: modal alerts/confirms and transient toasts.
 *
 * Replaces react-native's Alert.alert, which is a no-op on react-native-web —
 * every error path that used it failed silently in the PWA. FeedbackHost
 * (mounted once in the root layout) renders whatever is queued here.
 *
 * State is immutable — useSyncExternalStore compares snapshot identity.
 */

export interface FeedbackButton {
  text: string;
  style?: 'default' | 'cancel' | 'destructive';
  onPress?: () => void | Promise<void>;
}

export interface AlertItem {
  id: number;
  title: string;
  message?: string;
  buttons: FeedbackButton[];
}

export interface ToastItem {
  id: number;
  message: string;
  kind: 'success' | 'error' | 'info';
}

export interface FeedbackState {
  alert: AlertItem | null;
  toasts: ToastItem[];
}

let state: FeedbackState = { alert: null, toasts: [] };
const alertQueue: AlertItem[] = [];
const listeners = new Set<() => void>();
let nextId = 1;

function setState(patch: Partial<FeedbackState>) {
  state = { ...state, ...patch };
  listeners.forEach(l => l());
}

export function subscribeFeedback(listener: () => void): () => void {
  listeners.add(listener);
  listener();
  return () => { listeners.delete(listener); };
}

export function getFeedbackState(): FeedbackState {
  return state;
}

function pumpAlertQueue() {
  if (!state.alert && alertQueue.length > 0) {
    setState({ alert: alertQueue.shift()! });
  }
}

/** Modal alert — drop-in replacement for Alert.alert(title, message, buttons). */
export function alert(title: string, message?: string, buttons?: FeedbackButton[]): void {
  alertQueue.push({
    id: nextId++,
    title,
    message,
    buttons: buttons?.length ? buttons : [{ text: 'OK' }],
  });
  pumpAlertQueue();
}

/** Two-button confirm dialog. */
export function confirm(
  title: string,
  message: string,
  onConfirm: () => void | Promise<void>,
  opts?: { confirmText?: string; cancelText?: string; destructive?: boolean }
): void {
  alert(title, message, [
    { text: opts?.cancelText ?? 'Cancel', style: 'cancel' },
    {
      text: opts?.confirmText ?? 'Confirm',
      style: opts?.destructive ? 'destructive' : 'default',
      onPress: onConfirm,
    },
  ]);
}

/** Auto-dismissing toast (handled by FeedbackHost's timer). */
export function toast(message: string, kind: ToastItem['kind'] = 'info'): void {
  setState({ toasts: [...state.toasts, { id: nextId++, message, kind }] });
}

/** Host calls this when the user taps a button or the backdrop. */
export function dismissAlert(buttonIndex?: number): void {
  const current = state.alert;
  if (!current) return;
  setState({ alert: null });
  const btn = buttonIndex != null ? current.buttons[buttonIndex] : undefined;
  void btn?.onPress?.();
  pumpAlertQueue();
}

/** Host calls this when a toast times out or is tapped. */
export function dismissToast(id: number): void {
  setState({ toasts: state.toasts.filter(t => t.id !== id) });
}

/** Test helper — reset all state between tests. */
export function __resetFeedbackForTests(): void {
  state = { alert: null, toasts: [] };
  alertQueue.length = 0;
}
