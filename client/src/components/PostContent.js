import { useEffect, useState, useRef, useContext } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import axios from 'axios'
import "../styles/Avatar.css"
import { totalWords, convertTimestampToReadable } from '../dataProcessing/dataProcessing'
import PostContentSkeleton from './LoadingSkeleton/PostContentSkeleton'
import PostContext from '../context/posts/postContext'
import ShowSimilarPosts from './ShowSimilarPosts'
import Avatar from './Avatar/Avatar'
import CoinsContext from '../context/coins/CoinsContext'
import VibeUnlockModal from './Coins/VibeUnlockModal'
import PostUnlockModal from './Coins/PostUnlockModal'
import PhotoViewer from './PhotoViewer'
import { formatSeconds } from '../utils/postVideo'
import CoinIcon from './Coins/CoinIcon'
import TierBadge from './Coins/TierBadge'
import chatSVG from '../assets/chat_round-svg.svg'
import shareSVG from '../assets/share_svg.svg'
import fullLikeSVG from '../assets/heart_fullsvg.svg'
import vibeHeartSVG from "../assets/vibe_heart_full.svg"
import saveSVG from '../assets/save_svg.svg'
import removeSave from '../assets/remove_save_svg.svg'
import funnySVG from '../assets/funny_svg.svg'
import emotionalSVG from '../assets/emotional_svg.svg'
import racistSVG from '../assets/racist_svg.svg'
import alertSVG from "../assets/alert_svg.svg"
import relatableSVG from '../assets/relatable_svg.svg'
import sadSVG from '../assets/sad_svg.svg'
import toxicSVG from '../assets/toxic_svg.svg'
import wholesomeSVG from '../assets/wholesome_svg.svg'
import reportPost from "../assets/report_svg.svg"
import ReportPostComponent from './ReportPostComponent'
import Replies from './Replies/Replies'
import { db } from '../internalDatabase/db'
import { postActions } from '../dataProcessing/postsActions'
import { loadAvatar } from './Avatar/avatarService'
import { LockIcon } from "./icons";

function PostContent(props) {
    const { id } = useParams();
    const { similarPosts, fetchSimilarPosts } = useContext(PostContext)
    const navigate = useNavigate();
    const [postData, setPostData] = useState({ id: id, title: "Loading...", content: "", timestamp: 0, chatId: null, vibeCheck: null, isAdult: false });
    const [isLoading, setIsLoading] = useState(false);
    const [isVibed, setIsVibed] = useState(false);
    const [totalVibes, setTotalVibes] = useState(0);
    const [isSaved, setIsSaved] = useState(false);
    const [postVibe, setPostVibe] = useState(null);
    const [userAvatar, setUserAvatar] = useState({});
    // Vibe Check options are unlocked with Sakesnake Coins
    const coins = useContext(CoinsContext);
    const [vibeToUnlock, setVibeToUnlock] = useState(null);
    const ownedVibes = coins && coins.wallet
        ? coins.wallet.unlocks.filter((u) => u.startsWith("vibe_")).map((u) => u.replace("vibe_", ""))
        : null;
    const isVibeLocked = (vibe) => ownedVibes !== null && !ownedVibes.includes(vibe);
    const [isSimilarPostsLoading, setIsSimilarPostsLoading] = useState(false);
    // Paid posts: null while checking, "locked", "error" (couldn't check), or {content, photoUrls, video} once unlocked
    const [paid, setPaid] = useState(null);
    const [paidTry, setPaidTry] = useState(0);
    const [viewing, setViewing] = useState(null); // index of the photo open in the viewer
    const [showUnlock, setShowUnlock] = useState(false);
    const unlocked = paid && typeof paid === "object" ? paid : null;
    const body = unlocked ? unlocked.content : postData.content;
    const photoUrls = (unlocked ? unlocked.photoUrls : postData.photoUrls) || [];
    // Free posts carry the video link; paid ones only once unlocked
    const video = unlocked ? unlocked.video : postData.video && postData.video.url ? postData.video : null;

    const reportBtnRef = useRef(null);
    const [reportedReply, setReportedReply] = useState(null); // {id, parent}, or null when reporting the post

    const MAX_SAVING_CAPACITY = 20;

    // Fetching the post from the server
    const fetchPost = async () => {
        try {
            setIsLoading(true);
            const res = (await axios.get(`${process.env.REACT_APP_API_URL}/posts/${id}`)).data;
            setPostData(prev => ({
                ...prev,
                ...res
            }));
        }
        catch (fetchError) {
            if (fetchError.response?.status === 401) {
                props.alert("Please start a new session.", "alert");
                navigate("/setup-user");
                return;
            }

            props.alert("Something went wrong!", "alert");

        } finally {
            setIsLoading(false);
        }
    }

    // Fetch user avatar from the server
    const getUserAvatar = async (chatId) => {
        if (!chatId) return;
        try {
            const avatar = await loadAvatar(chatId);
            setUserAvatar(avatar);
        }
        catch (userAvatarErr) {
            console.log("Failed to load avatar:", userAvatarErr)
        }

    }

    // Calculate the read time
    const calculateReadTime = (content) => {
        const words = totalWords(content);
        const minutes = Math.max(1, Math.floor(words / 200));
        return minutes;
    };

    useEffect(() => {
        document.title = postData.title;
        getUserAvatar(postData.chatId)
        postActions("viewed", postData.id);
    }, [postData]);

    // Full text of a paid post: from this phone if unlocked before, else one server check
    useEffect(() => {
        if (!postData.price || postData.id !== id) return;
        let live = true;
        (async () => {
            const saved = await db.unlockedPosts.get(id).catch(() => null);
            if (saved) {
                if (live) setPaid(saved);
                return;
            }
            try {
                const { data } = await axios.get(`${process.env.REACT_APP_API_URL}/posts/${id}/paid`);
                db.unlockedPosts.put({ postId: id, ...data }).catch(() => {});
                if (live) setPaid(data);
            } catch (paidErr) {
                // Only "not paid" (402) or "not signed in" (401) shows the paywall; a network error or
                // server trouble must not ask someone who already paid to pay again
                const status = paidErr.response?.status;
                if (live) setPaid(status === 402 || status === 401 ? "locked" : "error");
            }
        })();
        return () => { live = false; };
    }, [postData.id, postData.price, id, paidTry]);

    const signedOut = () => {
        props.alert("Please start a new session.", "alert");
        navigate("/setup-user");
    };

    useEffect(() => {
        if (id) {
            setPaid(null);
            setShowUnlock(false);
            setViewing(null);
            setPostData({ id: id, title: "Loading...", content: "", timestamp: 0, chatId: null, vibeCheck: null });
            fetchPost();
            getTotalVibeCount();
            getPostsVibeCheck();
            isAlreadyVibed();
            isPostSaved();
        }
    }, [id]);

    useEffect(() => {
        let isMounted = true;

        const loadSimilarPosts = async () => {
            setIsSimilarPostsLoading(true);

            try {
                await fetchSimilarPosts(postData.category, postData.id);
            } catch (error) {
                console.error("Failed to fetch similar posts:", error);
            } finally {
                if (isMounted) {
                    setIsSimilarPostsLoading(false);
                }
            }
        };

        if (postData.category && postData.id) {
            loadSimilarPosts();
        }

        return () => {
            isMounted = false;
        };

    }, [postData.category, postData.id, fetchSimilarPosts])

    // Get posts vibe check type from local storage and also from server side
    const getPostsVibeCheck = async () => {
        const postsVibe = JSON.parse(localStorage.getItem("postsVibeCheck") || "{}");
        const existingVibe = postsVibe[id] || null;

        if (existingVibe) {
            setPostVibe(existingVibe);
            return;
        }

        try {
            const postVibeCheck = (await axios.get(`${process.env.REACT_APP_API_URL}/vibeCheck/${id}`)).data.postVibe;
            setPostVibe(postVibeCheck);
        } catch (error) {
            console.log(error);
        }

    }

    // get the post vibe count 
    const getPostVibeCount = (vibe) => {
        return postData.vibeCheck?.[vibe] || "";
    }

    // Fetch total vibe count
    const getTotalVibeCount = async () => {
        try {
            const vibeCount = (await axios.get(`${process.env.REACT_APP_API_URL}/vibes/${id}`)).data.count;
            setTotalVibes(vibeCount);
        }
        catch (vibeCountError) {
            console.log("Failed to vibe this post.", vibeCountError)
        }
    }

    // Handle post vibe check button
    const postVibeCheckBtn = async (postVibe, justUnlocked = false) => {
        // Not unlocked yet: offer to unlock it
        if (!justUnlocked && isVibeLocked(postVibe) && !postVibeAlreadyChecked()) {
            setVibeToUnlock(postVibe);
            return;
        }
        try {
            await getCurrentUserChatId();

            if (hasPostVibeCheck(id, postVibe) || !postData.chatId) {
                return;
            }

            const vibeCheckBody = {
                postId: id,
                chatId:postData.chatId,
                postVibe: postVibe
            }

            setPostVibe(postVibe);

            await axios.post(`${process.env.REACT_APP_API_URL}/vibeCheck`, vibeCheckBody);
        }
        catch (error) {
            if (error.response?.status === 402) {
                // The server says this vibe isn't unlocked: undo and offer to unlock it
                clearPostVibeCheck(id);
                setPostVibe(null);
                setVibeToUnlock(postVibe);
                return;
            }
            props.alert("Please start a new session.", "alert")
            navigate("/setup-user");
        }
    }

    const postVibeAlreadyChecked = () => {
        const postsVibeCheck = JSON.parse(localStorage.getItem("postsVibeCheck") || "{}");
        return !!postsVibeCheck[id];
    }

    const clearPostVibeCheck = (postId) => {
        const postsVibeCheck = JSON.parse(localStorage.getItem("postsVibeCheck") || "{}");
        delete postsVibeCheck[postId];
        localStorage.setItem("postsVibeCheck", JSON.stringify(postsVibeCheck));
    }

    // After unlocking, use the vibe right away
    const onVibeUnlocked = (unlocked, vibe) => {
        setVibeToUnlock(null);
        props.alert(unlocked.length > 1 ? "All vibes unlocked." : "Vibe unlocked.", "success");
        postVibeCheckBtn(vibe, true);
    }

    // Check wheather the post vibe check is already selected
    const hasPostVibeCheck = (postId, postVibe) => {
        const postsVibeCheck = JSON.parse(localStorage.getItem("postsVibeCheck") || "{}");
        if (postsVibeCheck[postId]) {
            return true;
        }

        postsVibeCheck[postId] = postVibe;

        localStorage.setItem(
            "postsVibeCheck",
            JSON.stringify(postsVibeCheck)
        );

        return false;
    }

    // Handle Vibe Btn 
    const vibeBtn = async () => {
        try {
            if (isAlreadyVibed()) {
                props.alert("Your vibe is already matched!", "success");
                return;
            }

            setIsVibed(true);
            setTotalVibes(prev => prev + 1);


            await axios.put(`${process.env.REACT_APP_API_URL}/vibes/${id}`, {chatId:postData.chatId});

            // Setting the like post to the local storage
            setVibeToLocalStorage();
        }
        catch (error) {
            if (error.response?.status === 401) {
                props.alert("Please start a new session.", "alert");
                navigate("/setup-user");
            }

            if (error.response && error.response.status === 403) {
                setVibeToLocalStorage();
                setTotalVibes(prev => Math.max(0, prev - 1));
                props.alert("Your vibe is already matched!", "success");
                return;
            }

            setIsVibed(false);
            setTotalVibes(prev => Math.max(0, prev - 1));
        }
    }

    // save the posts to local storage
    const savePostBtn = async () => {
        try {
            await getCurrentUserChatId();

            if (!postData.chatId) {
                props.alert("Nothing to save.", "alert");
                return;
            }

            const savedPosts = JSON.parse(localStorage.getItem("savedPosts")) || [];

            const alreadySavedIndex = savedPosts.findIndex((post) => post.id === id);

            if (alreadySavedIndex !== -1) {
                savedPosts.splice(alreadySavedIndex, 1);

                localStorage.setItem(
                    "savedPosts",
                    JSON.stringify(savedPosts)
                );

                setIsSaved(false);
                props.alert("Post removed from saved.", "alert");
                return;
            }

            if (savedPosts.length >= MAX_SAVING_CAPACITY) {
                props.alert("Only 20 posts can be saved", "alert");
                return;
            }

            const postToSave = {
                id: id,
                title: postData.title,
                content: postData.content.length > 100 ? postData.content.substring(0, 100) + "..." : postData.content,
                timestamp: postData.timestamp
            }
            savedPosts.push(postToSave);

            localStorage.setItem("savedPosts", JSON.stringify(savedPosts));
            setIsSaved(true);
            props.alert("Post saved successfully!", "success");
            postActions("saved", postData.id);
        }
        catch (error) {
            props.alert("Please start a new session.", "alert");
            navigate("/setup-user");
        }

    }

    const isPostSaved = () => {
        const savedPosts = JSON.parse(localStorage.getItem("savedPosts")) || [];
        const index = savedPosts.findIndex(post => post.id === id);

        if (index === -1) {
            setIsSaved(false);
            return;
        }

        setIsSaved(true);
    }


    // Set the vibe to local storage
    const setVibeToLocalStorage = () => {
        const vibesPost = JSON.parse(localStorage.getItem("vibes")) || [];
        vibesPost.push(id);
        localStorage.setItem("vibes", JSON.stringify(vibesPost));
    }

    // Check does the user already Vibed the post
    const isAlreadyVibed = () => {
        const vibesPost = JSON.parse(localStorage.getItem("vibes")) || [];
        if (vibesPost.length === 0) {
            return false;
        }

        if (vibesPost.includes(id)) {
            setIsVibed(true);
            return true;
        }

        return false;
    }

    // Start the chat session with this user
    const startChatSesssion = async () => {
        try {
            const userChatId = await getCurrentUserChatId();

            if (postData.chatId) {
                if (postData.chatId === userChatId) {
                    navigate('/my-chats');
                    return;
                }

                postActions("chat", postData.id)
                navigate(`/user-chat/${postData.chatId}`)
            }
        }
        catch (error) {
            props.alert("Please start a new session.", "alert");
            navigate("/setup-user");
        }
    }

    // Share the mennist vibe posts
    const sharePost = async () => {
        const url = `${window.location.origin}/post/${postData.id}`;
        const text = `Found this vibe on Mennist:
        
"${postData.content.slice(0, 150)}${postData.content.length > 150 ? "..." : ""}"

Read the full story:
${url}

Share your own vibe on Mennist.`;

        if (navigator.share) {
            await navigator.share({
                title: postData.title || "Mennist Vibe",
                text,
            });
        } else {
            await navigator.clipboard.writeText(text);
        }

        postActions("shared", postData.id);

    }

    // Check wheather the user exits or not in client side
    const getCurrentUserChatId = async () => {
        const userKeyPair = await db.keys.get("user-keypair");

        if (!userKeyPair?.chatId) {
            throw new Error("User chatId not found in Dexie DB");
        }

        return userKeyPair.chatId;
    }

    const openReport = (reply) => {
        setReportedReply(reply);
        reportBtnRef.current.click();
    }

    // Show loading screen while fetching the post
    if (isLoading) {
        return <PostContentSkeleton />;
    }

    return (
        <>
            <div className='container mt-5'>
                <div className="post-column">
                    {/* Post header section */}
                    <div className="post-header">
                        <div className="post-header-main">
                            <div className="post-header-meta">
                                <p className="card-text my-1">
                                    <span className="text-body-secondary">
                                        {convertTimestampToReadable(postData.timestamp)}
                                    </span>

                                    <span className="text-body-secondary mx-2">
                                        {"\u00B7"}
                                    </span>

                                    <span className="text-body-secondary">
                                        {`${calculateReadTime(body)} min read`}
                                    </span>
                                </p>
                            </div>

                            <h1 className="post-title">
                                {postData.title}
                            </h1>
                        </div>

                        {/* Avatar at the far right */}
                        <div className="post-header-avatar">
                            <div className="mennist-avatar-preview">
                                {userAvatar ? <Avatar avatar={userAvatar} size={64} /> : ""}
                            </div>
                            {userAvatar && <TierBadge tier={userAvatar.tier} edition={userAvatar.mythicEdition} className="post-tier-badge" />}
                        </div>
                    </div>
                    <div className="post-divider"></div>

                    {/* Adult content warning */}
                    {postData.isAdult && (
                        <div className="adult-content-wrapper">
                            <div className="adult-content-warning">
                                <img src={alertSVG} alt="Warning" width={24} height={24} />
                                <div>
                                    <strong>Adult content</strong>
                                    <p>This post is marked 18+. Read at your discretion.</p>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Post body section */}
                    <div className='my-4'>
                        <p className='post-content'>{body}</p>

                        {photoUrls.length > 0 && (
                            <div className={`post-photos is-${photoUrls.length}`}>
                                {photoUrls.map((url, i) => (
                                    <button key={url} type="button" onClick={() => setViewing(i)} aria-label={`Open photo ${i + 1}`}>
                                        <img src={url} alt={`${i + 1} of ${photoUrls.length}`} loading="lazy" decoding="async" />
                                    </button>
                                ))}
                            </div>
                        )}
                        {video && (
                            // Nothing downloads until play is pressed; the poster is a small WebP
                            <video className="post-video" src={video.url} poster={video.poster} controls playsInline
                                preload="none" style={{ aspectRatio: `${video.w} / ${video.h}` }} />
                        )}
                        {viewing !== null && (
                            <PhotoViewer urls={photoUrls} index={viewing} setIndex={setViewing} onClose={() => setViewing(null)} />
                        )}

                        {paid === "error" && (
                            <div className="post-paywall">
                                <p>Couldn't load the rest of this post.</p>
                                <button type="button" className="coin-btn coin-btn-ghost post-unlock-btn"
                                    onClick={() => { setPaid(null); setPaidTry((n) => n + 1); }}>
                                    Try again
                                </button>
                            </div>
                        )}
                        {paid === "locked" && (
                            <div className="post-paywall">
                                {postData.blur && (
                                    <div className="post-cover is-locked">
                                        <img src={postData.blur} alt="" />
                                        <span className="post-cover-count">
                                            {postData.video ? `Video · ${formatSeconds(postData.video.seconds)}` : `${postData.photos} ${postData.photos === 1 ? "photo" : "photos"}`}
                                        </span>
                                    </div>
                                )}
                                <p>Read the rest{postData.video ? " and watch the video" : postData.photos ? ` and see ${postData.photos === 1 ? "the photo" : `all ${postData.photos} photos`}` : ""}.</p>
                                <button type="button" className="coin-btn coin-btn-primary post-unlock-btn"
                                    onClick={() => coins && coins.wallet ? setShowUnlock(true) : signedOut()}>
                                    <CoinIcon size={16} /> Unlock for {postData.price}
                                </button>
                                {postData.unlocks > 0 && <small className="text-body-secondary">{postData.unlocks} unlocked this</small>}
                            </div>
                        )}
                    </div>
                    {showUnlock && (
                        <PostUnlockModal postId={id} price={postData.price} onClose={() => setShowUnlock(false)}
                            onSignedOut={signedOut}
                            onUnlocked={(saved) => { setPaid(saved); setShowUnlock(false); }} />
                    )}
                    {/* Post vibe check section */}
                    <div className="vibe-check">
                        <div className="vibe-check-title">
                            Vibe check
                        </div>

                        <div className="vibe-options">

                            <button
                                className={`vibe-option ${postVibe === "funny" ? "active" : ""} ${isVibeLocked("funny") ? "is-locked" : ""}`}
                                onClick={() => postVibeCheckBtn("funny")}>
                                <img src={funnySVG} alt="Funny_Icon" />
                                {" "}
                                Funny
                                <small>{getPostVibeCount("funny")}</small>
                                {isVibeLocked("funny") && <VibeLock />}
                            </button>

                            <button
                                className={`vibe-option ${postVibe === "relatable" ? "active" : ""} ${isVibeLocked("relatable") ? "is-locked" : ""}`}
                                onClick={() => postVibeCheckBtn("relatable")}>
                                <img src={relatableSVG} alt="Relatable_Icon" />
                                {" "}
                                Relatable
                                <small>{getPostVibeCount("relatable")}</small>
                                {isVibeLocked("relatable") && <VibeLock />}
                            </button>

                            <button
                                className={`vibe-option ${postVibe === "emotional" ? "active" : ""} ${isVibeLocked("emotional") ? "is-locked" : ""}`}
                                onClick={() => postVibeCheckBtn("emotional")}>
                                <img src={emotionalSVG} alt="Emotional_Icon" />
                                {" "}
                                Emotional
                                <small>{getPostVibeCount("emotional")}</small>
                                {isVibeLocked("emotional") && <VibeLock />}
                            </button>

                            <button
                                className={`vibe-option ${postVibe === "wholesome" ? "active" : ""} ${isVibeLocked("wholesome") ? "is-locked" : ""}`}
                                onClick={() => postVibeCheckBtn("wholesome")}>
                                <img src={wholesomeSVG} alt="Wholesome_Icon" />
                                {" "}
                                Wholesome
                                <small>{getPostVibeCount("wholesome")}</small>
                                {isVibeLocked("wholesome") && <VibeLock />}
                            </button>

                            <button
                                className={`vibe-option vibe-option-alert ${postVibe === "sad" ? "active" : ""} ${isVibeLocked("sad") ? "is-locked" : ""}`}
                                onClick={() => postVibeCheckBtn("sad")}>
                                <img src={sadSVG} alt="Sad_Icon" />
                                {" "}
                                Sad
                                <small>{getPostVibeCount("sad")}</small>
                                {isVibeLocked("sad") && <VibeLock />}
                            </button>
                            <button
                                className={`vibe-option vibe-option-alert ${postVibe === "toxic" ? "active" : ""} ${isVibeLocked("toxic") ? "is-locked" : ""}`}
                                onClick={() => postVibeCheckBtn("toxic")}>
                                <img src={toxicSVG} alt="Toxic_Icon" />
                                {" "}
                                Toxic
                                <small>{getPostVibeCount("toxic")}</small>
                                {isVibeLocked("toxic") && <VibeLock />}
                            </button>
                            <button
                                className={`vibe-option vibe-option-alert ${postVibe === "racist" ? "active" : ""} ${isVibeLocked("racist") ? "is-locked" : ""}`}
                                onClick={() => postVibeCheckBtn("racist")}>
                                <img src={racistSVG} alt="Racist_Icon" />
                                {" "}
                                Racist
                                <small>{getPostVibeCount("racist")}</small>
                                {isVibeLocked("racist") && <VibeLock />}
                            </button>
                        </div>
                    </div>
                    {/* A paid post's replies could give its story away, so they open with it */}
                    {postData.chatId && (!postData.price || unlocked?.content) && (
                        <Replies key={id} postId={id} ownerChatId={postData.chatId} count={postData.replyCount} off={!!postData.repliesOff}
                            alert={props.alert} onReport={openReport} />
                    )}
                    {/* Divider */}
                    <div className="post-divider mt-5"></div>
                    <button type="button" className="report-btn" onClick={() => openReport(null)}>
                        <img src={reportPost} alt="" width="18" height="18" />
                        Report this post
                    </button>
                    {vibeToUnlock && (
                        <VibeUnlockModal
                            vibe={vibeToUnlock}
                            owned={ownedVibes || []}
                            onClose={() => setVibeToUnlock(null)}
                            onUnlocked={onVibeUnlocked}
                        />
                    )}
                    <ReportPostComponent reportBtnRef={reportBtnRef} postId={id} chatId={postData.chatId} reply={reportedReply} alert={props.alert} />
                </div>
                {/* Show more posts section */}
                <ShowSimilarPosts similarPosts={similarPosts} isLoading={isSimilarPostsLoading} />
                {/* Post footer section */}
                <div className='d-flex justify-content-between mt-auto'>
                    <div className="floating-bar">
                        <div className="floating-content d-flex align-items-center justify-content-between">

                            {/* Vibe Btn */}
                            <div className="d-flex align-items-center gap-2 icon-svg" onClick={vibeBtn}>
                                <img src={isVibed ? fullLikeSVG : vibeHeartSVG} width="24px" height='24px' alt='Vibe Button' />
                                {totalVibes === 0 ? "" : <span>{totalVibes}</span>}
                            </div>

                            <div className="vertical-divider"></div>

                            {/* Chat Btn */}
                            <div className="d-flex align-items-center gap-2 icon-svg" onClick={startChatSesssion}>
                                <img src={chatSVG} width="24px" height='24px' alt='Start Chat' />
                            </div>

                            <div className="vertical-divider"></div>

                            {/* Save Post Btn */}
                            <div className="d-flex align-items-center gap-2 icon-svg" onClick={savePostBtn}>
                                <img src={isSaved ? removeSave : saveSVG} width="24px" height='24px' alt='Save Post' />
                            </div>

                            <div className="vertical-divider"></div>

                            {/* Share Post Btn */}
                            <div className="d-flex align-items-center gap-2 icon-svg" onClick={sharePost}>
                                <img src={shareSVG} width="24px" height='24px' alt='Share Post' />
                            </div>

                        </div>
                    </div>
                </div>
            </div>
        </>
    )
}

// Small lock shown on Vibe Check options that need coins
function VibeLock() {
    return (
        <LockIcon size={12} className="vibe-lock ui-icon-bold" aria-label="Locked" />
    )
}

export default PostContent
