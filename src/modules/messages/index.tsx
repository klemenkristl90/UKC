// Private messages between two people (inbox). Route `sporocila`, header button with the unread count.
import type { AppRoute, ModuleSeed } from '@/ui/routes';
import { MessagesPage } from './MessagesPage';

export const routes: AppRoute[] = [
  { path: 'sporocila', label: 'Sporočila', hidden: true, element: <MessagesPage /> },
];

export function seed(): ModuleSeed {
  return {};
}
