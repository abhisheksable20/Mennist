const {Joi} = require("express-validation");
const {PAID_POST_PRICES} = require("../config/coins");
const {MAX_PHOTOS, PHOTO_MAX_BYTES} = require("../config/posts");

const postValidation = {
  body: Joi.object({
    title: Joi.string().min(3).max(70).required(),
    content: Joi.string().min(3).max(2000).required(),
    price: Joi.number().valid(...PAID_POST_PRICES),
    // Signed photo draft from POST /post-photos, plus a tiny blurred preview of photo 1
    draft: Joi.string().max(1000),
    blur: Joi.string().max(2000).pattern(/^data:image\/(webp|jpeg);base64,[A-Za-z0-9+/=]+$/)
        .when("draft", {is: Joi.exist(), then: Joi.required(), otherwise: Joi.forbidden()}),
  }),
};

const photoDraftValidation = {
  body: Joi.object({
    // Byte size of each photo. Each upload link only accepts exactly that many bytes.
    sizes: Joi.array().items(Joi.number().integer().min(1).max(PHOTO_MAX_BYTES)).min(1).max(MAX_PHOTOS).required(),
    type: Joi.string().valid("image/webp", "image/jpeg").required(),
  }),
};

const echoValidation = {
  body: Joi.object({
    echo: Joi.string().min(3).max(2000).required(),
  }),
};

// Database keys only: letters, digits, - and _ (no "/" to reach other paths)
const POST_ID = Joi.string().pattern(/^[A-Za-z0-9_-]{1,64}$/).required();

const reportValidation = {
  body: Joi.object({
    postId: POST_ID,
    postOwnerChatId: Joi.string().required(),
    reason: Joi.string().min(3).max(500).required(),
  }),
};

const vibeCheckValidation = {
  body: Joi.object({
    postId: POST_ID,
    chatId: Joi.string().required(),
    postVibe: Joi.string().valid("funny", "relatable", "emotional", "wholesome", "sad", "toxic", "racist").required(),
  }),
};

module.exports = {postValidation, photoDraftValidation, echoValidation, reportValidation, vibeCheckValidation};
