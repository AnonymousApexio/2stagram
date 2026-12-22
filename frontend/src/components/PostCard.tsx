import { MemberAvatar } from './ProfileElements';
import { AuthorLink } from './AuthorLink';
import type { ReactNode } from 'react';
import { hashtagNameSchema } from '@2stagram/shared';
import type { FeedPost, Reshare } from '@2stagram/shared';
import shareStyles from './Reshare.module.css';
import { Link } from 'react-router';
import styles from './Posts.module.css';

const dateFormat = new Intl.DateTimeFormat('fr-FR', {
  dateStyle: 'medium',
  timeStyle: 'short',
});

/** Displays one published or locally previewed medium with native controls. */
export function PostMedia({
  url,
  isVideo,
  label,
}: {
  url: string;
  isVideo: boolean;
  label: string;
}) {
  return isVideo ? (
    <video
      className={styles.media}
      src={url}
      controls
      preload="metadata"
      aria-label={label}
    />
  ) : (
    <img className={styles.media} src={url} alt={label} loading="lazy" />
  );
}

function CaptionText({ caption }: { caption: string }) {
  return (
    <p className={styles.caption}>
      {caption
        .normalize('NFC')
        .split(/(#[\p{L}\p{Nd}_]+)/gu)
        .map((text, index) => {
          if (!text.startsWith('#')) return text;
          const parsed = hashtagNameSchema.safeParse(text.slice(1));
          return parsed.success ? (
            <Link
              key={index}
              to={'/tendances/' + encodeURIComponent(parsed.data)}
            >
              {text}
            </Link>
          ) : (
            text
          );
        })}
    </p>
  );
}

/** Renders author, timestamp and caption, linking feed cards to their detail. */
export function PostCard({
  post,
  isDetail = false,
  children,
}: {
  post: FeedPost;
  isDetail?: boolean;
  children?: ReactNode;
}) {
  const { username, avatarUrl } = post.author;
  const media =
    post.media === null ? (
      <ResharedContent post={post} />
    ) : (
      <PostMedia
        key={post.version}
        url={post.media.url}
        isVideo={post.media.mimeType === 'video/mp4'}
        label={'Publication de ' + username}
      />
    );
  return (
    <article className={isDetail ? styles.detail : styles.card}>
      {isDetail && media}
      <div className={styles.body}>
        <header className={styles.row}>
          <AuthorLink username={username}>
            {' '}
            <MemberAvatar username={username} avatarUrl={avatarUrl} />
            <span className={styles.byline}>
              <strong>
                {username}
                {post.media === null ? ' a repartagé une publication' : ''}
              </strong>
              <time dateTime={post.publishedAt}>
                {dateFormat.format(new Date(post.publishedAt))}
              </time>
            </span>
          </AuthorLink>
          {!isDetail && (
            <Link
              to={'/publications/' + post.id}
              aria-label={'Voir la publication de ' + username}
            >
              Voir le détail
            </Link>
          )}
        </header>
        {!isDetail && media}
        {post.caption && <CaptionText caption={post.caption} />}
        {children}
      </div>
    </article>
  );
}

function ResharedContent({ post }: { post: Reshare }) {
  const { root, source } = post;
  if (!root)
    return <p className={shareStyles.unavailable}>Publication indisponible</p>;
  return (
    <div className={shareStyles.frame}>
      {source && source.id !== root.id && (
        <AuthorLink username={source.author.username}>
          Via {source.author.username}
        </AuthorLink>
      )}
      <AuthorLink username={root.author.username}>
        <strong>{root.author.username}</strong>
      </AuthorLink>
      <PostMedia
        url={root.media.url}
        label={'Publication de ' + root.author.username}
        isVideo={root.media.mimeType === 'video/mp4'}
      />
      {root.caption && <CaptionText caption={root.caption} />}
      <Link to={'/publications/' + root.id}>Voir la publication d’origine</Link>
    </div>
  );
}
