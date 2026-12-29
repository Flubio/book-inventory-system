import { useIsFetching, useIsMutating } from '@tanstack/react-query';

export function Spinner({ label }: { label: string }) {
  return (
    <span className="loading" role="status">
      <span className="spinner" aria-hidden="true" />
      {label}
    </span>
  );
}

/** A thin bar at the top whenever any request made through react-query is in flight. */
export function ActivityBar() {
  const busy = useIsFetching() + useIsMutating() > 0;
  return busy ? <div className="activity" role="progressbar" aria-label="Loading" /> : null;
}
