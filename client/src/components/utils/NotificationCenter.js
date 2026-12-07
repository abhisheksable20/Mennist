import { useState, useEffect, useRef, useMemo } from 'react';
import "../../styles/NotificationCenter.css"
import notificationSVG from "../../assets/notification_svg.svg"
import axios from "axios";
import { db } from '../../internalDatabase/db';
import { useNavigate, useLocation } from "react-router-dom";
import TransferRequest from "../Coins/TransferRequest";
import { agoTime, dayStart } from "../../utils/time";

const API = process.env.REACT_APP_API_URL;
const KEEP_DAYS = 30;
const CHAT_TYPES = new Set(["message", "attachment"]);

const Icon = ({ d, size = 20 }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);
const HEART = "M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z";
const CHAT = "M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z";
const CLIP = "M21 11.5l-8.6 8.6a5 5 0 0 1-7.1-7.1l8.6-8.6a3.3 3.3 0 0 1 4.7 4.7l-8.6 8.6a1.7 1.7 0 0 1-2.4-2.4l8-8";
const COIN = "M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0zM12 7.5v9M14.5 10c0-1-1.1-1.6-2.5-1.6s-2.5.6-2.5 1.6 1.1 1.4 2.5 1.9 2.5.9 2.5 1.9-1.1 1.7-2.5 1.7-2.5-.6-2.5-1.7";
const GIFT = "M5 8h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2zM12 8v13M3 12h18M12 8S10.5 3 8 4.5 9 8 12 8zM12 8s1.5-5 4-3.5S15 8 12 8z";
const FLAME = "M12 3c1 4 5 5.5 5 10a5 5 0 0 1-10 0c0-2.5 1.5-4 2.5-5 .3 2 1.5 3 2.5 3-1-3 0-6 0-8z";
const VIDEO = "M4 6h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2zM16 10l6-3v10l-6-3z";
const VIDEO_OFF = VIDEO + "M2 2l20 20";
// Mennist's Echo icon (assets/echo_svg.svg) as one stroke path, so it takes the tile colour
const ECHO = "M13.3 12a1.3 1.3 0 1 1-2.6 0 1.3 1.3 0 0 1 2.6 0zM15.8 12l-1.2-2.9-2.6-1.1-2.5 1.1-1.3 2.8 1.2 3 2.6 1.2 2.6-1.2zM19.2 11.9l-2.4-5.3-4.8-2.1-4.7 2-2.4 5.3 2.2 5.5 4.9 2.2 4.9-2.2zM22.4 11.9l-3.4-7.7-7-3.1-6.9 3-3.5 7.6 3.3 8.1 7.1 3.1 7.1-3.1z";
const BELL = "M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 0 0 3.4 0";
const CHECKS = "M2 12.5l4.5 4.5L15 8.5M10.5 15.5l1.5 1.5L22 7";
const CLOSE = "M6 6l12 12M18 6L6 18";

// Title, icon colour and icon per type; `text` is used when the server sent no message
const TYPES = {
    vibe: { title: "New vibe", tone: "purple", icon: HEART, text: "Someone vibed with your post." },
    vibeCheck: { title: "Vibe check", tone: "purple", icon: HEART, text: "Someone vibe-checked your post." },
    message: { title: "New message", tone: "blue", icon: CHAT, text: "Sent you a message." },
    attachment: { title: "New attachment", tone: "blue", icon: CLIP, text: "Sent you an attachment." },
    coinTransfer: { title: "Coins received", tone: "gold", icon: COIN, text: "Someone sent you Sakesnake Coins." },
    inviteReward: { title: "Your invite paid off", tone: "gold", icon: GIFT, text: "A friend you invited kept their Ritzz going." },
    streakReminder: { title: "Keep your Ritzz alive", tone: "orange", icon: FLAME, text: "Post today to keep your Ritzz!" },
    videoReady: { title: "Your video is live", tone: "green", icon: VIDEO, text: "Your vibe with a video is posted." },
    videoFailed: { title: "Your video wasn't posted", tone: "orange", icon: VIDEO_OFF, text: "Something went wrong with your video. Try posting it again." },
    echoMatch: { title: "Echo match", tone: "purple", icon: ECHO, text: "Someone has an Echo similar to yours." },
};
const OTHER = { title: "Notification", tone: "green", icon: BELL, text: "You have a new notification." };

const TABS = [
    ["all", "All", () => true],
    ["unread", "Unread", (n) => !n.read],
    ["messages", "Messages", (n) => CHAT_TYPES.has(n.type)],
    ["coins", "Coins", (n) => n.type === "coinTransfer" || n.type === "inviteReward"],
];

const routeFor = (n) => {
    switch (n.type) {
        case "vibe":
        case "vibeCheck":
        case "videoReady":
            return `/post/${n.postId}`;
        case "videoFailed":
            return "/submit-secret";
        case "message":
        case "attachment":
            return `/user-chat/${n.chatId}`;
        case "echoMatch":
            return `/echoes/${n.echoId}`;
        case "coinTransfer":
        case "streakReminder":
            return "/coins";
        case "inviteReward":
            return "/coins/invite";
        default:
            return null;
    }
};

// Drop what no longer matters: anything older than KEEP_DAYS, past days' Ritzz reminders,
// and all but the newest chat notification per person
const tidy = async () => {
    const today = dayStart(new Date());
    await db.notifications.where("timestamp").below(Date.now() - KEEP_DAYS * 864e5).delete();
    await db.notifications.where("type").equals("streakReminder").and((n) => n.timestamp < today).delete();
    const chats = await db.notifications.where("type").anyOf("message", "attachment").reverse().sortBy("timestamp");
    const seen = new Set();
    const older = [];
    for (const n of chats) {
        if (!n.chatId) continue;
        if (seen.has(n.chatId)) older.push(n.eventId);
        else seen.add(n.chatId);
    }
    if (older.length) await db.notifications.bulkDelete(older);
};

const loadLocal = () => db.notifications.orderBy("timestamp").reverse().toArray();

function NotificationCenter() {
    const [isOpen, setIsOpen] = useState(false);
    const [notifications, setNotifications] = useState([]);
    const [names, setNames] = useState({}); // chatId -> username
    const [tab, setTab] = useState("all");

    const navigate = useNavigate();
    const location = useLocation();
    // Unread notifications before the panel is opened: waiting on the server + saved locally
    const [serverCount, setServerCount] = useState(0);
    const [localUnread, setLocalUnread] = useState(0);
    // Last server check, kept across page changes so moving around doesn't re-ask
    const lastServerCheck = useRef(0);

    useEffect(() => {
        if (isOpen) return undefined;
        let active = true;

        const check = async () => {
            // Only while the tab is on screen
            if (document.visibilityState !== "visible") return;
            try {
                // Local count is free (IndexedDB), so always refresh it
                const unread = await db.notifications.filter((n) => !n.read).count();
                if (active) setLocalUnread(unread);
                // Server at most every 30 s (page changes, focus and visibilitychange all call this)
                if (Date.now() - lastServerCheck.current < 30 * 1000) return;
                lastServerCheck.current = Date.now();
                const res = await axios.get(`${API}/user/notification-count`, { withCredentials: true });
                if (active) setServerCount(res.data.count || 0);
            } catch (countErr) {
                // Signed out or offline: keep the last known count
            }
        };

        check();
        const timer = setInterval(check, 60 * 1000);
        window.addEventListener("focus", check);
        document.addEventListener("visibilitychange", check);
        return () => {
            active = false;
            clearInterval(timer);
            window.removeEventListener("focus", check);
            document.removeEventListener("visibilitychange", check);
        };
    }, [isOpen, location.pathname]);

    // On open: show what's saved, then download what's waiting on the server
    useEffect(() => {
        if (!isOpen) return undefined;
        const controller = new AbortController();
        let active = true;

        const show = async () => {
            const list = await loadLocal();
            const chatIds = [...new Set(list.filter((n) => CHAT_TYPES.has(n.type) && n.chatId).map((n) => n.chatId))];
            const users = await db.chatUser.bulkGet(chatIds);
            if (!active) return;
            setNotifications(list);
            setNames(Object.fromEntries(users.filter(Boolean).map((u) => [u.chatId, u.username])));
        };

        const sync = async () => {
            try {
                await tidy();
                await show();
                const response = await axios.get(`${API}/user/fetch-notifications`, { withCredentials: true, signal: controller.signal });
                const incoming = Array.isArray(response.data) ? response.data : response.data.notifications || [];
                setServerCount(0);
                if (!incoming.length) return;

                await db.notifications.bulkPut(incoming);
                // Delete on the server only what was received here
                const before = Math.max(...incoming.map((n) => n.timestamp || 0));
                axios.delete(`${API}/user/delete-notifications`, { params: { before } }).catch(() => {});
                await tidy();
                await show();
            }
            catch (error) {
                if (error.code !== "ERR_CANCELED") console.error("Failed to fetch notifications:", error);
            }
        };

        const onKey = (e) => {
            if (e.key === "Escape") setIsOpen(false);
        };

        sync();
        document.addEventListener("keydown", onKey);
        return () => {
            active = false;
            controller.abort();
            document.removeEventListener("keydown", onKey);
        };
    }, [isOpen]);

    const unread = notifications.filter((n) => !n.read).length;
    // While closed, show what's waiting; once opened, everything is downloaded and listed
    const badge = isOpen ? unread : localUnread + serverCount;

    // Today / Earlier, after the tab's filter
    const groups = useMemo(() => {
        const keep = TABS.find(([id]) => id === tab)[2];
        const today = dayStart(new Date());
        const shown = notifications.filter(keep);
        return [
            ["Today", shown.filter((n) => n.timestamp >= today)],
            ["Earlier", shown.filter((n) => !(n.timestamp >= today))],
        ];
    }, [notifications, tab]);

    const markRead = (ids) => {
        setNotifications((list) => list.map((n) => (ids.has(n.eventId) ? { ...n, read: true } : n)));
        db.notifications.where("eventId").anyOf([...ids]).modify({ read: true }).catch(() => {});
    };

    const markAllRead = () => markRead(new Set(notifications.filter((n) => !n.read).map((n) => n.eventId)));

    const openNotification = (n) => {
        markRead(new Set([n.eventId]));
        setIsOpen(false);
        const to = routeFor(n);
        if (to) navigate(to);
    };

    const removeNotification = (eventId) => {
        setNotifications((list) => list.filter((n) => n.eventId !== eventId));
        db.notifications.delete(eventId).catch(() => {});
    };

    const renderItem = (n) => {
        const meta = TYPES[n.type] || OTHER;
        const name = CHAT_TYPES.has(n.type) && names[n.chatId];
        const title = name || meta.title;
        // A chat notification with a known name reads "orbitallace · Sent you a message."
        const text = name ? meta.text : n.message || meta.text;
        const body = (
            <>
                <span className={`notification-icon ${meta.tone}`}><Icon d={meta.icon} /></span>
                <span className="notification-text">
                    <span className="notification-top">
                        <strong>{title}</strong>
                        <time dateTime={n.timestamp ? new Date(n.timestamp).toISOString() : undefined}>{agoTime(n.timestamp)}</time>
                        {!n.read && <span className="notification-dot" aria-label="Unread" />}
                    </span>
                    <span className="notification-message">{text}</span>
                </span>
            </>
        );
        const cls = n.read ? "notification-item" : "notification-item is-unread";

        // Coins someone sent: answer right here
        if (n.type === "coinTransfer" && n.transferId) {
            return (
                <div className={`${cls} is-static`} key={n.eventId}>
                    {body}
                    <TransferRequest compact transfer={{ id: n.transferId }} onDone={() => removeNotification(n.eventId)} />
                </div>
            );
        }
        return (
            <button type="button" className={cls} key={n.eventId} onClick={() => openNotification(n)}>{body}</button>
        );
    };

    const empty = groups.every(([, items]) => items.length === 0);

    return (
        <div className={`notification-center ${isOpen ? 'is-open' : ''}`}>
            <button
                type="button"
                className="notification-bell"
                aria-label={badge ? `Notifications, ${badge} unread` : "Notifications"}
                aria-expanded={isOpen}
                onClick={() => setIsOpen((prev) => !prev)}
            >
                <img src={notificationSVG} alt="" />
                {badge > 0 && <span className="notification-count">{badge > 99 ? '99+' : badge}</span>}
            </button>

            {isOpen && (
                <>
                    <button type="button" className="notification-backdrop" aria-label="Close notifications" onClick={() => setIsOpen(false)} />

                    <section className="notification-panel" role="dialog" aria-labelledby="notification-heading">
                        <span className="notification-handle" aria-hidden="true" />
                        <header className="notification-header">
                            <h2 id="notification-heading">Notifications</h2>
                            {unread > 0 && <span className="notification-new">{unread} new</span>}
                            <button type="button" className="notification-action" onClick={markAllRead} disabled={!unread}
                                aria-label="Mark all as read" title="Mark all as read">
                                <Icon d={CHECKS} />
                            </button>
                            <button type="button" className="notification-action" onClick={() => setIsOpen(false)}
                                aria-label="Close notifications" title="Close">
                                <Icon d={CLOSE} size={18} />
                            </button>
                        </header>

                        <div className="notification-tabs" role="group" aria-label="Show">
                            {TABS.map(([id, label]) => (
                                <button type="button" key={id} className={tab === id ? "is-active" : undefined}
                                    aria-pressed={tab === id} onClick={() => setTab(id)}>{label}</button>
                            ))}
                        </div>

                        <div className="notification-list">
                            {empty ? (
                                <p className="notification-state">
                                    {tab === "all" ? "You're all caught up." : "Nothing here right now."}
                                </p>
                            ) : groups.map(([label, items]) => items.length > 0 && (
                                <section key={label} aria-label={label}>
                                    <h3 className="notification-group">{label}</h3>
                                    {items.map(renderItem)}
                                </section>
                            ))}
                        </div>
                    </section>
                </>
            )}
        </div>
    )
}

export default NotificationCenter
