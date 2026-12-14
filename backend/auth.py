"""Auth helpers: login manager, membership decorator, audit logging."""
from functools import wraps

from flask import current_app, jsonify
from flask_login import LoginManager, current_user
from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer

from models import AuditLog, Membership, db

login_manager = LoginManager()

# Role hierarchy for convenience checks
ROLE_RANK = {"employee": 1, "accountant": 2, "admin": 3, "owner": 4}
ADMIN_ROLES = ("owner", "admin")
ALL_ROLES = ("owner", "admin", "employee", "accountant")

_ACCESS_SALT = "receiptwise-access"
_CSRF_SALT = "receiptwise-csrf"


def _serializer(salt: str) -> URLSafeTimedSerializer:
    return URLSafeTimedSerializer(current_app.config["SECRET_KEY"], salt=salt)


def create_access_token(user_id: int) -> str:
    """Signed Bearer token for cross-origin APIs (Chrome blocks 3rd-party cookies)."""
    return _serializer(_ACCESS_SALT).dumps({"uid": int(user_id), "v": 1})


def access_token_max_age() -> int:
    lifetime = current_app.config.get("PERMANENT_SESSION_LIFETIME")
    if lifetime is not None and hasattr(lifetime, "total_seconds"):
        return int(lifetime.total_seconds())
    return 28800


def verify_access_token(token: str):
    try:
        data = _serializer(_ACCESS_SALT).loads(token, max_age=access_token_max_age())
        return int(data["uid"])
    except (BadSignature, SignatureExpired, KeyError, TypeError, ValueError):
        return None


def create_csrf_token() -> str:
    """Stateless CSRF token returned in JSON — no session cookie required."""
    return _serializer(_CSRF_SALT).dumps({"csrf": True})


def verify_csrf_token(token: str) -> bool:
    if not token:
        return False
    try:
        _serializer(_CSRF_SALT).loads(token, max_age=access_token_max_age())
        return True
    except (BadSignature, SignatureExpired):
        return False


@login_manager.user_loader
def load_user(user_id):
    from models import User

    return db.session.get(User, int(user_id))


@login_manager.request_loader
def load_user_from_request(req):
    """Accept Authorization: Bearer <access_token> when cookies are blocked cross-site."""
    from models import User

    auth = req.headers.get("Authorization", "")
    if not auth.lower().startswith("bearer "):
        return None
    token = auth.split(" ", 1)[1].strip()
    user_id = verify_access_token(token)
    if user_id is None:
        return None
    return db.session.get(User, user_id)


@login_manager.unauthorized_handler
def unauthorized():
    return jsonify({"error": "Authentication required"}), 401


def require_membership(roles=None):
    """
    Decorator for org-scoped routes.
    - 401 if not logged in
    - Loads Membership for (current_user, org_id) from the DATABASE
    - 403 if no membership or role not in allowed list
    Role is NEVER taken from the request body.
    Sets g.membership and g.org_role for the view.
    """
    allowed = tuple(roles) if roles else ALL_ROLES

    def decorator(fn):
        @wraps(fn)
        def wrapper(org_id, *args, **kwargs):
            from flask import g

            if not current_user.is_authenticated:
                return jsonify({"error": "Authentication required"}), 401

            membership = (
                Membership.query.filter_by(user_id=current_user.id, org_id=org_id).first()
            )
            if membership is None or membership.role not in allowed:
                return jsonify({"error": "Forbidden"}), 403

            g.membership = membership
            g.org_role = membership.role
            return fn(org_id, *args, **kwargs)

        return wrapper

    return decorator


def write_audit(org_id, user_id, action, record_type, record_id):
    """Create an AuditLog row (caller must commit in the same transaction)."""
    entry = AuditLog(
        org_id=org_id,
        user_id=user_id,
        action=action,
        record_type=record_type,
        record_id=record_id,
    )
    db.session.add(entry)
    return entry
