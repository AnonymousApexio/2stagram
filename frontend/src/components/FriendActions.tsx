import { useState } from 'react';
import { Button } from './ui/Button';
import { useFriendAction } from '../hooks/useFriendAction';
import type { FriendAction, RelationList } from '../services/friend-service';
import styles from './Friends.module.css';

function availableActions(
  list: RelationList | 'search',
): [FriendAction, string][] {
  const block: [FriendAction, string] = ['block', 'Bloquer'];
  switch (list) {
    case 'friends':
      return [['remove', 'Retirer'], block];
    case 'incoming':
      return [['accept', 'Accepter'], ['decline', 'Refuser'], block];
    case 'outgoing':
      return [['cancel', 'Annuler la demande'], block];
    case 'blocked':
      return [['unblock', 'Débloquer']];
    case 'search':
      return [['send', 'Ajouter en ami'], block];
  }
}
interface Props {
  id: number;
  username: string;
  kind: RelationList | 'search';
}

/** Offers actions for a single relationship and confirms destructive changes. */
export function FriendActions({ id, username, kind }: Props) {
  const [confirm, setConfirm] = useState<'block' | 'remove'>();
  const { run, busy, error, relation, message } = useFriendAction(id);
  const current = kind === 'search' ? (relation ?? kind) : kind;

  return (
    <div
      className={styles.controls}
      role="group"
      aria-label={'Actions pour ' + username}
    >
      {confirm ? (
        <>
          <p>
            {confirm === 'remove'
              ? 'Retirer ' + username + ' de vos amis ?'
              : 'Bloquer ' +
                username +
                ' ? Vos profils et publications seront masqués dans les deux sens.'}
          </p>
          <div className={styles.buttons}>
            <Button
              disabled={busy}
              variant="secondary"
              onClick={() => setConfirm(undefined)}
            >
              Annuler
            </Button>
            <Button
              disabled={busy}
              variant="danger"
              onClick={(event) => {
                if (event.detail > 1) return;
                run(confirm);
                setConfirm(undefined);
              }}
            >
              Confirmer
            </Button>
          </div>
        </>
      ) : (
        <div className={styles.buttons}>
          {availableActions(current).map(([action, label]) => (
            <Button
              key={action}
              disabled={busy}
              variant={
                action === 'accept' || action === 'send'
                  ? 'primary'
                  : 'secondary'
              }
              onClick={(event) => {
                // A fast response can replace Send with Cancel under the pointer.
                if (event.detail > 1) return;
                if (action === 'block' || action === 'remove')
                  setConfirm(action);
                else run(action);
              }}
            >
              {label}
            </Button>
          ))}
        </div>
      )}
      {error ? (
        <p role="alert">{error}</p>
      ) : (
        message && <p role="status">{message}</p>
      )}
    </div>
  );
}
