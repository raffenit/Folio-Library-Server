import { useState, useCallback } from 'react';
import { useRouter } from 'expo-router';
import { ContextMenuPosition } from '../components/SeriesContextMenu';

interface ContextMenuState {
  visible: boolean;
  seriesId: string | number | null;
  seriesName: string;
  provider: 'kavita' | 'abs' | null;
  position: ContextMenuPosition;
  /** Other series merged into this card (format variants of the same book) */
  siblingIds?: (string | number)[];
}

const CLOSED: ContextMenuState = {
  visible: false,
  seriesId: null,
  seriesName: '',
  provider: null,
  position: { x: 0, y: 0 },
  siblingIds: undefined,
};

export function useSeriesContextMenu() {
  const router = useRouter();
  const [ctx, setCtx] = useState<ContextMenuState>(CLOSED);

  const openMenu = useCallback(
    (seriesId: string | number, seriesName: string, x: number, y: number, provider: 'kavita' | 'abs' = 'kavita', siblingIds?: (string | number)[]) => {
      setCtx({ visible: true, seriesId, seriesName, position: { x, y }, provider, siblingIds });
    },
    []
  );

  const closeMenu = useCallback(() => setCtx(CLOSED), []);

  const openDetail = useCallback(() => {
    if (ctx.seriesId) {
      const sib = ctx.siblingIds?.length ? `?siblings=${ctx.siblingIds.join(',')}` : '';
      const path = ctx.provider === 'abs'
        ? `/audiobook/${ctx.seriesId}`
        : `/series/${ctx.seriesId}${sib}`;
      router.push(path as any);
    }
    closeMenu();
  }, [ctx.seriesId, ctx.provider, ctx.siblingIds]);

  return { ctx, openMenu, closeMenu, openDetail };
}
