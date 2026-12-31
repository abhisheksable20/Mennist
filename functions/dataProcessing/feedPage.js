const admin = require("firebase-admin");
const {postFetching} = require("./postsProcessing");

const PAGE_SIZE = 10;
const KEEP_MS = 20 * 1000;

// The newest page of the home feed is the same for everyone, so one read serves
// everybody for KEEP_MS. {until, page: a promise, so requests at the same time share one read}
let newest = null;

const forgetNewestPage = () => {
  newest = null;
};

const readPage = (endAt) => postFetching(admin.database().ref("posts"), endAt, PAGE_SIZE);

const newestPage = (now) => {
  if (!newest || newest.until < now) {
    const entry = {until: now + KEEP_MS, page: readPage(now)};
    newest = entry;
    // A failed read isn't kept
    entry.page.catch(() => {
      if (newest === entry) newest = null;
    });
  }
  return newest.page;
};

// fresh: the reader just posted and must see it
const feedPage = async (endAt, fresh) => {
  if (fresh) forgetNewestPage();
  const now = Date.now();
  if (endAt > now - 60 * 1000) {
    const page = await newestPage(now);
    // An older page can also start within the last minute: only a cursor at or after the newest post is page one
    if (!page.postsData.length || endAt >= page.postsData[0].timestamp) return page;
  }
  return readPage(endAt);
};

module.exports = {feedPage, forgetNewestPage};
