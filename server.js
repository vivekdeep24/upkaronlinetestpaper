const fs = require('fs');
if (fs.existsSync('.env')) process.loadEnvFile('.env');
const { connect } = require('./src/db');
const { createApp } = require('./src/app');
const { sweep } = require('./src/scoring');

(async () => {
  await connect();
  const port = Number(process.env.PORT) || 3000;
  createApp().listen(port, () => console.log(`Test series running on http://localhost:${port}`));
  // Hand in papers whose time ran out while the student was offline.
  setInterval(() => sweep().catch((e) => console.error('sweep failed', e)), 30_000);
})().catch((e) => { console.error(e); process.exit(1); });
