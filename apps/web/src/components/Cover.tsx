import type { Book } from '@books/shared';

export function Cover({ book }: { book: Pick<Book, 'coverUrl' | 'title'> }) {
  return book.coverUrl ? (
    <img className="cover" src={book.coverUrl} alt="" loading="lazy" referrerPolicy="no-referrer" />
  ) : (
    <div className="cover placeholder" aria-hidden="true">
      {book.title.slice(0, 1)}
    </div>
  );
}
