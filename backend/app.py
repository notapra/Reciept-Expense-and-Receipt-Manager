"""ReceiptWise Flask application factory."""
import os
from datetime import timedelta

from dotenv import load_dotenv
from flask import Flask, jsonify
from flask_cors import CORS
from flask_limiter import Limiter
from flask_limiter.util import get_remote_address
from flask_wtf.csrf import CSRFProtect, CSRFError

load_dotenv()

# Extensions created here; initialized in create_app
csrf = CSRFProtect()
limiter = Limiter(key_func=get_remote_address, default_limits=["200 per hour"])


def _ensure_sqlite_columns(db):
    """SQLite create_all does not ALTER existing tables — add new columns safely."""
    from sqlalchemy import inspect, text

    try:
        insp = inspect(db.engine)
    except Exception:
        return
    if "expenses" not in insp.get_table_names():
        return
    cols = {c["name"] for c in insp.get_columns("expenses")}
    if "receipt_id" not in cols:
        with db.engine.begin() as conn:
            conn.execute(text("ALTER TABLE expenses ADD COLUMN receipt_id INTEGER"))


def create_app(test_config=None):
    app = Flask(__name__)

    # --- Config ---
    secret = os.environ.get("SECRET_KEY", "dev-only-change-me")
    debug = os.environ.get("DEBUG", "False").lower() in ("1", "true", "yes")
    # Cross-site cookies required when UI and API are on different hosts (Render).
    cross_site = (
        os.environ.get("RENDER", "").lower() in ("1", "true", "yes")
        or os.environ.get("FORCE_HTTPS_COOKIES", "").lower() in ("1", "true", "yes")
        or not debug
    )
    frontend_origin = (
        os.environ.get("FRONTEND_ORIGIN", "http://localhost:5173") or ""
    ).rstrip("/")
    database_url = os.environ.get("DATABASE_URL")

    # Render/Heroku give postgres:// or postgresql:// — use psycopg3 driver
    if database_url:
        if database_url.startswith("postgres://"):
            database_url = database_url.replace("postgres://", "postgresql+psycopg://", 1)
        elif database_url.startswith("postgresql://") and "+psycopg" not in database_url.split("://", 1)[0]:
            database_url = database_url.replace("postgresql://", "postgresql+psycopg://", 1)

    basedir = os.path.abspath(os.path.dirname(__file__))
    default_db = "sqlite:///" + os.path.join(basedir, "receiptwise.db")

    # Lax for local same-origin proxy; None+Secure for cross-origin HTTPS (Render).
    cookie_samesite = "None" if cross_site else "Lax"
    cookie_secure = bool(cross_site)

    # eventlet greenlets break SQLAlchemy's threading locks unless NullPool is used
    engine_options = {}
    if os.environ.get("SOCKETIO_ASYNC_MODE", "threading") == "eventlet":
        from sqlalchemy.pool import NullPool

        engine_options["poolclass"] = NullPool

    app.config.update(
        SECRET_KEY=secret,
        DEBUG=debug if test_config is None else False,
        SQLALCHEMY_DATABASE_URI=database_url or default_db,
        SQLALCHEMY_TRACK_MODIFICATIONS=False,
        SQLALCHEMY_ENGINE_OPTIONS=engine_options,
        FRONTEND_ORIGIN=frontend_origin,
        UPLOAD_FOLDER=os.path.join(basedir, os.environ.get("UPLOAD_FOLDER", "uploads")),
        MAX_CONTENT_LENGTH=5 * 1024 * 1024,
        PERMANENT_SESSION_LIFETIME=timedelta(
            seconds=int(os.environ.get("PERMANENT_SESSION_LIFETIME", 28800))
        ),
        SESSION_COOKIE_HTTPONLY=True,
        SESSION_COOKIE_SAMESITE=cookie_samesite,
        SESSION_COOKIE_SECURE=cookie_secure,
        REMEMBER_COOKIE_HTTPONLY=True,
        REMEMBER_COOKIE_SAMESITE=cookie_samesite,
        REMEMBER_COOKIE_SECURE=cookie_secure,
        WTF_CSRF_TIME_LIMIT=None,
        WTF_CSRF_HEADERS=["X-CSRFToken", "X-CSRF-Token"],
        # API uses CORS + JSON Content-Type (+ optional Bearer). Session-cookie CSRF
        # fails when Chrome blocks third-party cookies across *.onrender.com.
        WTF_CSRF_CHECK_DEFAULT=False,
        WTF_CSRF_SSL_STRICT=False,
    )

    if test_config:
        app.config.update(test_config)

    # Trust Render/proxy HTTPS so Secure cookies and is_secure work correctly
    if cross_site:
        from werkzeug.middleware.proxy_fix import ProxyFix

        app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1, x_host=1)

    # --- Extensions ---
    from models import db
    from auth import login_manager

    db.init_app(app)
    login_manager.init_app(app)
    # "strong" ties the session to client IP; proxies/load balancers break CSRF/login.
    login_manager.session_protection = "basic" if cross_site else "strong"
    csrf.init_app(app)
    limiter.init_app(app)

    # CORS: credentials required; never "*"
    CORS(
        app,
        origins=[app.config["FRONTEND_ORIGIN"]],
        supports_credentials=True,
        allow_headers=[
            "Content-Type",
            "Authorization",
            "X-CSRFToken",
            "X-CSRF-Token",
        ],
        expose_headers=["X-CSRFToken", "X-CSRF-Token"],
    )

    # Rate-limit login and register (replace registered view callables)
    for endpoint in ("auth.login", "auth.register"):
        if endpoint in app.view_functions:
            app.view_functions[endpoint] = limiter.limit("10 per minute")(
                app.view_functions[endpoint]
            )

    # Blueprints
    from routes import register_blueprints
    from routes.auth_routes import auth_bp
    from routes.category_routes import category_bp
    from routes.expense_routes import expense_bp
    from routes.invite_routes import invite_bp
    from routes.org_routes import org_bp
    from routes.report_routes import report_bp

    register_blueprints(app)
    # Exempt JSON API from Flask-WTF session CSRF (stateless header token + CORS instead)
    for bp in (auth_bp, org_bp, invite_bp, category_bp, expense_bp, report_bp):
        csrf.exempt(bp)

    # Socket.IO
    from sockets import init_socketio, socketio

    init_socketio(app)

    # Flask-Admin
    from admin import init_admin

    init_admin(app)

    # Ensure upload dir exists
    os.makedirs(app.config["UPLOAD_FOLDER"], exist_ok=True)

    with app.app_context():
        db.create_all()
        _ensure_sqlite_columns(db)

    # --- Security headers ---
    @app.after_request
    def set_security_headers(response):
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["X-XSS-Protection"] = "1; mode=block"
        return response

    @app.before_request
    def make_session_permanent():
        from flask import session

        session.permanent = True

    # --- Error handlers (no stack traces to clients) ---
    @app.errorhandler(CSRFError)
    def handle_csrf(e):
        return jsonify({"error": "CSRF token missing or invalid"}), 400

    @app.errorhandler(400)
    def bad_request(e):
        return jsonify({"error": getattr(e, "description", "Bad request")}), 400

    @app.errorhandler(401)
    def unauthorized(e):
        return jsonify({"error": "Authentication required"}), 401

    @app.errorhandler(403)
    def forbidden(e):
        return jsonify({"error": "Forbidden"}), 403

    @app.errorhandler(404)
    def not_found(e):
        return jsonify({"error": "Not found"}), 404

    @app.errorhandler(429)
    def ratelimit(e):
        return jsonify({"error": "Too many requests"}), 429

    @app.errorhandler(500)
    def server_error(e):
        return jsonify({"error": "Internal server error"}), 500

    @app.route("/api/health")
    def health():
        return jsonify({"status": "ok"}), 200

    # Attach socketio for gunicorn/eventlet entry
    app.socketio = socketio
    return app


# Module-level app for gunicorn / seed / pytest
app = create_app()
socketio = app.socketio


if __name__ == "__main__":
    # Development server with Socket.IO
    debug = os.environ.get("DEBUG", "True").lower() in ("1", "true", "yes")
    socketio.run(app, host="0.0.0.0", port=5000, debug=debug)
