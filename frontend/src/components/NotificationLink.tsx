import { NavLink } from 'react-router';
import { useUnreadCount } from '../hooks/useNotifications';
import styles from './Notifications.module.css';

/** Displays a badge only when the server confirms a positive count. */
export function NotificationLink() {
  const count = useUnreadCount();
  const total = count.isSuccess ? count.data.unreadCount : 0;
  return (
    <NavLink to="/notifications">
      Notifications
      {total > 0 && (
        <span
          className={styles.badge}
          aria-label={total + (total === 1 ? ' non lue' : ' non lues')}
        >
          {total}
        </span>
      )}
    </NavLink>
  );
}
