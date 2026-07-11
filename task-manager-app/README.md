# Task Management Application

Full-stack task manager built for the "Task Management Application" assignment.

- **Frontend:** vanilla HTML/CSS/JavaScript (no build step)
- **Backend:** Python + Flask (REST API) + Socket.IO (real-time)
- **Database:** MongoDB (Atlas free tier)
- **Auth:** JWT (register/login, tasks scoped per user)
- **Hosting:** Render (backend) + Netlify (frontend)

What it does: sign up, log in, and manage tasks on a three-column board
(To Do / In Progress / Done). Drag a card between columns, or use the
status dropdown on the card (works on touch and keyboard too). Open the
board in two tabs and move a card in one — it updates in the other
instantly over a WebSocket connection, which covers the brief's optional
"real-time updates" feature.

---

## 1. Customize (optional)

The app works as-is with any account you create — there's no seed data to
edit this time, since tasks are created per-user through the UI. If you
want to change the page title or branding, edit `frontend/index.html`.

## 2. Set up MongoDB Atlas — free tier (5 min)

Same as any MongoDB Atlas setup:

1. https://www.mongodb.com/cloud/atlas/register → create a free account.
2. Create a project, then build a **free M0 cluster**.
3. **Database Access** → add a database user (username/password).
4. **Network Access** → add `0.0.0.0/0` (allow from anywhere — fine for a
   class project).
5. **Connect → Drivers** → copy the connection string and add a database
   name to the end, e.g.:
   `mongodb+srv://<user>:<password>@cluster0.xxxxx.mongodb.net/taskmanager?retryWrites=true&w=majority`

## 3. Run it locally first (10 min)

```bash
cd backend
python3 -m venv venv
source venv/bin/activate        # Windows: venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env
# edit .env: paste your MONGO_URI, set JWT_SECRET_KEY to any random string
python app.py                    # starts the API on http://localhost:5000
```

In a second terminal:

```bash
cd frontend
python3 -m http.server 8000
```

Open http://localhost:8000, register an account, add a few tasks, and try
dragging a card between columns. Open the same URL in a second browser
tab and move a card — the other tab should update on its own within a
second or two, with a small toast notification. `API_BASE_URL` in
`frontend/script.js` is already set to `http://localhost:5000` for this.

## 4. Deploy the backend to Render (10–15 min)

1. Push the whole project to a GitHub repo (see the earlier message in
   this conversation for exact Git commands if you need them).
2. https://render.com → sign up → **New → Web Service** → connect your repo.
3. Set:
   - **Root directory:** `backend`
   - **Build command:** `pip install -r requirements.txt`
   - **Start command:** `gunicorn --worker-class eventlet -w 1 app:app`

   The `eventlet` worker class matters here — Socket.IO needs it to handle
   WebSocket connections. The default gunicorn worker won't work for the
   real-time feature (though the rest of the app would still function).
4. Add environment variables: `MONGO_URI`, `JWT_SECRET_KEY`. Use a
   different, longer random string for `JWT_SECRET_KEY` than your local
   `.env` — don't reuse the dev default.
5. Deploy, then copy the URL Render gives you
   (e.g. `https://your-app.onrender.com`).

Render's free tier sleeps after 15 minutes of inactivity. The first
request after that can take ~30–60 seconds to wake up, and any open
Socket.IO connection will drop and reconnect automatically once the
service is back — no action needed, just expect a short delay.

## 5. Point the frontend at your live backend (2 min)

In `frontend/script.js`, change:

```js
const API_BASE_URL = "http://localhost:5000";
```

to your Render URL:

```js
const API_BASE_URL = "https://your-app.onrender.com";
```

## 6. Deploy the frontend to Netlify (5 min)

1. https://app.netlify.com/drop
2. Drag the `frontend` folder onto the page.
3. Netlify gives you a live URL immediately.

## 7. Submit

Test on the live URL: register, log in, add a task, drag it between
columns, and open it in a second tab to confirm the live sync works
before you submit.

---

## Project structure

```
task-manager-app/
├── backend/
│   ├── app.py              # Flask app: auth, task CRUD, Socket.IO
│   ├── requirements.txt
│   ├── .env.example
│   └── .gitignore
├── frontend/
│   ├── index.html
│   ├── style.css
│   └── script.js
└── README.md
```

## API reference

| Method | Route                | Auth required | Description                    |
|--------|------------------------|:---:|---------------------------------|
| GET    | `/api/health`           |    | Health check                    |
| POST   | `/api/auth/register`    |    | Create an account, returns a JWT|
| POST   | `/api/auth/login`       |    | Log in, returns a JWT           |
| GET    | `/api/auth/me`          | ✓  | Current user info               |
| GET    | `/api/tasks`            | ✓  | List your tasks                 |
| POST   | `/api/tasks`             | ✓  | Create a task                   |
| PUT    | `/api/tasks/<id>`       | ✓  | Update a task (title, status, priority, etc.) |
| DELETE | `/api/tasks/<id>`       | ✓  | Delete a task                   |

Send the JWT as `Authorization: Bearer <token>` on protected routes.

Socket.IO events (emitted to the logged-in user's own room only):
`task_created`, `task_updated`, `task_deleted`.
