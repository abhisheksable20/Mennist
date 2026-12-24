// An error the client is told about: HTTP status, a code it can act on and a message to show
class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// Answers the request if err is an ApiError. False: the caller logs it and sends its own 500.
const sendApiError = (res, err) => {
  if (!(err instanceof ApiError)) return false;
  res.status(err.status).send({code: err.code, message: err.message});
  return true;
};

module.exports = {ApiError, sendApiError};
