import ChatsContext from "./chatsContext";
import axios from "axios";
import { db } from "../../internalDatabase/db"
import { randomUsername } from "../../utils/randomUsername";
import { useState, useRef, useCallback } from "react";
import { encryptMessage } from "../../crypto/encryptMessage";
import { decryptFile, decryptMessageOrPlaceholder } from "../../crypto/decryptMessage";
import { startFileEncryption, encryptChunks, startFileDecryption, decryptChunks, encryptedSize } from "../../crypto/chunkCrypto";
import { uploadChunk } from "../../utils/chunkUpload";
import { scanFile, checkHeader, validateIncomingMeta } from "../../utils/scanFile";
import { saveBlobToDevice, safeFileName } from "../../utils/saveFile";
import { BIG_FILE, MAX_FILE_SIZE, EXT_TO_TYPE, getExt, isAttachmentType, isPreviewable } from "../../config/attachmentConfig";

const API = process.env.REACT_APP_API_URL;

const ChatsState = (props) => {
    // Last known values from this browser; loadPrivacy() refreshes them from the server
    const [chatFlag, setChatFlag] = useState(() => localStorage.getItem("chatEnableStatus") === "true");
    const [inputMessage, setInputMessage] = useState("");
    const [userMessages, setUserMessages] = useState([]);
    const [allMessages, setAllMessages] = useState([]);
    const [loading, setLoading] = useState(false);

    // Read receipts on unless turned off (also stored on the server)
    const [readReceipts, setReadReceipts] = useState(() => localStorage.getItem("readReceipts") !== "false");

    const chatIdRef = useRef(null);

    const changeReadReceipts = async (on) => {
        await axios.post(`${API}/user/readReceipts`, { readReceipts: on });
        localStorage.setItem("readReceipts", String(on));
        setReadReceipts(on);
    }

    // Allow chats on or off; throws if the server didn't save it
    const changeChatFlag = async (on) => {
        await axios.post(`${API}/user/chatFlag`, { chatFlag: on }, { withCredentials: true });
        localStorage.setItem("chatEnableStatus", String(on));
        setChatFlag(on);
    }

    // The switches as saved on the server, so a change made on another device shows here too
    const loadPrivacy = async () => {
        const { data } = await axios.get(`${API}/user/privacy`, { withCredentials: true });
        localStorage.setItem("chatEnableStatus", String(data.chatFlag));
        localStorage.setItem("readReceipts", String(data.readReceipts));
        setChatFlag(data.chatFlag);
        setReadReceipts(data.readReceipts);
    }

    // Fetch all the chats from the server
    const fetchAllChats = async () => {
        try {
            setLoading(true);
            await allChatsFromLocalStorage();

            const rawData = (await axios.get(`${API}/chats/my-chats`, { withCredentials: true })).data;
            if (!rawData) {
                return;
            }

            const privateKey = (await db.keys.get("user-keypair")).privateKey;

            await Promise.all(
                rawData.map(async (chat) => {
                    let decryptedMsg = "";
                    // For attachments the "message" is just the file name (not encrypted)
                    if (isAttachmentType(chat.type))
                        decryptedMsg = chat.encryptedMsg;
                    else
                        decryptedMsg = await decryptMessageOrPlaceholder(chat.encryptedMsg, chat.nounce, chat.senderPublicKey, privateKey);

                    const DBData = {
                        chatId: chat.chatId,
                        plainMsg: decryptedMsg,
                        senderPublicKey: chat.senderPublicKey,
                        type: chat.type,
                        timestamp: chat.timestamp
                    }

                    await saveAndUpdateDBV2(DBData);
                })
            )

            await allChatsFromLocalStorage();
        }
        catch (error) {
            console.log(error);
            throw error;
        }
        finally {
            setLoading(false);
        }

    }

    // Fetch all the chats from local storage IndexDatabase to show all the chats in ChatsPage.js
    const allChatsFromLocalStorage = async () => {
        try {
            const data = await db.chatUser
                .orderBy("timestamp")
                .reverse()
                .toArray();

            if (data)
                setAllMessages(data);

            setLoading(false);
        }
        catch (error) {
            throw error
        }
    }

    // Update the index database to show it all messages in allChats pages
    const saveAndUpdateDBV2 = async (chat) => {
        try {
            const chatId = chat.chatId;
            const plainMsg = chat.plainMsg
            const type = chat.type;
            const chatUser = await db.chatUser.get(chatId);

            if (!chatUser) {
                const username = await randomUsername();
                const data = {
                    chatId,
                    username,
                    publicKey: chat.senderPublicKey,
                    lastMsg: plainMsg,
                    type,
                    timestamp: chat.timestamp
                }

                await db.chatUser.add(data);
                return;
            }

            if (chatUser.timestamp < chat.timestamp) {
                const updatedData = {
                    lastMsg: plainMsg,
                    timestamp: chat.timestamp,
                    type: chat.type
                }

                await db.chatUser.update(chatId, updatedData);
            }

        }
        catch (error) {
            throw error
        }

    }

    // Fetch Single user chats from the server database in firebase.
    // quiet: the live check while the chat is open (no loader, local list reloaded only for new messages).
    // Returns the receipt { d, r }: up to when they got / read my messages.
    const userChatServer = useCallback(async (signal, quiet = false) => {
        if (!chatIdRef.current)
            return;

        const chatId = chatIdRef.current;
        if (!quiet) setLoading(true);

        try {
            if (!quiet) await userChatIndexDB(chatId);

            const rawData = (await axios.get(`${API}/chats/user-chat`, { params: { chatId }, signal })).data;

            if (!rawData || !rawData.messages || rawData.messages.length === 0)
                return rawData?.receipt;

            const keys = (await db.keys.get("user-keypair"));

            const newChats = await Promise.all(
                rawData.messages.map(async (chat) => {
                    const isAttachment = !!chat.hasAttachment;

                    const data = {
                        firebaseId: chat.id,
                        chatId: rawData.chatId,
                        timestamp: chat.timestamp,
                        type: chat.type,
                        fromMe: false,
                        hasAttachment: isAttachment,
                        attachmentId: chat.attachmentId || null,
                        plainMsg: ""
                    };

                    if (isAttachment) {
                        // Only metadata is stored. The actual file is fetched on demand.
                        data.plainMsg = chat.name;
                        data.fileSize = chat.size;
                    } else {
                        data.plainMsg = await decryptMessageOrPlaceholder(
                            chat.encryptedMsg,
                            chat.nounce,
                            rawData.senderPublicKey,
                            keys.privateKey
                        );
                    }

                    return data;
                })
            );

            // Save messages locally before deleting fetched text messages from server.
            for (const chat of newChats) {
                const existing = await db.chats
                    .where("firebaseId")
                    .equals(chat.firebaseId)
                    .first();

                if (existing) {
                    await db.chats.put({
                        ...existing,
                        ...chat,
                        id: existing.id,
                        imageBlob: existing.imageBlob || chat.imageBlob
                    });
                } else {
                    await db.chats.add(chat);
                }
            }

            // Only text messages are deleted by this endpoint.
            const textMessageIds = rawData.messages.filter(chat => !chat.hasAttachment).map(chat => chat.id);

            if (textMessageIds.length > 0) {
                await axios.delete(`${API}/chats/user-chat`, {
                    data: {
                        chatId: rawData.chatId,
                        messagesKeys: textMessageIds
                    },
                    withCredentials: true
                });
            }

            await userChatIndexDB(chatId);
            return rawData.receipt;
        }
        catch (fetchError) {
            if (fetchError.code === "ERR_CANCELED") {
                return;
            }

            throw fetchError;
        }
        finally {
            if (!quiet) setLoading(false);
        }

    }, []);

    /**
     * Download ONE attachment when the user clicks it.
     *  - previewable image  -> returns the Blob (the page shows the preview modal)
     *  - everything else    -> decrypted and saved straight to the user's device
     * onProgress(percent) is called after every decrypted chunk.
     * NOTE: when a "Save as" dialog is needed, it is the very first await so the click's user
     * activation is still valid. Don't put awaits above it.
     */
    const downloadAttachment = async (chat, onProgress) => {
        if (!chat || !chat.firebaseId || !chat.chatId)
            return null;

        if (chat.imageBlob)
            return chat.imageBlob;

        // Big files on Chromium: stream straight to disk (no memory, no IndexedDB)
        let fileHandle = null;
        if (chat.fileSize > BIG_FILE && typeof window.showSaveFilePicker === "function") {
            fileHandle = await window.showSaveFilePicker({ suggestedName: safeFileName(chat.plainMsg) });
        }

        const keys = await db.keys.get("user-keypair");

        let att;
        try {
            ({ data: att } = await axios.get(`${API}/chats/user-chat/attachment`, {
                params: { chatId: chat.chatId, messageId: chat.firebaseId },
                withCredentials: true
            }));
        }
        catch (fetchErr) {
            // Already downloaded (and deleted) or expired: stop offering the download
            if (fetchErr.response?.status === 404) {
                const gonePatch = { gone: true };
                if (chat.id !== undefined) await db.chats.update(chat.id, gonePatch);
                setUserMessages(prev =>
                    prev.map(message => message.firebaseId === chat.firebaseId ? { ...message, ...gonePatch } : message)
                );
                const goneErr = new Error("This file is no longer available.");
                goneErr.name = "GoneError";
                throw goneErr;
            }
            throw fetchErr;
        }

        // The sender is the untrusted party: re-validate everything they supplied
        const metaError = validateIncomingMeta(att.name, att.type, att.size);
        if (metaError)
            throw new Error(metaError);

        let blob = null;

        if (!att.downloadUrl) {
            // Legacy record: base64 ciphertext stored in RTDB (no progress available)
            const bytes = await decryptFile(att.encryptedFile, att.encryptedFileKey, att.nounce, keys.publicKey, keys.privateKey);
            blob = new File([bytes], att.name, { type: att.type });
        }
        else {
            const state = await startFileDecryption(att.encryptedFileKey, att.nounce, keys.publicKey, keys.privateKey);
            const chunks = decryptChunks(att.downloadUrl, att.size, state);
            let received = 0;

            if (fileHandle) {
                const writable = await fileHandle.createWritable();
                try {
                    let first = true;
                    for await (const part of chunks) {
                        if (first) {
                            first = false;
                            const headerError = await checkHeader(new Blob([part]), att.type);
                            if (headerError) throw new Error(headerError);
                        }
                        received += part.length;
                        await writable.write(part);
                        if (onProgress) onProgress(Math.floor((received / att.size) * 100));
                    }
                    if (received !== att.size) throw new Error("Downloaded size mismatch");
                    await writable.close();
                }
                catch (e) {
                    await writable.abort().catch(() => { });
                    throw e;
                }
            }
            else {
                const parts = [];
                for await (const part of chunks) {
                    received += part.length;
                    parts.push(new Blob([part])); // lets the browser page chunks out of RAM
                    if (onProgress) onProgress(Math.floor((received / att.size) * 100));
                }
                if (received !== att.size) throw new Error("Downloaded size mismatch");
                blob = new File(parts, att.name, { type: att.type });
            }
        }

        // Full content scan of the decrypted file before we hand it to the user
        if (blob) {
            const scan = await scanFile(blob, { name: att.name });
            if (!scan.ok)
                throw new Error(scan.reason);
        }

        const keepLocal = !!blob && att.size <= BIG_FILE;   // small: keep a copy in Dexie
        const savedToDisk = !!fileHandle;                   // big + picker: it's on disk now
        // Anything not kept in IndexedDB has been written to disk or handed to the
        // browser's download, and the server copy is deleted below: mark it saved
        const patch = keepLocal
            ? { imageBlob: blob, downloaded: true }
            : { downloaded: true, savedToDisk: true };

        // 1) local save first
        if (chat.id !== undefined)
            await db.chats.update(chat.id, patch);

        setUserMessages(prev =>
            prev.map(message => message.firebaseId === chat.firebaseId ? { ...message, ...patch } : message)
        );

        // 2) non-previewable files go straight to the device
        if (blob && !isPreviewable(att.type, att.size))
            saveBlobToDevice(blob, att.name);

        // 3) The file is fully downloaded, decrypted and scanned, and is now kept locally,
        //    written to disk, or handed to the browser's download from memory (no network
        //    involved). Delete the server copy so nothing is left in Storage.
        if (keepLocal || savedToDisk || blob) {
            try {
                await axios.delete(`${API}/chats/user-chat/attachment`, {
                    data: { chatId: chat.chatId, messageId: chat.firebaseId },
                    withCredentials: true
                });
            }
            catch (deleteError) {
                console.error("Failed to delete downloaded attachment from server:", deleteError);
            }
        }

        return blob;
    };

    // Only fetch single user chat from local Index Database Using Dexie
    const userChatIndexDB = async (chatId) => {
        try {
            const chats = await db.chats
                .where("chatId")
                .equals(chatId)
                .sortBy("timestamp");

            if (chats) {
                setUserMessages(chats);
            }
        }
        catch (error) {
            throw error
        }

    }

    // Send message to the server
    const sendChat = async (receiverPublicKey) => {
        try {
            if (!chatIdRef.current)
                return false;

            const cleanMessage = inputMessage.trim();
            if (!cleanMessage || !receiverPublicKey)
                return false;

            const keys = await db.keys.get("user-keypair");
            const senderPrivateKey = keys.privateKey;
            const encryptedData = await encryptInputMessage(receiverPublicKey, senderPrivateKey);

            // This is chat body which will be sent to the server
            const chatBody = {
                chatId: chatIdRef.current,
                encryptedMsg: encryptedData.encryptedMessage,
                senderPublicKey: keys.publicKey,
                nounce: encryptedData.nounce
            }

            const { data } = await axios.post(`${API}/chats/send-chat`, chatBody, { withCredentials: true });

            // Server time, so the read ticks compare like with like
            const timestamp = data.timestamp || Date.now();

            // Storing chat blob on client side in chats Table in dexie
            const indexDBData = {
                chatId: chatIdRef.current,
                plainMsg: inputMessage,
                timestamp,
                type: "plain/text",
                fromMe: true
            }
            const id = await db.chats.add(indexDBData);
            setUserMessages(prev => [...prev, { id, ...indexDBData }])

            // Updating last msg in chatsUser table in dexie
            const DBData = {
                chatId: chatIdRef.current,
                plainMsg: inputMessage,
                senderPublicKey: receiverPublicKey,
                type: "plain/text",
                timestamp
            }

            await saveAndUpdateDBV2(DBData)
        }
        catch (sendChatErr) {
            throw sendChatErr
        }
    }

    // Encrypt + upload a file of any allowed type (images included)
    // The file is expected to have passed scanFile() already (ConversationPage does that on selection).
    const sendAttachment = async (file, receiverPublicKey) => {
        const chatId = chatIdRef.current;
        if (!chatId || !file || !receiverPublicKey)
            return false;

        const type = EXT_TO_TYPE[getExt(file.name)];
        if (!type || file.size < 1 || file.size > MAX_FILE_SIZE)
            throw new Error("This file can't be sent.");

        const keepLocal = file.size <= BIG_FILE;
        const localFile = file.type === type ? file : new File([file], file.name, { type });

        const tempMessage = {
            chatId,
            timestamp: Date.now(),
            plainMsg: file.name,
            type,
            fromMe: true,
            status: "sending",
            hasAttachment: true,
            fileSize: file.size,
            ...(keepLocal ? { imageBlob: localFile } : {})
        };

        const id = await db.chats.add(tempMessage);
        setUserMessages(prev => [...prev, { id, ...tempMessage }]);

        const patchMessage = (patch) =>
            setUserMessages(prev => prev.map(m => (m.id === id ? { ...m, ...patch } : m)));

        try {
            const keys = await db.keys.get("user-keypair");
            const { state, nounce, encryptedFileKey } = await startFileEncryption(receiverPublicKey);

            const fileName = `Mennist_${Date.now()}.${getExt(file.name)}`;

            // 1) metadata -> server validates and returns a resumable upload session
            const { data: init } = await axios.post(`${API}/chats/attachment/init`, {
                chatId,
                senderPublicKey: keys.publicKey,
                encryptedFileKey,
                nounce,
                name: fileName,
                type,
                size: file.size
            }, { withCredentials: true });

            // 2) encrypt and upload chunk by chunk straight to Cloud Storage
            const total = encryptedSize(file.size);
            let offset = 0;
            let lastPct = -1;

            for await (const chunk of encryptChunks(file, state)) {
                await uploadChunk(init.uploadUrl, chunk, offset, total);
                offset += chunk.length;

                const pct = Math.floor((offset / total) * 100);
                if (pct !== lastPct) {
                    lastPct = pct;
                    patchMessage({ progress: pct });
                }
            }

            // 3) server verifies the stored size and publishes the message
            const { data: done } = await axios.post(`${API}/chats/attachment/complete`, { messageId: init.messageId }, { withCredentials: true });

            // Server time, so the read ticks compare like with like
            const patch = {
                plainMsg: fileName, status: "sent", firebaseId: init.messageId, attachmentId: init.messageId,
                timestamp: done.timestamp || tempMessage.timestamp
            };
            await db.chats.update(id, patch);
            patchMessage({ ...patch, progress: undefined });

            await saveAndUpdateDBV2({
                chatId,
                plainMsg: fileName,
                senderPublicKey: receiverPublicKey,
                timestamp: patch.timestamp,
                type
            });

            return true;
        }
        catch (error) {
            await db.chats.update(id, { status: "failed" });
            patchMessage({ status: "failed", progress: undefined });
            throw error;
        }
    }

    // Delete single user chats from the server then from local database
    const deleteUserChats = async (chatId) => {
        if (!chatId)
            return false;

        try {
            const delChatId = { chatId: chatId };

            await axios.delete(`${API}/chats/my-chats`, {
                data: delChatId,
                withCredentials: true
            });

            await delChatsFromLocal(chatId);
        }
        catch (error) {
            console.log("Failed to delete chats please contact support team.");
            throw error;
        }
    }

    // Delete chats from local storage 
    const delChatsFromLocal = async (chatId) => {
        try {
            await Promise.all([
                db.chats.where("chatId").equals(chatId).delete(),
                db.chatUser.delete(chatId)
            ]);

            const updatedChatList = allMessages.filter(chat => chat.chatId !== chatId);
            setAllMessages(updatedChatList);

            return true;
        }
        catch (error) {
            console.log("Failed to delete chats contact support team.")
            throw error
        }
    }

    // Encrypt the input message from the user
    const encryptInputMessage = async (receiverPublicKey, senderPrivateKey) => {
        const encrypted = await encryptMessage(inputMessage, receiverPublicKey, senderPrivateKey);
        return encrypted;
    }

    // Generate new username and set user to start conversation
    const createNewUser = async () => {
        if (!chatIdRef.current)
            return null;

        try {
            const bodyData = { chatId: chatIdRef.current };
            const userData = await db.chatUser.get(chatIdRef.current);
            if (userData)
                return userData;

            const username = await randomUsername();
            const data = (await axios.post(`${API}/chats/get-publicKey`, bodyData)).data
            const publicKey = data.publicKey;

            const chatMetaData = {
                chatId: chatIdRef.current,
                username,
                publicKey,
                lastMsg: null,
                timestamp: null
            }

            await db.chatUser.add(chatMetaData);
            return chatMetaData;
        }
        catch (error) {
            throw error
        }
    }

    return (
        <ChatsContext.Provider value={{
            createNewUser, sendChat, fetchAllChats, chatIdRef, allMessages, inputMessage,
            setInputMessage, userChatServer, userMessages, loading, deleteUserChats, sendAttachment,
            chatFlag, changeChatFlag, loadPrivacy, downloadAttachment, readReceipts, changeReadReceipts,
            refreshLocalChats: allChatsFromLocalStorage
        }}>
            {props.children}
        </ChatsContext.Provider>
    )
}

export default ChatsState