import { useState } from 'react';
import type { ConversationSummary } from '@2stagram/shared';
import type { useConversationAction } from '../hooks/useConversationAction';
import { Button } from './ui/Button';
import { ConversationSearch, GroupName } from './ConversationForms';
import styles from '../pages/MessagesPage.module.css';

/** Derives creator controls from current membership, including succession. */
export function GroupControls({
  group,
  viewer,
  action,
  close,
}: {
  group: ConversationSummary;
  viewer: number;
  action: ReturnType<typeof useConversationAction>;
  close: () => void;
}) {
  const { run, pending } = action;
  const { id, members, createdById } = group;
  const owner = createdById === viewer;
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<number | 'rename' | 'invite'>();
  const reset = () => setMode(undefined);
  return (
    <>
      <p>
        {members.length} {members.length > 1 ? 'membres' : 'membre'}
      </p>
      <div className={styles.row}>
        <Button
          variant="secondary"
          aria-expanded={open}
          onClick={() => {
            setOpen(!open);
            reset();
          }}
        >
          Gérer le groupe
        </Button>
        <Button
          variant="danger"
          disabled={pending}
          onClick={() => {
            if (
              window.confirm(
                'Quitter ce groupe ? Vous perdrez l’accès à cette conversation.',
              )
            ) {
              run({ kind: 'leave', id }, close);
            }
          }}
        >
          Quitter le groupe
        </Button>
      </div>
      {open && (
        <>
          {members.map(({ userId, username }) => (
            <div
              className={styles.row}
              role="group"
              aria-label={'Membre ' + (username ?? 'indisponible')}
              key={userId}
            >
              <strong>{username ?? 'Membre indisponible'}</strong>
              {createdById === userId && <span>Créateur</span>}
              {owner &&
                userId !== viewer &&
                (mode === userId ? (
                  <>
                    <Button
                      variant="danger"
                      disabled={pending}
                      onClick={() => run({ kind: 'remove', id, userId }, reset)}
                    >
                      Confirmer le retrait
                    </Button>
                    <Button variant="secondary" onClick={reset}>
                      Annuler
                    </Button>
                  </>
                ) : (
                  <Button
                    variant="secondary"
                    disabled={pending}
                    onClick={() => setMode(userId)}
                  >
                    Retirer du groupe
                  </Button>
                ))}
            </div>
          ))}
          <div className={styles.row}>
            {owner && (
              <Button
                variant="secondary"
                disabled={pending}
                onClick={() => setMode('rename')}
              >
                Modifier le nom
              </Button>
            )}
            <Button disabled={pending} onClick={() => setMode('invite')}>
              Ajouter un membre
            </Button>
          </div>
          {owner && mode === 'rename' && (
            <GroupName
              initial={group.username}
              pending={pending}
              submit={(name) => run({ kind: 'rename', name, id }, reset)}
            />
          )}
          {mode === 'invite' && (
            <ConversationSearch
              viewer={viewer}
              exclude={members.map((m) => m.userId)}
              label="Ajouter"
              pending={pending}
              choose={(person) =>
                run({ kind: 'add', id, userId: person.id }, reset)
              }
            />
          )}
        </>
      )}
    </>
  );
}
