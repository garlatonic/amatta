import { useCallback, useState } from 'react';

export type Filter = 'all' | 'attention' | 'working' | 'ended';

interface DashboardView {
  page: 'sessions' | 'settings';
  filter: Filter;
  toolFilter: string;
  selectedKey: string | null;
}

const initial: DashboardView = { page: 'sessions', filter: 'all', toolFilter: '', selectedKey: null };

export function useDashboardNavigation() {
  const [history, setHistory] = useState({ entries: [initial], index: 0 });
  const visit = useCallback((changes: Partial<DashboardView>) => {
    setHistory(previous => {
      const current = previous.entries[previous.index];
      const next = { ...current, ...changes };
      if (next.page === current.page && next.filter === current.filter && next.toolFilter === current.toolFilter
          && next.selectedKey === current.selectedKey) return previous;
      const entries = [...previous.entries.slice(0, previous.index + 1), next];
      return { entries, index: entries.length - 1 };
    });
  }, []);

  // Pin an automatically selected session without adding a visit for a collector refresh.
  const rememberSelection = useCallback((key: string) => {
    setHistory(previous => {
      const current = previous.entries[previous.index];
      if (current.selectedKey === key) return previous;
      const entries = previous.entries.slice();
      entries[previous.index] = { ...current, selectedKey: key };
      return { ...previous, entries };
    });
  }, []);

  function move(offset: -1 | 1) {
    setHistory(previous => {
      const index = previous.index + offset;
      return index >= 0 && index < previous.entries.length ? { ...previous, index } : previous;
    });
  }
  return { view: history.entries[history.index], visit, rememberSelection, move,
    canGoBack: history.index > 0, canGoForward: history.index + 1 < history.entries.length };
}
