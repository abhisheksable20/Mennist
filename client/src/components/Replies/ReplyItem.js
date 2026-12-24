import { useEffect, useRef, useState } from "react";
import Avatar from "../Avatar/Avatar";
import { agoTime } from "../../utils/time";
import { BlockIcon, ChatIcon, EyeIcon, HeartIcon, MoreHorizontalIcon, ReplyIcon, ReportIcon, ShieldCheckIcon, TrashIcon } from "../icons";

function Menu({ items }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => {
      if (e.type === "keydown" ? e.key === "Escape" : !ref.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  return (
    <div className="reply-menu" ref={ref}>
      <button type="button" className="reply-action is-more" aria-label="More options for this reply"
        aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <MoreHorizontalIcon />
      </button>
      {open && (
        <div role="menu" className="reply-menu-list">
          {items.map(([label, Icon, run, danger]) => (
            <button key={label} type="button" role="menuitem" className={danger ? "is-danger" : ""}
              onClick={() => { setOpen(false); run(); }}>
              <Icon size={17} />{label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/*
  One reply. `on` holds what its buttons do: like, reply, chat, report, veil (hide or show a Veil), block, remove.
  canRemove: it's yours, or it's on your Vibe.
*/
export default function ReplyItem({ reply, avatar, isAnswer, veilHidden, canRemove, on }) {
  const [shown, setShown] = useState(false);

  if (reply.removed) return <p className="reply-note">This reply was removed.</p>;

  if (veilHidden || (reply.hidden && !shown)) {
    return (
      <div className="reply-note">
        <ShieldCheckIcon />
        <span>{veilHidden ? "You hid this Veil's replies" : "Hidden after reports from the community"}</span>
        <button type="button" onClick={() => veilHidden ? on.veil(reply) : setShown(true)}>Show</button>
      </div>
    );
  }

  const items = [
    ...(reply.mine ? [] : [["Report reply", ReportIcon, () => on.report(reply)], ["Hide replies from this Veil", EyeIcon, () => on.veil(reply)]]),
    ...(canRemove ? [["Remove reply", TrashIcon, () => on.remove(reply), true]] : []),
    ...(reply.mine ? [] : [["Block", BlockIcon, () => on.block(reply), true]]),
  ];

  return (
    <article className={`reply ${isAnswer ? "is-answer" : ""}`}>
      <span className="reply-veil">{avatar && <Avatar avatar={avatar} size={isAnswer ? 30 : 38} title="Veil" />}</span>
      <div className="reply-main">
        <header>
          <strong>Anonymous</strong>
          {reply.poster && <span className="reply-poster">Vibester</span>}
          {reply.mine && !reply.poster && <span className="reply-you">You</span>}
          <time dateTime={new Date(reply.at).toISOString()}>{agoTime(reply.at)}</time>
        </header>
        <p>{reply.text}</p>
        <div className="reply-actions">
          <button type="button" className="reply-action is-like" aria-pressed={reply.liked} aria-label="Relate to this reply" onClick={() => on.like(reply)}>
            <HeartIcon size={17} />{reply.likes || ""}
          </button>
          <button type="button" className="reply-action" onClick={() => on.reply(reply)}><ReplyIcon size={17} />Reply</button>
          {!reply.mine && <button type="button" className="reply-action" onClick={() => on.chat(reply)}><ChatIcon size={17} />Chat</button>}
          <Menu items={items} />
        </div>
      </div>
    </article>
  );
}
