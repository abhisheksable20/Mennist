import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import Avatar from './Avatar/Avatar'
import { loadAvatar } from './Avatar/avatarService'
import { isAttachmentType, isImageType } from '../config/attachmentConfig'

const TIME = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const WEEKDAY = new Intl.DateTimeFormat(undefined, { weekday: "short" });
const DATE = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
const FULL_DATE = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" });
const dayStart = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

// "2:31 PM" today, then "Yesterday", "Mon" this week, "Nov 16", and with the year once it's an older year
export function shortTime(timestamp, now = new Date()) {
  if (!timestamp) return "";
  const date = new Date(+timestamp);
  const days = Math.round((dayStart(now) - dayStart(date)) / 864e5);
  if (days <= 0) return TIME.format(date);
  if (days === 1) return "Yesterday";
  if (days < 7) return WEEKDAY.format(date);
  return (date.getFullYear() === now.getFullYear() ? DATE : FULL_DATE).format(date);
}

const Icon = ({ d, size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);
const PHOTO = "M4 6h16v13H4zM8.5 10.5h.01M20 16l-5-5-8 8";
const FILE = "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5";
const BLOCK = "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM5.6 5.6l12.8 12.8";
const UNBLOCK = "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8 12l3 3 5-6";
const TRASH = "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13";

// One row of the chat list. Only one row's menu is open at a time (the page keeps which).
function ChatItem({ chat, open, onMenu, onDelete, onBlock, onUnblock }) {
  const { chatId, username, lastMsg, type, timestamp, blocked } = chat;
  const [avatar, setAvatar] = useState(null);
  const moreRef = useRef(null);

  useEffect(() => {
    let active = true;
    loadAvatar(chatId).then((a) => active && setAvatar(a)).catch(() => {});
    return () => {
      active = false;
    };
  }, [chatId]);

  // Close on a click outside or Escape; listeners exist only while this menu is open
  useEffect(() => {
    if (!open) return undefined;
    const onClick = (e) => {
      if (!moreRef.current.contains(e.target)) onMenu(null);
    };
    const onKey = (e) => {
      if (e.key === "Escape") onMenu(null);
    };
    document.addEventListener("pointerdown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, onMenu]);

  const pick = (action) => () => {
    onMenu(null);
    action(chat);
  };

  const image = isImageType(type);
  const icon = image ? PHOTO : isAttachmentType(type) ? FILE : null;
  const preview = blocked ? "Blocked" : lastMsg || (image ? "Photo" : "");

  return (
    <li className={open ? "chat-row is-open" : "chat-row"}>
      <Link to={`/user-chat/${chatId}`} className="chat-row-link">
        <span className="chat-row-avatar">{avatar && <Avatar avatar={avatar} size={36} title={username} />}</span>
        <span className="chat-row-body">
          <span className="chat-row-name">{username}</span>
          <span className="chat-row-time">{shortTime(timestamp)}</span>
          <span className={blocked ? "chat-row-preview is-blocked" : "chat-row-preview"}>
            {icon && !blocked && <Icon d={icon} size={14} />}
            <span>{preview}</span>
          </span>
        </span>
      </Link>

      <div className="chat-row-more" ref={moreRef}>
        <button type="button" className="chat-row-toggle" aria-label={`Options for ${username}`}
          aria-haspopup="menu" aria-expanded={open} onClick={() => onMenu(open ? null : chatId)}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <circle cx="12" cy="5" r="1.7" /><circle cx="12" cy="12" r="1.7" /><circle cx="12" cy="19" r="1.7" />
          </svg>
        </button>

        {open && (
          <>
            <button type="button" className="chat-row-backdrop" aria-label="Close" onClick={() => onMenu(null)} />
            <div className="chat-row-menu" role="menu" aria-label={`Options for ${username}`}>
              <p className="chat-row-menu-name">{username}</p>
              {blocked ? (
                <button type="button" role="menuitem" className="chat-options-item" onClick={pick(onUnblock)}>
                  <Icon d={UNBLOCK} /> Unblock
                </button>
              ) : (
                <button type="button" role="menuitem" className="chat-options-item" onClick={pick(onBlock)}>
                  <Icon d={BLOCK} /> Block
                </button>
              )}
              <div className="chat-options-divider" />
              <button type="button" role="menuitem" className="chat-options-item is-danger" onClick={pick(onDelete)}>
                <Icon d={TRASH} /> Delete chat
              </button>
            </div>
          </>
        )}
      </div>
    </li>
  )
}

export default ChatItem
