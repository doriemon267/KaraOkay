'use strict';

const { send } = require('./http');

/** Simple success envelope so the client has one response shape to parse. */
const controller = {
  ok(res, data, status = 200) {
    return send(res, { success: true, data }, status);
  },
  created(res, data) {
    return send(res, { success: true, data }, 201);
  },
  paginated(res, items, pagination) {
    return send(res, { success: true, data: items, pagination }, 200);
  },
  noContent(res) {
    return res.status(204).end();
  },
};

module.exports = controller;
