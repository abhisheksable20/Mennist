import { AlertIcon, HeartIcon } from "./icons";
import "../styles/RefusedNote.css";

// Server answers that mean "this isn't shared", with a message worth keeping on screen
export const refusalOf = (err) => {
  const { code, message } = err.response?.data || {};
  return code === "REFUSED" || code === "CARE" ? { code, message } : null;
};

// Why something wasn't shared. CARE: the writer may be in danger, so they get people to talk to instead of a rule.
export default function RefusedNote({ refused: { code, message }, what }) {
  if (code !== "CARE") {
    return (
      <div className="refused-note" role="alert">
        <AlertIcon size={20} />
        <div>
          <strong>Your {what} wasn't shared</strong>
          <p>{message}</p>
        </div>
      </div>
    );
  }
  return (
    <div className="refused-note is-care" role="alert">
      <HeartIcon size={20} />
      <div>
        <strong>You don't have to face this alone</strong>
        <p>We kept your {what} private. It sounds like things are very hard right now. Talking to someone can help, and it's free.</p>
        <ul>
          <li><a href="tel:14416">Call Tele-MANAS: 14416</a><span>India, day and night, in many languages</span></li>
          <li><a href="tel:112">Call 112</a><span>India, if you're in danger right now</span></li>
          <li><a href="https://findahelpline.com" target="_blank" rel="noreferrer">Find a helpline</a><span>Any other country</span></li>
        </ul>
      </div>
    </div>
  );
}
