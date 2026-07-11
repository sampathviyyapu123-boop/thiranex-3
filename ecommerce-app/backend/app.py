"""
E-Commerce Web Application — Backend API
Stack: Python 3 + Flask + MongoDB (PyMongo) + JWT auth (with admin/user roles)

Scope decisions worth knowing:
- Catalog browsing (GET /api/products) is public, like a real store.
  Logging in is only required to use the cart and check out.
- No payment processing — checkout just records the order and decrements
  stock. Wiring up a real payment provider is a separate project.
- No image upload pipeline — products store an `image_url` string field;
  paste a link to an existing image (seed_data.py uses placeholder photos).
"""

import os
from datetime import datetime, timedelta, timezone
from functools import wraps

from bson import ObjectId
from bson.errors import InvalidId
from flask import Flask, jsonify, request
from flask_cors import CORS
from flask_jwt_extended import (
    JWTManager,
    create_access_token,
    get_jwt,
    get_jwt_identity,
    jwt_required,
    verify_jwt_in_request,
)
from pymongo import MongoClient
from werkzeug.security import generate_password_hash, check_password_hash
from dotenv import load_dotenv

load_dotenv()

app = Flask(__name__)
CORS(app)

app.config["JWT_SECRET_KEY"] = os.environ.get("JWT_SECRET_KEY", "dev-secret-change-me")
app.config["JWT_ACCESS_TOKEN_EXPIRES"] = timedelta(days=7)
jwt = JWTManager(app)

MONGO_URI = os.environ.get("MONGO_URI", "")
client = MongoClient(MONGO_URI) if MONGO_URI else None
db = client.get_default_database() if client else None


def get_db():
    if db is None:
        raise RuntimeError(
            "MONGO_URI is not set. Add it to your .env file (see .env.example) "
            "or your hosting provider's environment variables."
        )
    return db


def oid(id_str):
    try:
        return ObjectId(id_str)
    except (InvalidId, TypeError):
        return None


def admin_required(fn):
    """Like @jwt_required(), but also checks the 'role' claim is admin."""
    @wraps(fn)
    def wrapper(*args, **kwargs):
        verify_jwt_in_request()
        if get_jwt().get("role") != "admin":
            return jsonify({"error": "Admin access required"}), 403
        return fn(*args, **kwargs)
    return wrapper


# =====================================================
# Serializers
# =====================================================
def serialize_product(p):
    return {
        "id": str(p["_id"]),
        "name": p["name"],
        "description": p.get("description", ""),
        "price": p["price"],
        "category": p.get("category", "general"),
        "image_url": p.get("image_url", ""),
        "stock": p.get("stock", 0),
    }


def serialize_order(o):
    return {
        "id": str(o["_id"]),
        "user_id": o["user_id"],
        "items": o["items"],
        "total": o["total"],
        "status": o.get("status", "pending"),
        "shipping": o.get("shipping", {}),
        "created_at": o["created_at"].isoformat(),
        "updated_at": o["updated_at"].isoformat(),
    }


# =====================================================
# Health
# =====================================================
@app.route("/api/health", methods=["GET"])
def health():
    return jsonify({"status": "online", "time": datetime.now(timezone.utc).isoformat()})


# =====================================================
# Auth
# =====================================================
@app.route("/api/auth/register", methods=["POST"])
def register():
    database = get_db()
    data = request.get_json(force=True)
    name = (data.get("name") or "").strip()
    email = (data.get("email") or "").strip().lower()
    password = data.get("password") or ""

    if not name or not email or not password:
        return jsonify({"error": "name, email, and password are all required"}), 400
    if len(password) < 6:
        return jsonify({"error": "Password must be at least 6 characters"}), 400
    if database.users.find_one({"email": email}):
        return jsonify({"error": "An account with that email already exists"}), 409

    user_doc = {
        "name": name,
        "email": email,
        "password_hash": generate_password_hash(password),
        "role": "user",  # self-registration is always a regular user
        "created_at": datetime.now(timezone.utc),
    }
    result = database.users.insert_one(user_doc)
    user_id = str(result.inserted_id)
    token = create_access_token(identity=user_id, additional_claims={"role": "user"})
    return jsonify(
        {"token": token, "user": {"id": user_id, "name": name, "email": email, "role": "user"}}
    ), 201


@app.route("/api/auth/login", methods=["POST"])
def login():
    database = get_db()
    data = request.get_json(force=True)
    email = (data.get("email") or "").strip().lower()
    password = data.get("password") or ""

    user = database.users.find_one({"email": email})
    if not user or not check_password_hash(user["password_hash"], password):
        return jsonify({"error": "Invalid email or password"}), 401

    user_id = str(user["_id"])
    token = create_access_token(identity=user_id, additional_claims={"role": user["role"]})
    return jsonify(
        {
            "token": token,
            "user": {"id": user_id, "name": user["name"], "email": user["email"], "role": user["role"]},
        }
    )


@app.route("/api/auth/me", methods=["GET"])
@jwt_required()
def me():
    database = get_db()
    user = database.users.find_one({"_id": ObjectId(get_jwt_identity())})
    if not user:
        return jsonify({"error": "User not found"}), 404
    return jsonify(
        {"id": str(user["_id"]), "name": user["name"], "email": user["email"], "role": user["role"]}
    )


# =====================================================
# Products — public reads, admin writes
# =====================================================
@app.route("/api/products", methods=["GET"])
def list_products():
    database = get_db()
    query = {}
    q = request.args.get("q")
    category = request.args.get("category")
    if q:
        query["name"] = {"$regex": q, "$options": "i"}
    if category and category != "all":
        query["category"] = category
    products = database.products.find(query).sort("name", 1)
    return jsonify([serialize_product(p) for p in products])


@app.route("/api/products/<product_id>", methods=["GET"])
def get_product(product_id):
    database = get_db()
    _id = oid(product_id)
    if not _id:
        return jsonify({"error": "Invalid product id"}), 400
    product = database.products.find_one({"_id": _id})
    if not product:
        return jsonify({"error": "Product not found"}), 404
    return jsonify(serialize_product(product))


@app.route("/api/products", methods=["POST"])
@admin_required
def create_product():
    database = get_db()
    data = request.get_json(force=True)
    name = (data.get("name") or "").strip()
    if not name or "price" not in data:
        return jsonify({"error": "name and price are required"}), 400

    product_doc = {
        "name": name,
        "description": (data.get("description") or "").strip(),
        "price": float(data["price"]),
        "category": (data.get("category") or "general").strip(),
        "image_url": (data.get("image_url") or "").strip(),
        "stock": int(data.get("stock", 0)),
    }
    result = database.products.insert_one(product_doc)
    product_doc["_id"] = result.inserted_id
    return jsonify(serialize_product(product_doc)), 201


@app.route("/api/products/<product_id>", methods=["PUT"])
@admin_required
def update_product(product_id):
    database = get_db()
    _id = oid(product_id)
    if not _id:
        return jsonify({"error": "Invalid product id"}), 400

    data = request.get_json(force=True)
    updates = {}
    for field in ("name", "description", "category", "image_url"):
        if field in data:
            updates[field] = data[field]
    if "price" in data:
        updates["price"] = float(data["price"])
    if "stock" in data:
        updates["stock"] = int(data["stock"])

    result = database.products.find_one_and_update(
        {"_id": _id}, {"$set": updates}, return_document=True
    )
    if not result:
        return jsonify({"error": "Product not found"}), 404
    return jsonify(serialize_product(result))


@app.route("/api/products/<product_id>", methods=["DELETE"])
@admin_required
def delete_product(product_id):
    database = get_db()
    _id = oid(product_id)
    if not _id:
        return jsonify({"error": "Invalid product id"}), 400
    result = database.products.delete_one({"_id": _id})
    if result.deleted_count == 0:
        return jsonify({"error": "Product not found"}), 404
    return jsonify({"message": "Product deleted"})


# =====================================================
# Cart — one cart document per user
# =====================================================
def get_cart_with_products(database, user_id):
    cart = database.carts.find_one({"user_id": user_id}) or {"user_id": user_id, "items": []}
    line_items = []
    total = 0.0
    for item in cart.get("items", []):
        product = database.products.find_one({"_id": oid(item["product_id"])})
        if not product:
            continue
        line_total = product["price"] * item["quantity"]
        total += line_total
        line_items.append(
            {
                "product_id": item["product_id"],
                "name": product["name"],
                "price": product["price"],
                "image_url": product.get("image_url", ""),
                "quantity": item["quantity"],
                "line_total": round(line_total, 2),
                "stock": product.get("stock", 0),
            }
        )
    return {"items": line_items, "total": round(total, 2)}


@app.route("/api/cart", methods=["GET"])
@jwt_required()
def get_cart():
    database = get_db()
    return jsonify(get_cart_with_products(database, get_jwt_identity()))


@app.route("/api/cart/items", methods=["POST"])
@jwt_required()
def upsert_cart_item():
    database = get_db()
    user_id = get_jwt_identity()
    data = request.get_json(force=True)
    product_id = data.get("product_id")
    quantity = int(data.get("quantity", 1))

    if not oid(product_id):
        return jsonify({"error": "Invalid product id"}), 400
    if quantity < 1:
        return jsonify({"error": "Quantity must be at least 1"}), 400

    cart = database.carts.find_one({"user_id": user_id})
    if not cart:
        database.carts.insert_one({"user_id": user_id, "items": [{"product_id": product_id, "quantity": quantity}]})
    else:
        items = cart.get("items", [])
        for item in items:
            if item["product_id"] == product_id:
                item["quantity"] = quantity
                break
        else:
            items.append({"product_id": product_id, "quantity": quantity})
        database.carts.update_one({"user_id": user_id}, {"$set": {"items": items}})

    return jsonify(get_cart_with_products(database, user_id))


@app.route("/api/cart/items/<product_id>", methods=["DELETE"])
@jwt_required()
def remove_cart_item(product_id):
    database = get_db()
    user_id = get_jwt_identity()
    database.carts.update_one(
        {"user_id": user_id}, {"$pull": {"items": {"product_id": product_id}}}
    )
    return jsonify(get_cart_with_products(database, user_id))


# =====================================================
# Orders
# =====================================================
@app.route("/api/orders/checkout", methods=["POST"])
@jwt_required()
def checkout():
    database = get_db()
    user_id = get_jwt_identity()
    data = request.get_json(force=True)
    shipping = data.get("shipping") or {}

    for field in ("name", "address", "city", "zip"):
        if not (shipping.get(field) or "").strip():
            return jsonify({"error": f"Shipping {field} is required"}), 400

    cart_data = get_cart_with_products(database, user_id)
    if not cart_data["items"]:
        return jsonify({"error": "Your cart is empty"}), 400

    # Validate stock before committing anything
    for item in cart_data["items"]:
        if item["quantity"] > item["stock"]:
            return jsonify({"error": f'Not enough stock for "{item["name"]}" (only {item["stock"]} left)'}), 409

    # Decrement stock
    for item in cart_data["items"]:
        database.products.update_one(
            {"_id": oid(item["product_id"])}, {"$inc": {"stock": -item["quantity"]}}
        )

    now = datetime.now(timezone.utc)
    order_doc = {
        "user_id": user_id,
        "items": [
            {
                "product_id": i["product_id"],
                "name": i["name"],
                "price": i["price"],
                "quantity": i["quantity"],
                "line_total": i["line_total"],
            }
            for i in cart_data["items"]
        ],
        "total": cart_data["total"],
        "status": "pending",
        "shipping": shipping,
        "created_at": now,
        "updated_at": now,
    }
    result = database.orders.insert_one(order_doc)
    order_doc["_id"] = result.inserted_id

    database.carts.update_one({"user_id": user_id}, {"$set": {"items": []}})

    return jsonify(serialize_order(order_doc)), 201


@app.route("/api/orders", methods=["GET"])
@jwt_required()
def my_orders():
    database = get_db()
    orders = database.orders.find({"user_id": get_jwt_identity()}).sort("created_at", -1)
    return jsonify([serialize_order(o) for o in orders])


@app.route("/api/orders/<order_id>", methods=["GET"])
@jwt_required()
def get_order(order_id):
    database = get_db()
    _id = oid(order_id)
    if not _id:
        return jsonify({"error": "Invalid order id"}), 400
    order = database.orders.find_one({"_id": _id})
    if not order:
        return jsonify({"error": "Order not found"}), 404
    if order["user_id"] != get_jwt_identity() and get_jwt().get("role") != "admin":
        return jsonify({"error": "Not authorized to view this order"}), 403
    return jsonify(serialize_order(order))


# =====================================================
# Admin — all orders, order status updates
# =====================================================
@app.route("/api/admin/orders", methods=["GET"])
@admin_required
def admin_all_orders():
    database = get_db()
    orders = list(database.orders.find({}).sort("created_at", -1))
    result = []
    for o in orders:
        serialized = serialize_order(o)
        user = database.users.find_one({"_id": oid(o["user_id"])})
        serialized["customer"] = {"name": user["name"], "email": user["email"]} if user else None
        result.append(serialized)
    return jsonify(result)


@app.route("/api/admin/orders/<order_id>/status", methods=["PATCH"])
@admin_required
def update_order_status(order_id):
    database = get_db()
    _id = oid(order_id)
    if not _id:
        return jsonify({"error": "Invalid order id"}), 400

    status = (request.get_json(force=True).get("status") or "").strip()
    if status not in ("pending", "processing", "shipped", "delivered", "cancelled"):
        return jsonify({"error": "Invalid status"}), 400

    result = database.orders.find_one_and_update(
        {"_id": _id},
        {"$set": {"status": status, "updated_at": datetime.now(timezone.utc)}},
        return_document=True,
    )
    if not result:
        return jsonify({"error": "Order not found"}), 404
    return jsonify(serialize_order(result))


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5000))
    app.run(host="0.0.0.0", port=port, debug=True)
