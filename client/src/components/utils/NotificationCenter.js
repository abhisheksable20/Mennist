import { useState, useEffect, useRef, useMemo } from 'react';
import "../../styles/NotificationCenter.css"
import notificationSVG from "../../assets/notification_svg.svg"
import axios from "axios";
import { db } from '../../internalDatabase/db';
import { useNavigate, useLocation } from "react-router-dom";
import TransferRequest from "../Coins/TransferRequest";
import { agoTime, dayStart } from "../../utils/time";
import { AttachmentIcon, BellIcon, ChatIcon, CloseIcon, CoinOutlineIcon, DoubleCheckIcon, EchoIcon, FlameIcon, GiftIcon, HeartIcon, VideoIcon, VideoOffIcon } from "../icons";

const API = process.env.REACT_APP_API_URL;
const KEEP_DAYS = 30;
const CHAT_TYPES = new Set(["message", "attachment"]);

const Icon = ({ d: D, size = 20 }) => <D size={size} />;
const HEART = HeartIcon;
const CHAT = ChatIcon;
const CLIP = AttachmentIcon;
const COIN = CoinOutlineIcon;
const GIFT = GiftIcon;
const FLAME = FlameIcon;
const VIDEO = VideoIcon;
const VIDEO_OFF = VideoOffIcon;
const ECHO = EchoIcon;
const BELL = BellIcon;
const CHECKS = DoubleCheckIcon;
const CLOSE = CloseIcon;

// Title, icon colour and icon per type; `text` is used when the server sent no message
const TYPES = {
    vibe: { title: "New vibe", tone: "purple", icon: HEART, text: "Someone vibed with your post." },
    vibeCheck: { title: "Vibe check", tone: "purple", icon: HEART, text: "Someone vibe-checked your post." },
    reply: { title: "New reply", tone: "green", icon: ChatIcon, text: "Someone replied to your Vibe." },
    answer: { title: "New reply", tone: "green", icon: ChatIcon, text: "Someone answered your reply." },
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
        case "reply":
        case "answer":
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
