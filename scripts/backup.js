// npm run backup                     copies the whole database into backups/<date>/
// npm run restore -- backups/<date>  puts a backup back. It replaces what is in the database now.
const fs = require('fs'), path = require('path');
if (fs.existsSync('.env')) process.loadEnvFile('.env');
const { mongoose } = require('../src/db');
const { EJSON } = mongoose.mongo.BSON;

(async () => {
  mongoose.set('autoIndex', false); mongoose.set('autoCreate', false);
  await mongoose.connect(process.env.MONGO_URL || 'mongodb://127.0.0.1:27017/testseries', { serverSelectionTimeoutMS: 8000 });
  const db = mongoose.connection.db, i = process.argv.indexOf('--restore');
  if (i > 0) {
    const dir = process.argv[i + 1];
    if (!dir || !fs.existsSync(path.join(dir, 'done.json'))) throw new Error('Give the folder of a complete backup, such as: npm run restore -- backups/2027-01-01T10-00-00');
    const { collections } = JSON.parse(fs.readFileSync(path.join(dir, 'done.json'), 'utf8'));
    for (const [name, count] of Object.entries(collections)) {
      const docs = fs.readFileSync(path.join(dir, `${name}.jsonl`), 'utf8').split('\n').filter(Boolean).map((l) => EJSON.parse(l, { relaxed: false }));
      if (docs.length !== count) throw new Error(`${name} should have ${count} records but the backup holds ${docs.length}. Nothing more was changed.`);
      await db.collection(name).deleteMany({});
      for (let n = 0; n < docs.length; n += 500) await db.collection(name).insertMany(docs.slice(n, n + 500));
    }
    console.log(`Restored ${Object.keys(collections).length} collections from ${dir}.`);
  } else {
    const dir = path.join('backups', new Date().toISOString().slice(0, 19).replace(/:/g, '-')), collections = {};
    fs.mkdirSync(dir, { recursive: true });
    for (const { name } of await db.listCollections({ type: 'collection' }).toArray()) {
      if (name.startsWith('system.')) continue;
      const lines = [];
      for await (const d of db.collection(name).find()) lines.push(EJSON.stringify(d, { relaxed: false }));
      fs.writeFileSync(path.join(dir, `${name}.jsonl`), lines.join('\n')); collections[name] = lines.length;
    }
    fs.writeFileSync(path.join(dir, 'done.json'), JSON.stringify({ at: new Date(), collections }, null, 2));
    console.log(`Saved ${Object.values(collections).reduce((a, b) => a + b, 0)} records in ${dir}. The files in uploads and files are not included, so copy those folders too.`);
  }
  await mongoose.disconnect();
})().catch((e) => { console.error(e.message); process.exit(1); });
