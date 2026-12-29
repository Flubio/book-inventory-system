import type { Book } from '@books/shared';
import { useState } from 'react';

/** Always loaded from our own server, which keeps a copy. */
export const coverSrc = (book: Pick<Book, 'id' | 'coverUrl'>) =>
  `/api/books/${book.id}/cover?v=${encodeURIComponent(book.coverUrl ?? '')}`;

export function Cover({ book }: { book: Pick<Book, 'id' | 'coverUrl' | 'title'> }) {
  const src = book.coverUrl ? coverSrc(book) : '';
  const [failed, setFailed] = useState('');
  return src && failed !== src ? (
    <img
      className="cover"
      src={src}
      alt=""
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(src)}
    />
  ) : (
    <div className="cover placeholder" aria-hidden="true">
      {book.title.slice(0, 1)}
    </div>
  );
}
