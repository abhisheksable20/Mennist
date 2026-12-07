import { useEffect, useState, useContext, useRef, useMemo } from 'react'
import { useNavigate, Link } from 'react-router-dom';
import "../styles/ChatPage.css"
import ChatItem from './ChatItem'
import ChatsContext from '../context/chats/chatsContext'
import ChatLoading from './ChatLoading'
import NoContent from './NoContent'
import DeleteChatComponent from './DeleteChatComponent'
import ChatFeatureAlert from './ChatFeatureAlert'
import BlockUserModal from './BlockUserModal'
import { blockUser, unblockUser } from '../utils/blockUser'
import { db } from '../internalDatabase/db'

const BLOCK_ICON = (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
    <circle cx="12" cy="12" r="9" /><path d="M5.6 5.6l12.8 12.8" />
  </svg>
);

function ChatsPage(props) {
  const { fetchAllChats, refreshLocalChats, deleteUserChats, allMessages, loading, chatFlag } = useContext(ChatsContext);
  const deleteBtnRef = useRef(null);
  const [selectedChatId, setSelectedChatId] = useState(null);
  const [menuFor, setMenuFor] = useState(null); // chatId whose ⋮ menu is open
  const [blockTarget, setBlockTarget] = useState(null);
  const [query, setQuery] = useState("");
  const navigate = useNavigate();
  const showAlert = props.alert || (() => {});

  useEffect(() => {
    document.title = "Mennist | My Chats"
  }, []);

  // Fetch the chats once chat is turned on
  useEffect(() => {
    if (!chatFlag) return;
    fetchAllChats().catch((error) => {
      if (error.response?.status === 401) navigate("/setup-user");
    });
  }, [chatFlag]); // eslint-disable-line react-hooks/exhaustive-deps

  // Search is a filter over the chats already on this device: no server call
  const chats = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? allMessages.filter((c) => c.username?.toLowerCase().includes(q)) : allMessages;
  }, [allMessages, query]);

  const openDelete = (chat) => {
    setSelectedChatId(chat.chatId);
    deleteBtnRef.current.click();
  }

  // Confirmed in BlockUserModal. A failed block throws, so the modal shows the error.
  const confirmBlock = async (alsoDelete) => {
    const { chatId, username, publicKey } = blockTarget;
    await blockUser(chatId);
    setBlockTarget(null);

    if (!alsoDelete) {
      await refreshLocalChats();
      showAlert(`You blocked ${username}.`, "success");
      return;
    }

    try {
      await deleteUserChats(chatId);
      // Keep the name for the blocked list. No timestamp, so it stays out of the chat list.
      await db.chatUser.put({ chatId, username, publicKey, lastMsg: null, timestamp: null, blocked: true });
      showAlert(`You blocked ${username} and deleted the chat.`, "success");
    }
    catch (deleteErr) {
      showAlert(`You blocked ${username}, but the chat couldn't be deleted.`, "alert");
    }
  }

  const unblock = async ({ chatId, username }) => {
    try {
      await unblockUser(chatId);
      await refreshLocalChats();
      showAlert(`You unblocked ${username}.`, "success");
    }
    catch (unblockErr) {
      showAlert("Couldn't unblock. Please try again.", "alert");
    }
  }

  return (
    <>
      {loading && <ChatLoading />}
      {!chatFlag && <ChatFeatureAlert />}

      <DeleteChatComponent deleteBtnRef={deleteBtnRef} setSelectedChatId={setSelectedChatId} selectedChatId={selectedChatId} />
      {blockTarget && (
        <BlockUserModal name={blockTarget.username} onConfirm={confirmBlock} onClose={() => setBlockTarget(null)} />
      )}

      <main className="chats-page">
        <header className="chats-head">
          <div>
            <h1>Chats</h1>
            <p>Every secret has a conversation.</p>
          </div>
          <Link to="/blocked-users" className="chats-blocked-btn" aria-label="Blocked users">
            {BLOCK_ICON}<span>Blocked users</span>
          </Link>
        </header>

        {allMessages.length === 0 ? (
          <NoContent svgType={2} title={"NO CHATS"} text={"Your chat history is cleaner than my browser history."} />
        ) : (
          <>
            <label className="chats-search">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" />
              </svg>
              <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search chats" aria-label="Search chats" />
            </label>

            {chats.length === 0 ? (
              <p className="chats-none">No chats match “{query.trim()}”.</p>
            ) : (
              <ul className="chat-list">
                {chats.map((chat) => (
                  <ChatItem key={chat.chatId} chat={chat} open={menuFor === chat.chatId} onMenu={setMenuFor}
                    onDelete={openDelete} onBlock={setBlockTarget} onUnblock={unblock} />
                ))}
              </ul>
            )}
          </>
        )}

        <p className="chats-e2ee">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" />
          </svg>
          End-to-end encrypted. Messages are stored only on this device.
        </p>
      </main>
    </>
  )
}

export default ChatsPage
