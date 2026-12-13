"""Summary, CSV export, and audit log endpoints."""
import csv
import io
from datetime import date

from flask import Blueprint, Response, g, jsonify, request
from flask_login import current_user, login_required
from sqlalchemy import extract, func

from auth import require_membership
from models import AuditLog, Category, Expense, db

report_bp = Blueprint("reports", __name__)


def neutralize_csv(value):
    """Prefix cells starting with = + - @ to prevent CSV formula injection."""
    s = "" if value is None else str(value)
    if s and s[0] in ("=", "+", "-", "@"):
        return "'" + s
    return s


@report_bp.route("/orgs/<int:org_id>/summary", methods=["GET"])
@login_required
@require_membership()
def summary(org_id):
    year = request.args.get("year", type=int) or date.today().year

    base = Expense.query.filter(
        Expense.org_id == org_id,
        Expense.deleted_at.is_(None),
        extract("year", Expense.date) == year,
    )
    if g.org_role == "employee":
        base = base.filter(Expense.submitted_by == current_user.id)

    # By category
    by_category = (
        db.session.query(
            Category.name,
            func.coalesce(func.sum(Expense.amount_cents), 0),
        )
        .outerjoin(Category, Expense.category_id == Category.id)
        .filter(
            Expense.org_id == org_id,
            Expense.deleted_at.is_(None),
            extract("year", Expense.date) == year,
        )
    )
    if g.org_role == "employee":
        by_category = by_category.filter(Expense.submitted_by == current_user.id)
    by_category = by_category.group_by(Category.name).all()

    # By month
    by_month = (
        db.session.query(
            extract("month", Expense.date),
            func.coalesce(func.sum(Expense.amount_cents), 0),
        )
        .filter(
            Expense.org_id == org_id,
            Expense.deleted_at.is_(None),
            extract("year", Expense.date) == year,
        )
    )
    if g.org_role == "employee":
        by_month = by_month.filter(Expense.submitted_by == current_user.id)
    by_month = by_month.group_by(extract("month", Expense.date)).all()

    # By status
    by_status = (
        db.session.query(Expense.status, func.count(Expense.id), func.coalesce(func.sum(Expense.amount_cents), 0))
        .filter(
            Expense.org_id == org_id,
            Expense.deleted_at.is_(None),
            extract("year", Expense.date) == year,
        )
    )
    if g.org_role == "employee":
        by_status = by_status.filter(Expense.submitted_by == current_user.id)
    by_status = by_status.group_by(Expense.status).all()

    pending_q = Expense.query.filter_by(org_id=org_id, status="pending").filter(
        Expense.deleted_at.is_(None)
    )
    if g.org_role == "employee":
        pending_q = pending_q.filter_by(submitted_by=current_user.id)
    pending_count = pending_q.count()

    return jsonify({
        "year": year,
        "by_category": [
            {"category": name or "Uncategorized", "total_cents": int(total)}
            for name, total in by_category
        ],
        "by_month": [
            {"month": int(month), "total_cents": int(total)}
            for month, total in by_month
        ],
        "by_status": [
            {"status": status, "count": count, "total_cents": int(total)}
            for status, count, total in by_status
        ],
        "pending_count": pending_count,
    }), 200


@report_bp.route("/orgs/<int:org_id>/export.csv", methods=["GET"])
@login_required
@require_membership(roles=["owner", "admin", "accountant"])
def export_csv(org_id):
    """APPROVED, non-deleted expenses for the year, grouped by category."""
    year = request.args.get("year", type=int) or date.today().year

    expenses = (
        Expense.query.filter(
            Expense.org_id == org_id,
            Expense.deleted_at.is_(None),
            Expense.status == "approved",
            extract("year", Expense.date) == year,
        )
        .order_by(Expense.category_id, Expense.date)
        .all()
    )

    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow([
        "Category", "Date", "Vendor", "Amount", "Notes", "Submitter", "Tax Line"
    ])

    for e in expenses:
        amount_dollars = f"{e.amount_cents / 100:.2f}"
        writer.writerow([
            neutralize_csv(e.category.name if e.category else "Uncategorized"),
            neutralize_csv(e.date.isoformat() if e.date else ""),
            neutralize_csv(e.vendor.name if e.vendor else ""),
            neutralize_csv(amount_dollars),
            neutralize_csv(e.notes or ""),
            neutralize_csv(e.submitter.email if e.submitter else ""),
            neutralize_csv(e.category.tax_line_label if e.category else ""),
        ])

    return Response(
        output.getvalue(),
        mimetype="text/csv",
        headers={"Content-Disposition": f"attachment; filename=expenses_{year}.csv"},
    )


@report_bp.route("/orgs/<int:org_id>/audit", methods=["GET"])
@login_required
@require_membership(roles=["owner", "admin"])
def audit_log(org_id):
    page = max(1, request.args.get("page", 1, type=int) or 1)
    per_page = min(100, max(1, request.args.get("per_page", 25, type=int) or 25))

    pagination = (
        AuditLog.query.filter_by(org_id=org_id)
        .order_by(AuditLog.timestamp.desc())
        .paginate(page=page, per_page=per_page, error_out=False)
    )
    return jsonify({
        "entries": [e.to_dict() for e in pagination.items],
        "page": pagination.page,
        "per_page": pagination.per_page,
        "total": pagination.total,
        "pages": pagination.pages,
    }), 200
