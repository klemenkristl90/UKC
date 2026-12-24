// Header button: inbox icon with the number of unread private messages. Opens the inbox.
import { useSession } from '@/auth/session';
import { useTable } from '@/data/db';
import { unreadCount } from '@/domain/messages';
import { Icon } from '@/shells/shared';

export function useUnreadMessages(): number {
  const { person } = useSession();
  const items = useTable('messages');
  return person ? unreadCount(items, person.id) : 0;
}

export function InboxButton() {
  const { person } = useSession();
  const unread = useUnreadMessages();
  if (!person) return null;
  const label = unread ? `Sporočila, ${unread} neprebranih` : 'Sporočila, ni neprebranih';
  return (
    <a className="msg-inbox" href="#sporocila" title="Sporočila" aria-label={label}>
      <Icon name="sporocila" size={22} />
      {unread > 0 && <span className="ot-count">{unread > 99 ? '99+' : unread}</span>}
    </a>
  );
}
