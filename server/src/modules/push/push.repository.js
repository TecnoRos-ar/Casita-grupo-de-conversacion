const pool = require('../../config/database');

async function subscribe(profileId, subscription) {
  const result = await pool.query(
    `INSERT INTO push_subscriptions (profile_id, endpoint, p256dh, auth)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (endpoint)
     DO UPDATE SET profile_id = EXCLUDED.profile_id,
                   p256dh = EXCLUDED.p256dh,
                   auth = EXCLUDED.auth
     WHERE push_subscriptions.profile_id = EXCLUDED.profile_id
     RETURNING *`,
    [profileId, subscription.endpoint,
      subscription.keys.p256dh, subscription.keys.auth]
  );
  return result.rows[0] || null;
}

async function unsubscribe(profileId, endpoint) {
  const result = await pool.query(
    'DELETE FROM push_subscriptions WHERE profile_id = $1 AND endpoint = $2 RETURNING id',
    [profileId, endpoint]
  );
  return result.rows[0] || null;
}

module.exports = { subscribe, unsubscribe };
