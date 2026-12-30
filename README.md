# Online test series

A Node.js and MongoDB website with an exam side for students and an admin side for your team.

## Run it on your computer

1. Install Node.js 20.12 or newer, and MongoDB 7 or newer (or make a MongoDB Atlas database).
2. Open a terminal in this folder and run `npm install`.
3. Copy `.env.example` to `.env`. Change `MONGO_URL` if your database is not on this computer.
4. Create your administrator: `npm run create-admin -- you@example.com "Your Name"`. It asks for a password.
5. Optional, for an empty database only: `npm run seed` adds a sample series of 15 papers. `npm run seed -- --demo-students` also adds sample results.
6. Run `npm start` and open http://localhost:3000. The admin side is at `/admin`.

## Make a set of papers

1. **Question bank**: add questions one by one, or import an Excel file made from the template.
2. **Sets of papers**: create a set and name its phases, one per line.
3. **Create papers in bulk**: choose the phases, papers per phase, questions, marks, negative marking and dates. Papers are filled with random questions from the bank and no question repeats within the set. You can also create empty papers and choose each question yourself.
4. Check the drafts, then press **Publish all draft papers**.
5. Add plans with prices, tick **Published** in the set details and save.

A full CSAT set of 15 papers with 80 questions each needs 1,200 different questions in the bank.

## Rules the site follows

- The time limit is kept on the server. Closing the page does not stop it, and the paper is submitted when time ends.
- The answer key is never sent to the browser before the paper is submitted.
- Only a student's first attempt is ranked. When scores are equal, the faster paper ranks higher.
- Once a student has started a paper, its question list is locked. If you correct an answer or the marks, all results are marked again.
- Dates are in Indian time.

## Put it on a server

The server needs Node.js, MongoDB and permission to keep a program running (a VPS or a Node.js hosting plan).

1. Copy the folder without `node_modules`, then run `npm ci --omit=dev`.
2. In `.env` set `SECURE_COOKIES=1`, and `TRUST_PROXY=1` behind nginx, or `2` when Cloudflare is in front of nginx.
3. Keep it running, for example `npx pm2 start server.js --name testseries`. Run one copy of the program.
4. Point nginx at it:

```
location / {
  proxy_pass http://127.0.0.1:3000;
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  proxy_set_header X-Forwarded-Proto $scheme;
  client_max_body_size 12m;
}
```

5. Back up the database (`mongodump`) and the `uploads` folder every day.

Do not run the sample data on the live database.

## Tests

`npm test` needs MongoDB running on this computer. It uses, and empties, a separate database named `testseries_test`.
