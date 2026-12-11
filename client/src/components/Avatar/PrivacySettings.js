import { useContext, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import ChatsContext from '../../context/chats/chatsContext'
import { BlockIcon, ChatIcon, ChevronRightIcon, DoubleCheckIcon } from "../icons";


function Switch({ label, checked, busy, onChange }) {
    return (
        <button type="button" role="switch" className="veil-switch" aria-label={label} aria-checked={checked}
            disabled={busy} onClick={() => onChange(!checked)} />
    );
}

// Privacy tab of the Veil page: who can chat with you, read receipts, blocked users
export default function PrivacySettings({ alert }) {
    const { chatFlag, changeChatFlag, readReceipts, changeReadReceipts, loadPrivacy } = useContext(ChatsContext);
    const [busy, setBusy] = useState(null); // which switch is saving

    // Show the values saved on the server (they may have been changed on another device)
    useEffect(() => {
        loadPrivacy().catch(() => {});
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    const save = async (name, change, on, messages) => {
        setBusy(name);
        try {
            await change(on);
            alert(on ? messages[0] : messages[1], "success");
        }
        catch (saveErr) {
            alert("Couldn't save that. Please try again.", "alert");
        }
        finally {
            setBusy(null);
        }
    };

    return (
        <>
            <section className="veil-account" aria-labelledby="veil-messaging-title">
                <div className="veil-section-head">
                    <h2 id="veil-messaging-title">Messaging</h2>
                    <p>Control who can reach you and what they see.</p>
                </div>
                <div className="veil-panel veil-list">
                    <div className="veil-row">
                        <span className="veil-row-icon is-plain"><ChatIcon /></span>
                        <div className="veil-row-body">
                            <h3 className="veil-row-title">Allow chats</h3>
                            <p className="veil-row-desc">Other members can start a conversation with you.</p>
                        </div>
                        <Switch label="Allow chats" checked={chatFlag} busy={busy === "chat"}
                            onChange={(on) => save("chat", changeChatFlag, on, ["You're now available to chat.", "You're no longer available to chat."])} />
                    </div>
                    <div className="veil-row">
                        <span className="veil-row-icon is-plain"><DoubleCheckIcon /></span>
                        <div className="veil-row-body">
                            <h3 className="veil-row-title">Read receipts</h3>
                            <p className="veil-row-desc">Let others see when you have read their messages. When off, you will not see theirs.</p>
                        </div>
                        <Switch label="Read receipts" checked={readReceipts} busy={busy === "receipts"}
                            onChange={(on) => save("receipts", changeReadReceipts, on, ["Read receipts are on.", "Read receipts are off."])} />
                    </div>
                </div>
            </section>

            <section className="veil-account" aria-labelledby="veil-blocked-title">
                <div className="veil-section-head">
                    <h2 id="veil-blocked-title">Blocked users</h2>
                    <p>Blocked members cannot message you or send you coins.</p>
                </div>
                <div className="veil-panel veil-list">
                    <div className="veil-row">
                        <span className="veil-row-icon is-plain"><BlockIcon /></span>
                        <div className="veil-row-body">
                            <h3 className="veil-row-title">Blocked list</h3>
                            <p className="veil-row-desc">Review or unblock members you have blocked.</p>
                        </div>
                        <div className="veil-row-actions">
                            <Link to="/blocked-users" className="veil-btn veil-btn-sec">Manage <ChevronRightIcon size={16} /></Link>
                        </div>
                    </div>
                </div>
            </section>
        </>
    );
}
