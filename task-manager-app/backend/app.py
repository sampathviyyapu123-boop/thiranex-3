"""
Task Management Application — Backend API
Stack: Python 3 + Flask + MongoDB (PyMongo) + JWT auth + Socket.IO (real-time)

IMPORTANT: eventlet.monkey_patch() must run before anything else is imported,
or Socket.IO's async mode breaks in production (gunicorn + eventlet worker).
"""
import eventlet
eventlet.monkey_patch()

import os
from datetime import datetime, timedelta, timezone

from bson import ObjectId
from bson.errors import InvalidId
from flask import Flask, jsonify, request
from flask_cors import CORS
from flask_jwt_extended import (
    JWTManager,
    create_access_token,
    get_jwt_identity,
    jwt_required,
    decode_token,
)
from flask_socketio import SocketIO, join_room
from pymongo import MongoClient
from werkzeug.security import generate_password_hash, check_password_hash
from dotenv import load_dotenv

load_dotenv()

app = Flask(__name__)
CORS(app)

app.config["JWT_SECRET_KEY"] = os.environ.get("JWT_SECRET_KEY", "dev-secret-change-me")
app.config["JWT_ACCESS_TOKEN_EXPIRES"] = timedelta(days=7)
jwt = JWTManager(app)

socketio = SocketIO(app, cors_allowed_origins="*", async_mode="eventlet")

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


def oid(task_id):
    try:
        return ObjectId(task_id)
    except InvalidId:
        return None


def serialize_task(t):
    return {
        "id": str(t["_id"]),
        "title": t["title"],
        "description": t.get("description", ""),
        "status": t.get("status", "todo"),
        "priority": t.get("priority", "medium"),
        "due_date": t.get("due_date"),
        "created_at": t["created_at"].isoformat(),
        "updated_at": t["updated_at"].isoformat(),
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
        "created_at": datetime.now(timezone.utc),
    }
    result = database.users.insert_one(user_doc)
    user_id = str(result.inserted_id)
    token = create_access_token(identity=user_id)
    return jsonify({"token": token, "user": {"id": user_id, "name": name, "email": email}}), 201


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
    token = create_access_token(identity=user_id)
    return jsonify(
        {"token": token, "user": {"id": user_id, "name": user["name"], "email": user["email"]}}
    )


@app.route("/api/auth/me", methods=["GET"])
@jwt_required()
def me():
    database = get_db()
    user = database.users.find_one({"_id": ObjectId(get_jwt_identity())})
    if not user:
        return jsonify({"error": "User not found"}), 404
    return jsonify({"id": str(user["_id"]), "name": user["name"], "email": user["email"]})


# =====================================================
# Tasks (all scoped to the logged-in user)
# =====================================================
@app.route("/api/tasks", methods=["GET"])
@jwt_required()
def get_tasks():
    database = get_db()
    user_id = get_jwt_identity()
    tasks = database.tasks.find({"user_id": user_id}).sort("created_at", 1)
    return jsonify([serialize_task(t) for t in tasks])


@app.route("/api/tasks", methods=["POST"])
@jwt_required()
def create_task():
    database = get_db()
    user_id = get_jwt_identity()
    data = request.get_json(force=True)
    title = (data.get("title") or "").strip()
    if not title:
        return jsonify({"error": "title is required"}), 400

    now = datetime.now(timezone.utc)
    task_doc = {
        "user_id": user_id,
        "title": title,
        "description": (data.get("description") or "").strip(),
        "status": data.get("status") if data.get("status") in ("todo", "in_progress", "done") else "todo",
        "priority": data.get("priority") if data.get("priority") in ("low", "medium", "high") else "medium",
        "due_date": data.get("due_date") or None,
        "created_at": now,
        "updated_at": now,
    }
    result = database.tasks.insert_one(task_doc)
    task_doc["_id"] = result.inserted_id
    payload = serialize_task(task_doc)

    socketio.emit("task_created", payload, room=user_id)
    return jsonify(payload), 201


@app.route("/api/tasks/<task_id>", methods=["PUT"])
@jwt_required()
def update_task(task_id):
    database = get_db()
    user_id = get_jwt_identity()
    _id = oid(task_id)
    if not _id:
        return jsonify({"error": "Invalid task id"}), 400

    data = request.get_json(force=True)
    updates = {"updated_at": datetime.now(timezone.utc)}
    for field in ("title", "description", "due_date"):
        if field in data:
            updates[field] = data[field]
    if "status" in data and data["status"] in ("todo", "in_progress", "done"):
        updates["status"] = data["status"]
    if "priority" in data and data["priority"] in ("low", "medium", "high"):
        updates["priority"] = data["priority"]

    result = database.tasks.find_one_and_update(
        {"_id": _id, "user_id": user_id},
        {"$set": updates},
        return_document=True,
    )
    if not result:
        return jsonify({"error": "Task not found"}), 404

    payload = serialize_task(result)
    socketio.emit("task_updated", payload, room=user_id)
    return jsonify(payload)


@app.route("/api/tasks/<task_id>", methods=["DELETE"])
@jwt_required()
def delete_task(task_id):
    database = get_db()
    user_id = get_jwt_identity()
    _id = oid(task_id)
    if not _id:
        return jsonify({"error": "Invalid task id"}), 400

    result = database.tasks.delete_one({"_id": _id, "user_id": user_id})
    if result.deleted_count == 0:
        return jsonify({"error": "Task not found"}), 404

    socketio.emit("task_deleted", {"id": task_id}, room=user_id)
    return jsonify({"message": "Task deleted"})


# =====================================================
# Socket.IO — join a private room per user so task events
# only go to that user's own open tabs/devices
# =====================================================
@socketio.on("join")
def handle_join(data):
    token = (data or {}).get("token", "")
    try:
        decoded = decode_token(token)
        user_id = decoded["sub"]
        join_room(user_id)
    except Exception:
        pass  # ignore bad tokens; client just won't get live updates


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5000))
    socketio.run(app, host="0.0.0.0", port=port, debug=True)
