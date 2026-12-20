const express = require('express');
const { parseLocationQuery } = require('./validation');
const { suggestLocations } = require('./service');

const router = express.Router();

router.get('/locations/suggest', async (req, res) => {
  res.json(await suggestLocations(parseLocationQuery(req.query)));
});

module.exports = router;
