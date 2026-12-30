import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import axios from "axios";
import Avatar from "../Avatar/Avatar";
import NoContent from "../NoContent";
import PostItem from "../PostItem";
import Spinner from "../Spinner";
import { CardSkeletons } from "../LoadingSkeleton/Skeletons";
import PageNotFound from "../utils/PageNotFound";
import { TALOS } from "../../config/talos";
import "../../styles/Talos.css";

// One character: who they are and everything they posted
function TalosPosts({ who }) {
  const { name, bio, avatar } = TALOS[who];
  const [posts, setPosts] = useState([]);
  const [status, setStatus] = useState("loading"); // loading, more, end or error

  const load = async (signal) => {
    setStatus("loading");
    const before = signal ? undefined : posts[posts.length - 1]?.id;
    try {
      const { data } = await axios.get(`${process.env.REACT_APP_API_URL}/talos/posts/${who}`, { params: { before }, signal });
      setPosts((prev) => before ? [...prev, ...data.posts] : data.posts);
      setStatus(data.more ? "more" : "end");
    } catch (loadErr) {
      if (!axios.isCancel(loadErr)) setStatus("error");
    }
  };

  useEffect(() => {
    document.title = `${name} | Mennist`;
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="container my-5">
      <header className="talos-profile">
        <span className="talos-veil"><Avatar avatar={avatar} size={104} title="" /></span>
        <h1>{name}</h1>
        <span className="talos-tag">TALOS</span>
        <p>{bio}</p>
      </header>
      <div className="row g-3 g-sm-4">
        {posts.map((post) => <PostItem key={post.id} post={post} />)}
      </div>
      {status === "loading" && (posts.length ? <Spinner /> : <CardSkeletons />)}
      {status === "end" && !posts.length && <NoContent svgType={1} title="NOTHING HERE YET" text={`${name} hasn't posted yet.`} />}
      {(status === "more" || status === "error") && (
        <button type="button" className="talos-btn talos-more" onClick={() => load()}>
          {status === "more" ? "Show more" : "Couldn't load posts. Try again"}
        </button>
      )}
    </div>
  );
}

export default function TalosPage() {
  const { who } = useParams();
  return Object.keys(TALOS).includes(who) ? <TalosPosts key={who} who={who} /> : <PageNotFound />;
}
