import { useRef, useState } from "react";
import useDismiss from "./utils/useDismiss";
import { BlockIcon, MoreHorizontalIcon, TrashIcon, UnblockIcon } from "./icons";

// "⋯" menu in the chat header
function ChatOptionsMenu({ blocked, onDelete, onBlock, onUnblock }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);
  useDismiss(wrapRef, open, () => setOpen(false));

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
