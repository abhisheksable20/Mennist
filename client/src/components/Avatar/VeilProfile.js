import { useEffect, useState, useRef } from 'react'
import { db } from '../../internalDatabase/db'
import AvatarEditor from './AvatarEditor'
import AvatarLoading from './AvatarLoading'
import { useNavigate } from 'react-router-dom'
import DeleteUserProfile from './DeleteUserProfile'
import RecoveryCard from '../Recovery/RecoveryCard'
import '../../styles/Coins.css'
import '../../styles/Veil.css'

function VeilProfile(props) {
    // undefined while reading the local keys, null when there are none
    const [chatId, setChatId] = useState(undefined);
    const navigate = useNavigate();
    const deleteBtnRef = useRef(null);

    useEffect(() => {
        document.title = "Mennist | Veil Profile"
        db.keys.get("user-keypair")
            .then((keys) => setChatId(keys?.chatId || null))
            .catch((chatIdFetchErr) => {
                console.log("Error fetching chat ID: ", chatIdFetchErr)
                setChatId(null)
            })
    }, []);

    const showToast = (msg, type) => {
        props.alert(msg, type);
        if (type === "success")
            navigate("/");
    }

    // Calling this method when session of the user is expired
    const sessionIsExpired = () => {
        navigate("/setup-user");
    }

    const profileDeleted = () => {
        props.alert("WE WILL MISS YOU!", "alert");
        setTimeout(() => {
            navigate("/setup-user");
        }, 2000);
    }

    return (
        <div className="veil-page">
            {chatId === undefined && <AvatarLoading />}
            {chatId && <AvatarEditor chatId={chatId} alert={showToast} sessionExpired={sessionIsExpired} />}
            {chatId === null && <p className="veil-empty">Your chat ID is missing. Start a new session to edit your Veil.</p>}

            <section className="veil-account" aria-labelledby="veil-account-title">
                <div className="veil-section-head">
                    <h2 id="veil-account-title">Account</h2>
                    <p>Keep your anonymous account safe across devices.</p>
                </div>
                <div className="veil-panel veil-list">
                    {chatId && <RecoveryCard />}
                    <div className="veil-row">
                        <span className="veil-row-icon is-danger" aria-hidden="true">
                            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M6 6l1 14h10l1-14" /></svg>
                        </span>
                        <div className="veil-row-body">
                            <h3 className="veil-row-title">Delete profile</h3>
                            <p className="veil-row-desc">Permanently removes your account, posts, Echoes, coins and waiting chats. This can't be undone.</p>
                        </div>
                        <div className="veil-row-actions">
                            <button type="button" className="veil-btn veil-btn-danger" onClick={() => deleteBtnRef.current.click()}>Delete profile…</button>
                        </div>
                    </div>
                </div>
            </section>

            <DeleteUserProfile deleteBtnRef={deleteBtnRef} profileDeleted={profileDeleted} />
        </div>
    )
}

export default VeilProfile
