// Grey shapes in place of what is still loading (styles in App.css)
const times = (count, draw) => Array.from({ length: count }, (_, i) => draw(i));

// Post and Echo cards, in the same columns
export const CardSkeletons = ({ count = 6 }) => (
  <div className="row g-3 g-sm-4" role="status" aria-label="Loading">
    {times(count, (i) => (
      <div className="col-12 col-md-6 col-lg-4" key={i}>
        <div className="card-skeleton">
          <div className="skeleton-line skeleton-title" />
          <div className="skeleton-line skeleton-short" />
          <div className="skeleton-line" />
          <div className="skeleton-line" />
          <div className="skeleton-line skeleton-medium" />
          <div className="skeleton-footer">
            <div className="skeleton-circle" />
            <div className="skeleton-line skeleton-footer-line" />
          </div>
        </div>
      </div>
    ))}
  </div>
);

// Similar Vibes: the closest one, then smaller cards
export const SimilarSkeletons = () => (
  <div className="similar-grid" role="status" aria-label="Loading">
    {times(3, (i) => (
      <div className="card-skeleton" key={i}>
        <div className="skeleton-line skeleton-short" />
        <div className="skeleton-line skeleton-title" />
        <div className="skeleton-line" />
        <div className="skeleton-line skeleton-medium" />
      </div>
    ))}
  </div>
);

// Lists of people: a Veil, a name and a line under it
export const RowSkeletons = ({ count = 5 }) => (
  <div className="row-skeletons" role="status" aria-label="Loading">
    {times(count, (i) => (
      <div key={i}>
        <span className="skeleton-line" />
        <div><div className="skeleton-line skeleton-short" /><div className="skeleton-line skeleton-medium" /></div>
      </div>
    ))}
  </div>
);

export const EchoSkeleton = () => (
  <div className="container my-5" role="status" aria-label="Loading Echo">
    <div className="skeleton-line skeleton-short" />
    <div className="post-divider" />
    <div className="my-5">
      <div className="skeleton-line" /><div className="skeleton-line" /><div className="skeleton-line skeleton-medium" />
    </div>
    <div className="post-divider" />
    <div className="skeleton-line skeleton-title mt-4" />
    <RowSkeletons count={2} />
  </div>
);

// Messages from both sides
export const ChatSkeleton = () => (
  <div className="chat-skeleton" role="status" aria-label="Loading messages">{times(6, (i) => <div className="skeleton-line" key={i} />)}</div>
);
