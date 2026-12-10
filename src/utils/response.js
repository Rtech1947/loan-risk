function success(res, data, status = 200, meta) {
  return res.status(status).json({ success: true, data, ...(meta ? { meta } : {}) });
}
function failure(res, message, status = 400, errors) {
  return res.status(status).json({ success: false, error: { message, ...(errors ? { details: errors } : {}) } });
}
module.exports = { success, failure };
