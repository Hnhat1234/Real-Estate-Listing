const { getPool } = require('../../lib/db');

async function suggestLocations({ q, limit }) {
  const { rows } = await getPool().query(
    `SELECT city, state, country,
            ST_Y(location::geometry) AS lat, ST_X(location::geometry) AS lng
     FROM locations
     WHERE strpos(lower(city), lower($1)) > 0
        OR strpos(lower(COALESCE(state, '')), lower($1)) > 0
        OR strpos(lower(country), lower($1)) > 0
     ORDER BY CASE WHEN strpos(lower(city), lower($1)) = 1
                         OR strpos(lower(COALESCE(state, '')), lower($1)) = 1
                         OR strpos(lower(country), lower($1)) = 1
                   THEN 0 ELSE 1 END,
              population DESC NULLS LAST, lower(city), lower(COALESCE(state, '')), country, id
     LIMIT $2`,
    [q, limit],
  );
  return {
    data: rows.map((row) => ({
      city: row.city,
      state: row.state,
      country: row.country,
      lat: Number(row.lat),
      lng: Number(row.lng),
    })),
  };
}

module.exports = { suggestLocations };
