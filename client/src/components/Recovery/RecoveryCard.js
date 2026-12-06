import { useCallback, useEffect, useState } from "react";
import CoinIcon from "../Coins/CoinIcon";
import RecoverySetupModal from "./RecoverySetupModal";
import { fetchRecoveryStatus } from "./recoveryApi";

const REWARD = 15;

const SHIELD = (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /></svg>
);

const formatDate = (ts) => new Date(ts).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

// Veil page account row: set up recovery, or see that it's on and make a new key
export default function RecoveryCard() {
  const [status, setStatus] = useState(null);
  const [modal, setModal] = useState(null); // null | "setup" | "replace"

  const load = useCallback(async () => {
    try {
      setStatus(await fetchRecoveryStatus());
    } catch (statusErr) {
      // Not logged in: nothing to show. Anything else: say so, don't vanish.
      setStatus(statusErr.response?.status === 401 ? null : { error: true });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const close = useCallback(() => {
    setModal(null);
    load();
  }, [load]);

  if (!status) return null;

  const row = (tone, icon, title, pill, desc, extra, action) => (
    <div className="veil-row">
      <span className={`veil-row-icon is-${tone}`} aria-hidden="true">{icon}</span>
      <div className="veil-row-body">
        <h3 id="recovery-card-title" className="veil-row-title">{title}{pill}</h3>
        <p className="veil-row-desc">{desc}</p>
      </div>
      <div className="veil-row-actions">{extra}{action}</div>
    </div>
  );

  if (status.error) {
    return row("muted", SHIELD, "Recovery key", null, "Couldn't check your recovery status right now.", null,
      <button type="button" className="veil-btn veil-btn-sec" onClick={load}>Try again</button>);
  }

  const protectedOk = status.enabled && status.confirmed;

  return (
    <>
      {protectedOk
        ? row("ok", SHIELD, "Recovery key", <span className="veil-pill is-ok">On</span>,
          `Key made ${formatDate(status.createdAt)}. Making a new key stops the old one from working. Do it if someone may have seen your key.`, null,
          <button type="button" className="veil-btn veil-btn-sec" onClick={() => setModal("replace")}>Make a new key</button>)
        : row("ok", SHIELD, "Recovery key", <span className="veil-pill is-warn">{status.enabled ? "Not confirmed" : "Not set up"}</span>,
          status.enabled
            ? "You made a recovery key but didn't confirm you saved it. Make a new one and finish the check, so you can really get back in."
            : "Your account lives only in this browser. A recovery key brings back your coins, Ritzz and Veil on a new device. No email or phone, about a minute.",
          !status.rewarded && <span className="veil-reward"><CoinIcon size={12} /> +{REWARD} coins</span>,
          <button type="button" className="veil-btn veil-btn-sec" onClick={() => setModal("setup")}>{status.enabled ? "Make a new key" : "Set up recovery"}</button>)}

      {modal && <RecoverySetupModal replacing={modal === "replace"} onClose={close} />}
    </>
  );
}
