"""Organization and membership management."""
from flask import Blueprint, g, jsonify, request
from flask_login import current_user, login_required

from auth import ALL_ROLES, require_membership, write_audit
from models import Membership, Organization, User, db

org_bp = Blueprint("orgs", __name__)

VALID_ENTITY_TYPES = ("sole_proprietor", "llc", "s_corp")
DEFAULT_CATEGORIES = [
    "Rent",
    "Utilities",
    "Travel",
    "Meals",
    "Office Supplies",
    "Software",
    "Marketing",
    "Professional Services",
    "Other",
]


@org_bp.route("/orgs", methods=["POST"])
@login_required
def create_org():
    from models import Category

    data = request.get_json(silent=True) or {}
    name = (data.get("name") or "").strip()
    entity_type = (data.get("entity_type") or "").strip()

    if not name or len(name) > 200:
        return jsonify({"error": "Organization name is required (max 200 chars)"}), 400
    if entity_type not in VALID_ENTITY_TYPES:
        return jsonify({"error": "entity_type must be sole_proprietor, llc, or s_corp"}), 400

    org = Organization(name=name, entity_type=entity_type)
    db.session.add(org)
    db.session.flush()

    membership = Membership(user_id=current_user.id, org_id=org.id, role="owner")
    db.session.add(membership)

    for cat_name in DEFAULT_CATEGORIES:
        db.session.add(Category(org_id=org.id, name=cat_name))

    write_audit(org.id, current_user.id, "create", "organization", org.id)
    db.session.commit()

    return jsonify(org.to_dict(role="owner")), 201


@org_bp.route("/orgs/<int:org_id>", methods=["GET"])
@login_required
@require_membership()
def get_org(org_id):
    org = db.session.get(Organization, org_id)
    if not org:
        return jsonify({"error": "Not found"}), 404
    return jsonify(org.to_dict(role=g.org_role)), 200


@org_bp.route("/orgs/<int:org_id>/members", methods=["GET"])
@login_required
@require_membership()
def list_members(org_id):
    members = Membership.query.filter_by(org_id=org_id).all()
    return jsonify({"members": [m.to_dict() for m in members]}), 200


@org_bp.route("/orgs/<int:org_id>/members", methods=["POST"])
@login_required
@require_membership(roles=["owner"])
def add_member(org_id):
    """Directly add an existing user by email (owner only). Prefer invites for new users."""
    data = request.get_json(silent=True) or {}
    email = (data.get("email") or "").strip().lower()
    role = (data.get("role") or "employee").strip()

    if role not in ALL_ROLES or role == "owner":
        return jsonify({"error": "Invalid role"}), 400

    user = User.query.filter_by(email=email).first()
    if not user:
        return jsonify({"error": "User not found — ask them to register first, or use an invite"}), 404

    existing = Membership.query.filter_by(user_id=user.id, org_id=org_id).first()
    if existing:
        return jsonify({"error": "User is already a member"}), 400

    membership = Membership(user_id=user.id, org_id=org_id, role=role)
    db.session.add(membership)
    write_audit(org_id, current_user.id, "add_member", "membership", user.id)
    db.session.commit()
    return jsonify(membership.to_dict()), 201


@org_bp.route("/orgs/<int:org_id>/members/<int:user_id>", methods=["PATCH"])
@login_required
@require_membership(roles=["owner"])
def update_member(org_id, user_id):
    data = request.get_json(silent=True) or {}
    new_role = (data.get("role") or "").strip()

    if new_role not in ALL_ROLES:
        return jsonify({"error": "Invalid role"}), 400

    membership = Membership.query.filter_by(org_id=org_id, user_id=user_id).first()
    if not membership:
        return jsonify({"error": "Member not found"}), 404

    # Prevent demoting the last owner
    if membership.role == "owner" and new_role != "owner":
        owner_count = Membership.query.filter_by(org_id=org_id, role="owner").count()
        if owner_count <= 1:
            return jsonify({"error": "Cannot demote the last owner"}), 400

    membership.role = new_role
    write_audit(org_id, current_user.id, "role_change", "membership", user_id)
    db.session.commit()
    return jsonify(membership.to_dict()), 200


@org_bp.route("/orgs/<int:org_id>/members/<int:user_id>", methods=["DELETE"])
@login_required
@require_membership(roles=["owner"])
def remove_member(org_id, user_id):
    membership = Membership.query.filter_by(org_id=org_id, user_id=user_id).first()
    if not membership:
        return jsonify({"error": "Member not found"}), 404

    if membership.role == "owner":
        owner_count = Membership.query.filter_by(org_id=org_id, role="owner").count()
        if owner_count <= 1:
            return jsonify({"error": "Cannot remove the last owner"}), 400

    db.session.delete(membership)
    write_audit(org_id, current_user.id, "remove_member", "membership", user_id)
    db.session.commit()
    return jsonify({"message": "Member removed"}), 200
