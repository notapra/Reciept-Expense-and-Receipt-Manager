"""Register, login, logout, and /me endpoints."""
import re

from flask import Blueprint, jsonify, request
from flask_login import current_user, login_required, login_user, logout_user

from models import Membership, Organization, User, db

auth_bp = Blueprint("auth", __name__)

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
MIN_PASSWORD_LEN = 8


@auth_bp.route("/register", methods=["POST"])
def register():
    data = request.get_json(silent=True) or {}
    email = (data.get("email") or "").strip().lower()
    password = data.get("password") or ""

    if not email or not EMAIL_RE.match(email):
        return jsonify({"error": "Valid email is required"}), 400
    if len(password) < MIN_PASSWORD_LEN:
        return jsonify({"error": f"Password must be at least {MIN_PASSWORD_LEN} characters"}), 400
    if User.query.filter_by(email=email).first():
        return jsonify({"error": "Email already registered"}), 400

    user = User(email=email)
    user.set_password(password)
    db.session.add(user)
    db.session.commit()

    login_user(user, remember=True)
    return jsonify({"user": user.to_dict()}), 201


@auth_bp.route("/login", methods=["POST"])
def login():
    data = request.get_json(silent=True) or {}
    email = (data.get("email") or "").strip().lower()
    password = data.get("password") or ""

    # Generic error — do not reveal which field failed
    user = User.query.filter_by(email=email).first()
    if not user or not user.check_password(password):
        return jsonify({"error": "Invalid email or password"}), 401

    login_user(user, remember=True)
    return jsonify({"user": user.to_dict()}), 200


@auth_bp.route("/logout", methods=["POST"])
@login_required
def logout():
    logout_user()
    return jsonify({"message": "Logged out"}), 200


@auth_bp.route("/me", methods=["GET"])
@login_required
def me():
    memberships = Membership.query.filter_by(user_id=current_user.id).all()
    orgs = []
    for m in memberships:
        org = db.session.get(Organization, m.org_id)
        if org:
            orgs.append(org.to_dict(role=m.role))
    return jsonify({"user": current_user.to_dict(), "memberships": orgs}), 200


@auth_bp.route("/csrf-token", methods=["GET"])
def csrf_token():
    """Return a CSRF token for the frontend to send on mutating requests."""
    from flask_wtf.csrf import generate_csrf

    return jsonify({"csrf_token": generate_csrf()}), 200
