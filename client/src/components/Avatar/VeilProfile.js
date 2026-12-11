import { useEffect, useState, useRef } from 'react'
import { db } from '../../internalDatabase/db'
import AvatarEditor from './AvatarEditor'
import AvatarLoading from './AvatarLoading'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import DeleteUserProfile from './DeleteUserProfile'
import RecoveryCard from '../Recovery/RecoveryCard'
import PrivacySettings from './PrivacySettings'
import { LockIcon, TrashIcon, VeilIcon } from "../icons";
import '../../styles/Coins.css'
import '../../styles/Veil.css'

const TABS = [
    ["look", "Look", VeilIcon],
    ["privacy", "Privacy", LockIcon],
];

function VeilProfile(props) {
    // undefined while reading the local keys, null when there are none
    const [chatId, setChatId] = useState(undefined);
    const navigate = useNavigate();
    const deleteBtnRef = useRef(null);
    // ?tab=privacy opens the Privacy tab (the menu links there)
    const [params, setParams] = useSearchParams();
    const tab = params.get("tab") === "privacy" ? "privacy" : "look";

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
            <header className="veil-page-head">
                <nav aria-label="Breadcrumb" className="veil-crumbs"><Link to="/">Home</Link><span aria-hidden="true">/</span><span>Veil</span></nav>
                <h1 id="veil-title">Veil</h1>
                <p>Your pixel identity and privacy settings.</p>
                <nav className="veil-tabs" aria-label="Veil sections">
                    {TABS.map(([id, label, TabIcon]) => (
                        <button key={id} type="button" className={tab === id ? "is-on" : undefined} aria-current={tab === id ? "page" : undefined}
                            onClick={() => setParams(id === "look" ? {} : { tab: id }, { replace: true })}>
                            <TabIcon size={16} />{label}
                        </button>
                    ))}
                </nav>
            </header>

            {tab === "look" ? (
                <>
                    {chatId === undefined && <AvatarLoading />}
                    {chatId && <AvatarEditor chatId={chatId} alert={showToast} sessionExpired={sessionIsExpired} />}
                    {chatId === null && <p className="veil-empty">Your chat ID is missing. Start a new session to edit your Veil.</p>}
                </>
            ) : (
                <>
                    <PrivacySettings alert={props.alert} />

                    <section className="veil-account" aria-labelledby="veil-account-title">
                        <div className="veil-section-head">
                            <h2 id="veil-account-title">Account</h2>
                            <p>Keep your anonymous account safe across devices.</p>
                        </div>
                        <div className="veil-panel veil-list">
                            {chatId && <RecoveryCard />}
                            <div className="veil-row">
                                <span className="veil-row-icon is-danger" aria-hidden="true">
                                    <TrashIcon size={20} />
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
                </>
            )}

            <DeleteUserProfile deleteBtnRef={deleteBtnRef} profileDeleted={profileDeleted} />
        </div>
    )
}

export default VeilProfile
