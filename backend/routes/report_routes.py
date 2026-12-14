"""Summary, CSV export, and audit log endpoints."""
import csv
import io
from datetime import date

from flask import Blueprint, Response, g, jsonify, request
from flask_login import current_user, login_required
from sqlalchemy import extract

from auth import require_membership
from models import AuditLog, Category, Expense, Vendor, db

report_bp = Blueprint("reports", __name__)

STATUS_ORDER = ("approved", "pending", "rejected")
TRUTHY_FLAGS = {"1", "true", "yes"}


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
    # Parse query filters
    year = request.args.get("year", type=int) or date.today().year
    raw_status = (request.args.get("status") or "").strip().lower()
    if raw_status in ("", "all"):
        status_filter = None
    elif raw_status in STATUS_ORDER:
        status_filter = raw_status
    else:
        return jsonify({"error": "Invalid status"}), 400
    business_only = (request.args.get("business_only") or "").strip().lower() in TRUTHY_FLAGS

    # Fetch year expenses in one lean query
    q = (
        db.session.query(
            Expense.amount_cents,
            Expense.date,
            Expense.status,
            Expense.is_personal,
            Expense.image_filename,
            Category.name,
            Category.tax_line_label,
            Vendor.name,
        )
        .outerjoin(Category, Expense.category_id == Category.id)
        .outerjoin(Vendor, Expense.vendor_id == Vendor.id)
        .filter(
            Expense.org_id == org_id,
            Expense.deleted_at.is_(None),
            extract("year", Expense.date) == year,
        )
    )
    if g.org_role == "employee":
        q = q.filter(Expense.submitted_by == current_user.id)
    rows = q.all()

    # Aggregate totals and breakdowns
    status_agg = {s: {"count": 0, "total_cents": 0} for s in STATUS_ORDER}
    business_cents = personal_cents = 0
    total_cents = count = receipt_count = 0
    months = [
        {
            "month": m,
            "total_cents": 0,
            "approved_cents": 0,
            "pending_cents": 0,
            "rejected_cents": 0,
            "count": 0,
        }
        for m in range(1, 13)
    ]
    cat_agg = {}
    vendor_agg = {}

    for amount, exp_date, status, is_personal, image_filename, cat_name, tax_line, vendor_name in rows:
        amount = int(amount)
        matches_business = not (business_only and is_personal)
        matches_status = status_filter is None or status == status_filter

        if matches_business and status in status_agg:
            status_agg[status]["count"] += 1
            status_agg[status]["total_cents"] += amount

        if matches_status:
            if is_personal:
                personal_cents += amount
            else:
                business_cents += amount

        if not (matches_business and matches_status):
            continue

        total_cents += amount
        count += 1
        if image_filename:
            receipt_count += 1

        slot = months[exp_date.month - 1]
        slot["total_cents"] += amount
        slot["count"] += 1
        if status in status_agg:
            slot[f"{status}_cents"] += amount

        cat_key = cat_name or "Uncategorized"
        cat = cat_agg.get(cat_key)
        if cat is None:
            cat_agg[cat_key] = {
                "category": cat_key,
                "tax_line_label": tax_line,
                "total_cents": amount,
                "count": 1,
            }
        else:
            cat["total_cents"] += amount
            cat["count"] += 1
            if not cat["tax_line_label"] and tax_line:
                cat["tax_line_label"] = tax_line

        v_key = vendor_name or "Unassigned"
        vendor = vendor_agg.get(v_key)
        if vendor is None:
            vendor_agg[v_key] = {"vendor": v_key, "total_cents": amount, "count": 1}
        else:
            vendor["total_cents"] += amount
            vendor["count"] += 1

    # Build rollups and all-time pending count
    by_status = [
        {"status": s, "count": status_agg[s]["count"], "total_cents": status_agg[s]["total_cents"]}
        for s in STATUS_ORDER
        if status_agg[s]["count"] > 0
    ]
    by_category = sorted(cat_agg.values(), key=lambda c: (-c["total_cents"], c["category"]))
    top_vendors = sorted(vendor_agg.values(), key=lambda v: (-v["total_cents"], v["vendor"]))[:8]
    quarterly = [
        {
            "quarter": f"Q{q + 1}",
            "total_cents": sum(m["total_cents"] for m in months[q * 3:(q + 1) * 3]),
            "count": sum(m["count"] for m in months[q * 3:(q + 1) * 3]),
        }
        for q in range(4)
    ]

    pending_q = Expense.query.filter_by(org_id=org_id, status="pending").filter(
        Expense.deleted_at.is_(None)
    )
    if g.org_role == "employee":
        pending_q = pending_q.filter_by(submitted_by=current_user.id)
    pending_count = pending_q.count()

    return jsonify({
        "year": year,
        "totals": {
            "total_cents": total_cents,
            "count": count,
            "avg_cents": round(total_cents / count) if count else 0,
            "approved_cents": status_agg["approved"]["total_cents"],
            "pending_cents": status_agg["pending"]["total_cents"],
            "rejected_cents": status_agg["rejected"]["total_cents"],
            "business_cents": business_cents,
            "personal_cents": personal_cents,
            "receipt_count": receipt_count,
        },
        "by_category": by_category,
        "by_month": months,
        "quarterly": quarterly,
        "by_status": by_status,
        "top_vendors": top_vendors,
        "pending_count": pending_count,
    }), 200


@report_bp.route("/orgs/<int:org_id>/export.csv", methods=["GET"])
@login_required
@require_membership(roles=["owner", "admin", "accountant"])
def export_csv(org_id):
    """APPROVED, non-deleted expenses for the year, grouped by category."""
    year = request.args.get("year", type=int) or date.today().year
    business_only = (request.args.get("business_only") or "").strip().lower() in TRUTHY_FLAGS

    q = Expense.query.filter(
        Expense.org_id == org_id,
        Expense.deleted_at.is_(None),
        Expense.status == "approved",
        extract("year", Expense.date) == year,
    )
    if business_only:
        q = q.filter(Expense.is_personal.is_(False))
    expenses = q.order_by(Expense.category_id, Expense.date).all()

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
