"""Flask-SocketIO: session-authenticated rooms for live expense updates."""
import os

from flask_login import current_user
from flask_socketio import SocketIO, emit, join_room, disconnect

from models import Membership

socketio = SocketIO()


def init_socketio(app):
    # Default to threading — eventlet + SQLAlchemy often deadlocks under gunicorn.
    mode = os.environ.get("SOCKETIO_ASYNC_MODE", "threading")
    socketio.init_app(
        app,
        cors_allowed_origins=app.config["FRONTEND_ORIGIN"],
        manage_session=False,  # use Flask session cookies
        async_mode=mode,
    )
    return socketio


@socketio.on("connect")
def on_connect():
    """Authenticate the socket connection using the Flask session."""
    if not current_user.is_authenticated:
        return False  # reject connection
    # Personal room for submitter notifications
    join_room(f"user_{current_user.id}")
    return True


@socketio.on("join_org")
def on_join_org(data):
    """
    Client sends {org_id}. Server verifies membership in DB,
    then joins org_<id>; admins/owners also join org_<id>_admins.
    """
    if not current_user.is_authenticated:
        emit("error", {"message": "Not authenticated"})
        disconnect()
        return

    org_id = data.get("org_id") if isinstance(data, dict) else None
    try:
        org_id = int(org_id)
    except (TypeError, ValueError):
        emit("error", {"message": "Invalid org_id"})
        return

    membership = Membership.query.filter_by(
        user_id=current_user.id, org_id=org_id
    ).first()
    if not membership:
        emit("error", {"message": "Not a member"})
        return

    join_room(f"org_{org_id}")
    if membership.role in ("owner", "admin"):
        join_room(f"org_{org_id}_admins")

    emit("joined", {"org_id": org_id, "role": membership.role})


def emit_expense_submitted(org_id, expense):
    """Notify admins when a new expense is submitted."""
    socketio.emit(
        "expense_submitted",
        {
            "id": expense.id,
            "org_id": org_id,
            "amount_cents": expense.amount_cents,
            "status": expense.status,
            "submitted_by": expense.submitted_by,
            "submitter_email": expense.submitter.email if expense.submitter else None,
            "date": expense.date.isoformat() if expense.date else None,
            "notes": expense.notes,
            "receipt_id": expense.receipt_id,
            "vendor_name": expense.vendor.name if expense.vendor else None,
        },
        room=f"org_{org_id}_admins",
    )


def emit_expense_updated(org_id, expense):
    """Notify submitter and admins on approve/reject."""
    payload = {
        "id": expense.id,
        "org_id": org_id,
        "status": expense.status,
        "amount_cents": expense.amount_cents,
        "rejection_note": expense.rejection_note,
    }
    socketio.emit("expense_updated", payload, room=f"user_{expense.submitted_by}")
    socketio.emit("expense_updated", payload, room=f"org_{org_id}_admins")
