import { useContext, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import ChatsContext from '../../context/chats/chatsContext'

const Icon = ({ d }) => (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);
const CHAT = "M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z";
const TICKS = "M2 12.5l4.5 4.5L15 8.5M10.5 15.5l1.5 1.5L22 7";
const BLOCK = "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM5.6 5.6l12.8 12.8";
const CHEVRON = "M9 6l6 6-6 6";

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
                        <span className="veil-row-icon is-plain"><Icon d={CHAT} /></span>
                        <div className="veil-row-body">
                            <h3 className="veil-row-title">Allow chats</h3>
                            <p className="veil-row-desc">Other members can start a conversation with you.</p>
                        </div>
                        <Switch label="Allow chats" checked={chatFlag} busy={busy === "chat"}
                            onChange={(on) => save("chat", changeChatFlag, on, ["You're now available to chat.", "You're no longer available to chat."])} />
                    </div>
                    <div className="veil-row">
                        <span className="veil-row-icon is-plain"><Icon d={TICKS} /></span>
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
                        <span className="veil-row-icon is-plain"><Icon d={BLOCK} /></span>
                        <div className="veil-row-body">
                            <h3 className="veil-row-title">Blocked list</h3>
                            <p className="veil-row-desc">Review or unblock members you have blocked.</p>
                        </div>
                        <div className="veil-row-actions">
                            <Link to="/blocked-users" className="veil-btn veil-btn-sec">Manage <Icon d={CHEVRON} /></Link>
                        </div>
                    </div>
                </div>
            </section>
        </>
    );
}
