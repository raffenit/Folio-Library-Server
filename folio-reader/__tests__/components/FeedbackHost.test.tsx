import React from 'react';
import { render, fireEvent, act } from '@testing-library/react-native';
import FeedbackHost from '../../components/FeedbackHost';
import { ThemeProvider } from '../../contexts/ThemeContext';
import { alert, toast, __resetFeedbackForTests, getFeedbackState } from '../../services/feedback';

const wrap = (ui: React.ReactElement) => render(<ThemeProvider>{ui}</ThemeProvider>);

beforeEach(() => __resetFeedbackForTests());

describe('FeedbackHost', () => {
  it('renders an alert title, message, and buttons', () => {
    act(() => {
      alert('Delete book?', 'This cannot be undone', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive' },
      ]);
    });
    const { getByText } = wrap(<FeedbackHost />);
    expect(getByText('Delete book?')).toBeTruthy();
    expect(getByText('This cannot be undone')).toBeTruthy();
    expect(getByText('Cancel')).toBeTruthy();
    expect(getByText('Delete')).toBeTruthy();
  });

  it('pressing a button fires onPress and dismisses the alert', () => {
    const onPress = jest.fn();
    act(() => {
      alert('Sure?', undefined, [{ text: 'Yes', onPress }]);
    });
    const { getByText, queryByText } = wrap(<FeedbackHost />);
    fireEvent.press(getByText('Yes'));
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(queryByText('Sure?')).toBeNull();
  });

  it('renders a toast and dismisses it on tap', () => {
    act(() => {
      toast('Scan started', 'success');
    });
    const { getByText, queryByText } = wrap(<FeedbackHost />);
    expect(getByText('Scan started')).toBeTruthy();
    fireEvent.press(getByText('Scan started'));
    expect(queryByText('Scan started')).toBeNull();
    expect(getFeedbackState().toasts).toHaveLength(0);
  });

  it('auto-dismisses toasts after the timeout', () => {
    jest.useFakeTimers();
    try {
      act(() => {
        toast('Temporary', 'info');
      });
      const { queryByText } = wrap(<FeedbackHost />);
      expect(queryByText('Temporary')).toBeTruthy();
      act(() => {
        jest.advanceTimersByTime(3000);
      });
      expect(queryByText('Temporary')).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });
});
