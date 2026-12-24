import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import Avatar from './Avatar/Avatar'
import { loadAvatar } from './Avatar/avatarService'
import { isAttachmentType, isImageType } from '../config/attachmentConfig'
import { shortTime } from '../utils/time'
import { BlockIcon, FileIcon, ImageIcon, MoreVerticalIcon, TrashIcon, UnblockIcon } from "./icons";


// One row of the chat list. Only one row's menu is open at a time (the page keeps which).
function ChatItem({ chat, open, onMenu, onDelete, onBlock, onUnblock }) {
  const { chatId, username, lastMsg, type, timestamp, blocked } = chat;
  const [avatar, setAvatar] = useState(null);
  const moreRef = useRef(null);
  const rowRef = useRef(null);

  // Avatar once the row is about to be on screen, so a long list doesn't request them all at once
  useEffect(() => {
    let active = true;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      observer.disconnect();
      loadAvatar(chatId).then((a) => active && setAvatar(a)).catch(() => {});
    }, { rootMargin: "200px" });
    observer.observe(rowRef.current);
    return () => {
      active = false;
      observer.disconnect();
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
  const TypeIcon = image ? ImageIcon : isAttachmentType(type) ? FileIcon : null;
  const preview = blocked ? "Blocked" : lastMsg || (image ? "Photo" : "");

  return (
    <li ref={rowRef} className={open ? "chat-row is-open" : "chat-row"}>
      <Link to={`/user-chat/${chatId}`} className="chat-row-link">
        <span className="chat-row-avatar">{avatar && <Avatar avatar={avatar} size={36} title={username} />}</span>
        <span className="chat-row-body">
          <span className="chat-row-name">{username}</span>
          <span className="chat-row-time">{shortTime(timestamp)}</span>
          <span className={blocked ? "chat-row-preview is-blocked" : "chat-row-preview"}>
            {TypeIcon && !blocked && <TypeIcon size={14} />}
            <span>{preview}</span>
          </span>
        </span>
      </Link>

      <div className="chat-row-more" ref={moreRef}>
        <button type="button" className="chat-row-toggle" aria-label={`Options for ${username}`}
          aria-haspopup="menu" aria-expanded={open} onClick={() => onMenu(open ? null : chatId)}>
          <MoreVerticalIcon />
        </button>

        {open && (
          <>
            <button type="button" className="chat-row-backdrop" aria-label="Close" onClick={() => onMenu(null)} />
            <div className="chat-row-menu" role="menu" aria-label={`Options for ${username}`}>
              <p className="chat-row-menu-name">{username}</p>
              {blocked ? (
                <button type="button" role="menuitem" className="chat-options-item" onClick={pick(onUnblock)}>
                  <UnblockIcon size={16} /> Unblock
                </button>
              ) : (
                <button type="button" role="menuitem" className="chat-options-item" onClick={pick(onBlock)}>
                  <BlockIcon size={16} /> Block
                </button>
              )}
              <div className="chat-options-divider" />
              <button type="button" role="menuitem" className="chat-options-item is-danger" onClick={pick(onDelete)}>
                <TrashIcon size={16} /> Delete chat
              </button>
            </div>
          </>
        )}
      </div>
    </li>
  )
}

export default ChatItem
