import { NavLink } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { unreadMessages } from '../services/private-message-service';
import styles from './Notifications.module.css';

/** Subscribes to the same viewer prefix as the existing conversation signals. */
export function MessageLink({ viewer }: { viewer: number }) {
  const count = useQuery({
    queryKey: ['private-messages', viewer, 'unread-count'],
    queryFn: unreadMessages,
    retry: false,
    gcTime: 0,
  });
  const n = count.isSuccess ? count.data.unreadCount : 0;
  return (
    <NavLink
      to="/messages"
      aria-label="Messages"
      aria-describedby={n ? 'message-total' : undefined}
    >
      Messages
      {n > 0 && (
        <span
          id="message-total"
          className={styles.badge}
          aria-live="polite"
          aria-label={n + (n === 1 ? ' message non lu' : ' messages non lus')}
        >
          {n}
        </span>
      )}
    </NavLink>
  );
}
