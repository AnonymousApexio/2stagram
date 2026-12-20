import type { Post } from '@2stagram/shared';
import styles from './Posts.module.css';

const dateFormat = new Intl.DateTimeFormat('fr-FR', {
  dateStyle: 'medium',
  timeStyle: 'short',
});

/** Displays the accessible publication and its original author. */
export function PostCard({ post }: { post: Post }) {
  const { username, avatarUrl } = post.author;
  return (
    <article className={styles.card}>
      <header className={styles.row}>
        {avatarUrl ? (
          <img className={styles.avatar} src={avatarUrl} alt="" />
        ) : (
          <span aria-hidden="true" className={styles.avatar}>
            {[...username].slice(0, 2).join('').toUpperCase()}
          </span>
        )}
        <div className={styles.byline}>
          <strong>{username}</strong>
          <time dateTime={post.publishedAt}>
            {dateFormat.format(new Date(post.publishedAt))}
          </time>
        </div>
      </header>
      {post.media.mimeType === 'video/mp4' ? (
        <video
          className={styles.media}
          src={post.media.url}
          controls
          preload="metadata"
          aria-label={'Publication de ' + username}
        />
      ) : (
        <img
          className={styles.media}
          src={post.media.url}
          alt={'Publication de ' + username}
          loading="lazy"
        />
      )}
      {post.caption && <p className={styles.caption}>{post.caption}</p>}
    </article>
  );
}
