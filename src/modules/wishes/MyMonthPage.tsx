// "Moj mesec": the signed-in person's wishes for the month that is being collected (see WishEditor).
import { useState } from 'react';
import { useSession } from '@/auth/session';
import { useTable } from '@/data/db';
import type { YearMonth } from '@/domain/types';
import { RequestsPanel } from '@/modules/requests/RequestsPage';
import { WishEditor } from './WishEditor';
import { defaultMonth } from './parts';

export function MyMonthPage() {
  const { person } = useSession();
  const periods = useTable('periods');
  const [picked, setPicked] = useState<YearMonth | null>(null);
  const month = picked ?? defaultMonth(periods);
  if (!person) {
    return <section><h2>Moje želje</h2><p>Za oddajo želja se najprej prijavi.</p></section>;
  }
  return (
    <>
      <WishEditor key={`${person.id}|${month}`} person={person} month={month} mode="self" onMonth={setPicked} />
      <div className="panel req-late"><RequestsPanel key={person.id} scope="wish" /></div>
    </>
  );
}
