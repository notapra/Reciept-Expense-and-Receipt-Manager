"""Category CRUD — admin+ for writes."""
from flask import Blueprint, jsonify, request
from flask_login import current_user, login_required

from auth import require_membership, write_audit
from models import Category, db

category_bp = Blueprint("categories", __name__)


@category_bp.route("/orgs/<int:org_id>/categories", methods=["GET"])
@login_required
@require_membership()
def list_categories(org_id):
    cats = Category.query.filter_by(org_id=org_id).order_by(Category.name).all()
    return jsonify({"categories": [c.to_dict() for c in cats]}), 200


@category_bp.route("/orgs/<int:org_id>/categories", methods=["POST"])
@login_required
@require_membership(roles=["owner", "admin"])
def create_category(org_id):
    data = request.get_json(silent=True) or {}
    name = (data.get("name") or "").strip()
    tax_line = (data.get("tax_line_label") or "").strip() or None

    if not name or len(name) > 100:
        return jsonify({"error": "Category name required (max 100 chars)"}), 400

    cat = Category(org_id=org_id, name=name, tax_line_label=tax_line)
    db.session.add(cat)
    db.session.flush()
    write_audit(org_id, current_user.id, "create", "category", cat.id)
    db.session.commit()
    return jsonify(cat.to_dict()), 201


@category_bp.route("/orgs/<int:org_id>/categories/<int:cat_id>", methods=["PATCH"])
@login_required
@require_membership(roles=["owner", "admin"])
def update_category(org_id, cat_id):
    cat = Category.query.filter_by(id=cat_id, org_id=org_id).first()
    if not cat:
        return jsonify({"error": "Not found"}), 404

    data = request.get_json(silent=True) or {}
    if "name" in data:
        name = (data["name"] or "").strip()
        if not name or len(name) > 100:
            return jsonify({"error": "Invalid name"}), 400
        cat.name = name
    if "tax_line_label" in data:
        cat.tax_line_label = (data["tax_line_label"] or "").strip() or None

    write_audit(org_id, current_user.id, "edit", "category", cat.id)
    db.session.commit()
    return jsonify(cat.to_dict()), 200


@category_bp.route("/orgs/<int:org_id>/categories/<int:cat_id>", methods=["DELETE"])
@login_required
@require_membership(roles=["owner", "admin"])
def delete_category(org_id, cat_id):
    cat = Category.query.filter_by(id=cat_id, org_id=org_id).first()
    if not cat:
        return jsonify({"error": "Not found"}), 404

    write_audit(org_id, current_user.id, "delete", "category", cat.id)
    db.session.delete(cat)
    db.session.commit()
    return jsonify({"message": "Deleted"}), 200
