import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import axios from "axios";
import { db } from "../../internalDatabase/db";
import CoinModal from "../Coins/CoinModal";
import BlockUserModal from "../BlockUserModal";
import { postActions } from "../../dataProcessing/postsActions";
import { loadAvatar } from "../Avatar/avatarService";
import { blockUser } from "../../utils/blockUser";
import ReplyItem from "./ReplyItem";
import ReplyForm from "./ReplyForm";
import "../../styles/Replies.css";
import { refusalOf } from "../RefusedNote";

const SHOWN_ANSWERS = 2; // the rest open with "View more"
const VEILS_KEY = "mennist-hidden-veils"; // Veils whose replies this person hid, on this device
const MAX_HIDDEN_VEILS = 200;

const readHiddenVeils = () => {
  try {
    return JSON.parse(localStorage.getItem(VEILS_KEY)) || [];
  } catch (readErr) {
    return [];
  }
};

/*
  Replies under a Vibe. Loaded only when scrolled near, and not at all when there are none.
  count and off come with the post, so they cost no request. talos: the name of the made-up character who posted it.
*/
export default function Replies({ postId, ownerChatId, count = 0, off = false, talos, alert, onReport, onJoin }) {
  const base = `${process.env.REACT_APP_API_URL}/posts/${postId}/replies`;
  const navigate = useNavigate();
  const [me, setMe] = useState(undefined); // chatId, or null for a visitor without an account
  const [list, setList] = useState([]);
  const [avatars, setAvatars] = useState({});
  const [next, setNext] = useState(null);
  const [status, setStatus] = useState(count ? "waiting" : "ready");
  const [sort, setSort] = useState("top");
  const [total, setTotal] = useState(count);
  const [isOff, setIsOff] = useState(off);
  const [switching, setSwitching] = useState(false); // on or off is being saved
  const [opened, setOpened] = useState({}); // threads showing all their answers
  const [answering, setAnswering] = useState(null); // {thread, reply}
  const [blocking, setBlocking] = useState(null);
  const [hiddenVeils, setHiddenVeils] = useState(readHiddenVeils);
  const sectionRef = useRef(null);
  const request = useRef(0); // only the newest request may change the list
  const busy = useRef(new Set()); // replies with a like on its way

  useEffect(() => {
    db.keys.get("user-keypair").then((k) => setMe(k?.chatId || null), () => setMe(null));
  }, []);

  const load = async (by, from) => {
    const mine = ++request.current;
    setStatus("loading");
    if (!from) setNext(null); // the old place belongs to the other order
    try {
      const { data } = await axios.get(base, { params: { sort: by, ...from } });
      if (mine !== request.current) return;
      setAvatars((prev) => ({ ...prev, ...data.avatars }));
      setList((prev) => {
        if (!from) return data.replies;
        // A like between two pages can move a reply onto both
        const have = new Set(prev.map((r) => r.id));
        return [...prev, ...data.replies.filter((r) => !have.has(r.id))];
      });
      setNext(data.next);
      setStatus("ready");
    } catch (loadErr) {
      if (mine !== request.current) return;
      if (loadErr.response?.status === 401) setMe(null);
      setStatus("error");
    }
  };

  // First page once the section is about to be on screen
  useEffect(() => {
    if (status !== "waiting" || !me || isOff || switching) return undefined;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      load(sort);
    }, { rootMargin: "300px" });
    observer.observe(sectionRef.current);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, me, isOff, switching]);

  const failed = (err) => {
    if (err.response?.status === 401) {
      onJoin();
      return;
    }
    alert(err.response?.status === 400 ? "Something went wrong!" : err.response?.data?.message || "Something went wrong!", "alert");
  };

  // Change one reply, wherever it is in the list. change returns the new reply, or null to drop it.
  const patch = (id, change) => setList((prev) => prev.flatMap((t) => {
    if (t.id === id) return change(t) || [];
    if (!t.answers.some((a) => a.id === id)) return t;
    return { ...t, answers: t.answers.flatMap((a) => a.id === id ? change(a) || [] : a) };
  }));

  const send = async (text, target) => {
    try {
      const body = { text };
      if (target) {
        body.parent = target.thread.id;
        if (target.reply.id !== body.parent) body.to = target.reply.id;
      }
      const { data } = await axios.post(base, body);
      if (target) {
        setList((prev) => prev.map((t) => t.id === body.parent ? { ...t, answers: [...t.answers, data] } : t));
        setOpened((prev) => ({ ...prev, [body.parent]: true }));
        setAnswering((open) => open === target ? null : open); // another one may be open by now
      } else {
        setList((prev) => [{ ...data, answers: [] }, ...prev]);
      }
      setTotal((n) => n + 1);
      // Already cached by the reply box, so this costs no request
      loadAvatar(data.chatId).then((mine) => setAvatars((prev) => ({ ...prev, [data.chatId]: mine })), () => {});
      return true;
    } catch (sendErr) {
      if (sendErr.response?.data?.code === "REPLIES_OFF") setIsOff(true);
      if (refusalOf(sendErr)) return refusalOf(sendErr); // shown in the reply box
      failed(sendErr);
      return false;
    }
  };

  const actionsFor = (thread) => {
    const parent = (reply) => reply.id === thread.id ? undefined : thread.id;
    return {
      reply: (reply) => setAnswering({ thread, reply }),
      report: (reply) => onReport({ id: reply.id, parent: parent(reply) }),
      block: setBlocking,
      chat: (reply) => {
        postActions("chat", postId);
        navigate(`/user-chat/${reply.chatId}`);
      },
      like: async (reply) => {
        if (busy.current.has(reply.id)) return;
        busy.current.add(reply.id);
        const set = (liked) => patch(reply.id, (r) => ({ ...r, liked, likes: Math.max(0, r.likes + (liked ? 1 : -1)) }));
        set(!reply.liked);
        try {
          await axios.put(`${base}/${reply.id}/like`, { on: !reply.liked, parent: parent(reply) });
        } catch (likeErr) {
          set(reply.liked);
          failed(likeErr);
        } finally {
          busy.current.delete(reply.id);
        }
      },
      veil: ({ chatId }) => {
        const nowHidden = hiddenVeils.includes(chatId) ? hiddenVeils.filter((v) => v !== chatId) : [chatId, ...hiddenVeils].slice(0, MAX_HIDDEN_VEILS);
        setHiddenVeils(nowHidden);
        localStorage.setItem(VEILS_KEY, JSON.stringify(nowHidden));
      },
      remove: async (reply) => {
        try {
          await axios.delete(`${base}/${reply.id}`, { params: { parent: parent(reply) } });
          patch(reply.id, (r) => r.answers?.length ? { id: r.id, at: r.at, removed: true, answers: r.answers } : null);
          setTotal((n) => Math.max(0, n - 1));
        } catch (removeErr) {
          failed(removeErr);
        }
      },
    };
  };

  const block = async () => {
    await blockUser(blocking.chatId);
    const keep = (r) => r.chatId !== blocking.chatId;
    setList((prev) => prev.filter(keep).map((t) => ({ ...t, answers: t.answers.filter(keep) })));
    setBlocking(null);
    alert("Blocked. You won't see their replies or messages.", "success");
  };

  // Changes on screen at once, and goes back if it can't be saved
  const switchReplies = async () => {
    const turnOff = !isOff;
    setSwitching(true);
    setIsOff(turnOff);
    if (!turnOff && total && !list.length) setStatus("waiting");
    try {
      await axios.put(`${base}-off`, { off: turnOff });
      alert(turnOff ? "Replies are now off for this Vibe." : "Replies are now on for this Vibe.", "success");
    } catch (offErr) {
      setIsOff(!turnOff);
      failed(offErr);
    } finally {
      setSwitching(false);
    }
  };

  const closeSheet = useCallback(() => setAnswering(null), []);
  const closeBlock = useCallback(() => setBlocking(null), []);
  const changeSort = (by) => {
    if (by === sort) return;
    setSort(by);
    load(by);
  };

  const isOwner = !!me && me === ownerChatId;
  const item = (thread, reply, isAnswer) => (
    <ReplyItem key={reply.id} reply={reply} avatar={avatars[reply.chatId]} isAnswer={isAnswer}
      veilHidden={hiddenVeils.includes(reply.chatId)} canRemove={reply.mine || isOwner} on={actionsFor(thread)} />
  );

  return (
    <section className="replies" ref={sectionRef} aria-labelledby="replies-title">
      <div className="replies-head">
        <h2 id="replies-title">Replies{total > 0 && !isOff && <span>{total}</span>}</h2>
        {isOwner && (
          <button type="button" className="replies-switch" onClick={switchReplies} disabled={switching}>
            {switching ? `Turning ${isOff ? "off" : "on"}…` : `Turn ${isOff ? "on" : "off"} replies`}
          </button>
        )}
        {total > 1 && !isOff && me && (
          <div className="replies-sort" role="group" aria-label="Sort replies">
            <button type="button" aria-pressed={sort === "top"} onClick={() => changeSort("top")}>Top</button>
            <button type="button" aria-pressed={sort === "new"} onClick={() => changeSort("new")}>Newest</button>
          </div>
        )}
      </div>
      {talos && <p className="replies-note">Replies are from members. {talos} doesn't reply or chat.</p>}

      {isOff && (
        <p className="replies-empty">{isOwner ? "Replies are off. Nobody can see or add them until you turn them on." : "Replies are turned off for this Vibe."}</p>
      )}
      {!isOff && me === null && (
        <p className="replies-empty"><button type="button" onClick={onJoin}>Create your Veil</button> to read replies and add your own. No name or email needed.</p>
      )}
      {!isOff && me && (
        <>
          <ReplyForm onSend={send} />
          {list.map((thread) => {
            const hiddenCount = opened[thread.id] ? 0 : thread.answers.length - SHOWN_ANSWERS;
            return (
              <div key={thread.id} className={`reply-thread ${thread.answers.length ? "has-answers" : ""}`}>
                {item(thread, thread)}
                {thread.answers.slice(0, hiddenCount > 0 ? SHOWN_ANSWERS : undefined).map((a) => item(thread, a, true))}
                {hiddenCount > 0 && (
                  <button type="button" className="replies-more is-answers" onClick={() => setOpened((prev) => ({ ...prev, [thread.id]: true }))}>
                    View {hiddenCount} more {hiddenCount === 1 ? "reply" : "replies"}
                  </button>
                )}
              </div>
            );
          })}
          {status === "loading" && <p className="replies-empty" role="status">Loading replies…</p>}
          {status === "ready" && !list.length && <p className="replies-empty">No replies yet. Be the first to say something kind.</p>}
          {status === "error" && (
            <button type="button" className="replies-more" onClick={() => load(sort, next)}>Couldn't load replies. Try again</button>
          )}
          {status === "ready" && next && (
            <button type="button" className="replies-more" onClick={() => load(sort, next)}>Show more replies</button>
          )}
        </>
      )}

      {answering && (
        <CoinModal title="Reply" labelledBy="reply-sheet-title" onClose={closeSheet}>
          <blockquote className="reply-quote">
            <small>Replying to <b>{answering.reply.mine ? "yourself" : "Anonymous"}</b></small>
            <p>{answering.reply.text}</p>
          </blockquote>
          <ReplyForm autoFocus onSend={(text) => send(text, answering)} />
        </CoinModal>
      )}
      {blocking && <BlockUserModal name="this Veil" hasChat={false} onConfirm={block} onClose={closeBlock} />}
    </section>
  );
}
