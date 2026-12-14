import { useLayoutEffect } from "react";

/** Depois de montar a caixa, põe o cursor onde a pessoa clicou. */
export function useCaretAt(
  pending: { key: string; x: number; y: number } | null,
  getEditable: (key: string) => HTMLDivElement | undefined,
  done: () => void,
) {
  useLayoutEffect(() => {
    if (!pending) return;
    const el = getEditable(pending.key);
    if (!el) return;
    el.focus({ preventScroll: true });
    const doc = document as Document & {
      caretPositionFromPoint?: (
        x: number,
        y: number,
      ) => { offsetNode: Node; offset: number } | null;
    };
    let range: Range | null = null;
    const pos = doc.caretPositionFromPoint?.(pending.x, pending.y);
    if (pos && el.contains(pos.offsetNode)) {
      range = document.createRange();
      range.setStart(pos.offsetNode, pos.offset);
    } else if (document.caretRangeFromPoint) {
      const r = document.caretRangeFromPoint(pending.x, pending.y);
      if (r && el.contains(r.startContainer)) range = r;
    }
    if (!range) {
      range = document.createRange();
      range.selectNodeContents(el);
      range.collapse(false);
    }
    range.collapse(true);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    done();
  });
}
