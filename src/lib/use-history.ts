import { useCallback, useReducer } from "react";

/** Quantos passos de desfazer guardar. Os itens são leves (só referências). */
const LIMIT = 100;

type State<T> = { past: T[]; present: T; future: T[] };
type Action<T> =
  | { type: "update"; fn: (current: T) => T }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "reset"; value: T };

function reducer<T>(state: State<T>, action: Action<T>): State<T> {
  switch (action.type) {
    case "update": {
      const next = action.fn(state.present);
      if (Object.is(next, state.present)) return state;
      return { past: [...state.past, state.present].slice(-LIMIT), present: next, future: [] };
    }
    case "undo": {
      const previous = state.past.at(-1);
      if (previous === undefined) return state;
      return {
        past: state.past.slice(0, -1),
        present: previous,
        future: [state.present, ...state.future],
      };
    }
    case "redo": {
      const [next, ...future] = state.future;
      if (next === undefined) return state;
      return { past: [...state.past, state.present], present: next, future };
    }
    case "reset":
      return { past: [], present: action.value, future: [] };
  }
}

/**
 * Estado com desfazer/refazer. `update` recebe uma função (como o setState
 * do React) e cada chamada que muda o valor vira um passo no histórico.
 */
export function useHistory<T>(initial: T) {
  const [state, dispatch] = useReducer(reducer<T>, { past: [], present: initial, future: [] });
  return {
    value: state.present,
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
    update: useCallback((fn: (current: T) => T) => dispatch({ type: "update", fn }), []),
    undo: useCallback(() => dispatch({ type: "undo" }), []),
    redo: useCallback(() => dispatch({ type: "redo" }), []),
    reset: useCallback((value: T) => dispatch({ type: "reset", value }), []),
  };
}
