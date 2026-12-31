import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import axios from "axios";
import { RowSkeletons } from "../LoadingSkeleton/Skeletons";
import PageNotFound from "../utils/PageNotFound";
import { db } from "../../internalDatabase/db";
import { TALOS } from "../../config/talos";
import TalosBy from "./TalosBy";
import "../../styles/Talos.css";

const API = `${process.env.REACT_APP_API_URL}/talos/drafts`;
const clock = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

// The owner reads each Talos post before it goes live. Other accounts get "page not found".
export default function TalosApproval({ alert }) {
  const [data, setData] = useState(null); // {today, days: {day: {who: draft}}}
  const [state, setState] = useState("loading"); // loading, ready, setup, hidden or error
  const [myId, setMyId] = useState("");
  const [busy, setBusy] = useState(null); // "day/who" being saved, or "write"
  const navigate = useNavigate();

  const load = async () => {
    setState("loading");
    try {
      setData((await axios.get(API)).data);
      setState("ready");
    } catch (loadErr) {
      const { status, data: answer } = loadErr.response || {};
      if (status === 401) {
        navigate("/setup-user", { replace: true });
      } else if (answer?.code === "NO_OWNER") {
        setMyId((await db.keys.get("user-keypair").catch(() => null))?.chatId || "");
        setState("setup");
      } else {
        setState(status === 403 ? "hidden" : "error");
      }
    }
  };

  useEffect(() => {
    document.title = "Talos posts | Mennist";
    load();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const failed = (err) => alert(err.response?.data?.message || "Something went wrong!", "alert");

  const write = async () => {
    setBusy("write");
    try {
      setData((await axios.post(API)).data);
    } catch (writeErr) {
      failed(writeErr);
    } finally {
      setBusy(null);
    }
  };

  const decide = async (day, who, status) => {
    setBusy(`${day}/${who}`);
    try {
      await axios.put(`${API}/${day}/${who}`, { status });
      setData((prev) => ({ ...prev, days: { ...prev.days, [day]: { ...prev.days[day], [who]: { ...prev.days[day][who], status } } } }));
    } catch (decideErr) {
      failed(decideErr);
      if (decideErr.response?.status === 409) load(); // it went live meanwhile
    } finally {
      setBusy(null);
    }
  };

  const copy = () => navigator.clipboard.writeText(myId).then(() => alert("Copied.", "success"), () => alert("Couldn't copy.", "alert"));

  if (state === "hidden") return <PageNotFound />;
  if (state === "loading") return <div className="container my-5"><RowSkeletons /></div>;

  const total = Object.keys(TALOS).length;
  const days = Object.entries(data?.days || {}).sort(([a], [b]) => b.localeCompare(a));
  const hasTomorrow = days.some(([day, drafts]) => day > data.today && Object.keys(drafts).length === total);

  return (
    <div className="container my-5 talos-approval">
      <h1>Talos posts</h1>
      {state === "setup" && (
        <>
          <p>One step is left: tell Mennist this account is yours. In the Firebase console, open Realtime Database and
            add a key named <b>owner</b> inside <b>talos</b>, with the code below as its value. Then reload this page.</p>
          <code>{myId}</code>
          <button type="button" className="talos-btn is-main" onClick={copy}>Copy code</button>
        </>
      )}
      {state === "error" && <button type="button" className="talos-btn" onClick={load}>Couldn't load the posts. Try again</button>}
      {state === "ready" && (
        <>
          <p>Tomorrow's posts are written every evening at 7:00 pm. Nothing goes live until you approve it. Times are India time.</p>
          {!hasTomorrow && (
            <button type="button" className="talos-btn is-main" onClick={write} disabled={!!busy}>
              {busy === "write" ? "Writing…" : "Write tomorrow's posts now"}
            </button>
          )}
          {days.map(([day, drafts]) => {
            const word = day > data.today ? "tomorrow" : "today";
            const list = Object.entries(drafts).sort(([, a], [, b]) => a.at - b.at);
            const approved = list.filter(([, d]) => d.status === "approved" || d.status === "live").length;
            return (
              <section key={day} aria-label={`Posts for ${word}`}>
                <h2>{word}<small role="status">{approved} of {list.length} approved</small></h2>
                <ul>
                  {list.map(([who, d]) => {
                    const button = (status, label, done) => {
                      const on = d.status === status;
                      return (
                        <button type="button" className={`talos-btn is-${status}`} aria-pressed={on} disabled={!!busy}
                          onClick={() => decide(day, who, on ? "new" : status)}>{on ? done : label}</button>
                      );
                    };
                    return (
                      <li key={who} className={d.status === "skipped" ? "is-skipped" : ""}>
                        <TalosBy who={who} size={48}><small>{d.kind === "echo" ? "Echo" : "Vibe"}, {clock.format(d.at).toLowerCase()}</small></TalosBy>
                        <div>
                          {d.title && <h3>{d.title}</h3>}
                          <p>{d.text}</p>
                        </div>
                        {d.status === "live"
                          ? <Link className="talos-live" to={d.kind === "echo" ? "/echoes" : `/post/${d.postId}`}>Live now</Link>
                          : <div className="talos-choice">{button("approved", "Approve", "Approved")}{button("skipped", "Skip", "Skipped")}</div>}
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </>
      )}
    </div>
  );
}
