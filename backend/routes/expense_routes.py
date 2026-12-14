"""Expense CRUD, uploads, soft delete, approve/reject."""
import json
import os
import uuid
from datetime import date, datetime, timezone

from flask import Blueprint, current_app, g, jsonify, request, send_file
from flask_login import current_user, login_required
from werkzeug.utils import secure_filename

from auth import require_membership, write_audit
from models import Category, Expense, Receipt, Vendor, db

expense_bp = Blueprint("expenses", __name__)

ALLOWED_EXTENSIONS = {"png", "jpg", "jpeg", "webp", "pdf"}
ALLOWED_MIMES = {
    "image/png",
    "image/jpeg",
    "image/webp",
    "application/pdf",
}
MAX_UPLOAD_BYTES = 5 * 1024 * 1024  # 5 MB


def _get_or_create_vendor(org_id, vendor_name):
    """Find or create a vendor belonging to this org."""
    if not vendor_name:
        return None
    name = vendor_name.strip()[:200]
    if not name:
        return None
    vendor = Vendor.query.filter_by(org_id=org_id, name=name).first()
    if not vendor:
        vendor = Vendor(org_id=org_id, name=name)
        db.session.add(vendor)
        db.session.flush()
    return vendor


def _validate_upload(file_storage):
    """Return (filename, error_response). filename is UUID-based on success."""
    if not file_storage or not file_storage.filename:
        return None, None

    original = secure_filename(file_storage.filename)
    ext = original.rsplit(".", 1)[-1].lower() if "." in original else ""
    if ext not in ALLOWED_EXTENSIONS:
        return None, (jsonify({"error": "File type not allowed (png/jpg/jpeg/webp/pdf)"}), 400)

    # Check size by seeking
    file_storage.stream.seek(0, os.SEEK_END)
    size = file_storage.stream.tell()
    file_storage.stream.seek(0)
    if size > MAX_UPLOAD_BYTES:
        return None, (jsonify({"error": "File too large (max 5 MB)"}), 400)

    mime = file_storage.mimetype or ""
    if mime not in ALLOWED_MIMES:
        return None, (jsonify({"error": "Invalid MIME type"}), 400)

    stored_name = f"{uuid.uuid4().hex}.{ext}"
    return stored_name, None


def _save_upload(file_storage, stored_name):
    upload_dir = current_app.config["UPLOAD_FOLDER"]
    os.makedirs(upload_dir, exist_ok=True)
    path = os.path.join(upload_dir, stored_name)
    file_storage.save(path)
    return path


def _get_expense_or_404(org_id, expense_id):
    """Tenant isolation: expense must belong to URL org_id. Soft-deleted → 404."""
    expense = Expense.query.filter_by(id=expense_id, org_id=org_id).first()
    if not expense or expense.deleted_at is not None:
        return None
    return expense


def _employee_owns(expense):
    """Employees may only see/edit their own expenses."""
    return g.org_role != "employee" or expense.submitted_by == current_user.id


def _filtered_expenses_query(org_id):
    """Shared filters for expense list / grouped feed."""
    q = Expense.query.filter_by(org_id=org_id).filter(Expense.deleted_at.is_(None))

    if g.org_role == "employee":
        q = q.filter_by(submitted_by=current_user.id)

    start = request.args.get("start")
    end = request.args.get("end")
    category_id = request.args.get("category_id", type=int)
    vendor = request.args.get("vendor")
    status = request.args.get("status")
    member_id = request.args.get("member_id", type=int)

    if start:
        try:
            q = q.filter(Expense.date >= date.fromisoformat(start))
        except ValueError:
            raise ValueError("Invalid start date")
    if end:
        try:
            q = q.filter(Expense.date <= date.fromisoformat(end))
        except ValueError:
            raise ValueError("Invalid end date")
    if category_id:
        q = q.filter_by(category_id=category_id)
    if vendor:
        q = q.join(Vendor).filter(Vendor.name.ilike(f"%{vendor}%"))
    if status:
        if status not in ("pending", "approved", "rejected"):
            raise ValueError("Invalid status")
        q = q.filter_by(status=status)
    if member_id and g.org_role != "employee":
        q = q.filter_by(submitted_by=member_id)
    return q


@expense_bp.route("/orgs/<int:org_id>/expenses", methods=["GET"])
@login_required
@require_membership()
def list_expenses(org_id):
    try:
        q = _filtered_expenses_query(org_id)
    except ValueError as e:
        return jsonify({"error": str(e)}), 400

    page = max(1, request.args.get("page", 1, type=int) or 1)
    per_page = min(100, max(1, request.args.get("per_page", 20, type=int) or 20))
    group_by_receipt = str(request.args.get("group_by_receipt", "1")).lower() in (
        "1",
        "true",
        "yes",
    )

    if not group_by_receipt:
        pagination = q.order_by(Expense.date.desc(), Expense.id.desc()).paginate(
            page=page, per_page=per_page, error_out=False
        )
        return jsonify({
            "expenses": [e.to_dict() for e in pagination.items],
            "page": pagination.page,
            "per_page": pagination.per_page,
            "total": pagination.total,
            "pages": pagination.pages,
        }), 200

    # Group line items under their receipt; keep manual expenses as standalone rows
    expenses = q.order_by(Expense.date.desc(), Expense.id.desc()).all()
    receipt_ids = {e.receipt_id for e in expenses if e.receipt_id}
    receipts = {}
    if receipt_ids:
        for r in Receipt.query.filter(
            Receipt.id.in_(receipt_ids), Receipt.org_id == org_id
        ).all():
            receipts[r.id] = r

    feed = []
    seen_receipts = set()
    for e in expenses:
        if e.receipt_id:
            if e.receipt_id in seen_receipts:
                continue
            seen_receipts.add(e.receipt_id)
            receipt = receipts.get(e.receipt_id)
            if receipt:
                feed.append(receipt.to_dict())
            else:
                feed.append(e.to_dict())
        else:
            feed.append(e.to_dict())

    total = len(feed)
    pages = max(1, (total + per_page - 1) // per_page) if total else 1
    page = min(page, pages)
    start_i = (page - 1) * per_page
    slice_ = feed[start_i : start_i + per_page]

    return jsonify({
        "expenses": slice_,
        "page": page,
        "per_page": per_page,
        "total": total,
        "pages": pages,
    }), 200


@expense_bp.route("/orgs/<int:org_id>/expenses/scan-receipt", methods=["POST"])
@login_required
@require_membership(roles=["owner", "admin", "employee"])
def scan_receipt(org_id):
    """
    Gemini Vision: extract receipt header + every line item.
    Does NOT create expenses — frontend opens Receipt Item Review first.
    """
    file_storage = request.files.get("image") or request.files.get("receipt")
    if not file_storage or not file_storage.filename:
        return jsonify({"error": "Receipt image is required"}), 400

    stored_name, err = _validate_upload(file_storage)
    if err:
        return err
    if not stored_name:
        return jsonify({"error": "Invalid upload"}), 400

    mime = file_storage.mimetype or "application/octet-stream"
    file_bytes = file_storage.read()
    if not file_bytes:
        return jsonify({"error": "Empty file"}), 400

    cats = Category.query.filter_by(org_id=org_id).order_by(Category.name).all()
    category_names = [c.name for c in cats]

    try:
        from receipt_ai import extract_receipt_fields

        extracted = extract_receipt_fields(file_bytes, mime, category_names)
    except RuntimeError as e:
        return jsonify({"error": str(e)}), 503
    except Exception:
        current_app.logger.exception("Receipt scan failed")
        return jsonify({"error": "Could not read receipt. Try again or enter details manually."}), 502

    # Attach category_id on each line item (and legacy top-level if present)
    name_to_id = {c.name: c.id for c in cats}
    for item in extracted.get("items") or []:
        cat_name = item.get("category_name")
        item["category_id"] = name_to_id.get(cat_name) if cat_name else None

    if extracted.get("category_name"):
        extracted["category_id"] = name_to_id.get(extracted["category_name"])
    else:
        extracted["category_id"] = None

    return jsonify(extracted), 200


@expense_bp.route("/orgs/<int:org_id>/receipts", methods=["POST"])
@login_required
@require_membership(roles=["owner", "admin", "employee"])
def create_receipt(org_id):
    """
    Create one Receipt + N line-item expenses from approved review rows.
    multipart: vendor, date, optional image/tax_total, items=JSON array.
    """
    if request.content_type and "multipart/form-data" in request.content_type:
        data = request.form
        file_storage = request.files.get("image")
    else:
        data = request.get_json(silent=True) or {}
        file_storage = None

    date_str = data.get("date")
    try:
        exp_date = date.fromisoformat(date_str)
    except (TypeError, ValueError):
        return jsonify({"error": "Valid date (YYYY-MM-DD) required"}), 400

    raw_items = data.get("items")
    if isinstance(raw_items, str):
        try:
            raw_items = json.loads(raw_items)
        except json.JSONDecodeError:
            return jsonify({"error": "items must be a JSON array"}), 400
    if not isinstance(raw_items, list) or not raw_items:
        return jsonify({"error": "At least one line item is required"}), 400

    parsed_items = []
    for i, raw in enumerate(raw_items):
        if not isinstance(raw, dict):
            return jsonify({"error": f"Item {i + 1} is invalid"}), 400
        try:
            amount_cents = int(raw.get("amount_cents"))
        except (TypeError, ValueError):
            return jsonify({"error": f"Item {i + 1}: amount_cents must be a positive integer"}), 400
        if amount_cents <= 0:
            return jsonify({"error": f"Item {i + 1}: amount_cents must be a positive integer"}), 400

        category = None
        category_id = raw.get("category_id")
        if category_id not in (None, "", "null"):
            try:
                category_id = int(category_id)
            except (TypeError, ValueError):
                return jsonify({"error": f"Item {i + 1}: invalid category_id"}), 400
            category = Category.query.filter_by(id=category_id, org_id=org_id).first()
            if not category:
                return jsonify({"error": f"Item {i + 1}: category not found"}), 400

        is_personal = str(raw.get("is_personal", "false")).lower() in ("true", "1", "yes")
        name = (raw.get("name") or raw.get("notes") or "Item").strip()[:200] or "Item"
        parsed_items.append({
            "amount_cents": amount_cents,
            "category": category,
            "is_personal": is_personal,
            "name": name,
        })

    vendor = _get_or_create_vendor(org_id, data.get("vendor") or data.get("vendor_name") or "")

    tax_total_cents = None
    if data.get("tax_total_cents") not in (None, ""):
        try:
            tax_total_cents = int(data.get("tax_total_cents"))
            if tax_total_cents < 0:
                tax_total_cents = None
        except (TypeError, ValueError):
            tax_total_cents = None
    elif data.get("tax_total") not in (None, ""):
        try:
            tax_total_cents = int(round(float(data.get("tax_total")) * 100))
        except (TypeError, ValueError):
            tax_total_cents = None

    image_filename = None
    if file_storage:
        stored_name, err = _validate_upload(file_storage)
        if err:
            return err
        if stored_name:
            _save_upload(file_storage, stored_name)
            image_filename = stored_name

    receipt = Receipt(
        org_id=org_id,
        submitted_by=current_user.id,
        vendor_id=vendor.id if vendor else None,
        date=exp_date,
        image_filename=image_filename,
        tax_total_cents=tax_total_cents,
    )
    db.session.add(receipt)
    db.session.flush()

    created = []
    for item in parsed_items:
        expense = Expense(
            org_id=org_id,
            submitted_by=current_user.id,
            vendor_id=vendor.id if vendor else None,
            category_id=item["category"].id if item["category"] else None,
            receipt_id=receipt.id,
            amount_cents=item["amount_cents"],
            date=exp_date,
            notes=item["name"],
            status="pending",
            is_personal=item["is_personal"],
            image_filename=None,
        )
        db.session.add(expense)
        db.session.flush()
        write_audit(org_id, current_user.id, "create", "expense", expense.id)
        created.append(expense)

    write_audit(org_id, current_user.id, "create", "receipt", receipt.id)
    db.session.commit()

    try:
        from sockets import emit_expense_submitted

        for expense in created:
            emit_expense_submitted(org_id, expense)
    except Exception:
        pass

    return jsonify(receipt.to_dict(include_items=True)), 201


@expense_bp.route("/orgs/<int:org_id>/receipts/<int:receipt_id>", methods=["GET"])
@login_required
@require_membership()
def get_receipt(org_id, receipt_id):
    receipt = Receipt.query.filter_by(id=receipt_id, org_id=org_id).first()
    if not receipt:
        return jsonify({"error": "Not found"}), 404
    if g.org_role == "employee" and receipt.submitted_by != current_user.id:
        return jsonify({"error": "Not found"}), 404
    return jsonify(receipt.to_dict(include_items=True)), 200


@expense_bp.route("/orgs/<int:org_id>/receipts/<int:receipt_id>/image", methods=["GET"])
@login_required
@require_membership()
def get_receipt_image(org_id, receipt_id):
    receipt = Receipt.query.filter_by(id=receipt_id, org_id=org_id).first()
    if not receipt or not receipt.image_filename:
        return jsonify({"error": "Not found"}), 404
    if g.org_role == "employee" and receipt.submitted_by != current_user.id:
        return jsonify({"error": "Not found"}), 404

    path = os.path.join(current_app.config["UPLOAD_FOLDER"], receipt.image_filename)
    if not os.path.isfile(path):
        return jsonify({"error": "File missing"}), 404
    return send_file(path)


@expense_bp.route("/orgs/<int:org_id>/expenses", methods=["POST"])
@login_required
@require_membership(roles=["owner", "admin", "employee"])
def create_expense(org_id):
    # multipart/form-data or JSON
    if request.content_type and "multipart/form-data" in request.content_type:
        data = request.form
        file_storage = request.files.get("image")
    else:
        data = request.get_json(silent=True) or {}
        file_storage = None

    try:
        amount_cents = int(data.get("amount_cents"))
    except (TypeError, ValueError):
        return jsonify({"error": "amount_cents must be a positive integer"}), 400
    if amount_cents <= 0:
        return jsonify({"error": "amount_cents must be a positive integer"}), 400

    date_str = data.get("date")
    try:
        exp_date = date.fromisoformat(date_str)
    except (TypeError, ValueError):
        return jsonify({"error": "Valid date (YYYY-MM-DD) required"}), 400

    notes = (data.get("notes") or "")[:2000] or None
    is_personal = str(data.get("is_personal", "false")).lower() in ("true", "1", "yes")

    category_id = data.get("category_id")
    category = None
    if category_id:
        try:
            category_id = int(category_id)
        except (TypeError, ValueError):
            return jsonify({"error": "Invalid category_id"}), 400
        category = Category.query.filter_by(id=category_id, org_id=org_id).first()
        if not category:
            return jsonify({"error": "Category not found in this organization"}), 400

    vendor_name = data.get("vendor") or data.get("vendor_name") or ""
    vendor = _get_or_create_vendor(org_id, vendor_name)

    image_filename = None
    if file_storage:
        stored_name, err = _validate_upload(file_storage)
        if err:
            return err
        if stored_name:
            _save_upload(file_storage, stored_name)
            image_filename = stored_name

    expense = Expense(
        org_id=org_id,
        submitted_by=current_user.id,
        vendor_id=vendor.id if vendor else None,
        category_id=category.id if category else None,
        amount_cents=amount_cents,
        date=exp_date,
        notes=notes,
        status="pending",
        is_personal=is_personal,
        image_filename=image_filename,
    )
    db.session.add(expense)
    db.session.flush()
    write_audit(org_id, current_user.id, "create", "expense", expense.id)
    db.session.commit()

    # Notify admins via Socket.IO
    try:
        from sockets import emit_expense_submitted

        emit_expense_submitted(org_id, expense)
    except Exception:
        pass

    return jsonify(expense.to_dict()), 201


@expense_bp.route("/orgs/<int:org_id>/expenses/<int:expense_id>", methods=["GET"])
@login_required
@require_membership()
def get_expense(org_id, expense_id):
    expense = _get_expense_or_404(org_id, expense_id)
    if not expense:
        return jsonify({"error": "Not found"}), 404
    if not _employee_owns(expense):
        return jsonify({"error": "Not found"}), 404
    return jsonify(expense.to_dict()), 200


@expense_bp.route("/orgs/<int:org_id>/expenses/<int:expense_id>", methods=["PATCH"])
@login_required
@require_membership(roles=["owner", "admin", "employee"])
def update_expense(org_id, expense_id):
    expense = _get_expense_or_404(org_id, expense_id)
    if not expense:
        return jsonify({"error": "Not found"}), 404

    # Employees may edit only their own PENDING expenses
    if g.org_role == "employee":
        if expense.submitted_by != current_user.id or expense.status != "pending":
            return jsonify({"error": "Forbidden"}), 403
    elif expense.status != "pending" and g.org_role not in ("owner", "admin"):
        return jsonify({"error": "Only pending expenses can be edited"}), 400

    data = request.get_json(silent=True) or {}

    if "amount_cents" in data:
        try:
            amount = int(data["amount_cents"])
        except (TypeError, ValueError):
            return jsonify({"error": "Invalid amount_cents"}), 400
        if amount <= 0:
            return jsonify({"error": "amount_cents must be positive"}), 400
        expense.amount_cents = amount

    if "date" in data:
        try:
            expense.date = date.fromisoformat(data["date"])
        except (TypeError, ValueError):
            return jsonify({"error": "Invalid date"}), 400

    if "notes" in data:
        expense.notes = (data["notes"] or "")[:2000] or None

    if "is_personal" in data:
        expense.is_personal = bool(data["is_personal"])

    if "category_id" in data:
        cid = data["category_id"]
        if cid is None:
            expense.category_id = None
        else:
            cat = Category.query.filter_by(id=int(cid), org_id=org_id).first()
            if not cat:
                return jsonify({"error": "Category not found in this organization"}), 400
            expense.category_id = cat.id

    if "vendor" in data or "vendor_name" in data:
        vendor = _get_or_create_vendor(org_id, data.get("vendor") or data.get("vendor_name"))
        expense.vendor_id = vendor.id if vendor else None

    expense.updated_at = datetime.now(timezone.utc)
    write_audit(org_id, current_user.id, "edit", "expense", expense.id)
    db.session.commit()
    return jsonify(expense.to_dict()), 200


@expense_bp.route("/orgs/<int:org_id>/expenses/<int:expense_id>", methods=["DELETE"])
@login_required
@require_membership(roles=["owner", "admin", "employee"])
def delete_expense(org_id, expense_id):
    expense = _get_expense_or_404(org_id, expense_id)
    if not expense:
        return jsonify({"error": "Not found"}), 404

    if g.org_role == "employee":
        if expense.submitted_by != current_user.id or expense.status != "pending":
            return jsonify({"error": "Forbidden"}), 403

    expense.deleted_at = datetime.now(timezone.utc)
    write_audit(org_id, current_user.id, "delete", "expense", expense.id)
    db.session.commit()
    return jsonify({"message": "Deleted"}), 200


@expense_bp.route("/orgs/<int:org_id>/expenses/<int:expense_id>/approve", methods=["POST"])
@login_required
@require_membership(roles=["owner", "admin"])
def approve_expense(org_id, expense_id):
    expense = _get_expense_or_404(org_id, expense_id)
    if not expense:
        return jsonify({"error": "Not found"}), 404
    if expense.status != "pending":
        return jsonify({"error": "Only pending expenses can be approved"}), 400
    if expense.submitted_by == current_user.id:
        return jsonify({"error": "Cannot approve your own expense"}), 403

    expense.status = "approved"
    expense.rejection_note = None
    expense.updated_at = datetime.now(timezone.utc)
    write_audit(org_id, current_user.id, "approve", "expense", expense.id)
    db.session.commit()

    try:
        from sockets import emit_expense_updated

        emit_expense_updated(org_id, expense)
    except Exception:
        pass

    return jsonify(expense.to_dict()), 200


@expense_bp.route("/orgs/<int:org_id>/expenses/<int:expense_id>/reject", methods=["POST"])
@login_required
@require_membership(roles=["owner", "admin"])
def reject_expense(org_id, expense_id):
    expense = _get_expense_or_404(org_id, expense_id)
    if not expense:
        return jsonify({"error": "Not found"}), 404
    if expense.status != "pending":
        return jsonify({"error": "Only pending expenses can be rejected"}), 400
    if expense.submitted_by == current_user.id:
        return jsonify({"error": "Cannot reject your own expense"}), 403

    data = request.get_json(silent=True) or {}
    note = (data.get("rejection_note") or data.get("note") or "").strip()
    if not note:
        return jsonify({"error": "Rejection note is required"}), 400

    expense.status = "rejected"
    expense.rejection_note = note[:2000]
    expense.updated_at = datetime.now(timezone.utc)
    write_audit(org_id, current_user.id, "reject", "expense", expense.id)
    db.session.commit()

    try:
        from sockets import emit_expense_updated

        emit_expense_updated(org_id, expense)
    except Exception:
        pass

    return jsonify(expense.to_dict()), 200


@expense_bp.route("/orgs/<int:org_id>/expenses/<int:expense_id>/image", methods=["GET"])
@login_required
@require_membership()
def get_expense_image(org_id, expense_id):
    """Serve receipt image only to authorized org members (not a public static folder)."""
    expense = _get_expense_or_404(org_id, expense_id)
    if not expense:
        return jsonify({"error": "Not found"}), 404
    if not _employee_owns(expense):
        return jsonify({"error": "Not found"}), 404

    filename = expense.image_filename
    if not filename and expense.receipt_id:
        receipt = Receipt.query.filter_by(id=expense.receipt_id, org_id=org_id).first()
        filename = receipt.image_filename if receipt else None
    if not filename:
        return jsonify({"error": "Not found"}), 404

    path = os.path.join(current_app.config["UPLOAD_FOLDER"], filename)
    if not os.path.isfile(path):
        return jsonify({"error": "File missing"}), 404

    return send_file(path)
