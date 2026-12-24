import * as limits from "../config/postLimits";
import posts from "../../../functions/config/posts";
import replies from "../../../functions/config/replies";

test("the composer uses the server's limits", () => {
  expect(limits).toMatchObject({
    MAX_TITLE: posts.MAX_TITLE,
    MAX_TEXT: posts.MAX_TEXT,
    MAX_REPLY: replies.MAX_CHARS,
    MAX_PHOTOS: posts.MAX_PHOTOS,
    MAX_PHOTO_MB: posts.RAW_MAX_BYTES / limits.MB,
    MAX_VIDEO_MB: posts.video.MAX_BYTES / limits.MB,
    MAX_VIDEO_SECONDS: posts.video.MAX_SECONDS,
  });
});
