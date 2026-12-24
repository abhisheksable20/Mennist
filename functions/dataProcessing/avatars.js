const admin = require("firebase-admin");
const crypto = require("crypto");
const {DEFAULT_AVATAR, validateAvatar, avatarTier} = require("../validators/avatarValidator");

const db = admin.database();

// Stable per-user seed for the Mythic avatar look (never reveals the user id)
const mythicSeed = (userId) => crypto
    .createHmac("sha256", process.env.JWT_SECRET_KEY)
    .update(`mythic:${userId}`)
    .digest("hex")
    .slice(0, 16);

// Add tier, and the Mythic seed/edition, to an avatar that is being sent out
const withPremiumInfo = async (userId, result) => {
  const avatar = {...result.avatar};
  avatar.tier = avatarTier(result.premiumItems);
  if (avatar.set === "mythic") {
    avatar.mythicSeed = mythicSeed(userId);
    const edition = (await db.ref(`coins/${userId}/mythicEdition`).get()).val();
    avatar.mythicEdition = edition || null;
  }
  return avatar;
};

// The avatar everyone sees for a user. Nothing saved, or no longer valid: the default one.
const avatarOf = async (userId) => {
  const snapshot = await db.ref(`users/${userId}/userDetail/avatar`).get();
  const result = snapshot.exists() ? validateAvatar(snapshot.val()) : null;
  return result && result.valid ? withPremiumInfo(userId, result) : {...DEFAULT_AVATAR};
};

module.exports = {withPremiumInfo, avatarOf};
