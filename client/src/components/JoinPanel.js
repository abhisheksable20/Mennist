import { Link, useLocation } from "react-router-dom";
import useSetupUser from "./useSetupUser";
import CoinModal from "./Coins/CoinModal";
import { CheckIcon } from "./icons";

const WORDS = {
  like: ["Join to like this post", "Join and like"],
  react: ["Join to react to this post", "Join and react"],
  chat: ["Join to chat privately", "Join and chat"],
  save: ["Join to save this post", "Join and save"],
  reply: ["Join to read and write replies", "Join anonymously"],
  unlock: ["Join to unlock this post", "Join anonymously"],
  any: ["Join to like, reply and chat", "Join anonymously"],
};

// Asks a visitor to join without leaving the post. `returning`: this browser has an account whose session ended.
export default function JoinPanel({ to, returning, alert, onJoined, onReplaced, onClose }) {
  const { pathname } = useLocation();
  const { setupUser, busy } = useSetupUser(alert, onJoined, onReplaced);
  const [title, button] = returning ? ["Your session ended", "Continue"] : WORDS[to];

  return (
    <CoinModal title={title} onClose={onClose} labelledBy="join-title">
      <div className="join-panel">
        <p>{returning ? "Continue to pick up where you left off." : "You'll come straight back here."}</p>
        {!returning && (
          <ul>
            <li><CheckIcon />No name, email or phone number</li>
            <li><CheckIcon />Takes one tap</li>
          </ul>
        )}
        <button type="button" className="coin-btn coin-btn-primary coin-btn-block" onClick={setupUser} disabled={busy}>
          {busy ? "One moment…" : button}
        </button>
        {!returning && (
          <>
            <Link to="/recover" state={{ from: pathname }} className="join-recover">I have a recovery key</Link>
            <small>
              By joining, you agree to our <Link to="/terms-and-conditions">Terms</Link> and acknowledge
              our <Link to="/privacy-policy">Privacy Policy</Link>.
            </small>
          </>
        )}
      </div>
    </CoinModal>
  );
}
