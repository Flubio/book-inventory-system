import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';

/** Refetches whenever another device changes the library. */
export function useLiveUpdates() {
  const queryClient = useQueryClient();
  useEffect(() => {
    const events = new EventSource('/api/events');
    events.onmessage = () => void queryClient.invalidateQueries();
    return () => events.close();
  }, [queryClient]);
}

/**
 * USB and Bluetooth scanners type like a very fast keyboard. This catches such a burst while
 * no form field has focus and jumps to the scan page with it, so scanning works from anywhere.
 */
export function useKeyboardWedge() {
  const navigate = useNavigate();
  const buffer = useRef({ text: '', at: 0 });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (target.closest('input, textarea, select')) return;
      const now = Date.now();
      const state = buffer.current;
      if (now - state.at > 60) state.text = '';
      state.at = now;
      if (event.key === 'Enter' && state.text.length >= 10) {
        event.preventDefault();
        navigate('/scan', { state: { code: state.text, key: now } });
        state.text = '';
      } else if (event.key.length === 1) state.text += event.key;
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navigate]);
}
