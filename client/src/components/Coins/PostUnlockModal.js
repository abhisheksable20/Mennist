import { useContext, useState } from "react";
import axios from "axios";
import CoinsContext from "../../context/coins/CoinsContext";
import CoinModal from "./CoinModal";
import CoinIcon from "./CoinIcon";
import { coinError } from "./coinApi";
import { db } from "../../internalDatabase/db";

// Confirm paying for a paid post. Shows the balance before and after.
export default function PostUnlockModal({ postId, price, onClose, onUnlocked, onSignedOut }) {
  const { wallet, refreshWallet } = useContext(CoinsContext);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const balance = wallet ? wallet.balance : 0;
  const short = price - balance;

  const unlock = async () => {
    setBusy(true);
    setError(null);
    try {
      const { data } = await axios.post(`${process.env.REACT_APP_API_URL}/posts/${postId}/unlock`);
      const saved = { content: data.content, photoUrls: data.photoUrls, video: data.video };
      db.unlockedPosts.put({ postId, ...saved }).catch(() => {});
      refreshWallet();
      onUnlocked(saved);
    } catch (err) {
      if (err.response?.status === 401) return onSignedOut();
      setError(coinError(err));
      setBusy(false);
    }
  };

  return (
    <CoinModal title="Unlock this post?" onClose={onClose} labelledBy="post-unlock-title">
      <div className="post-unlock">
        <div className="post-unlock-rows">
          <div><span>Your balance</span><b><CoinIcon size={14} />{balance}</b></div>
          <div><span>Price</span><b>− {price}</b></div>
          <div className="is-total"><span>After unlocking</span><b><CoinIcon size={14} />{Math.max(0, balance - price)}</b></div>
        </div>

        {error && <p className="coin-error" role="alert">{error}</p>}
        {short > 0 && <p className="coin-note">You need {short} more {short === 1 ? "coin" : "coins"}. Post daily to earn them.</p>}

        <button type="button" className="coin-btn coin-btn-primary coin-btn-block" disabled={busy || short > 0} onClick={unlock}>
          {busy ? "Unlocking…" : `Unlock for ${price} ${price === 1 ? "coin" : "coins"}`}
        </button>
        <p className="coin-muted coin-small coin-center">You keep access for as long as the post is up. Your earned coins go to the writer.</p>
      </div>
    </CoinModal>
  );
}
