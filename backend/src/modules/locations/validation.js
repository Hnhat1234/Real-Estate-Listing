const { validationError } = require('../../lib/errors');

function parseLocationQuery(query = {}) {
  if (Object.keys(query).some((key) => !['q', 'limit'].includes(key))) {
    throw validationError('Unknown query parameters.');
  }
  if (typeof query.q !== 'string' || !query.q.trim() || query.q.trim().length > 200) {
    throw validationError('q must contain between 1 and 200 characters.', { field: 'q' });
  }
  const limit = query.limit === undefined ? 10 : Number(query.limit);
  if ((query.limit !== undefined && (typeof query.limit !== 'string' || !/^\d+$/.test(query.limit))) ||
      !Number.isInteger(limit) || limit < 1 || limit > 20) {
    throw validationError('limit must be an integer between 1 and 20.', { field: 'limit' });
  }
  return { q: query.q.trim(), limit };
}

module.exports = { parseLocationQuery };
