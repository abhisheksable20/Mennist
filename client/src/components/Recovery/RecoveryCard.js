import { useCallback, useEffect, useState } from "react";
import CoinIcon from "../Coins/CoinIcon";
import RecoverySetupModal from "./RecoverySetupModal";
import { fetchRecoveryStatus } from "./recoveryApi";
import SettingRow from "../Avatar/SettingRow";
import { ShieldIcon } from "../icons";

const REWARD = 15;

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

  const row = { icon: <ShieldIcon size={20} />, title: "Recovery key" };

  if (status.error) {
    return (
      <SettingRow {...row} tone="muted" desc="Couldn't check your recovery status right now.">
        <div className="veil-row-actions">
          <button type="button" className="veil-btn veil-btn-sec" onClick={load}>Try again</button>
        </div>
      </SettingRow>
    );
  }

  return (
    <>
      {status.enabled && status.confirmed ? (
        <SettingRow {...row} tone="ok" pill={<span className="veil-pill is-ok">On</span>}
          desc={`Key made ${formatDate(status.createdAt)}. Making a new key stops the old one from working. Do it if someone may have seen your key.`}>
          <div className="veil-row-actions">
            <button type="button" className="veil-btn veil-btn-sec" onClick={() => setModal("replace")}>Make a new key</button>
          </div>
        </SettingRow>
      ) : (
        <SettingRow {...row} tone="ok" pill={<span className="veil-pill is-warn">{status.enabled ? "Not confirmed" : "Not set up"}</span>}
          desc={status.enabled
            ? "You made a recovery key but didn't confirm you saved it. Make a new one and finish the check, so you can really get back in."
            : "Your account lives only in this browser. A recovery key brings back your coins, Ritzz and Veil on a new device. No email or phone, about a minute."}>
          <div className="veil-row-actions">
            {!status.rewarded && <span className="veil-reward"><CoinIcon size={12} /> +{REWARD} coins</span>}
            <button type="button" className="veil-btn veil-btn-sec" onClick={() => setModal("setup")}>{status.enabled ? "Make a new key" : "Set up recovery"}</button>
          </div>
        </SettingRow>
      )}

      {modal && <RecoverySetupModal replacing={modal === "replace"} onClose={close} />}
    </>
  );
}
