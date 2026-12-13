"""Invite creation and acceptance."""
import secrets
from datetime import datetime, timedelta, timezone

from flask import Blueprint, jsonify, request
from flask_login import current_user, login_required

from auth import ALL_ROLES, require_membership, write_audit
from models import Invite, Membership, Organization, db

invite_bp = Blueprint("invites", __name__)


@invite_bp.route("/orgs/<int:org_id>/invites", methods=["POST"])
@login_required
@require_membership(roles=["owner"])
def create_invite(org_id):
    data = request.get_json(silent=True) or {}
    role = (data.get("role") or "employee").strip()

    if role not in ALL_ROLES or role == "owner":
        return jsonify({"error": "Invalid role (cannot invite as owner)"}), 400

    code = secrets.token_urlsafe(16)
    invite = Invite(
        org_id=org_id,
        code=code,
        role=role,
        expires_at=datetime.now(timezone.utc) + timedelta(days=7),
        used=False,
    )
    db.session.add(invite)
    write_audit(org_id, current_user.id, "create_invite", "invite", None)
    db.session.commit()
    return jsonify(invite.to_dict()), 201


@invite_bp.route("/invites/<code>/accept", methods=["POST"])
@login_required
def accept_invite(code):
    invite = Invite.query.filter_by(code=code).first()
    if not invite:
        return jsonify({"error": "Invite not found"}), 404
    if invite.used:
        return jsonify({"error": "Invite already used"}), 400

    expires = invite.expires_at
    if expires.tzinfo is None:
        expires = expires.replace(tzinfo=timezone.utc)
    if expires < datetime.now(timezone.utc):
        return jsonify({"error": "Invite expired"}), 400

    existing = Membership.query.filter_by(
        user_id=current_user.id, org_id=invite.org_id
    ).first()
    if existing:
        return jsonify({"error": "Already a member of this organization"}), 400

    membership = Membership(
        user_id=current_user.id, org_id=invite.org_id, role=invite.role
    )
    invite.used = True
    db.session.add(membership)
    write_audit(invite.org_id, current_user.id, "accept_invite", "membership", current_user.id)
    db.session.commit()

    org = db.session.get(Organization, invite.org_id)
    return jsonify({"membership": membership.to_dict(), "org": org.to_dict(role=invite.role)}), 200
