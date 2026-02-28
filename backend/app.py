import os
import secrets
import sqlite3
from datetime import date
from functools import wraps

from flask import Flask, g, jsonify, request
from flask_cors import CORS
from werkzeug.security import check_password_hash, generate_password_hash

app = Flask(__name__)
CORS(app)

DATABASE = os.path.join(os.path.dirname(__file__), "simple_tasks.db")
ADMIN_USERNAME = "manager"
ADMIN_PASSWORD = "tsd4182996"


def get_db():
    if "db" not in g:
        conn = sqlite3.connect(DATABASE)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        g.db = conn
    return g.db


@app.teardown_appcontext
def close_db(_error):
    db = g.pop("db", None)
    if db is not None:
        db.close()


def init_db():
    with sqlite3.connect(DATABASE) as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL,
                password_plain TEXT,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS sessions (
                token TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS tasks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                title TEXT NOT NULL,
                completed INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS focus_daily (
                user_id INTEGER NOT NULL,
                day TEXT NOT NULL,
                minutes INTEGER NOT NULL DEFAULT 0,
                PRIMARY KEY (user_id, day),
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );
            """
        )
        columns = {
            row[1]
            for row in conn.execute("PRAGMA table_info(users)").fetchall()
        }
        if "password_plain" not in columns:
            conn.execute("ALTER TABLE users ADD COLUMN password_plain TEXT")

        manager_row = conn.execute(
            "SELECT id FROM users WHERE username = ?",
            (ADMIN_USERNAME,),
        ).fetchone()
        manager_hash = generate_password_hash(ADMIN_PASSWORD)
        if manager_row is None:
            conn.execute(
                """
                INSERT INTO users (username, password_hash, password_plain)
                VALUES (?, ?, ?)
                """,
                (ADMIN_USERNAME, manager_hash, ADMIN_PASSWORD),
            )
        else:
            conn.execute(
                """
                UPDATE users
                SET password_hash = ?, password_plain = ?
                WHERE username = ?
                """,
                (manager_hash, ADMIN_PASSWORD, ADMIN_USERNAME),
            )


def is_admin_user(user_obj):
    return user_obj.get("username") == ADMIN_USERNAME


def parse_bearer_token():
    auth_header = (request.headers.get("Authorization") or "").strip()
    if not auth_header.startswith("Bearer "):
        return None
    return auth_header.removeprefix("Bearer ").strip() or None


def require_auth(handler):
    @wraps(handler)
    def wrapper(*args, **kwargs):
        token = parse_bearer_token()
        if not token:
            return jsonify({"error": "authentication required"}), 401

        db = get_db()
        row = db.execute(
            """
            SELECT users.id, users.username
            FROM sessions
            JOIN users ON users.id = sessions.user_id
            WHERE sessions.token = ?
            """,
            (token,),
        ).fetchone()

        if row is None:
            return jsonify({"error": "invalid token"}), 401

        g.current_user = {
            "id": row["id"],
            "username": row["username"],
            "is_admin": row["username"] == ADMIN_USERNAME,
        }
        g.auth_token = token
        return handler(*args, **kwargs)

    return wrapper


def require_admin(handler):
    @wraps(handler)
    @require_auth
    def wrapper(*args, **kwargs):
        if not is_admin_user(g.current_user):
            return jsonify({"error": "admin access required"}), 403
        return handler(*args, **kwargs)

    return wrapper


@app.post("/auth/register")
def register():
    payload = request.get_json(silent=True) or {}
    username = (payload.get("username") or "").strip()
    password = payload.get("password") or ""

    if not username or not password:
        return jsonify({"error": "username and password are required"}), 400
    if len(username) < 3:
        return jsonify({"error": "username must be at least 3 chars"}), 400
    if len(password) < 6:
        return jsonify({"error": "password must be at least 6 chars"}), 400

    db = get_db()
    password_hash = generate_password_hash(password)

    try:
        cursor = db.execute(
            """
            INSERT INTO users (username, password_hash, password_plain)
            VALUES (?, ?, ?)
            """,
            (username, password_hash, password),
        )
        user_id = cursor.lastrowid
        token = secrets.token_urlsafe(32)
        db.execute(
            "INSERT INTO sessions (token, user_id) VALUES (?, ?)",
            (token, user_id),
        )
        db.commit()
    except sqlite3.IntegrityError:
        return jsonify({"error": "username already exists"}), 409

    return (
        jsonify(
            {
                "token": token,
                "user": {"id": user_id, "username": username, "is_admin": False},
            }
        ),
        201,
    )


@app.post("/auth/login")
def login():
    payload = request.get_json(silent=True) or {}
    username = (payload.get("username") or "").strip()
    password = payload.get("password") or ""

    if not username or not password:
        return jsonify({"error": "username and password are required"}), 400

    db = get_db()
    row = db.execute(
        "SELECT id, username, password_hash FROM users WHERE username = ?",
        (username,),
    ).fetchone()

    if row is None or not check_password_hash(row["password_hash"], password):
        return jsonify({"error": "invalid username or password"}), 401

    token = secrets.token_urlsafe(32)
    db.execute("INSERT INTO sessions (token, user_id) VALUES (?, ?)", (token, row["id"]))
    db.commit()
    return jsonify(
        {
            "token": token,
            "user": {
                "id": row["id"],
                "username": row["username"],
                "is_admin": row["username"] == ADMIN_USERNAME,
            },
        }
    )


@app.get("/auth/me")
@require_auth
def me():
    return jsonify({"user": g.current_user})


@app.post("/auth/logout")
@require_auth
def logout():
    db = get_db()
    db.execute("DELETE FROM sessions WHERE token = ?", (g.auth_token,))
    db.commit()
    return "", 204


@app.get("/tasks")
@require_auth
def get_tasks():
    db = get_db()
    rows = db.execute(
        """
        SELECT id, title, completed
        FROM tasks
        WHERE user_id = ?
        ORDER BY id DESC
        """,
        (g.current_user["id"],),
    ).fetchall()

    result = [
        {"id": row["id"], "title": row["title"], "completed": bool(row["completed"])}
        for row in rows
    ]
    return jsonify(result)


@app.post("/tasks")
@require_auth
def create_task():
    payload = request.get_json(silent=True) or {}
    title = (payload.get("title") or "").strip()

    if not title:
        return jsonify({"error": "title is required"}), 400

    completed = 1 if bool(payload.get("completed", False)) else 0
    db = get_db()
    cursor = db.execute(
        "INSERT INTO tasks (user_id, title, completed) VALUES (?, ?, ?)",
        (g.current_user["id"], title, completed),
    )
    db.commit()

    return (
        jsonify({"id": cursor.lastrowid, "title": title, "completed": bool(completed)}),
        201,
    )


@app.put("/tasks/<int:task_id>")
@require_auth
def update_task(task_id: int):
    db = get_db()
    row = db.execute(
        "SELECT id, title, completed FROM tasks WHERE id = ? AND user_id = ?",
        (task_id, g.current_user["id"]),
    ).fetchone()
    if row is None:
        return jsonify({"error": "task not found"}), 404

    payload = request.get_json(silent=True) or {}
    new_title = row["title"]
    new_completed = row["completed"]

    if "title" in payload:
        title = (payload.get("title") or "").strip()
        if not title:
            return jsonify({"error": "title cannot be empty"}), 400
        new_title = title

    if "completed" in payload:
        new_completed = 1 if bool(payload["completed"]) else 0

    db.execute(
        "UPDATE tasks SET title = ?, completed = ? WHERE id = ? AND user_id = ?",
        (new_title, new_completed, task_id, g.current_user["id"]),
    )
    db.commit()
    return jsonify({"id": task_id, "title": new_title, "completed": bool(new_completed)})


@app.delete("/tasks/<int:task_id>")
@require_auth
def delete_task(task_id: int):
    db = get_db()
    cursor = db.execute(
        "DELETE FROM tasks WHERE id = ? AND user_id = ?",
        (task_id, g.current_user["id"]),
    )
    db.commit()
    if cursor.rowcount == 0:
        return jsonify({"error": "task not found"}), 404

    return "", 204


@app.get("/focus-stats")
@require_auth
def get_focus_stats():
    db = get_db()
    rows = db.execute(
        """
        SELECT day, minutes
        FROM focus_daily
        WHERE user_id = ?
        ORDER BY day
        """,
        (g.current_user["id"],),
    ).fetchall()
    return jsonify([{"date": row["day"], "minutes": row["minutes"]} for row in rows])


@app.post("/focus-stats")
@require_auth
def add_focus_stats():
    payload = request.get_json(silent=True) or {}
    minutes = payload.get("minutes")
    stat_day = (payload.get("date") or date.today().isoformat()).strip()

    try:
        minutes = int(minutes)
    except (TypeError, ValueError):
        return jsonify({"error": "minutes must be an integer"}), 400

    if minutes <= 0:
        return jsonify({"error": "minutes must be greater than 0"}), 400

    db = get_db()
    db.execute(
        """
        INSERT INTO focus_daily (user_id, day, minutes)
        VALUES (?, ?, ?)
        ON CONFLICT(user_id, day)
        DO UPDATE SET minutes = minutes + excluded.minutes
        """,
        (g.current_user["id"], stat_day, minutes),
    )
    db.commit()
    return "", 204


@app.get("/admin/users")
@require_admin
def admin_users():
    db = get_db()
    rows = db.execute(
        """
        SELECT
            users.id,
            users.username,
            users.password_plain,
            COALESCE(SUM(focus_daily.minutes), 0) AS total_focus_minutes
        FROM users
        LEFT JOIN focus_daily ON focus_daily.user_id = users.id
        WHERE users.username != ?
        GROUP BY users.id, users.username, users.password_plain
        ORDER BY users.username
        """,
        (ADMIN_USERNAME,),
    ).fetchall()
    result = [
        {
            "id": row["id"],
            "username": row["username"],
            "password": row["password_plain"] or "",
            "total_focus_minutes": row["total_focus_minutes"],
        }
        for row in rows
    ]
    return jsonify(result)


if __name__ == "__main__":
    init_db()
    app.run(host="0.0.0.0", port=5000, debug=True)
