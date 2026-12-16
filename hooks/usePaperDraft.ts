// @/hooks/usePaperDraft.ts
//
// The paper tickets being typed in ("dumping mode"). Kept in localStorage per
// branch, so a reload or a dead battery does not lose an hour of typing. Only
// a successful submit clears it.

"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createLocalId } from "@/lib/print";

export type PaperLine = {
  menu_item_id: string;
  name: string;
  price: number;
  quantity: number;
};

export type PaperTicket = {
  /** Sent as the order's local id: a retried submit can't save it twice. */
  local_id: string;
  waiter_id: string;
  waiter_name: string;
  lines: PaperLine[];
};

type Draft = { day: string; tickets: PaperTicket[] };

const key = (branchSlug: string) => `sofi-beso:paper-draft:${branchSlug}`;

export function ticketTotal(t: { lines: PaperLine[] }) {
  return t.lines.reduce((sum, l) => sum + l.price * l.quantity, 0);
}

function load(branchSlug: string, fallbackDay: string): Draft {
  try {
    const raw = window.localStorage.getItem(key(branchSlug));
    if (raw) {
      const d = JSON.parse(raw) as Draft;
      if (typeof d.day === "string" && Array.isArray(d.tickets)) return d;
    }
  } catch {
    // A broken draft is replaced by an empty one.
  }
  return { day: fallbackDay, tickets: [] };
}

export function usePaperDraft(branchSlug: string, today: string) {
  const [draft, setDraft] = useState<Draft>({ day: today, tickets: [] });
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    // localStorage exists only in the browser, so the draft is read after mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDraft(load(branchSlug, today));
    setLoaded(true);
  }, [branchSlug, today]);

  useEffect(() => {
    if (!loaded) return;
    try {
      if (draft.tickets.length === 0 && draft.day === today) {
        window.localStorage.removeItem(key(branchSlug));
      } else {
        window.localStorage.setItem(key(branchSlug), JSON.stringify(draft));
      }
    } catch {
      // Storage full or blocked: the draft still lives in memory.
    }
  }, [draft, loaded, branchSlug, today]);

  const setDay = useCallback(
    (day: string) => setDraft((d) => ({ ...d, day })),
    [],
  );

  /**
   * Adds a ticket at the end, or at `index` (an edited one going back where
   * it was). A ticket without a local id gets a new one: an edited ticket is
   * a different order now. Cancelling an edit passes the old id back.
   */
  const saveTicket = useCallback(
    (
      t: Omit<PaperTicket, "local_id"> & { local_id?: string },
      index: number | null,
    ) =>
      setDraft((d) => {
        const ticket = { ...t, local_id: t.local_id ?? createLocalId() };
        if (index === null) {
          return { ...d, tickets: [...d.tickets, ticket] };
        }
        const tickets = [...d.tickets];
        tickets.splice(index, 0, ticket);
        return { ...d, tickets };
      }),
    [],
  );

  const removeTicket = useCallback(
    (index: number) =>
      setDraft((d) => ({
        ...d,
        tickets: d.tickets.filter((_, i) => i !== index),
      })),
    [],
  );

  /** After a successful submit: the tickets go, the chosen day stays. */
  const clear = useCallback(
    () => setDraft((d) => ({ day: d.day, tickets: [] })),
    [],
  );

  const total = useMemo(
    () => draft.tickets.reduce((sum, t) => sum + ticketTotal(t), 0),
    [draft.tickets],
  );

  return {
    day: draft.day,
    tickets: draft.tickets,
    total,
    loaded,
    setDay,
    saveTicket,
    removeTicket,
    clear,
  };
}
