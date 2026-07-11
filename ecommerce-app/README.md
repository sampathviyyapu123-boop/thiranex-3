# E-Commerce Web Application

Full-stack storefront built for the "E-Commerce Web Application" assignment.

- **Frontend:** vanilla HTML/CSS/JavaScript (no build step)
- **Backend:** Python + Flask (REST API)
- **Database:** MongoDB (Atlas free tier)
- **Auth:** JWT with two roles — `user` and `admin`
- **Hosting:** Render (backend) + Netlify (frontend)

### Scope decisions worth knowing
- **Browsing is public**, like a real store — you only need to log in to
  add items to a cart or check out. This is the realistic pattern and
  keeps the assignment's scope sane.
- **No real payment processing.** "Checkout" records the order and
  decrements stock; wiring up Stripe or similar is a separate project.
- **No image upload pipeline.** Products have an `image_url` text field —
  paste a link to an existing image. `seed_data.py` uses free placeholder
  photos so the catalog looks populated right away.
- **Admin access** comes from a seeded account (see below), not a
  self-service "become an admin" button — that's normal for this kind of
  app.

---

## 1. Set up MongoDB Atlas — free tier (5 min)

1. https://www.mongodb.com/cloud/atlas/register → free account.
2. Create a project → build a **free M0 cluster**.
3. **Database Access** → add a database user (username/password).
4. **Network Access** → add `0.0.0.0/0` (fine for a class project).
5. **Connect → Drivers** → copy the connection string, add a database name
   at the end:
   `mongodb+srv://<user>:<password>@cluster0.xxxxx.mongodb.net/ecommerce?retryWrites=true&w=majority`

## 2. Run it locally first (10–15 min)

```bash
cd backend
python3 -m venv venv
source venv/bin/activate        # Windows: venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env
# edit .env: paste your MONGO_URI, set JWT_SECRET_KEY to any random string
python seed_data.py              # adds sample products + one admin account
python app.py                    # starts the API on http://localhost:5000
```

The seed script prints an admin login, currently:
`admin@example.com` / `admin123`. Change `ADMIN_PASSWORD` at the top of
`seed_data.py` before running it if you want something else.

In a second terminal:

```bash
cd frontend
python3 -m http.server 8000
```

Open http://localhost:8000. Try it as a shopper first (register a new
account, add items to the cart, check out), then log in as the seeded
admin to manage products and update order statuses. `API_BASE_URL` in
`frontend/script.js` is already set to `http://localhost:5000` for this.

## 3. Deploy the backend to Render (10 min)

1. Push the whole project to a GitHub repo.
2. https://render.com → **New → Web Service** → connect your repo.
3. Set:
   - **Root directory:** `backend`
   - **Build command:** `pip install -r requirements.txt`
   - **Start command:** `gunicorn app:app`
4. Add environment variables: `MONGO_URI`, `JWT_SECRET_KEY` (use a fresh
   random string here, don't reuse your local dev one).
5. Deploy, then copy your live URL (e.g. `https://your-app.onrender.com`).
6. Run `python seed_data.py` once more locally if you haven't already —
   it points at the same Atlas cluster your deployed API uses.

Free tier sleeps after inactivity; the first request afterward can take
30–60 seconds.

## 4. Point the frontend at your live backend (2 min)

In `frontend/script.js`:

```js
const API_BASE_URL = "http://localhost:5000";
```

→

```js
const API_BASE_URL = "https://your-app.onrender.com";
```

## 5. Deploy the frontend to Netlify (5 min)

1. https://app.netlify.com/drop
2. Drag the `frontend` folder onto the page.
3. Netlify gives you a live URL immediately.

## 6. Submit

Before submitting, test the live URL end to end: register, browse and
search products, add to cart, check out, then log in as the seeded admin
to confirm you can add a product and update an order's status.

---

## Project structure

```
ecommerce-app/
├── backend/
│   ├── app.py              # Flask app: auth, products, cart, orders
│   ├── seed_data.py         # sample products + a ready-made admin login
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

| Method | Route                              | Auth        | Description                         |
|--------|--------------------------------------|:-----------:|---------------------------------------|
| GET    | `/api/health`                        |             | Health check                          |
| POST   | `/api/auth/register`                 |             | Create an account (always role=user)  |
| POST   | `/api/auth/login`                    |             | Log in, returns a JWT                 |
| GET    | `/api/auth/me`                       | ✓           | Current user info                     |
| GET    | `/api/products`                      |             | List products (`?q=` search, `?category=`) |
| GET    | `/api/products/<id>`                 |             | Single product                        |
| POST   | `/api/products`                      | admin       | Create product                        |
| PUT    | `/api/products/<id>`                 | admin       | Update product                        |
| DELETE | `/api/products/<id>`                 | admin       | Delete product                        |
| GET    | `/api/cart`                          | ✓           | Current user's cart, with line totals |
| POST   | `/api/cart/items`                    | ✓           | Add/update a cart item                |
| DELETE | `/api/cart/items/<product_id>`       | ✓           | Remove a cart item                    |
| POST   | `/api/orders/checkout`               | ✓           | Convert cart → order, decrement stock |
| GET    | `/api/orders`                        | ✓           | Your own order history                |
| GET    | `/api/orders/<id>`                   | ✓           | Single order (owner or admin)         |
| GET    | `/api/admin/orders`                  | admin       | All orders, with customer info        |
| PATCH  | `/api/admin/orders/<id>/status`      | admin       | Update order status                   |

Send the JWT as `Authorization: Bearer <token>` on protected routes.
