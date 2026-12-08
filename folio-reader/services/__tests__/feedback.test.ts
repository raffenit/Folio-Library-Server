import {
  alert,
  confirm,
  toast,
  dismissAlert,
  dismissToast,
  getFeedbackState,
  __resetFeedbackForTests,
} from '../feedback';

beforeEach(() => __resetFeedbackForTests());

describe('alert', () => {
  it('shows the alert immediately with a default OK button', () => {
    alert('Oops', 'Something failed');
    const { alert: current } = getFeedbackState();
    expect(current?.title).toBe('Oops');
    expect(current?.message).toBe('Something failed');
    expect(current?.buttons).toEqual([{ text: 'OK' }]);
  });

  it('queues alerts — only one shows at a time', () => {
    alert('First');
    alert('Second');
    expect(getFeedbackState().alert?.title).toBe('First');
    dismissAlert();
    expect(getFeedbackState().alert?.title).toBe('Second');
  });

  it('runs the pressed button onPress then dismisses', () => {
    const onPress = jest.fn();
    alert('Confirm?', 'Really?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Yes', onPress },
    ]);
    dismissAlert(1);
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(getFeedbackState().alert).toBeNull();
  });

  it('dismissing without an index does not fire any button', () => {
    const onPress = jest.fn();
    alert('Hi', undefined, [{ text: 'OK', onPress }]);
    dismissAlert();
    expect(onPress).not.toHaveBeenCalled();
    expect(getFeedbackState().alert).toBeNull();
  });
});

describe('confirm', () => {
  it('builds cancel + confirm buttons wired to onConfirm', () => {
    const onConfirm = jest.fn();
    confirm('Delete?', 'This cannot be undone', onConfirm, { destructive: true });
    const { alert: current } = getFeedbackState();
    expect(current?.buttons).toHaveLength(2);
    expect(current?.buttons[0].style).toBe('cancel');
    expect(current?.buttons[1].style).toBe('destructive');
    dismissAlert(1);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});

describe('toast', () => {
  it('adds a toast visible in state', () => {
    toast('Saved', 'success');
    const { toasts } = getFeedbackState();
    expect(toasts).toHaveLength(1);
    expect(toasts[0].message).toBe('Saved');
    expect(toasts[0].kind).toBe('success');
  });

  it('dismissToast removes only that toast', () => {
    toast('One');
    toast('Two');
    const [first] = getFeedbackState().toasts;
    dismissToast(first.id);
    expect(getFeedbackState().toasts.map(t => t.message)).toEqual(['Two']);
  });
});
