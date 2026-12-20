// Public service entry point; keep callers independent of internal module boundaries.
module.exports = {
  ...require('./listing-service'),
  ...require('./search-service'),
  ...require('./images-service'),
};
