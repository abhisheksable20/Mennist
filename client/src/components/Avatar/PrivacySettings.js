import { useContext, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import SettingRow from './SettingRow'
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
                    <SettingRow icon={<ChatIcon />} title="Allow chats" desc="Other members can start a conversation with you.">
                        <Switch label="Allow chats" checked={chatFlag} busy={busy === "chat"}
                            onChange={(on) => save("chat", changeChatFlag, on, ["You're now available to chat.", "You're no longer available to chat."])} />
                    </SettingRow>
                    <SettingRow icon={<DoubleCheckIcon />} title="Read receipts" desc="Let others see when you have read their messages. When off, you will not see theirs.">
                        <Switch label="Read receipts" checked={readReceipts} busy={busy === "receipts"}
                            onChange={(on) => save("receipts", changeReadReceipts, on, ["Read receipts are on.", "Read receipts are off."])} />
                    </SettingRow>
                </div>
            </section>

            <section className="veil-account" aria-labelledby="veil-blocked-title">
                <div className="veil-section-head">
                    <h2 id="veil-blocked-title">Blocked users</h2>
                    <p>Blocked members cannot message you or send you coins.</p>
                </div>
                <div className="veil-panel veil-list">
                    <SettingRow icon={<BlockIcon />} title="Blocked list" desc="Review or unblock members you have blocked.">
                        <div className="veil-row-actions">
                            <Link to="/blocked-users" className="veil-btn veil-btn-sec">Manage <ChevronRightIcon size={16} /></Link>
                        </div>
                    </SettingRow>
                </div>
            </section>
        </>
    );
}
