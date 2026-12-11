import { useEffect, useRef, useState } from "react";
import CoinIcon from "./Coins/CoinIcon";
import { BlockIcon, MoreHorizontalIcon, TrashIcon, UnblockIcon } from "./icons";

// "⋯" menu in the chat header. "Send coins" is in here only on phones (desktop shows its own button).
function ChatOptionsMenu({ blocked, onSendCoins, onDelete, onBlock, onUnblock }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);

  // Close on a click outside or Escape; listeners exist only while the menu is open
  useEffect(() => {
    if (!open) return undefined;
    const onClick = (e) => {
      if (!wrapRef.current.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const pick = (action) => () => {
    setOpen(false);
    action();
  };

  return (
    <div className="chat-options" ref={wrapRef}>
      <button type="button" className="chat-options-toggle" aria-label="Chat options"
        aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((prev) => !prev)}>
        <MoreHorizontalIcon />
      </button>

      {open && (
        <div className="chat-options-menu" role="menu">
          {!blocked && (
            <button type="button" role="menuitem" className="chat-options-item chat-options-coins" onClick={pick(onSendCoins)}>
              <CoinIcon size={18} /> Send coins
            </button>
          )}
          <button type="button" role="menuitem" className="chat-options-item" onClick={pick(onDelete)}>
            <TrashIcon />
            Delete chat
          </button>
          <div className="chat-options-divider" />
          {blocked ? (
            <button type="button" role="menuitem" className="chat-options-item" onClick={pick(onUnblock)}>
              <UnblockIcon />
              Unblock user
            </button>
          ) : (
            <button type="button" role="menuitem" className="chat-options-item is-danger" onClick={pick(onBlock)}>
              <BlockIcon />
              Block user
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export default ChatOptionsMenu;
