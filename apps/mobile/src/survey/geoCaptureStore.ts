import { create } from 'zustand';

/**
 * Hand-off between a GPS question and the full-screen capture: the question opens the capture
 * with a request id and its current value, the capture writes the result under the same id.
 */
type GeoCaptureState = {
  initial: Record<string, string | null>;
  results: Record<string, string>;
  open: (requestId: string, initial: string | null) => void;
  finish: (requestId: string, value: string) => void;
  consume: (requestId: string) => void;
};

export const useGeoCaptureStore = create<GeoCaptureState>((set) => ({
  initial: {},
  results: {},
  open: (requestId, initial) => set((s) => ({ initial: { ...s.initial, [requestId]: initial } })),
  finish: (requestId, value) => set((s) => ({ results: { ...s.results, [requestId]: value } })),
  consume: (requestId) =>
    set((s) => {
      const initial = { ...s.initial };
      const results = { ...s.results };
      delete initial[requestId];
      delete results[requestId];
      return { initial, results };
    }),
}));
