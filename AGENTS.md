# AGENTS.md

## Project Overview
Simple Tasks App is a lightweight full-stack todo application.
It provides a Python REST API for task CRUD and a plain HTML/CSS/JavaScript frontend for viewing, creating, and deleting tasks.

## Tech Stack
- Backend: Python 3.10+ with Flask
- Database: SQLite (`backend/simple_tasks.db`)
- API style: REST JSON (`/tasks` resources)
- Frontend: HTML, CSS, vanilla JavaScript (`fetch` API)
- Dependency management: `pip` + `backend/requirements.txt`

## Code Style
- Python:
  - Follow PEP 8.
  - Keep route handlers small and readable.
  - Validate request payloads and return clear HTTP status codes.
- JavaScript:
  - Use `const`/`let`, avoid global leaks.
  - Keep DOM rendering and API calls in separate functions when possible.
  - Handle async calls with `async/await`.
- HTML/CSS:
  - Use semantic HTML structure.
  - Keep class names simple and consistent.
  - Prefer maintainable, readable CSS over overly complex selectors.

## API Endpoints
Base URL: `http://127.0.0.1:5000`

- `POST /auth/register`
  - Registers a new user and returns auth token.
  - Request JSON: `{ "username": "alice", "password": "pass1234" }`

- `POST /auth/login`
  - Logs in user and returns auth token.
  - Request JSON: `{ "username": "alice", "password": "pass1234" }`
  - Admin account (seeded): `manager / tsd4182996`

- `GET /auth/me`
  - Returns current user.
  - Requires `Authorization: Bearer <token>`.

- `POST /auth/logout`
  - Logs out current token session.
  - Requires `Authorization: Bearer <token>`.

- `GET /tasks`
  - Returns all tasks.
  - User-scoped; returns tasks for current logged-in user only.
  - Requires `Authorization: Bearer <token>`.
  - Response: `200 OK` with JSON array.

- `POST /tasks`
  - Creates a task.
  - Requires `Authorization: Bearer <token>`.
  - Request JSON example: `{ "title": "Buy milk", "completed": false }`
  - Response: `201 Created` with created task JSON.

- `PUT /tasks/{id}`
  - Updates task title/completed state.
  - Requires `Authorization: Bearer <token>`.
  - Request JSON example: `{ "title": "Buy eggs", "completed": true }`
  - Response: `200 OK` with updated task JSON.

- `DELETE /tasks/{id}`
  - Deletes a task by id.
  - Requires `Authorization: Bearer <token>`.
  - Response: `204 No Content`.

- `GET /focus-stats`
  - Returns daily focus minutes for current user.
  - Requires `Authorization: Bearer <token>`.

- `POST /focus-stats`
  - Adds focus minutes for current user/day.
  - Requires `Authorization: Bearer <token>`.
  - Request JSON example: `{ "minutes": 25, "date": "2026-02-13" }`

- `GET /admin/users`
  - Admin-only endpoint.
  - Requires logging in as `manager`.
  - Returns all non-admin users with:
    - `username`
    - `password`
    - `total_focus_minutes`

## Setup & Running
1. Create virtual environment and install backend dependencies:
   - Windows PowerShell:
     - `cd backend`
     - `python -m venv .venv`
     - `.\.venv\Scripts\Activate.ps1`
     - `pip install -r requirements.txt`
2. Start backend server:
   - `python app.py`
3. Open frontend:
   - Open `frontend/index.html` directly in a browser.
   - Ensure backend is running at `http://127.0.0.1:5000`.

## Development Notes
- Add tests later under `backend/tests/` (e.g., with `pytest`) for API behavior.
- If formatting tools are introduced, recommended defaults are:
  - Python: `black`, `ruff`
  - Frontend: `prettier` (optional)
- Data persists in SQLite database (`backend/simple_tasks.db`).
