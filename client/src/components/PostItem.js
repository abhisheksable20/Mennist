import { Link, useNavigate } from 'react-router-dom';
import { convertTimestampToReadable } from '../dataProcessing/dataProcessing';
import CoinIcon from './Coins/CoinIcon';
import { formatSeconds } from '../utils/postVideo';
import { ChatIcon, EyeIcon, ReplyIcon } from "./icons";
import TalosBy from './Talos/TalosBy';
import { TALOS } from '../config/talos';

// Keys match the lowercase categories the server stores
const CATEGORY_COLORS = {
  love: "#E87991",
  friendship: "#E5A04B",
  family: "#C49A6C",
  education: "#60A5FA",
  career: "#818CF8",
  finance: "#34B88A",
  "mental health": "#A78BFA",
  technology: "#38BDF8",
  gaming: "#A3A3E8",
  entertainment: "#D68BC5",
  politics: "#94A3B8",
  health: "#4DB6AC",
  confession: "#D97777",
  motivation: "#D4AD55",
  other: "#A1A1AA",
};

const compact = new Intl.NumberFormat("en", { notation: "compact" });

const Stat = ({ label, value, icon }) => (
  <span className="post-stat" aria-label={`${value} ${label}`}>
    {icon}
    {compact.format(value)}
  </span>
);

function PostItem({ post }) {
  const navigate = useNavigate();
  const { id, title, content, timestamp, isAdult = false, category, stats, price, photos, video, cover, unlocks, talos } = post || {};
  const isTalos = !!TALOS[talos];
  const categoryName = category || "other";
  const color = CATEGORY_COLORS[categoryName.toLowerCase()] || CATEGORY_COLORS.other;

  return (
    <div className="col-12 col-md-6 col-lg-4">
      <div
        className={`card post-card h-100 ${isAdult ? "adult-card" : ""}`}
        onClick={() => navigate(`/post/${id}`)}>
        {isAdult && <span className="badge text-bg-danger">18+</span>}

        <div className="card-body d-flex flex-column gap-2">
          <div className="d-flex justify-content-between align-items-center">
            <span className="post-category" style={{ color }}>{categoryName}</span>
            <span className="d-flex align-items-center gap-2">
              {price && <span className="post-price" aria-label={`Paid post, ${price} coins`}><CoinIcon size={12} />{price}</span>}
              <small className="post-meta">{convertTimestampToReadable(timestamp)}</small>
            </span>
          </div>

          <h5 className="card-title mb-0">
            {/* The card opens the post too: without this, Back needs two taps */}
            <Link to={`/post/${id}`} onClick={(e) => e.stopPropagation()}>{title}</Link>
          </h5>
          {/* Paid: a tiny blurred preview. Free: the first photo or the video's poster, loaded when scrolled to. */}
          <div className="post-body-row">
            <p className="card-text post-excerpt mb-0">{content}</p>
            {cover && (
              <div className={`post-thumb ${price ? "is-locked" : ""}`}>
                <img src={cover} alt="" loading="lazy" decoding="async" />
                {photos > 1 && <span className="post-thumb-count">{photos}</span>}
                {video > 0 && (
                  <span className="post-thumb-count post-thumb-video" aria-label={`Video, ${video} seconds`}>
                    <svg width="8" height="8" viewBox="0 0 10 10" aria-hidden="true"><path d="M1 0l9 5-9 5z" fill="currentColor" /></svg>
                    {formatSeconds(video)}
                  </span>
                )}
              </div>
            )}
          </div>
          {price && unlocks > 0 && <small className="post-meta">{unlocks} unlocked</small>}

          {/* Saved posts have no stats, but a Talos post always shows its tag */}
          {isTalos && !stats && <div className="post-footer mt-auto"><TalosBy who={talos} /></div>}
          {stats && (
            <div className="post-footer mt-auto">
              {isTalos ? <TalosBy who={talos} /> : (
                <small className="post-meta">
                  {stats.topVibe ? `Mostly ${stats.topVibe}` : "No vibe checks yet"}
                </small>
              )}
              <div className="d-flex gap-3 ms-auto">
                <Stat label="views" value={stats.views}
                  icon={<EyeIcon />} />
                {isTalos
                  ? <Stat label="replies" value={stats.replies} icon={<ReplyIcon />} />
                  : <Stat label="chats" value={stats.chats} icon={<ChatIcon />} />}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

export default PostItem
