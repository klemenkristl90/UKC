// The wishes table, without rows that cannot be shown (unknown type, impossible date). A bad row, for example one
// written through the API, must never take a whole page down ("Te strani ni bilo mogoče prikazati").
import { useMemo } from 'react';
import { useTable } from '@/data/db';
import { isValidWish } from '@/domain/wishes';

export function useWishRows() {
  const rows = useTable('wishes');
  return useMemo(() => rows.filter(isValidWish), [rows]);
}
