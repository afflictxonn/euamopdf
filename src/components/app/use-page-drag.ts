import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";

export type PageDrag = {
  id: string;
  from: number;
  over: number;
  width: number;
};

const EASE = "cubic-bezier(.2,.8,.2,1)";
const LIFT = "rotate(-2deg) scale(1.04)";
const EDGE = 80;

const reducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function moveItem<T>(items: T[], from: number, to: number) {
  const next = [...items];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item!);
  return next;
}

/**
 * Reordena as páginas arrastando um botão "alça" de cada cartão: o cartão
 * vira um fantasma que segue o ponteiro, os outros deslizam (FLIP) para
 * abrir espaço e, ao soltar, o fantasma voa até a vaga e a ordem é gravada
 * uma única vez (um só passo no desfazer).
 */
export function usePageDrag(
  ids: string[],
  gridRef: RefObject<HTMLDivElement | null>,
  onMove: (id: string, to: number) => void,
) {
  const [drag, setDrag] = useState<PageDrag | null>(null);
  const [announce, setAnnounce] = useState("");
  const dragRef = useRef(drag);
  dragRef.current = drag;
  const onMoveRef = useRef(onMove);
  onMoveRef.current = onMove;
  const countRef = useRef(ids.length);
  countRef.current = ids.length;

  const ghostRef = useRef<HTMLDivElement>(null);
  const pointer = useRef({ x: 0, y: 0 });
  const grab = useRef({ x: 0, y: 0 });
  const rects = useRef<Map<string, DOMRect> | null>(null);
  const dropping = useRef(false);
  const landed = useRef<string | undefined>(undefined);
  const focusId = useRef<string | undefined>(undefined);

  const order = drag ? moveItem(ids, drag.from, drag.over) : ids;
  const orderKey = order.join("|");

  const cards = useCallback(
    () => Array.from(gridRef.current?.querySelectorAll<HTMLElement>("[data-page-id]") ?? []),
    [gridRef],
  );

  /** Guarda onde cada cartão está agora, para animar a partir daí. */
  const snapshot = useCallback(() => {
    const map = new Map<string, DOMRect>();
    for (const el of cards()) map.set(el.dataset["pageId"]!, el.getBoundingClientRect());
    rects.current = map;
  }, [cards]);

  // FLIP: cada cartão que mudou de lugar desliza da posição antiga até a nova.
  useLayoutEffect(() => {
    const prev = rects.current;
    rects.current = null;
    if (!prev || reducedMotion()) return;
    for (const el of cards()) {
      const before = prev.get(el.dataset["pageId"]!);
      if (!before) continue;
      for (const a of el.getAnimations()) a.cancel();
      const after = el.getBoundingClientRect();
      const dx = before.left - after.left;
      const dy = before.top - after.top;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
      el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], {
        duration: 280,
        easing: EASE,
      });
    }
  }, [orderKey, cards]);

  // Depois de soltar: um "pulo" no cartão que acabou de encaixar.
  // Depois de mover pelo teclado: devolve o foco à alça.
  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    if (landed.current && !drag) {
      const el = grid.querySelector<HTMLElement>(`[data-page-id="${landed.current}"]`);
      landed.current = undefined;
      if (el && !reducedMotion()) {
        el.animate(
          [
            { transform: "scale(1.04)", boxShadow: "0 0 0 3px var(--color-primary)" },
            { transform: "scale(1)", boxShadow: "0 0 0 0 transparent" },
          ],
          { duration: 420, easing: EASE },
        );
      }
    }
    if (focusId.current) {
      grid
        .querySelector<HTMLElement>(`[data-page-id="${focusId.current}"] [data-drag-handle]`)
        ?.focus();
      focusId.current = undefined;
    }
  });

  const placeGhost = useCallback(() => {
    const ghost = ghostRef.current;
    if (!ghost) return;
    ghost.style.transform = `translate(${pointer.current.x - grab.current.x}px, ${pointer.current.y - grab.current.y}px)`;
  }, []);

  // O fantasma é posicionado à mão (sem re-render a cada movimento).
  useLayoutEffect(() => {
    if (drag && !dropping.current) placeGhost();
  });

  /** Acha a vaga mais próxima do ponteiro (posições sem transform). */
  const updateOver = useCallback(() => {
    const current = dragRef.current;
    const grid = gridRef.current;
    if (!current || !grid || dropping.current) return;
    const box = grid.getBoundingClientRect();
    const x = pointer.current.x - box.left;
    const y = pointer.current.y - box.top;
    let best = current.over;
    let bestDist = Infinity;
    cards().forEach((el, index) => {
      const cx = el.offsetLeft + el.offsetWidth / 2;
      const cy = el.offsetTop + el.offsetHeight / 2;
      const dist = (cx - x) ** 2 + (cy - y) ** 2;
      if (dist < bestDist) {
        bestDist = dist;
        best = index;
      }
    });
    if (best !== current.over) {
      snapshot();
      setDrag({ ...current, over: best });
    }
  }, [cards, gridRef, snapshot]);

  const finish = useCallback(
    (commit: boolean) => {
      const current = dragRef.current;
      if (!current || dropping.current) return;
      const total = countRef.current;
      const done = () => {
        dropping.current = false;
        landed.current = current.id;
        if (commit && current.over !== current.from) {
          onMoveRef.current(current.id, current.over);
          setAnnounce(`Página movida para a posição ${current.over + 1} de ${total}.`);
        }
        setDrag(null);
      };
      if (!commit) {
        snapshot();
        setDrag(null);
        return;
      }
      const ghost = ghostRef.current;
      const slot = gridRef.current?.querySelector<HTMLElement>(`[data-page-id="${current.id}"]`);
      if (!ghost || !slot || reducedMotion()) return done();
      dropping.current = true;
      const target = slot.getBoundingClientRect();
      const from = ghost.style.transform;
      ghost.style.transform = `translate(${target.left}px, ${target.top}px)`;
      ghost.animate([{ transform: from }, { transform: ghost.style.transform }], {
        duration: 220,
        easing: EASE,
      });
      const card = ghost.firstElementChild as HTMLElement | null;
      const landing = card?.animate([{ transform: LIFT }, { transform: "none" }], {
        duration: 220,
        easing: EASE,
        fill: "forwards",
      });
      if (landing) landing.onfinish = done;
      else done();
    },
    [gridRef, snapshot],
  );

  const active = drag !== null;

  // O cartão "levanta" ao começar a arrastar.
  useLayoutEffect(() => {
    const card = ghostRef.current?.firstElementChild as HTMLElement | null;
    if (!active || !card) return;
    if (reducedMotion()) card.style.transform = LIFT;
    else
      card.animate([{ transform: "none" }, { transform: LIFT }], {
        duration: 180,
        easing: EASE,
        fill: "forwards",
      });
  }, [active]);

  useEffect(() => {
    if (!active) return;
    const onPointerMove = (e: PointerEvent) => {
      pointer.current = { x: e.clientX, y: e.clientY };
      if (!dropping.current) placeGhost();
      updateOver();
    };
    const onPointerUp = () => finish(true);
    const onCancel = () => finish(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") finish(false);
    };
    // Rola a página quando o ponteiro chega perto da borda.
    let frame = 0;
    const tick = () => {
      const y = pointer.current.y;
      let speed = 0;
      if (y < EDGE) speed = -((EDGE - y) / EDGE) * 16;
      else if (y > window.innerHeight - EDGE)
        speed = ((y - (window.innerHeight - EDGE)) / EDGE) * 16;
      if (speed && !dropping.current) {
        window.scrollBy(0, speed);
        updateOver();
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    const { cursor, userSelect } = document.body.style;
    document.body.style.cursor = "grabbing";
    document.body.style.userSelect = "none";
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(frame);
      document.body.style.cursor = cursor;
      document.body.style.userSelect = userSelect;
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("keydown", onKey);
    };
  }, [active, finish, placeGhost, updateOver]);

  // Se a página arrastada sumir (ex.: arquivos limpos), cancela.
  useEffect(() => {
    if (drag && !ids.includes(drag.id)) setDrag(null);
  }, [drag, ids]);

  function handleProps(id: string) {
    return {
      "data-drag-handle": "",
      onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
        if (e.button !== 0 || dragRef.current) return;
        const card = e.currentTarget.closest<HTMLElement>("[data-page-id]");
        const from = ids.indexOf(id);
        if (!card || from < 0) return;
        e.preventDefault();
        const rect = card.getBoundingClientRect();
        pointer.current = { x: e.clientX, y: e.clientY };
        grab.current = { x: e.clientX - rect.left, y: e.clientY - rect.top };
        setDrag({ id, from, over: from, width: rect.width });
      },
      onKeyDown: (e: ReactKeyboardEvent<HTMLElement>) => {
        const from = ids.indexOf(id);
        const to =
          e.key === "ArrowLeft" || e.key === "ArrowUp"
            ? from - 1
            : e.key === "ArrowRight" || e.key === "ArrowDown"
              ? from + 1
              : e.key === "Home"
                ? 0
                : e.key === "End"
                  ? ids.length - 1
                  : from;
        if (to === from || to < 0 || to >= ids.length) return;
        e.preventDefault();
        snapshot();
        focusId.current = id;
        onMove(id, to);
        setAnnounce(`Página movida para a posição ${to + 1} de ${ids.length}.`);
      },
    };
  }

  return { drag, order, ghostRef, handleProps, snapshot, announce };
}
