import { useState } from "react";
import { copyText, downloadKeyFile } from "./recoveryApi";
import { CopyIcon, DownloadIcon } from "../icons";
import "../../styles/Recovery.css";

// The recovery key with Copy and Download buttons
export default function RecoveryKeyBox({ recoveryKey }) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    if (await copyText(recoveryKey)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <div className="recovery-key">
      <div className="recovery-key-box">
        <span className="recovery-key-label">RECOVERY KEY</span>
        <p className="recovery-key-value">{recoveryKey}</p>
      </div>
      <div className="recovery-key-actions">
        <button type="button" className="coin-btn coin-btn-ghost" onClick={copy}>
          <CopyIcon size={16} />
          <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
        </button>
        <button type="button" className="coin-btn coin-btn-ghost" onClick={() => downloadKeyFile(recoveryKey)}>
          <DownloadIcon size={16} />
          Download
        </button>
      </div>
    </div>
  );
}
