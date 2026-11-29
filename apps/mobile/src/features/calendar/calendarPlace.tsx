import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { monthKey, todayUtc, ymd } from '@/lib/calendar';
import type { TypeFilter } from './calendarModel';

export type CalView = 'month' | 'agenda';

/**
 * Where the user is in the calendar: view, month, selected day, filters and the
 * Subscribe sheet. Held by `CalendarScreen` above the phone / tablet swap so a
 * fold or unfold keeps the same month, day and filters (the layouts are two
 * components and would each start from today otherwise).
 */
export interface CalendarPlace {
  view: CalView;
  setView: (v: CalView) => void;
  month: string;
  setMonth: (m: string) => void;
  selected: string;
  setSelected: (d: string) => void;
  type: TypeFilter;
  setType: (t: TypeFilter) => void;
  monitoredOnly: boolean;
  setMonitoredOnly: (v: boolean) => void;
  subscribe: boolean;
  setSubscribe: (v: boolean) => void;
}

/** State behind `CalendarPlaceProvider`, usable on its own (a screen without a swap). */
export function useCalendarPlaceState(): CalendarPlace {
  const [view, setView] = useState<CalView>('month');
  const [month, setMonth] = useState(() => monthKey(todayUtc()));
  const [selected, setSelected] = useState(() => ymd(todayUtc()));
  const [type, setType] = useState<TypeFilter>('all');
  const [monitoredOnly, setMonitoredOnly] = useState(false);
  const [subscribe, setSubscribe] = useState(false);
  return useMemo(
    () => ({
      view,
      setView,
      month,
      setMonth,
      selected,
      setSelected,
      type,
      setType,
      monitoredOnly,
      setMonitoredOnly,
      subscribe,
      setSubscribe,
    }),
    [view, month, selected, type, monitoredOnly, subscribe],
  );
}

const Ctx = createContext<CalendarPlace | null>(null);

export function CalendarPlaceProvider({ children }: { children: ReactNode }) {
  const place = useCalendarPlaceState();
  return <Ctx.Provider value={place}>{children}</Ctx.Provider>;
}

/**
 * The shared place when a provider is above (the screen), else the component's
 * own (a layout rendered on its own, as the existing tests do).
 */
export function useCalendarPlace(): CalendarPlace {
  const shared = useContext(Ctx);
  const own = useCalendarPlaceState();
  return shared ?? own;
}
