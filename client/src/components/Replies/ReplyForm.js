import { useState } from "react";
import Avatar from "../Avatar/Avatar";
import useMyAvatar from "../Coins/useMyAvatar";
import { MAX_REPLY } from "../../config/postLimits";
import RefusedNote from "../RefusedNote";
import { LockIcon, SendIcon } from "../icons";

// Text box with a counter. onSend resolves to true once the reply is saved (the box is cleared),
// or to {code, message} when the server didn't share it.
export default function ReplyForm({ onSend, autoFocus }) {
  const [avatar] = useMyAvatar();
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [refused, setRefused] = useState(null);

  const submit = async (e) => {
    e.preventDefault();
    if (!text.trim() || sending) return;
    setSending(true);
    setRefused(null);
    const sent = await onSend(text.trim());
    setSending(false);
    if (sent === true) setText("");
    else if (sent) setRefused(sent);
  };

  return (
    <form className="reply-form" onSubmit={submit}>
      <div className="reply-form-row">
        <span className="reply-veil">{avatar && <Avatar avatar={avatar} size={36} title="Your Veil" />}</span>
        <textarea rows={3} maxLength={MAX_REPLY} value={text} onChange={(e) => setText(e.target.value)}
          aria-label="Your reply" placeholder="Add a reply as your Veil" autoFocus={autoFocus} />
      </div>
      {refused && <div className="reply-refused"><RefusedNote refused={refused} what="reply" /></div>}
      <div className="reply-form-foot">
        <LockIcon size={16} />
        <span>Your Veil shows. Your name never does.</span>
        <span className="reply-count">{text.length} / {MAX_REPLY}</span>
        <button type="submit" className="reply-send" disabled={!text.trim() || sending}>
          {sending ? "Sending…" : "Send"}<SendIcon size={16} />
        </button>
      </div>
    </form>
  );
}
