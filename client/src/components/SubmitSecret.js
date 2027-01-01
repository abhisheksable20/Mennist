import { useContext, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import PostContext from '../context/posts/postContext'
import PostingContext from '../context/posts/postingContext'
import CoinsContext from '../context/coins/CoinsContext'
import Avatar from './Avatar/Avatar'
import useMyAvatar from './Coins/useMyAvatar'
import StreakFlame from './Coins/StreakFlame'
import { MediaPicker, PricePicker, RepliesPicker } from './ComposerExtras'
import { ArrowRightIcon, CheckIcon, EchoIcon, HeartIcon, ShieldIcon } from "./icons";
import { MAX_TEXT, MAX_TITLE } from '../config/postLimits'
import '../styles/Composer.css'
import RefusedNote, { refusalOf } from "./RefusedNote";

const RITZZ_MIN_CHARS = 20; // same as STREAK_MIN_CONTENT_LENGTH on the server

const TYPES = [
  {
    id: 0, name: "Vibe", desc: "Share a thought or secret. Get vibes back.",
    icon: HeartIcon,
  },
  {
    id: 1, name: "Echo", desc: "Share a dream or thought. Find your twin.",
    icon: EchoIcon,
  },
];

function SubmitSecret(props) {
  const { content, setContent, contentType, setContentType, submitPost } = useContext(PostContext);
  const { busy, startPosting } = useContext(PostingContext);
  const { wallet } = useContext(CoinsContext);
  const [avatar] = useMyAvatar();
  const [sending, setSending] = useState(false);
  const [photos, setPhotos] = useState([]); // [{file, url}]
  const [video, setVideo] = useState(null); // {file, url, seconds}
  const [price, setPrice] = useState(0); // 0 = free
  const [repliesOff, setRepliesOff] = useState(false);
  const [refused, setRefused] = useState(null); // {code, message}: the server didn't share it
  const navigate = useNavigate();

  useEffect(() => {
    document.title = "Mennist | Share something"
  }, [])

  // Free the previews when the composer closes (not when the picker is hidden for an Echo)
  const media = useRef(null);
  media.current = video ? [...photos, video] : photos;
  useEffect(() => () => media.current.forEach((m) => URL.revokeObjectURL(m.url)), [])

  const isVibe = contentType === 0;
  const text = content.content.trim();
  const chars = text.length;
  const words = chars ? text.split(/\s+/).length : 0;
  const titleOk = content.title.trim().length >= 3;
  const canPost = (isVibe ? titleOk : true) && chars >= 3 && !sending;
  const streak = wallet && wallet.streak;

  const handleChange = (e) => {
    if (e.target.tagName === "TEXTAREA") {
      e.target.style.height = "auto";
      e.target.style.height = `${e.target.scrollHeight}px`;
    }
    setContent({ ...content, [e.target.name]: e.target.value });
  }

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!canPost) return;

    // Photos and videos can take a while on mobile data: post in the background and show progress on the feed
    if (isVibe && (photos.length || video)) {
      // A failed post or a video the server is still making ("Almost there") doesn't block a new one
      if (busy) {
        props.alert("Your last post is still uploading. Try again when it's done.", "alert");
        return;
      }
      startPosting({
        title: content.title, content: content.content, price, repliesOff,
        ...(video
          ? { video: video.file, thumb: URL.createObjectURL(video.file) }
          : { files: photos.map((p) => p.file), thumb: URL.createObjectURL(photos[0].file) }),
      });
      setContent({ title: "", content: "" });
      navigate("/"); // leaving the composer frees its previews
      return;
    }

    setSending(true);
    setRefused(null);
    try {
      props.alert("Shhh... delivering your post", "primary");
      // Only vibes send these; submitPost leaves them out of an echo
      await submitPost({ ...(price && { price }), ...(repliesOff && { repliesOff }) });
      setPrice(0);
      setRepliesOff(false);
      props.alert(`Your ${isVibe ? "vibe" : "echo"} was sent.`, "success");
      navigate(isVibe ? "/" : "/echoes");
    }
    catch (submitErr) {
      if (submitErr.response?.status === 401) {
        props.alert("Please start a new session.", "alert");
        navigate("/setup-user");
      }
      else if (refusalOf(submitErr)) setRefused(refusalOf(submitErr));
      else {
        props.alert(submitErr.response?.data?.message || "Something went wrong!", "alert");
      }
    }
    finally {
      setSending(false);
    }
  }

  // Only vibes count for the Ritzz (the server records the streak on posts, not echoes)
  let ritzz = null;
  if (isVibe && streak) {
    if (streak.postedToday) ritzz = { done: true, text: "Today's Ritzz is already kept" };
    else if (chars >= RITZZ_MIN_CHARS) ritzz = { done: true, text: "Counts for today's Ritzz" };
    else ritzz = { done: false, text: `${RITZZ_MIN_CHARS - chars} more characters to count for your Ritzz` };
  }

  const status = isVibe && !titleOk
    ? "Add a title (3+ characters) to post"
    : chars < 3 ? "Write something to post" : `${chars} characters · ${words} words`;

  return (
    <div className="composer">
      <div className="composer-heading">
        <span className="composer-eyebrow">CREATE</span>
        <h1>Share something</h1>
        <p>You're anonymous here. Only your Veil is shown.</p>
      </div>

      <div className="composer-types" role="group" aria-label="What do you want to post?">
        {TYPES.map((t) => (
          <button key={t.id} type="button" className="composer-type" aria-pressed={contentType === t.id} onClick={() => setContentType(t.id)}>
            <span className="composer-type-icon">
              <t.icon size={22} />
            </span>
            <span className="composer-type-text">
              <strong>{t.name}</strong>
              <span>{t.desc}</span>
            </span>
          </button>
        ))}
      </div>

      <form className="composer-card" onSubmit={handleSubmit} aria-label={isVibe ? "Write your vibe" : "Write your echo"}>
        <div className="composer-card-head">
          <div className="composer-who">
            {avatar ? <Avatar avatar={avatar} size={36} title="Your Veil" /> : <span className="composer-avatar-slot" />}
            <div>
              <strong>Anonymous</strong>
              <span>Only your Veil is shown</span>
            </div>
          </div>
          {isVibe && streak && (
            <span className="composer-ritzz-pill">
              <StreakFlame size={12} dim={!streak.postedToday} />
              {streak.current > 0 ? `Day ${streak.current} Ritzz` : "Start your Ritzz"}
            </span>
          )}
        </div>

        {!isVibe && (
          <p className="composer-echo-note">After you post, you'll see Echoes from people who wrote something similar, with a match score.</p>
        )}

        <div className="composer-fields">
          {isVibe && (
            <div className="composer-field">
              <label htmlFor="title">Title</label>
              <input id="title" name="title" type="text" className="composer-title" maxLength={MAX_TITLE}
                value={content.title} onChange={handleChange} placeholder="Give it a short title" />
            </div>
          )}
          <div className="composer-field">
            <label htmlFor="content">{isVibe ? "Your vibe" : "Your echo"}</label>
            <textarea id="content" name="content" className="composer-body" rows="8" maxLength={MAX_TEXT}
              value={content.content} onChange={handleChange}
              placeholder={isVibe ? "What's on your mind? Nobody will know it's you." : "Describe a dream, a fear or a thought you keep having…"} />
          </div>
          {isVibe && (
            <>
              <MediaPicker photos={photos} setPhotos={setPhotos} video={video} setVideo={setVideo}
                onError={(msg) => props.alert(msg, "alert")} />
              <PricePicker price={price} setPrice={setPrice} paidPosts={wallet && wallet.paidPosts} />
              <RepliesPicker off={repliesOff} setOff={setRepliesOff} />
            </>
          )}
        </div>

        {refused && <div className="composer-refused"><RefusedNote refused={refused} what={isVibe ? "vibe" : "echo"} /></div>}

        <div className="composer-foot">
          <div className="composer-foot-text">
            {ritzz && (
              <span className={`composer-ritzz ${ritzz.done ? "is-done" : ""}`}>
                {ritzz.done && (
                  <CheckIcon size={14} className="ui-icon-bold" />
                )}
                {ritzz.text}
              </span>
            )}
            <span className="composer-status" aria-live="polite">{status}</span>
          </div>
          <button type="submit" className="composer-post" disabled={!canPost}>
            {sending || (isVibe && price ? `Post for ${price} ${price === 1 ? "coin" : "coins"}` : `Post ${isVibe ? "vibe" : "echo"}`)}
            <ArrowRightIcon />
          </button>
        </div>
      </form>

      <p className="composer-rules">
        <ShieldIcon size={16} />
        <span>Be real, stay respectful. No misleading, harmful, self-harming, hateful or threatening posts. Category and 18+ tags are added for you.</span>
      </p>
    </div>
  )
}

export default SubmitSecret
