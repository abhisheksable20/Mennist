// =====================================================================
// Sakesnake Coins: all wallet, streak, shop and transfer logic.
//
// Data layout (Realtime Database, only Cloud Functions can write it):
//   coins/{uid}                 the wallet (balances, streak, pending transfers)
//   coinLedger/{uid}/{entryId}  history of every coin movement
//   coinTransfers/{transferId}  one record per transfer (server-side record)
//   pendingTransfers/{id}       expiresAt of transfers that are still pending
//   pendingRematches/{id}       echo rematches still running ({uid, echoId, at})
//   chatOpen/{uid}/{otherUid}   true once the two have a conversation (free forever);
//                               a startId while a paid start waits for uid's reply
//   pendingChatStarts/{id}      paid chat starts waiting for a reply ({from, to, at, ...})
//   inviteCodes/{code}          uid of the code's owner
//   invites/{uid}               the user's invite code, earned total and invited friends
//                               (friends/{key}: joinedAt, days, rewardedAt; never the friend's id)
//
// Every balance change runs inside a Realtime Database transaction on
// coins/{uid}, so two requests at the same moment can't spend the same coins.
// =====================================================================

const admin = require("firebase-admin");
const {ServerValue} = require("firebase-admin/database");
const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const {getFunctions} = require("firebase-admin/functions");
const cfg = require("../config/coins");
const {ApiError: CoinError} = require("../errors");

if (!admin.apps.length) {
  admin.initializeApp();
}

const db = admin.database();

let notificationQueue = null;
const getNotificationQueue = () => {
  if (!notificationQueue) {
    notificationQueue = getFunctions().taskQueue("processNotification");
  }
  return notificationQueue;
};

// ---------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------

// "YYYY-MM-DD" in the configured timezone
const dayKey = (ts) => new Date(ts + cfg.TIMEZONE_OFFSET_MINUTES * 60 * 1000).toISOString().slice(0, 10);

// Whole days from day string a to day string b
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / cfg.DAY);

const verifyChatId = (chatId) => {
  try {
    const id = jwt.verify(chatId, process.env.JWT_SECRET_KEY);
    return typeof id === "string" && id ? id : null;
  } catch (e) {
    return null;
  }
};

const signChatId = (uid) => jwt.sign(uid, process.env.JWT_SECRET_KEY);

const newWallet = (now) => ({
  bonus: cfg.WELCOME_BONUS,
  earned: 0,
  createdAt: now,
  streak: {current: 0, longest: 0, lastDay: ""},
});

// Fill in missing fields (Realtime Database drops empty objects)
const normalize = (w) => {
  const wallet = w || {};
  wallet.bonus = wallet.bonus || 0;
  wallet.earned = wallet.earned || 0;
  wallet.streak = wallet.streak || {current: 0, longest: 0, lastDay: ""};
  wallet.streak.current = wallet.streak.current || 0;
  wallet.streak.longest = wallet.streak.longest || 0;
  wallet.streak.lastDay = wallet.streak.lastDay || "";
  wallet.inventory = wallet.inventory || {};
  wallet.unlocks = wallet.unlocks || {};
  wallet.outgoing = wallet.outgoing || {};
  wallet.incoming = wallet.incoming || {};
  wallet.pairs = wallet.pairs || {};
  wallet.blocked = wallet.blocked || {};
  wallet.settings = wallet.settings || {};
  wallet.daily = wallet.daily || {};
  wallet.rematches = wallet.rematches || {};
  return wallet;
};

// Reset the daily counters when the day has changed
const freshDaily = (wallet, today) => {
  if (wallet.daily.day !== today) {
    wallet.daily = {day: today, sent: 0, received: 0, rematches: 0, chats: 0};
  }
  wallet.daily.sent = wallet.daily.sent || 0;
  wallet.daily.received = wallet.daily.received || 0;
  wallet.daily.rematches = wallet.daily.rematches || 0;
  wallet.daily.chats = wallet.daily.chats || 0;
  return wallet.daily;
};

const milestoneReward = (streak) => {
  if (cfg.STREAK_MILESTONES[streak]) {
    return cfg.STREAK_MILESTONES[streak];
  }
  const every = cfg.REPEATING_MILESTONE_EVERY;
  if (streak > every && streak % every === 0) {
    return cfg.REPEATING_MILESTONE_REWARD;
  }
  return 0;
};

const nextMilestone = (streak) => {
  const fixed = Object.keys(cfg.STREAK_MILESTONES).map(Number).sort((a, b) => a - b);
  for (const day of fixed) {
    if (day > streak) {
      return {day, reward: cfg.STREAK_MILESTONES[day]};
    }
  }
  const every = cfg.REPEATING_MILESTONE_EVERY;
  return {day: (Math.floor(streak / every) + 1) * every, reward: cfg.REPEATING_MILESTONE_REWARD};
};

const cutRateFor = (previousTransfers) => {
  const rates = cfg.TRANSFER_CUT_RATES;
  return rates[Math.min(previousTransfers, rates.length - 1)];
};

const calcCut = (amount, previousTransfers) => {
  const rate = cutRateFor(previousTransfers);
  const cut = Math.max(cfg.TRANSFER_MIN_CUT, Math.round(amount * rate));
  return {rate, cut, receives: amount - cut};
};

// Count transfers to `toUid` still inside the cut window, removing old ones
const recentPairCount = (wallet, toUid, now) => {
  const entries = wallet.pairs[toUid] || {};
  let count = 0;
  Object.keys(entries).forEach((id) => {
    if (now - entries[id] > cfg.TRANSFER_PAIR_WINDOW_MS) {
      delete entries[id];
    } else {
      count++;
    }
  });
  if (Object.keys(entries).length === 0) {
    delete wallet.pairs[toUid];
  } else {
    wallet.pairs[toUid] = entries;
  }
  return count;
};

/*
  Run a transaction on coins/{uid}.
  fn(current) returns {value, out} to commit, or {error} to stop.
  On error we return the current value unchanged instead of aborting: Realtime
  Database may first call the function with stale/empty data, and only a
  commit attempt makes it retry with the real server value.
*/
const walletTx = async (uid, fn) => {
  let error = null;
  let out = null;
  const ref = db.ref(`coins/${uid}`);

  const result = await ref.transaction((current) => {
    error = null;
    out = null;
    const r = fn(current);
    if (r.error) {
      error = r.error;
      return current;
    }
    out = r.out;
    return r.value;
  });

  if (error) {
    throw error;
  }
  if (!result.committed) {
    throw new CoinError(409, "CONFLICT", "Please try again.");
  }
  return out;
};

const addLedger = async (uid, entries) => {
  const now = Date.now();
  const updates = {};
  entries.forEach((e) => {
    const key = db.ref(`coinLedger/${uid}`).push().key;
    updates[`coinLedger/${uid}/${key}`] = {timestamp: now, ...e};
  });
  try {
    await db.ref().update(updates);
  } catch (ledgerErr) {
    // History is informational; never fail the coin operation because of it
    console.error("Coin ledger write failed:", ledgerErr);
  }
};

const notify = async (data) => {
  try {
    await getNotificationQueue().enqueue(data);
  } catch (notifyErr) {
    console.error("Coin notification failed:", notifyErr);
  }
};

// ---------------------------------------------------------------------
// Wallet
// ---------------------------------------------------------------------

// Wallets known to exist on this instance. A wallet is only removed with the
// whole account, so once seen it never needs the check again.
const knownWallets = new Set();
const KNOWN_WALLETS_MAX = 20000;
const rememberWallet = (uid) => {
  if (knownWallets.size >= KNOWN_WALLETS_MAX) knownWallets.clear();
  knownWallets.add(uid);
};

// Create the wallet (with the welcome bonus) if the user doesn't have one yet.
const ensureWallet = async (uid) => {
  if (knownWallets.has(uid)) {
    return {created: false};
  }
  const now = Date.now();
  const out = await walletTx(uid, (current) => {
    if (current) {
      return {value: current, out: {created: false}};
    }
    return {value: newWallet(now), out: {created: true}};
  });

  if (out.created) {
    await addLedger(uid, [{type: "welcome", amount: cfg.WELCOME_BONUS, balance: "bonus"}]);
  }
  rememberWallet(uid);
  return out;
};

// One read of the wallet; creates it first only when it doesn't exist yet
const readWallet = async (uid) => {
  let val = (await db.ref(`coins/${uid}`).get()).val();
  if (!val) {
    await ensureWallet(uid);
    val = (await db.ref(`coins/${uid}`).get()).val();
  } else {
    rememberWallet(uid);
  }
  return normalize(val);
};

const streakView = (wallet, now) => {
  const today = dayKey(now);
  const s = wallet.streak;
  const freezes = wallet.inventory.streak_freeze || 0;
  let current = s.current;

  if (s.lastDay) {
    const gap = daysBetween(s.lastDay, today);
    // Missed more days than the freezes can cover: the streak is already lost
    if (gap > 1 && gap - 1 > freezes) {
      current = 0;
    }
  }

  const postedToday = s.lastDay === today;
  return {
    current,
    longest: s.longest,
    lastDay: s.lastDay || null,
    postedToday,
    freezes,
    next: nextMilestone(current),
  };
};

const getWallet = async (uid) => {
  const w = await readWallet(uid);
  const now = Date.now();
  const daily = freshDaily(w, dayKey(now));

  const incoming = Object.keys(w.incoming)
      .map((id) => ({id, ...w.incoming[id]}))
      .filter((t) => t.status === "pending" && t.expiresAt > now)
      .map((t) => ({
        id: t.id, fromChatId: t.fromChatId, amount: t.amount, cut: t.cut,
        receives: t.receives, createdAt: t.createdAt, expiresAt: t.expiresAt,
      }));

  const outgoing = Object.keys(w.outgoing).map((id) => {
    const t = w.outgoing[id];
    return {
      id, toChatId: t.toChatId, amount: t.amount, cut: t.cut,
      receives: t.receives, createdAt: t.createdAt, expiresAt: t.expiresAt,
    };
  });

  return {
    balance: w.bonus + w.earned,
    bonus: w.bonus,
    earned: w.earned,
    streak: streakView(w, now),
    inventory: w.inventory,
    unlocks: Object.keys(w.unlocks),
    mythicEdition: w.mythicEdition || null,
    inviteReward: w.inviteUnseen || 0,
    chats: {
      freeLeft: Math.max(0, cfg.CHAT_START_FREE_PER_DAY - daily.chats),
      freePerDay: cfg.CHAT_START_FREE_PER_DAY,
      price: cfg.CHAT_START_PRICE,
      refundHours: Math.round(cfg.CHAT_START_REFUND_MS / cfg.HOUR),
    },
    rematch: {
      freeLeft: Math.max(0, cfg.ECHO_REMATCH_FREE_PER_DAY - daily.rematches),
      freePerDay: cfg.ECHO_REMATCH_FREE_PER_DAY,
      price: cfg.ECHO_REMATCH_PRICE,
    },
    paidPosts: {
      canCreate: w.streak.longest >= cfg.PAID_POST_MIN_STREAK,
      minStreak: cfg.PAID_POST_MIN_STREAK,
      prices: cfg.PAID_POST_PRICES,
    },
    transfers: {
      canSend: w.streak.longest >= cfg.TRANSFER_MIN_LONGEST_STREAK,
      sentToday: daily.sent,
      sendLimit: cfg.TRANSFER_DAILY_SEND_LIMIT,
      receivedToday: daily.received,
      receiveLimit: cfg.TRANSFER_DAILY_RECEIVE_LIMIT,
      allowTransfers: w.settings.allowTransfers !== false,
      incoming,
      outgoing,
    },
  };
};

// Newest first, 10 per page. For the next page pass the last entry's timestamp and id.
const getHistory = async (uid, endAt, endKey, limit = 10) => {
  let query = db.ref(`coinLedger/${uid}`).orderByChild("timestamp");
  if (endAt && endKey) {
    // Continue exactly after the last entry shown (entries can share a timestamp)
    query = query.endBefore(endAt, endKey);
  } else if (endAt) {
    query = query.endAt(endAt - 1);
  }
  const snap = await query.limitToLast(limit).get();
  const items = [];
  snap.forEach((child) => {
    items.push({id: child.key, ...child.val()});
  });
  return items.reverse();
};

// ---------------------------------------------------------------------
// Streaks
// ---------------------------------------------------------------------

/*
  Call after a post is saved. Updates the streak and gives the daily reward
  plus any milestone bonus. Only the first qualifying post of a day counts.
*/
const recordDailyPost = async (uid, content) => {
  const length = (content || "").trim().length;
  if (length < cfg.STREAK_MIN_CONTENT_LENGTH) {
    return {counted: false, reason: `Posts need at least ${cfg.STREAK_MIN_CONTENT_LENGTH} characters to count for your Ritzz.`};
  }

  const now = Date.now();
  const today = dayKey(now);

  const out = await walletTx(uid, (current) => {
    const created = !current;
    const w = normalize(current || newWallet(now));
    const s = w.streak;

    if (s.lastDay === today) {
      return {value: current, out: {counted: false, alreadyCounted: true, streak: s.current}};
    }

    let freezesUsed = 0;
    const gap = s.lastDay ? daysBetween(s.lastDay, today) : null;
    const freezes = w.inventory.streak_freeze || 0;

    if (gap === 1) {
      s.current += 1;
    } else if (gap !== null && gap > 1 && gap - 1 <= freezes) {
      freezesUsed = gap - 1;
      w.inventory.streak_freeze = freezes - freezesUsed;
      s.current += 1;
    } else {
      s.current = 1;
    }

    s.longest = Math.max(s.longest, s.current);
    s.lastDay = today;

    // Joined with an invite: show the inviter this Ritzz, and reward them once it's long enough
    let invite = null;
    if (w.invitedBy && !w.invitedBy.done) {
      invite = {uid: w.invitedBy.uid, key: w.invitedBy.key, days: s.current};
      if (s.current >= cfg.INVITE_REWARD_STREAK) {
        w.invitedBy.done = true;
        invite.reward = true;
      }
    }

    const milestone = milestoneReward(s.current);
    const reward = cfg.DAILY_POST_REWARD + milestone;
    w.earned += reward;

    return {
      value: w,
      out: {counted: true, created, streak: s.current, longest: s.longest, dailyReward: cfg.DAILY_POST_REWARD, milestone, freezesUsed, invite},
    };
  });

  if (out.counted) {
    const entries = [];
    if (out.created) {
      entries.push({type: "welcome", amount: cfg.WELCOME_BONUS, balance: "bonus"});
    }
    entries.push({type: "daily_post", amount: out.dailyReward, balance: "earned", streak: out.streak});
    if (out.milestone) {
      entries.push({type: "streak_milestone", amount: out.milestone, balance: "earned", streak: out.streak});
    }
    if (out.freezesUsed) {
      entries.push({type: "streak_freeze_used", amount: 0, count: out.freezesUsed});
    }
    await addLedger(uid, entries);
  }
  if (out.invite) {
    try {
      await trackInvite(out.invite);
    } catch (inviteErr) {
      console.error("Invite update failed:", inviteErr);
    }
  }

  delete out.created;
  delete out.invite;
  return out;
};

// ---------------------------------------------------------------------
// Shop
// ---------------------------------------------------------------------

const VIBE_ITEMS = Object.keys(cfg.SHOP_ITEMS).filter((id) => cfg.SHOP_ITEMS[id].category === "vibe");

// Price of the "unlock all remaining vibes" pack for this many missing vibes
const vibePackPrice = (missing) => {
  if (missing < 2) {
    return null;
  }
  return Math.min(cfg.VIBE_PACK_MAX, (missing - 1) * cfg.SHOP_ITEMS[VIBE_ITEMS[0]].price);
};

const getUnlocks = async (uid) => {
  const snap = await db.ref(`coins/${uid}/unlocks`).get();
  return snap.val() || {};
};

// The whole catalogue, marked with what this user owns
const getShop = async (uid) => {
  const [w, mythicSnap] = await Promise.all([
    readWallet(uid),
    db.ref("coinStats/mythicSold").get().catch((statErr) => {
      console.error("Mythic stat read failed:", statErr);
      return null;
    }),
  ]);

  const items = Object.keys(cfg.SHOP_ITEMS).map((id) => {
    const item = cfg.SHOP_ITEMS[id];
    const out = {id, ...item};
    if (item.category === "boost") {
      out.owned = w.inventory[id] || 0;
    } else {
      out.owned = w.unlocks[id] === true;
    }
    return out;
  });

  const missing = VIBE_ITEMS.filter((id) => !w.unlocks[id]).length;
  const mythicSold = (mythicSnap && mythicSnap.val()) || 0;

  return {
    items,
    vibePack: {id: cfg.VIBE_PACK_ID, price: vibePackPrice(missing), missing},
    mythic: {sold: mythicSold, limit: cfg.SHOP_ITEMS.avatar_set_mythic.limit, edition: w.mythicEdition || null},
    longestStreak: w.streak.longest,
  };
};

const ownsUnlock = async (uid, itemId) => {
  const snap = await db.ref(`coins/${uid}/unlocks/${itemId}`).get();
  return snap.val() === true;
};

// Reserve one of the limited Mythic editions. Returns the edition number.
const reserveEdition = async (limit) => {
  let edition = null;
  const result = await db.ref("coinStats/mythicSold").transaction((current) => {
    const sold = current || 0;
    if (sold >= limit) {
      edition = null;
      return sold;
    }
    edition = sold + 1;
    return sold + 1;
  });
  return result.committed ? edition : null;
};

const releaseEdition = async () => {
  await db.ref("coinStats/mythicSold").transaction((current) => Math.max(0, (current || 0) - 1));
};

const spend = async (uid, itemId) => {
  const isPack = itemId === cfg.VIBE_PACK_ID;
  const item = isPack ? {category: "vibe_pack", name: "All vibes"} : cfg.SHOP_ITEMS[itemId];
  if (!item) {
    throw new CoinError(404, "UNKNOWN_ITEM", "This item does not exist.");
  }

  await ensureWallet(uid);

  // Limited items: hold an edition before taking coins, give it back on failure
  let edition = null;
  if (item.limit) {
    const pre = normalize((await db.ref(`coins/${uid}`).get()).val());
    if (pre.unlocks[itemId]) {
      throw new CoinError(409, "ALREADY_OWNED", "You already own this item.");
    }
    if (item.requiresStreak && pre.streak.longest < item.requiresStreak) {
      throw new CoinError(403, "STREAK_REQUIRED", `Reach a ${item.requiresStreak}-day Ritzz to unlock this.`);
    }
    if (pre.bonus + pre.earned < item.price) {
      throw new CoinError(402, "INSUFFICIENT_COINS", `You need ${item.price - pre.bonus - pre.earned} more coins.`);
    }
    edition = await reserveEdition(item.limit);
    if (!edition) {
      throw new CoinError(410, "SOLD_OUT", "All editions of this item are gone.");
    }
  }

  let out;
  try {
    out = await walletTx(uid, (current) => {
      const w = normalize(current);
      let price = item.price;
      let unlockIds = [itemId];

      if (isPack) {
        unlockIds = VIBE_ITEMS.filter((id) => !w.unlocks[id]);
        price = vibePackPrice(unlockIds.length);
        if (price === null) {
          return {error: new CoinError(409, "PACK_NOT_AVAILABLE", "Unlock the last vibe on its own.")};
        }
      } else if (item.category !== "boost" && w.unlocks[itemId]) {
        return {error: new CoinError(409, "ALREADY_OWNED", "You already own this item.")};
      }

      if (item.max && (w.inventory[itemId] || 0) >= item.max) {
        return {error: new CoinError(409, "MAX_REACHED", `You can hold at most ${item.max}.`)};
      }
      if (item.requiresStreak && w.streak.longest < item.requiresStreak) {
        return {error: new CoinError(403, "STREAK_REQUIRED", `Reach a ${item.requiresStreak}-day Ritzz to unlock this.`)};
      }

      const total = w.bonus + w.earned;
      if (total < price) {
        return {error: new CoinError(402, "INSUFFICIENT_COINS", `You need ${price - total} more coins.`)};
      }

      // Spend bonus coins first, then earned coins
      const fromBonus = Math.min(w.bonus, price);
      w.bonus -= fromBonus;
      w.earned -= price - fromBonus;

      if (item.category === "boost") {
        w.inventory[itemId] = (w.inventory[itemId] || 0) + 1;
      } else {
        unlockIds.forEach((id) => {
          w.unlocks[id] = true;
        });
      }
      if (edition) {
        w.mythicEdition = edition;
      }

      return {value: w, out: {balance: w.bonus + w.earned, price, fromBonus, fromEarned: price - fromBonus, unlocked: unlockIds}};
    });
  } catch (spendErr) {
    if (edition) {
      await releaseEdition();
    }
    throw spendErr;
  }

  await addLedger(uid, [{
    type: "spend", amount: -out.price, item: itemId, itemName: item.name,
    fromBonus: out.fromBonus, fromEarned: out.fromEarned,
  }]);
  return {item: itemId, price: out.price, balance: out.balance, unlocked: item.category === "boost" ? [] : out.unlocked, edition};
};

// ---------------------------------------------------------------------
// Paid posts
// ---------------------------------------------------------------------

// unlocks/{postId}/{uid} is a timestamp once paid, or -startedAt while a payment runs
const UNLOCK_CLAIM_MS = 60 * 1000;

// What the writer and people who paid get to see
const paidView = (paid) => ({content: paid.content, photoUrls: paid.photoUrls || [], video: paid.video || null});

/*
  Pay for a paid post. Returns its full text and photo links.
  The reader is charged in one wallet transaction; the writer is paid with
  increment() in the same write as the unlock record, so the writer's wallet
  is never read.
  Earned coins are spent first. Only the earned part reaches the writer: welcome
  (bonus) coins can be spent here but never move to another account, so new
  throwaway accounts can't pool their welcome coins into one wallet.
*/
const unlockPost = async (uid, postId) => {
  const [priceSnap, paidSnap] = await Promise.all([
    db.ref(`posts/${postId}/price`).get(),
    db.ref(`postPaid/${postId}`).get(),
  ]);
  const price = priceSnap.val();
  const paid = paidSnap.val();
  if (!price || !paid) {
    throw new CoinError(404, "POST_NOT_FOUND", "This post isn't for sale.");
  }
  const view = paidView(paid);
  const author = paid.author;
  if (author === uid) {
    return view;
  }

  const [theyBlocked, iBlocked] = await Promise.all([
    db.ref(`blocks/${author}/${uid}`).get(),
    db.ref(`blocks/${uid}/${author}`).get(),
  ]);
  if (theyBlocked.exists() || iBlocked.exists()) {
    throw new CoinError(403, "BLOCKED", "You can't unlock this post.");
  }

  // Claim the unlock first, so two taps at once can't charge twice
  const now = Date.now();
  const unlockRef = db.ref(`unlocks/${postId}/${uid}`);
  const claim = await unlockRef.transaction((current) => {
    if (current > 0 || (current < 0 && now + current < UNLOCK_CLAIM_MS)) return;
    return -now;
  });
  if (!claim.committed) {
    if (claim.snapshot.val() > 0) return view;
    throw new CoinError(409, "UNLOCK_RUNNING", "Already unlocking. Try again in a moment.");
  }

  let out = null;
  try {
    out = await walletTx(uid, (current) => {
      const w = normalize(current);
      const total = w.bonus + w.earned;
      if (total < price) {
        return {error: new CoinError(402, "INSUFFICIENT_COINS", `You need ${price - total} more coins.`)};
      }
      const fromEarned = Math.min(w.earned, price);
      w.earned -= fromEarned;
      w.bonus -= price - fromEarned;
      return {value: w, out: {balance: w.bonus + w.earned, fromBonus: price - fromEarned}};
    });

    const fromBonus = out.fromBonus;
    const fromEarned = price - fromBonus;

    // Count the sale only while the post still exists. A plain increment() would recreate
    // posts/{postId} as an empty post if the writer deleted it meanwhile (the reader is refunded).
    // (A null first guess is returned unchanged, so the real value is always checked.)
    const counted = await db.ref(`posts/${postId}`).transaction((post) =>
      !post ? post : !post.price ? undefined : {...post, unlocks: (post.unlocks || 0) + 1});
    if (!counted.committed || !counted.snapshot.exists()) {
      throw new CoinError(404, "POST_NOT_FOUND", "This post was deleted.");
    }

    const inc = ServerValue.increment;
    const updates = {
      [`unlocks/${postId}/${uid}`]: now,
      [`coinLedger/${uid}/${db.ref().push().key}`]: {timestamp: now, type: "post_unlock", amount: -price, postId, fromBonus, fromEarned},
    };
    if (fromEarned) {
      updates[`coins/${author}/earned`] = inc(fromEarned);
      updates[`coinLedger/${author}/${db.ref().push().key}`] = {timestamp: now, type: "post_sale", amount: fromEarned, postId};
    }
    await db.ref().update(updates);
  } catch (unlockErr) {
    // Give the coins back and free the claim, so the reader can try again
    if (out) {
      await walletTx(uid, (current) => {
        const w = normalize(current);
        w.bonus += out.fromBonus;
        w.earned += price - out.fromBonus;
        return {value: w, out: null};
      }).catch((refundErr) => console.error("Unlock refund failed:", refundErr));
    }
    await unlockRef.remove().catch(() => {});
    throw unlockErr;
  }

  return {...view, balance: out.balance};
};

// ---------------------------------------------------------------------
// Transfers
// ---------------------------------------------------------------------

const checkReceiver = async (fromUid, toChatId) => {
  const toUid = verifyChatId(toChatId);
  if (!toUid) {
    throw new CoinError(404, "USER_NOT_FOUND", "User not found.");
  }
  if (toUid === fromUid) {
    throw new CoinError(400, "SELF_TRANSFER", "You can't send coins to yourself.");
  }

  const [userSnap, blockedSnap, allowSnap, sentBlock, receivedBlock] = await Promise.all([
    db.ref(`users/${toUid}/userDetail/createdAt`).get(),
    db.ref(`coins/${toUid}/blocked/${fromUid}`).get(),
    db.ref(`coins/${toUid}/settings/allowTransfers`).get(),
    // Blocked in chat, either way round
    db.ref(`blocks/${fromUid}/${toUid}`).get(),
    db.ref(`blocks/${toUid}/${fromUid}`).get(),
  ]);

  if (!userSnap.exists()) {
    throw new CoinError(404, "USER_NOT_FOUND", "User not found.");
  }
  if (blockedSnap.val() === true || allowSnap.val() === false || sentBlock.exists() || receivedBlock.exists()) {
    throw new CoinError(403, "TRANSFERS_DISABLED", "This user is not accepting coins.");
  }
  return toUid;
};

const checkSenderAge = async (fromUid, now) => {
  const snap = await db.ref(`users/${fromUid}/userDetail/createdAt`).get();
  const createdAt = snap.val() || now;
  if (now - createdAt < cfg.TRANSFER_MIN_ACCOUNT_AGE_MS) {
    const days = Math.ceil(cfg.TRANSFER_MIN_ACCOUNT_AGE_MS / cfg.DAY);
    throw new CoinError(403, "ACCOUNT_TOO_NEW", `Your account must be at least ${days} days old to send coins.`);
  }
};

// Show what the receiver would get, without sending anything
const previewTransfer = async (fromUid, toChatId, amount) => {
  const toUid = await checkReceiver(fromUid, toChatId);
  const snap = await db.ref(`coins/${fromUid}`).get();
  const w = normalize(snap.val());
  const n = recentPairCount(w, toUid, Date.now());
  const {rate, cut, receives} = calcCut(amount, n);
  return {amount, cut, receives, cutPercent: Math.round(rate * 100), transferNumber: n + 1, available: w.earned};
};

const createTransfer = async (fromUid, toChatId, amount) => {
  const now = Date.now();
  const today = dayKey(now);

  if (!Number.isInteger(amount) || amount < cfg.TRANSFER_MIN_AMOUNT) {
    throw new CoinError(400, "INVALID_AMOUNT", `You can send at least ${cfg.TRANSFER_MIN_AMOUNT} coins.`);
  }

  const toUid = await checkReceiver(fromUid, toChatId);
  await checkSenderAge(fromUid, now);
  await ensureWallet(fromUid);
  await ensureWallet(toUid);

  const transferId = db.ref("coinTransfers").push().key;
  const expiresAt = now + cfg.TRANSFER_EXPIRY_MS;

  // 1. Take the coins from the sender and hold them
  const out = await walletTx(fromUid, (current) => {
    const w = normalize(current);

    if (w.streak.longest < cfg.TRANSFER_MIN_LONGEST_STREAK) {
      return {error: new CoinError(403, "STREAK_REQUIRED", `Complete a ${cfg.TRANSFER_MIN_LONGEST_STREAK}-day Ritzz to unlock transfers.`)};
    }
    if (Object.keys(w.outgoing).length >= cfg.TRANSFER_MAX_PENDING) {
      return {error: new CoinError(429, "TOO_MANY_PENDING", `You can have at most ${cfg.TRANSFER_MAX_PENDING} pending transfers.`)};
    }

    const daily = freshDaily(w, today);
    if (daily.sent + amount > cfg.TRANSFER_DAILY_SEND_LIMIT) {
      const left = Math.max(0, cfg.TRANSFER_DAILY_SEND_LIMIT - daily.sent);
      return {error: new CoinError(429, "DAILY_SEND_LIMIT", `You can send ${left} more coins today.`)};
    }
    if (w.earned < amount) {
      return {error: new CoinError(402, "INSUFFICIENT_COINS", `You have ${w.earned} transferable coins. Welcome bonus coins can't be sent.`)};
    }

    const previous = recentPairCount(w, toUid, now);
    const {rate, cut, receives} = calcCut(amount, previous);

    w.earned -= amount;
    daily.sent += amount;
    w.outgoing[transferId] = {to: toUid, toChatId, amount, cut, receives, createdAt: now, expiresAt};
    w.pairs[toUid] = w.pairs[toUid] || {};
    w.pairs[toUid][transferId] = now;

    return {value: w, out: {cut, receives, cutPercent: Math.round(rate * 100), transferNumber: previous + 1}};
  });

  const fromChatId = signChatId(fromUid);
  const record = {from: fromUid, to: toUid, amount, cut: out.cut, receives: out.receives, status: "pending", createdAt: now, expiresAt};

  // 2. Put it in the receiver's inbox
  try {
    await db.ref().update({
      [`coins/${toUid}/incoming/${transferId}`]: {
        from: fromUid, fromChatId, amount, cut: out.cut, receives: out.receives,
        status: "pending", createdAt: now, expiresAt,
      },
      [`coinTransfers/${transferId}`]: record,
      [`pendingTransfers/${transferId}`]: expiresAt,
      // Shown inside the chat between the two people
      [`coinChat/${fromUid}/${toUid}/${transferId}`]: {
        dir: "out", amount, cut: out.cut, receives: out.receives, status: "pending", createdAt: now, expiresAt,
      },
      [`coinChat/${toUid}/${fromUid}/${transferId}`]: {
        dir: "in", amount: out.receives, status: "pending", createdAt: now, expiresAt,
      },
    });
  } catch (inboxErr) {
    console.error("Transfer inbox write failed, refunding:", inboxErr);
    await settleSender(fromUid, transferId, "failed");
    throw new CoinError(500, "TRANSFER_FAILED", "Transfer failed. Your coins were returned.");
  }

  await addLedger(fromUid, [{type: "transfer_out", amount: -amount, balance: "earned", transferId, toChatId, status: "pending"}]);

  await notify({
    eventId: `coinTransfer_${transferId}`,
    userId: toUid,
    actorId: fromUid,
    type: "coinTransfer",
    chatId: fromChatId,
    amount: out.receives,
    transferId,
  });

  return {transferId, amount, cut: out.cut, receives: out.receives, cutPercent: out.cutPercent, transferNumber: out.transferNumber, expiresAt};
};

/*
  Close the sender's side of a transfer. Removes the held transfer and, unless
  it was accepted, gives the full amount back. Safe to call more than once.
*/
const settleSender = async (fromUid, transferId, status) => {
  const out = await walletTx(fromUid, (current) => {
    if (!current) {
      // Sender's account was deleted; nothing to settle
      return {value: null, out: {settled: false}};
    }
    const w = normalize(current);
    const held = w.outgoing[transferId];
    if (!held) {
      return {value: current, out: {settled: false}};
    }

    delete w.outgoing[transferId];
    let refund = 0;
    if (status !== "accepted") {
      refund = held.amount;
      w.earned += refund;
      // A transfer that never went through doesn't raise the next cut
      if (w.pairs[held.to]) {
        delete w.pairs[held.to][transferId];
      }
    }
    return {value: w, out: {settled: true, refund}};
  });

  if (out.refund) {
    await addLedger(fromUid, [{type: "transfer_refund", amount: out.refund, balance: "earned", transferId, reason: status}]);
  }
  return out;
};

// Last step: remove from inbox / pending list and record the outcome
const finalizeTransfer = async (toUid, transferId, status) => {
  const result = await db.ref(`coinTransfers/${transferId}`).transaction((current) => {
    if (current && current.status === "pending") {
      current.status = status;
      current.settledAt = Date.now();
    }
    return current;
  });

  const updates = {
    [`coins/${toUid}/incoming/${transferId}`]: null,
    [`pendingTransfers/${transferId}`]: null,
  };

  // Update the chat view for both people (skipped if either account was deleted)
  const record = result.snapshot && result.snapshot.val();
  if (record && record.status !== "pending") {
    const [outSnap, inSnap] = await Promise.all([
      db.ref(`coinChat/${record.from}/${record.to}/${transferId}`).get(),
      db.ref(`coinChat/${record.to}/${record.from}/${transferId}`).get(),
    ]);
    if (outSnap.exists()) updates[`coinChat/${record.from}/${record.to}/${transferId}/status`] = record.status;
    if (inSnap.exists()) updates[`coinChat/${record.to}/${record.from}/${transferId}/status`] = record.status;
  }

  await db.ref().update(updates);
};

/*
  Close the receiver's side with the given outcome (accept / decline / block /
  expire / cancel). Returns the resulting status.
*/
const closeIncoming = async (toUid, transferId, action, now) => {
  return walletTx(toUid, (current) => {
    if (!current) {
      // Receiver's account was deleted
      return {value: null, out: {status: "expired", missing: true}};
    }
    const w = normalize(current);
    const t = w.incoming[transferId];

    if (!t) {
      return {value: current, out: {status: "expired", missing: true}};
    }
    if (t.status !== "pending") {
      // Already decided earlier; finish settling with that outcome
      return {value: current, out: {status: t.status, from: t.from, receives: t.receives}};
    }

    if (now > t.expiresAt && action === "accept") {
      t.status = "expired";
      return {value: w, out: {status: "expired", from: t.from, receives: t.receives}};
    }

    if (action === "accept") {
      const daily = freshDaily(w, dayKey(now));
      if (daily.received + t.receives > cfg.TRANSFER_DAILY_RECEIVE_LIMIT) {
        return {error: new CoinError(429, "DAILY_RECEIVE_LIMIT", "You've reached today's receive limit. Try again tomorrow.")};
      }
      daily.received += t.receives;
      w.earned += t.receives;
      t.status = "accepted";
    } else if (action === "decline" || action === "block") {
      t.status = "declined";
      if (action === "block") {
        w.blocked[t.from] = true;
      }
    } else if (action === "cancel") {
      t.status = "cancelled";
    } else {
      t.status = "expired";
    }

    return {value: w, out: {status: t.status, from: t.from, receives: t.receives, newlyClosed: true}};
  });
};

// Receiver accepts / declines / blocks
const respondToTransfer = async (uid, transferId, action) => {
  const now = Date.now();
  const recSnap = await db.ref(`coinTransfers/${transferId}`).get();
  const record = recSnap.val();
  if (!record || record.to !== uid) {
    throw new CoinError(404, "TRANSFER_NOT_FOUND", "Transfer not found.");
  }

  const out = await closeIncoming(uid, transferId, action, now);
  if (out.missing) {
    throw new CoinError(404, "TRANSFER_NOT_FOUND", "Transfer not found.");
  }

  await settleSender(record.from, transferId, out.status);
  await finalizeTransfer(uid, transferId, out.status);

  if (out.newlyClosed && out.status === "accepted") {
    await addLedger(uid, [{type: "transfer_in", amount: out.receives, balance: "earned", transferId, fromChatId: signChatId(record.from)}]);
  }

  if (out.status === "expired") {
    throw new CoinError(410, "TRANSFER_EXPIRED", "This transfer has expired.");
  }
  return {transferId, status: out.status, received: out.status === "accepted" ? out.receives : 0};
};

// Sender cancels a pending transfer
const cancelTransfer = async (uid, transferId) => {
  const recSnap = await db.ref(`coinTransfers/${transferId}`).get();
  const record = recSnap.val();
  if (!record || record.from !== uid) {
    throw new CoinError(404, "TRANSFER_NOT_FOUND", "Transfer not found.");
  }

  const out = await closeIncoming(record.to, transferId, "cancel", Date.now());
  // If the receiver was deleted, the transfer is simply refunded
  const status = out.missing ? "cancelled" : out.status;
  await settleSender(uid, transferId, status);
  await finalizeTransfer(record.to, transferId, status);

  if (status === "accepted") {
    throw new CoinError(409, "ALREADY_ACCEPTED", "This transfer was already accepted.");
  }
  return {transferId, status, refunded: status !== "accepted" ? record.amount : 0};
};

// Called by the scheduler: expire old pending transfers and refund senders
const expireTransfers = async (batchSize = 100) => {
  const now = Date.now();
  const snap = await db.ref("pendingTransfers").orderByValue().endAt(now).limitToFirst(batchSize).get();
  const ids = [];
  snap.forEach((child) => {
    ids.push(child.key);
  });

  let done = 0;
  for (const transferId of ids) {
    try {
      const record = (await db.ref(`coinTransfers/${transferId}`).get()).val();
      if (!record) {
        await db.ref(`pendingTransfers/${transferId}`).remove();
        continue;
      }
      const out = await closeIncoming(record.to, transferId, "expire", now);
      await settleSender(record.from, transferId, out.status);
      await finalizeTransfer(record.to, transferId, out.status);
      if (out.newlyClosed && out.status === "accepted") {
        await addLedger(record.to, [{type: "transfer_in", amount: out.receives, balance: "earned", transferId}]);
      }
      done++;
    } catch (expireErr) {
      console.error(`Failed to expire transfer ${transferId}:`, expireErr);
    }
  }
  return done;
};

// ---------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------

// Coin transfers between this user and the person in a chat, oldest first
const getChatTransfers = async (uid, otherChatId) => {
  const otherUid = verifyChatId(otherChatId);
  if (!otherUid) {
    throw new CoinError(404, "USER_NOT_FOUND", "User not found.");
  }
  const snap = await db.ref(`coinChat/${uid}/${otherUid}`).orderByChild("createdAt").limitToLast(30).get();
  const now = Date.now();
  const items = [];
  snap.forEach((child) => {
    const t = child.val();
    // A pending transfer past its deadline is about to be expired by the scheduler
    const status = t.status === "pending" && t.expiresAt < now ? "expired" : t.status;
    items.push({id: child.key, ...t, status});
  });
  return items;
};

const setAllowTransfers = async (uid, allow) => {
  await ensureWallet(uid);
  await db.ref(`coins/${uid}/settings/allowTransfers`).set(allow);
  return {allowTransfers: allow};
};

const unblockSender = async (uid, chatId) => {
  const otherUid = verifyChatId(chatId);
  if (!otherUid) {
    throw new CoinError(404, "USER_NOT_FOUND", "User not found.");
  }
  await db.ref(`coins/${uid}/blocked/${otherUid}`).remove();
  return {unblocked: true};
};

// ---------------------------------------------------------------------
// Streak reminders: users who posted yesterday but not yet today
// ---------------------------------------------------------------------

const sendStreakReminders = async () => {
  const now = Date.now();
  const today = dayKey(now);
  const yesterday = dayKey(now - cfg.DAY);

  const snap = await db.ref("coins").orderByChild("streak/lastDay").equalTo(yesterday).get();
  const jobs = [];
  // Everyone who posted yesterday, a 1-day Ritzz too, loses it at midnight without a post today
  snap.forEach((child) => {
    jobs.push(notify({
      eventId: `streakReminder_${today}`,
      userId: child.key,
      type: "streakReminder",
      streak: child.val().streak.current,
    }));
  });
  await Promise.all(jobs);
  return jobs.length;
};

// ---------------------------------------------------------------------
// Echo rematch
//
// The first ECHO_REMATCH_FREE_PER_DAY rematches each day are free, then each
// costs ECHO_REMATCH_PRICE. The charge is kept on the wallet under
// rematches/{rematchId} until matching finishes:
//   success -> the record is removed (coins stay spent)
//   failure -> coins (or the free rematch) are given back
// If the matching task dies without reporting, the hourly job refunds it.
// ---------------------------------------------------------------------

const rematchError = (status, code, message) => new CoinError(status, code, message);

// Take a free rematch or the coins for one
const chargeRematch = async (uid, rematchId, echoId, now) => {
  await ensureWallet(uid);
  const today = dayKey(now);

  // Written first so the hourly job can always find a charge that got stuck
  await db.ref(`pendingRematches/${rematchId}`).set({uid, echoId, at: now});

  let out;
  try {
    out = await walletTx(uid, (current) => {
      const w = normalize(current);
      const daily = freshDaily(w, today);
      let charge;

      if (daily.rematches < cfg.ECHO_REMATCH_FREE_PER_DAY) {
        daily.rematches++;
        charge = {free: true, day: today, fromBonus: 0, fromEarned: 0};
      } else {
        const price = cfg.ECHO_REMATCH_PRICE;
        const total = w.bonus + w.earned;
        if (total < price) {
          return {error: rematchError(402, "INSUFFICIENT_COINS",
              `A rematch costs ${price} coins. You need ${price - total} more.`)};
        }
        const fromBonus = Math.min(w.bonus, price);
        w.bonus -= fromBonus;
        w.earned -= price - fromBonus;
        charge = {free: false, day: today, fromBonus, fromEarned: price - fromBonus};
      }

      w.rematches[rematchId] = {...charge, echoId, at: now};
      return {value: w, out: {
        charge,
        balance: w.bonus + w.earned,
        freeLeft: Math.max(0, cfg.ECHO_REMATCH_FREE_PER_DAY - daily.rematches),
      }};
    });
  } catch (chargeErr) {
    await db.ref(`pendingRematches/${rematchId}`).remove();
    throw chargeErr;
  }

  if (!out.charge.free) {
    await addLedger(uid, [{
      type: "echo_rematch", amount: -cfg.ECHO_REMATCH_PRICE, echoId,
      fromBonus: out.charge.fromBonus, fromEarned: out.charge.fromEarned,
    }]);
  }
  return out;
};

// Matching finished. success=false gives the coins / free rematch back.
// Safe to call more than once: only the first call does anything.
const settleRematch = async (uid, rematchId, success) => {
  if (!uid || !rematchId) {
    return null;
  }
  const now = Date.now();
  const out = await walletTx(uid, (current) => {
    if (!current) {
      return {value: current, out: null};
    }
    const w = normalize(current);
    const charge = w.rematches[rematchId];
    if (!charge) {
      return {value: current, out: null};
    }
    delete w.rematches[rematchId];

    let refunded = 0;
    if (!success) {
      if (charge.free) {
        const daily = freshDaily(w, dayKey(now));
        if (charge.day === daily.day && daily.rematches > 0) {
          daily.rematches--;
        }
      } else {
        w.bonus += charge.fromBonus || 0;
        w.earned += charge.fromEarned || 0;
        refunded = (charge.fromBonus || 0) + (charge.fromEarned || 0);
      }
    }
    return {value: w, out: {charge, refunded}};
  });

  await db.ref(`pendingRematches/${rematchId}`).remove();

  if (out && out.refunded) {
    await addLedger(uid, [{
      type: "echo_rematch_refund", amount: out.refunded, echoId: out.charge.echoId,
      fromBonus: out.charge.fromBonus || 0, fromEarned: out.charge.fromEarned || 0,
    }]);
  }
  return out;
};

// Put an echo back the way it was if the rematch never started
const unlockEcho = async (uid, echoId, rematchId, status) => {
  await db.ref(`echoes/${uid}/${echoId}`).transaction((current) => {
    if (!current || current.rematchId !== rematchId) {
      return current;
    }
    return {...current, status, rematchId: null, processingSince: null};
  });
};

/*
  Start a rematch of one of the user's echoes.
  enqueue(payload) sends the matching task. Returns what the button needs.
*/
const startEchoRematch = async (uid, echoId, enqueue) => {
  const now = Date.now();
  const rematchId = db.ref().push().key;

  // 1. Lock the echo so a double tap can't start (or pay for) two rematches
  let lockError = null;
  let previous = null;
  const lock = await db.ref(`echoes/${uid}/${echoId}`).transaction((current) => {
    lockError = null;
    previous = null;
    if (!current) {
      return current;
    }
    if (!current.echo) {
      lockError = rematchError(400, "ECHO_EMPTY", "Echo content is missing!");
      return current;
    }
    if (current.status === "blocked") {
      lockError = rematchError(403, "ECHO_NOT_SHARED", "This echo isn't shared, so it can't be matched.");
      return current;
    }
    const since = current.processingSince || current.timestamp || 0;
    if (current.status === "processing" && now - since < cfg.ECHO_REMATCH_STALE_MS) {
      lockError = rematchError(409, "ALREADY_MATCHING", "This echo is still matching. Check back in a moment.");
      return current;
    }
    previous = current.status || "completed";
    return {...current, status: "processing", processingSince: now, rematchId};
  });

  if (lockError) {
    throw lockError;
  }
  if (!lock.committed || !lock.snapshot.exists()) {
    throw rematchError(404, "ECHO_NOT_FOUND", "Echo not found!");
  }
  const echo = lock.snapshot.val().echo;

  // 2. Take a free rematch or the coins
  let charged;
  try {
    charged = await chargeRematch(uid, rematchId, echoId, now);
  } catch (chargeErr) {
    await unlockEcho(uid, echoId, rematchId, previous);
    throw chargeErr;
  }

  // 3. Start matching
  const matchRef = db.ref(`echoMatches/${uid}/${echoId}`);
  const previousMatch = (await matchRef.child("status").get()).val();
  try {
    await matchRef.update({status: "processing"});
    await enqueue({userId: uid, echoId, echo, rematchId});
  } catch (startErr) {
    console.error("Echo rematch could not start:", startErr);
    await settleRematch(uid, rematchId, false);
    await unlockEcho(uid, echoId, rematchId, previous);
    if (previousMatch) {
      await matchRef.update({status: previousMatch});
    }
    throw rematchError(503, "REMATCH_NOT_STARTED",
        charged.charge.free ? "Couldn't start matching. Please try again." :
          "Couldn't start matching. Your coins are back in your wallet.");
  }

  return {
    status: "processing",
    free: charged.charge.free,
    price: charged.charge.free ? 0 : cfg.ECHO_REMATCH_PRICE,
    balance: charged.balance,
    freeLeft: charged.freeLeft,
  };
};

// Refund rematches whose matching task never reported back
const refundStaleRematches = async (limit = 100) => {
  const cutoff = Date.now() - cfg.ECHO_REMATCH_STALE_MS;
  const snap = await db.ref("pendingRematches").orderByChild("at").endAt(cutoff).limitToFirst(limit).get();
  const jobs = [];
  snap.forEach((child) => {
    const {uid, echoId} = child.val() || {};
    const rematchId = child.key;
    jobs.push((async () => {
      try {
        if (!uid) {
          await child.ref.remove();
          return;
        }
        await settleRematch(uid, rematchId, false);
        if (echoId) {
          await db.ref(`echoes/${uid}/${echoId}`).transaction((current) => {
            if (!current || current.rematchId !== rematchId || current.status !== "processing") {
              return current;
            }
            return {...current, status: "failed", rematchId: null, processingSince: null};
          });
          const matchStatus = db.ref(`echoMatches/${uid}/${echoId}/status`);
          if ((await matchStatus.get()).val() === "processing") {
            await matchStatus.set("failed");
          }
        }
      } catch (staleErr) {
        console.error(`Stale rematch refund failed: ${rematchId}`, staleErr);
      }
    })());
  });
  await Promise.all(jobs);
  return jobs.length;
};

// ---------------------------------------------------------------------
// New chats
//
// The first message between two people "opens" the pair. After that both
// can message each other for free, forever. Opening costs the starter one of
// CHAT_START_FREE_PER_DAY free starts, then CHAT_START_PRICE coins. A paid
// start the other person never replies to is refunded by the hourly job.
//
// Load: an open pair is remembered in memory, so ordinary messages in an
// existing chat cost no extra database reads at all.
// ---------------------------------------------------------------------

const openPairs = new Set();
const OPEN_CACHE_MAX = 20000;
const rememberOpen = (uid, otherUid) => {
  if (openPairs.size >= OPEN_CACHE_MAX) {
    openPairs.clear();
  }
  openPairs.add(`${uid}_${otherUid}`);
};

// true = open, a string = open but a paid start waits for uid's reply, false = not open
const readChatOpen = async (uid, otherUid) => {
  if (openPairs.has(`${uid}_${otherUid}`)) {
    return true;
  }
  const val = (await db.ref(`chatOpen/${uid}/${otherUid}`).get()).val();
  if (val === true) {
    rememberOpen(uid, otherUid);
    return true;
  }
  if (typeof val === "string") {
    return val;
  }

  // Conversations from before this feature stay free (checked once per pair)
  const [mine, theirs] = await Promise.all([
    db.ref(`chats/${uid}/${otherUid}/timestamp`).get(),
    db.ref(`chats/${otherUid}/${uid}/timestamp`).get(),
  ]);
  if (mine.exists() || theirs.exists()) {
    await db.ref().update({[`chatOpen/${uid}/${otherUid}`]: true, [`chatOpen/${otherUid}/${uid}`]: true});
    rememberOpen(uid, otherUid);
    return true;
  }
  return false;
};

// Remove a pending paid start; returns what was there (only one caller gets it)
const claimChatStart = async (startId) => {
  let claimed = null;
  await db.ref(`pendingChatStarts/${startId}`).transaction((current) => {
    claimed = current;
    return null;
  });
  return claimed;
};

const refundCoins = async (uid, fromBonus, fromEarned) => walletTx(uid, (current) => {
  if (!current) {
    return {value: current, out: false};
  }
  const w = normalize(current);
  w.bonus += fromBonus || 0;
  w.earned += fromEarned || 0;
  return {value: w, out: true};
});

// Take a free start or the coins for one
const startChat = async (from, to) => {
  await ensureWallet(from);
  const now = Date.now();
  const today = dayKey(now);

  const out = await walletTx(from, (current) => {
    const w = normalize(current);
    const daily = freshDaily(w, today);

    // Two first messages sent at the same moment: charge only once
    w.recentStarts = w.recentStarts || {};
    Object.keys(w.recentStarts).forEach((id) => {
      if (now - w.recentStarts[id] > 60 * 1000) delete w.recentStarts[id];
    });
    if (w.recentStarts[to]) {
      return {value: w, out: {free: true, again: true}};
    }
    w.recentStarts[to] = now;

    if (daily.chats < cfg.CHAT_START_FREE_PER_DAY) {
      daily.chats++;
      return {value: w, out: {free: true, freeLeft: cfg.CHAT_START_FREE_PER_DAY - daily.chats}};
    }
    const price = cfg.CHAT_START_PRICE;
    const total = w.bonus + w.earned;
    if (total < price) {
      delete w.recentStarts[to];
      return {error: new CoinError(402, "CHAT_LOCKED",
          `You've used your ${cfg.CHAT_START_FREE_PER_DAY} free new chats today. ` +
          `Starting another costs ${price} coins. You need ${price - total} more.`)};
    }
    const fromBonus = Math.min(w.bonus, price);
    w.bonus -= fromBonus;
    w.earned -= price - fromBonus;
    return {value: w, out: {free: false, fromBonus, fromEarned: price - fromBonus, balance: w.bonus + w.earned, freeLeft: 0}};
  });

  if (out.again) {
    return {started: true, free: true};
  }

  const startId = db.ref().push().key;
  const updates = {[`chatOpen/${from}/${to}`]: true};
  if (out.free) {
    updates[`chatOpen/${to}/${from}`] = true;
  } else {
    updates[`chatOpen/${to}/${from}`] = startId;
    updates[`pendingChatStarts/${startId}`] = {from, to, at: now, fromBonus: out.fromBonus, fromEarned: out.fromEarned};
  }

  try {
    await db.ref().update(updates);
  } catch (openErr) {
    if (!out.free) {
      await refundCoins(from, out.fromBonus, out.fromEarned);
    }
    throw openErr;
  }
  rememberOpen(from, to);

  if (!out.free) {
    await addLedger(from, [{
      type: "chat_start", amount: -cfg.CHAT_START_PRICE,
      fromBonus: out.fromBonus, fromEarned: out.fromEarned,
    }]);
  }
  return {started: true, free: out.free, price: out.free ? 0 : cfg.CHAT_START_PRICE, freeLeft: out.freeLeft};
};

/*
  Call before saving any message from `from` to `to`.
  Free for open pairs; opens (and charges for) new ones; throws CHAT_LOCKED
  when a new chat can't be paid for.
*/
const allowChatMessage = async (from, to) => {
  const open = await readChatOpen(from, to);
  if (open === true) {
    return {started: false};
  }
  if (typeof open === "string") {
    // First reply to a paid start: the starter keeps paying nothing more, no refund due
    await claimChatStart(open);
    await db.ref(`chatOpen/${from}/${to}`).set(true);
    rememberOpen(from, to);
    return {started: false};
  }
  return startChat(from, to);
};

// For the chat screen: is this conversation already open?
const isChatOpen = async (uid, otherChatId) => {
  const otherUid = verifyChatId(otherChatId);
  if (!otherUid || otherUid === uid) {
    return true;
  }
  return (await readChatOpen(uid, otherUid)) !== false;
};

// Hourly: refund paid starts nobody replied to
const expireChatStarts = async (limit = 100) => {
  const cutoff = Date.now() - cfg.CHAT_START_REFUND_MS;
  const snap = await db.ref("pendingChatStarts").orderByChild("at").endAt(cutoff).limitToFirst(limit).get();
  const ids = [];
  snap.forEach((child) => {
    ids.push(child.key);
  });

  let refunded = 0;
  await Promise.all(ids.map(async (startId) => {
    try {
      const start = await claimChatStart(startId);
      if (!start) {
        return;
      }
      // The chat stays open; the other person can still reply for free
      await db.ref(`chatOpen/${start.to}/${start.from}`).transaction((current) => (current === startId ? true : current));
      if (await refundCoins(start.from, start.fromBonus, start.fromEarned)) {
        refunded++;
        await addLedger(start.from, [{
          type: "chat_start_refund", amount: (start.fromBonus || 0) + (start.fromEarned || 0),
          fromBonus: start.fromBonus || 0, fromEarned: start.fromEarned || 0,
        }]);
      }
    } catch (expireErr) {
      console.error(`Chat start refund failed: ${startId}`, expireErr);
    }
  }));
  return refunded;
};

// ---------------------------------------------------------------------
// Account recovery reward (once per account)
// ---------------------------------------------------------------------

const grantRecoveryReward = async (uid) => {
  await ensureWallet(uid);
  const out = await walletTx(uid, (current) => {
    const w = normalize(current);
    w.rewards = w.rewards || {};
    if (w.rewards.recovery) {
      return {value: w, out: {granted: 0, balance: w.bonus + w.earned}};
    }
    w.rewards.recovery = Date.now();
    w.earned += cfg.RECOVERY_REWARD;
    return {value: w, out: {granted: cfg.RECOVERY_REWARD, balance: w.bonus + w.earned}};
  });
  if (out.granted) {
    await addLedger(uid, [{type: "recovery_reward", amount: out.granted}]);
  }
  return out;
};

// ---------------------------------------------------------------------
// Invites
//
// A friend who joins with someone's code gets INVITE_FRIEND_BONUS bonus coins.
// The inviter gets INVITE_REWARD bonus coins once the friend's Ritzz reaches
// INVITE_REWARD_STREAK days, at most INVITE_MONTHLY_LIMIT times a month.
// Neither side ever learns the other's account.
// ---------------------------------------------------------------------

const INVITE_CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const INVITE_CODE = /^[A-Z2-9]{6}$/;

const cleanInviteCode = (raw) => {
  const code = typeof raw === "string" ? raw.trim().toUpperCase() : "";
  return INVITE_CODE.test(code) ? code : null;
};

const randomInviteCode = () => Array.from({length: 6},
    () => INVITE_CODE_CHARS[crypto.randomInt(INVITE_CODE_CHARS.length)]).join("");

// The user's code, made on first use
const getInviteCode = async (uid) => {
  const existing = (await db.ref(`invites/${uid}/code`).get()).val();
  if (existing) {
    return existing;
  }
  for (let i = 0; i < 5; i++) {
    const code = randomInviteCode();
    const claim = await db.ref(`inviteCodes/${code}`).transaction((owner) => (owner ? undefined : uid));
    if (claim.committed) {
      await db.ref(`invites/${uid}/code`).set(code);
      return code;
    }
  }
  throw new CoinError(503, "INVITE_CODE_BUSY", "Please try again.");
};

const inviteMonth = (now) => dayKey(now).slice(0, 7);

// What the invite page shows
const getInvites = async (uid) => {
  const now = Date.now();
  const [code, earnedSnap, friendsSnap, w] = await Promise.all([
    getInviteCode(uid),
    db.ref(`invites/${uid}/earned`).get(),
    db.ref(`invites/${uid}/friends`).orderByChild("joinedAt").limitToLast(50).get(),
    readWallet(uid),
  ]);

  const friends = [];
  friendsSnap.forEach((child) => {
    const f = child.val();
    friends.push({
      id: child.key,
      joinedAt: f.joinedAt,
      days: f.days || 0,
      rewarded: f.reward || 0,
      capped: f.capped === true,
    });
  });

  const used = w.inviteRewards && w.inviteRewards.month === inviteMonth(now) ? w.inviteRewards.count : 0;
  return {
    code,
    earned: earnedSnap.val() || 0,
    friends: friends.reverse(),
    rewardsUsed: used,
    monthlyLimit: cfg.INVITE_MONTHLY_LIMIT,
    welcomeBonus: cfg.WELCOME_BONUS,
    friendBonus: cfg.INVITE_FRIEND_BONUS,
    reward: cfg.INVITE_REWARD,
    rewardStreak: cfg.INVITE_REWARD_STREAK,
  };
};

// For the page an invite link opens (no login): is the code real, and what a new user gets
const getInviteOffer = async (rawCode) => {
  const code = cleanInviteCode(rawCode);
  const valid = !!code && (await db.ref(`inviteCodes/${code}`).get()).exists();
  return {valid, welcomeBonus: cfg.WELCOME_BONUS, friendBonus: valid ? cfg.INVITE_FRIEND_BONUS : 0};
};

/*
  Called once when a new account is made with an invite code.
  Skipped for an unknown code, your own code, or the inviter's own device.
*/
const acceptInvite = async (uid, rawCode, deviceFingerprint) => {
  const code = cleanInviteCode(rawCode);
  if (!code) {
    return {applied: false};
  }
  const inviter = (await db.ref(`inviteCodes/${code}`).get()).val();
  if (!inviter || inviter === uid) {
    return {applied: false};
  }
  if (deviceFingerprint) {
    const inviterDevice = (await db.ref(`users/${inviter}/userDetail/deviceFingerprint`).get()).val();
    if (inviterDevice === deviceFingerprint) {
      return {applied: false};
    }
  }

  await ensureWallet(uid);
  const key = db.ref(`invites/${inviter}/friends`).push().key;
  const out = await walletTx(uid, (current) => {
    const w = normalize(current);
    if (w.invitedBy) {
      return {value: w, out: {applied: false}};
    }
    w.invitedBy = {uid: inviter, key};
    w.bonus += cfg.INVITE_FRIEND_BONUS;
    return {value: w, out: {applied: true, bonus: cfg.INVITE_FRIEND_BONUS}};
  });

  if (out.applied) {
    await Promise.all([
      db.ref(`invites/${inviter}/friends/${key}`).set({joinedAt: Date.now(), days: 0}),
      addLedger(uid, [{type: "invite_bonus", amount: out.bonus, balance: "bonus"}]),
    ]);
  }
  return out;
};

// An invited friend's Ritzz grew: update the inviter's list, and pay the reward once
const trackInvite = async ({uid, key, days, reward}) => {
  const friendRef = db.ref(`invites/${uid}/friends/${key}`);
  if (!reward) {
    await friendRef.update({days});
    return;
  }

  await ensureWallet(uid);
  const now = Date.now();
  const month = inviteMonth(now);
  const out = await walletTx(uid, (current) => {
    const w = normalize(current);
    const used = w.inviteRewards && w.inviteRewards.month === month ? w.inviteRewards.count : 0;
    if (used >= cfg.INVITE_MONTHLY_LIMIT) {
      return {value: w, out: {granted: 0}};
    }
    w.inviteRewards = {month, count: used + 1};
    w.bonus += cfg.INVITE_REWARD;
    w.inviteUnseen = (w.inviteUnseen || 0) + cfg.INVITE_REWARD;
    return {value: w, out: {granted: cfg.INVITE_REWARD}};
  });

  if (!out.granted) {
    await friendRef.update({days, capped: true});
    return;
  }
  await Promise.all([
    friendRef.update({days, reward: out.granted, rewardedAt: now}),
    db.ref(`invites/${uid}/earned`).set(ServerValue.increment(out.granted)),
    addLedger(uid, [{type: "invite_reward", amount: out.granted, balance: "bonus"}]),
    notify({eventId: `inviteReward_${key}`, userId: uid, type: "inviteReward", amount: out.granted}),
  ]);
};

// The reward popup was shown
const clearInviteReward = async (uid) => {
  await db.ref(`coins/${uid}/inviteUnseen`).remove();
  return {cleared: true};
};

module.exports = {
  CoinError,
  dayKey,
  calcCut,
  milestoneReward,
  ensureWallet,
  getWallet,
  getHistory,
  recordDailyPost,
  getShop,
  getUnlocks,
  ownsUnlock,
  spend,
  unlockPost,
  paidView,
  previewTransfer,
  createTransfer,
  respondToTransfer,
  cancelTransfer,
  expireTransfers,
  setAllowTransfers,
  getChatTransfers,
  unblockSender,
  sendStreakReminders,
  startEchoRematch,
  settleRematch,
  refundStaleRematches,
  allowChatMessage,
  isChatOpen,
  expireChatStarts,
  grantRecoveryReward,
  getInvites,
  getInviteOffer,
  acceptInvite,
  clearInviteReward,
};
