import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { convertTimestampToReadable } from '../dataProcessing/dataProcessing'
import { seenVibes } from '../utils/seenVibes'
import { TALOS } from '../config/talos'
import { SimilarSkeletons } from './LoadingSkeleton/Skeletons'
import { PostPrice, PostThumb, compact } from './PostItem'
import TalosBy from './Talos/TalosBy'
import { VeilIcon } from './icons'

const SMALL_CARDS = 4;

// The reaction a Vibe got most
const topVibeOf = (counts) => Object.keys(counts || {}).reduce((top, vibe) => (counts[vibe] > (counts[top] || 0) ? vibe : top), null);

// The server sends the newest first. Same reaction moves up, Vibes already opened here go to the end.
const rank = (posts, topVibe) => {
    const seen = new Set(seenVibes());
    const place = (post) => (seen.has(post.id) ? 2 : 0) + (topVibe && post.stats.topVibe === topVibe ? 0 : 1);
    return [...posts].sort((a, b) => place(a) - place(b));
}

// The title's link covers the whole card
const Card = ({ post, label }) => {
    const { id, title, content, timestamp, isAdult, price, stats, talos } = post;
    const isTalos = !!TALOS[talos];
    const time = convertTimestampToReadable(timestamp);
    const feeling = stats.topVibe && `Mostly ${stats.topVibe}`;

    return (
        <article className={`card similar-card ${label ? "is-top" : ""} ${isAdult ? "adult-card" : ""}`}>
            {isAdult && <span className="badge text-bg-danger">18+</span>}
            <div className="card-body">
                <div className="similar-row">
                    {label ? <span className="similar-label">{label}</span>
                        : isTalos ? <TalosBy who={talos} />
                            : feeling && <span className="similar-tag">{feeling}</span>}
                    <span className="similar-side">
                        <PostPrice price={price} />
                        {!label && <small className="post-meta">{time}</small>}
                    </span>
                </div>
                <div className="post-body-row">
                    <div className="similar-text">
                        <h4><Link to={`/post/${id}`}>{title}</Link></h4>
                        <p>{content}</p>
                    </div>
                    <PostThumb post={post} />
                </div>
                {label && isTalos && <TalosBy who={talos} />}
                {label && (
                    <small className="post-meta">
                        {[time, feeling, `${compact.format(stats.views)} ${stats.views === 1 ? "view" : "views"}`].filter(Boolean).join(" · ")}
                    </small>
                )}
            </div>
        </article>
    )
}

// More Vibes of the same category, under a post
function ShowSimilarPosts({ similarPosts, isLoading, category, vibeCheck }) {
    const [showAll, setShowAll] = useState(false);
    const topVibe = topVibeOf(vibeCheck);
    // Ordered once per list, so the cards don't move when the reader reacts
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const [top, ...rest] = useMemo(() => rank(similarPosts, topVibe), [similarPosts]);
    if (!isLoading && !top) return null;

    const hidden = rest.length - SMALL_CARDS;
    return (
        <section className="similar-posts-section">
            <h3>Same feeling, different story</h3>
            <p className="similar-sub">New {category && category !== "other" && <span>{category} </span>}Vibes from people like you</p>
            {isLoading ? <SimilarSkeletons /> : (
                <>
                    <div className="similar-grid">
                        <Card post={top} label={topVibe && top.stats.topVibe === topVibe ? "Closest to this one" : "Start with this one"} />
                        {(showAll ? rest : rest.slice(0, SMALL_CARDS)).map((post) => <Card post={post} key={post.id} />)}
                    </div>
                    {!showAll && hidden > 0 && (
                        <button type="button" className="similar-more" onClick={() => setShowAll(true)}>Show {hidden} more</button>
                    )}
                    <div className="similar-share">
                        <div><b>Been there too?</b><span>Tell it without your name.</span></div>
                        <Link to="/submit-secret"><VeilIcon size={22} />Share a Vibe</Link>
                    </div>
                </>
            )}
        </section>
    )
}

export default ShowSimilarPosts
