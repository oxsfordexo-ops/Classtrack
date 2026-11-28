# ClassTrack — School Score Portal

ClassTrack is a role-based school score portal built with React, Vite, Express, and SQLite. The Node.js server handles login, permissions, records, and private evidence-image uploads; no external database account is required.

## Features

- **Student accounts:** sign in, see only subjects assigned by a teacher, view their own score history, and submit Activity, Performance, Quiz, and Exam scores with required photo evidence.
- **Teacher accounts:** create subjects, create student logins, enroll students in their own subjects, review scores for their classes, view evidence, and export CSV reports for Excel.
- **Staff moderator accounts:** create teacher logins and review school-wide accounts, subjects, and score records.
- **Server-enforced privacy:** students can only retrieve their own records; teachers can retrieve records for their own subjects; staff moderators can retrieve school-wide records.
- **Private photo evidence:** uploaded files are stored on the server and served only after the server checks the requesting user's role and record access.
- **Persistent SQLite database:** users, password hashes, subjects, enrollments, scores, and login sessions are stored in SQLite.

## Technology

- React 18 + Vite
- Node.js 22+ + Express
- SQLite (`better-sqlite3`)
- `bcryptjs` password hashing
- Multer for image uploads
- HttpOnly, SameSite session cookies

## 1. Prepare the first staff account

There is no public registration page. The first staff moderator is created once from environment variables when the database is empty.

1. Copy `.env.example` to `.env`.
2. Change `INITIAL_STAFF_NAME`, `INITIAL_STAFF_EMAIL`, and `INITIAL_STAFF_PASSWORD` to your school's first staff account details.
3. Use a unique password with at least 10 characters. Do not commit `.env` to GitHub. It is excluded by `.gitignore`.
4. Keep `DATA_DIR=./data` for local development.

On the first server start, ClassTrack creates the initial staff account. Once it has been created, remove the three `INITIAL_STAFF_*` variables from the hosting environment. The account remains in the SQLite database.

## 2. Run locally

Install Node.js 22 or newer, then run:

```bash
npm install
npm run dev
```

Open `http://localhost:3000`. Sign in with the initial staff email and password. From there:

1. Staff creates teacher accounts.
2. Teachers sign in and create their subjects.
3. Teachers create student accounts and assign each student to one of their subjects.
4. Students sign in and submit scores with photo evidence.
5. Teachers and staff export CSV reports that open in Microsoft Excel or Google Sheets.

The SQLite database and uploaded evidence are saved in the local `data/` folder. Back up this folder to back up the school's records. Never upload it to a public Git repository.

## 3. Deploy from GitHub

**Important:** ClassTrack is now a full-stack Node.js app, not just a static website. Do not deploy it as a static-only Vercel/GitHub Pages site. The server must remain available, and its SQLite database plus uploaded photos must be on persistent storage.

A straightforward option is Render with a persistent disk, or another Node.js host that supports a persistent volume.

For a Render Web Service:

- **Repository:** your GitHub ClassTrack repository
- **Runtime:** Node
- **Build command:** `npm install --include=dev && npm run build`
- **Start command:** `npm start`
- **Node version:** 22 or newer
- **Persistent disk mount path:** `/var/data`
- **Environment variable:** `DATA_DIR=/var/data`
- **Environment variable:** `NODE_ENV=production`

Set these environment variables for the **first deployment only** to bootstrap the first staff moderator:

- `INITIAL_STAFF_NAME`
- `INITIAL_STAFF_EMAIL`
- `INITIAL_STAFF_PASSWORD` (at least 10 characters)

After the first successful deployment and creation of the staff account, remove the three `INITIAL_STAFF_*` environment variables. Keep `DATA_DIR` and `NODE_ENV` set. A persistent disk/volume is required: a host's temporary filesystem can be erased when the service restarts or redeploys. A persistent disk may require a paid hosting plan.

If your host provides a blueprint file, `render.yaml` in this repository describes the service and persistent disk configuration. Review its plan and pricing before deploying.

## 4. Account and permissions model

| Role | Permissions |
|---|---|
| Student | See enrolled subjects; add and view only their own scores and evidence. |
| Teacher | Create subjects and student accounts; enroll students in their own subjects; view scores and evidence for their own subjects; export their class CSV. |
| Staff moderator | Create teacher accounts; review all users, subjects, scores, and evidence; export school-wide CSV. |

All data access is checked by the Express backend. The frontend's displayed navigation is not used as the security boundary.

## 5. Evidence and CSV exports

Evidence images must be JPEG, PNG, WEBP, or GIF and no larger than 5 MB. The server generates the stored filename and does not expose the upload folder as a public static directory. Opening evidence calls a protected server route that checks the account's role and subject access before serving the image.

Teacher and staff CSV exports are generated in the browser from only the records returned by the backend. Excel can open the downloaded `.csv` file directly.

## 6. Backups and school privacy

- Back up the entire `DATA_DIR` regularly. It contains `classtrack.sqlite` and the `uploads/` folder.
- Keep the data volume private and restrict access to the hosting account.
- Use HTTPS in production. The server sets secure, HttpOnly, SameSite session cookies in production.
- Use school-approved passwords and do not share staff credentials with students.
- Test with one staff account, one teacher, and two students. Verify that each student cannot access the other student's records or evidence, and teachers cannot access other teachers' subjects.
- Add your school's privacy notice and data-retention rules before collecting real student information.
- This starter does not currently include a password-reset email flow, bulk student imports, teacher password reset tools, or an audit-log interface.

## Data stored

- `profiles`: accounts, role, hashed password, and account metadata.
- `subjects`: subject name/code and owning teacher.
- `enrollments`: which students were assigned to which subjects.
- `score_entries`: category, activity name, score, maximum score, evidence filename, notes, and submission time.
- `sessions`: hashed login tokens and expiration times.
