"""
Run once after MongoDB is set up to populate products and create an admin
account you can log in with right away. Edit PRODUCTS with your own catalog
before running if you'd like.

Usage:
    python seed_data.py
"""

import os
from datetime import datetime, timezone

from pymongo import MongoClient
from werkzeug.security import generate_password_hash
from dotenv import load_dotenv

load_dotenv()

MONGO_URI = os.environ.get("MONGO_URI")
if not MONGO_URI:
    raise SystemExit("Set MONGO_URI in your .env file first (see .env.example).")

client = MongoClient(MONGO_URI)
db = client.get_default_database()

# ---- EDIT THIS SECTION WITH YOUR OWN PRODUCTS ----
PRODUCTS = [
    {
        "name": "Everyday Canvas Tote",
        "description": "A sturdy cotton canvas tote for groceries, books, or everything else.",
        "price": 24.00,
        "category": "bags",
        "image_url": "https://picsum.photos/seed/tote/400/300",
        "stock": 40,
    },
    {
        "name": "Ceramic Pour-Over Set",
        "description": "Hand-glazed ceramic dripper and matching mug, made for slow mornings.",
        "price": 38.50,
        "category": "kitchen",
        "image_url": "https://picsum.photos/seed/pourover/400/300",
        "stock": 15,
    },
    {
        "name": "Recycled Wool Throw",
        "description": "A woven throw blanket made from recycled wool fibers.",
        "price": 64.00,
        "category": "home",
        "image_url": "https://picsum.photos/seed/throw/400/300",
        "stock": 10,
    },
    {
        "name": "Desk Lamp — Walnut Base",
        "description": "A dimmable LED desk lamp with a solid walnut base.",
        "price": 89.00,
        "category": "home",
        "image_url": "https://picsum.photos/seed/lamp/400/300",
        "stock": 8,
    },
    {
        "name": "Notebook Trio",
        "description": "Three dot-grid notebooks, stitched binding, 120 pages each.",
        "price": 18.00,
        "category": "stationery",
        "image_url": "https://picsum.photos/seed/notebook/400/300",
        "stock": 60,
    },
    {
        "name": "Enamel Camp Mug",
        "description": "A classic speckled enamel mug for camping or the kitchen shelf.",
        "price": 14.00,
        "category": "kitchen",
        "image_url": "https://picsum.photos/seed/mug/400/300",
        "stock": 0,
    },
]

# ---- Admin login for testing/grading ----
ADMIN_EMAIL = "admin@example.com"
ADMIN_PASSWORD = "admin123"
ADMIN_NAME = "Store Admin"

db.products.delete_many({})
db.products.insert_many(PRODUCTS)

if not db.users.find_one({"email": ADMIN_EMAIL}):
    db.users.insert_one(
        {
            "name": ADMIN_NAME,
            "email": ADMIN_EMAIL,
            "password_hash": generate_password_hash(ADMIN_PASSWORD),
            "role": "admin",
            "created_at": datetime.now(timezone.utc),
        }
    )
    print(f"Created admin account: {ADMIN_EMAIL} / {ADMIN_PASSWORD}")
else:
    print("Admin account already exists, left untouched.")

print(f"Inserted {len(PRODUCTS)} products.")
