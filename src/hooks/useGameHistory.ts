import { useEffect, useState } from 'react';

import { appendHistory, type GameHistoryItem, type GameHistoryPage, type HistoryCursor } from '../features/daily-game/gameHistory';
import { gameHistoryService } from '../services/dailyGame';

// The list belongs to one mounted session. Keeping it mounted behind the detail preserves the scroll position.
export function useGameHistory(userId: string) {
  const [page, setPage] = useState<GameHistoryPage>({ items: [], hasMore: false });
  const [request, setRequest] = useState<{ cursor: HistoryCursor | null; previous: GameHistoryItem[] }>({
    cursor: null, previous: [],
  });
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    gameHistoryService.page(userId, request.cursor, signal).then(next => {
      if (signal.aborted) return;
      const items = appendHistory(request.previous, next.items);
      setPage({ items, hasMore: next.hasMore });
      setStatus('ready');
    }).catch(() => {
      if (!signal.aborted) setStatus('error');
    });
    return () => controller.abort();
  }, [request, userId]);

  const loadMore = () => {
    if (status !== 'ready' || !page.hasMore) return;
    const { attemptId, awardedAt } = page.items[page.items.length - 1];
    setStatus('loading');
    setRequest({ cursor: { attemptId, awardedAt }, previous: page.items });
  };

  const retry = () => {
    setStatus('loading');
    setRequest({ ...request });
  };

  return { ...page, status, loadMore, retry };
}
