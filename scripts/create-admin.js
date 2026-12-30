// Usage: npm run create-admin -- you@example.com "Your Name"
// Asks for the password, or reads it from the ADMIN_PASSWORD environment variable.
const fs = require('fs');
if (fs.existsSync('.env')) process.loadEnvFile('.env');
const { connect, mongoose, User } = require('../src/db');
const { hashPassword } = require('../src/auth');

(async () => {
  const [email, name = 'Admin'] = process.argv.slice(2);
  if (!email || !email.includes('@')) throw new Error('Usage: npm run create-admin -- you@example.com "Your Name"');
  let pw = process.env.ADMIN_PASSWORD;
  if (!pw) {
    const rl = require('readline/promises').createInterface({ input: process.stdin, output: process.stdout });
    pw = await rl.question('Choose a password (at least 10 characters): ');
    rl.close();
  }
  if (pw.length < 10) throw new Error('Use a password of at least 10 characters.');
  await connect();
  await User.findOneAndUpdate({ email: email.toLowerCase() }, { $set: { name, role: 'admin', blocked: false, passHash: await hashPassword(pw) } }, { upsert: true });
  console.log(`${email} can now log in as an administrator.`);
  await mongoose.disconnect();
})().catch((e) => { console.error(e.message); process.exit(1); });
