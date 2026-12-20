const { rejectUnknownFields, requiredText, parseLimit } = require('../../lib/validation');

function parseLocationQuery(query = {}) {
  rejectUnknownFields(query, ['q', 'limit']);
  return {
    q: requiredText(query.q, 'q', 200),
    limit: parseLimit(query.limit, { defaultValue: 10, max: 20 }),
  };
}

module.exports = { parseLocationQuery };
