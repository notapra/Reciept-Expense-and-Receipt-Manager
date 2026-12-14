"""SQLAlchemy models for ReceiptWise."""
from datetime import datetime, timezone

from flask_login import UserMixin
from flask_sqlalchemy import SQLAlchemy
from werkzeug.security import check_password_hash, generate_password_hash

db = SQLAlchemy()


def utcnow():
    return datetime.now(timezone.utc)


class User(UserMixin, db.Model):
    __tablename__ = "users"

    id = db.Column(db.Integer, primary_key=True)
    email = db.Column(db.String(255), unique=True, nullable=False, index=True)
    password_hash = db.Column(db.String(255), nullable=False)
    is_platform_admin = db.Column(db.Boolean, default=False, nullable=False)
    created_at = db.Column(db.DateTime, default=utcnow, nullable=False)

    memberships = db.relationship("Membership", back_populates="user", lazy="dynamic")

    def set_password(self, password: str) -> None:
        # Never store plaintext — salted hash via werkzeug
        self.password_hash = generate_password_hash(password)

    def check_password(self, password: str) -> bool:
        return check_password_hash(self.password_hash, password)

    def to_dict(self):
        return {
            "id": self.id,
            "email": self.email,
            "is_platform_admin": self.is_platform_admin,
            "created_at": self.created_at.isoformat() if self.created_at else None,
        }


class Organization(db.Model):
    __tablename__ = "organizations"

    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(200), nullable=False)
    entity_type = db.Column(db.String(32), nullable=False)  # sole_proprietor | llc | s_corp
    created_at = db.Column(db.DateTime, default=utcnow, nullable=False)

    memberships = db.relationship("Membership", back_populates="org", lazy="dynamic")
    categories = db.relationship("Category", back_populates="org", lazy="dynamic")
    expenses = db.relationship("Expense", back_populates="org", lazy="dynamic")

    def to_dict(self, role=None):
        data = {
            "id": self.id,
            "name": self.name,
            "entity_type": self.entity_type,
            "created_at": self.created_at.isoformat() if self.created_at else None,
        }
        if role is not None:
            data["role"] = role
        return data


class Membership(db.Model):
    __tablename__ = "memberships"
    __table_args__ = (
        db.UniqueConstraint("user_id", "org_id", name="uq_membership_user_org"),
    )

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False)
    org_id = db.Column(db.Integer, db.ForeignKey("organizations.id"), nullable=False)
    role = db.Column(db.String(32), nullable=False)  # owner | admin | employee | accountant

    user = db.relationship("User", back_populates="memberships")
    org = db.relationship("Organization", back_populates="memberships")

    def to_dict(self):
        return {
            "id": self.id,
            "user_id": self.user_id,
            "org_id": self.org_id,
            "role": self.role,
            "email": self.user.email if self.user else None,
        }


class Invite(db.Model):
    __tablename__ = "invites"

    id = db.Column(db.Integer, primary_key=True)
    org_id = db.Column(db.Integer, db.ForeignKey("organizations.id"), nullable=False)
    code = db.Column(db.String(64), unique=True, nullable=False, index=True)
    role = db.Column(db.String(32), nullable=False)
    expires_at = db.Column(db.DateTime, nullable=False)
    used = db.Column(db.Boolean, default=False, nullable=False)

    org = db.relationship("Organization")

    def to_dict(self):
        return {
            "id": self.id,
            "org_id": self.org_id,
            "code": self.code,
            "role": self.role,
            "expires_at": self.expires_at.isoformat() if self.expires_at else None,
            "used": self.used,
        }


class Category(db.Model):
    __tablename__ = "categories"

    id = db.Column(db.Integer, primary_key=True)
    org_id = db.Column(db.Integer, db.ForeignKey("organizations.id"), nullable=False)
    name = db.Column(db.String(100), nullable=False)
    tax_line_label = db.Column(db.String(100), nullable=True)

    org = db.relationship("Organization", back_populates="categories")

    def to_dict(self):
        return {
            "id": self.id,
            "org_id": self.org_id,
            "name": self.name,
            "tax_line_label": self.tax_line_label,
        }


class Vendor(db.Model):
    __tablename__ = "vendors"

    id = db.Column(db.Integer, primary_key=True)
    org_id = db.Column(db.Integer, db.ForeignKey("organizations.id"), nullable=False)
    name = db.Column(db.String(200), nullable=False)

    def to_dict(self):
        return {"id": self.id, "org_id": self.org_id, "name": self.name}


class Receipt(db.Model):
    """One scanned/manual receipt that owns many line-item expenses."""

    __tablename__ = "receipts"
    __table_args__ = (db.Index("ix_receipt_org_date", "org_id", "date"),)

    id = db.Column(db.Integer, primary_key=True)
    org_id = db.Column(db.Integer, db.ForeignKey("organizations.id"), nullable=False)
    submitted_by = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False)
    vendor_id = db.Column(db.Integer, db.ForeignKey("vendors.id"), nullable=True)
    date = db.Column(db.Date, nullable=False)
    image_filename = db.Column(db.String(255), nullable=True)
    tax_total_cents = db.Column(db.Integer, nullable=True)
    created_at = db.Column(db.DateTime, default=utcnow, nullable=False)

    org = db.relationship("Organization")
    submitter = db.relationship("User", foreign_keys=[submitted_by])
    vendor = db.relationship("Vendor")
    items = db.relationship(
        "Expense",
        back_populates="receipt",
        lazy="dynamic",
        foreign_keys="Expense.receipt_id",
    )

    def active_items(self):
        return (
            self.items.filter(Expense.deleted_at.is_(None))
            .order_by(Expense.id.asc())
            .all()
        )

    def to_dict(self, include_items=False):
        items = self.active_items()
        total = sum(i.amount_cents for i in items)
        statuses = {i.status for i in items}
        if not statuses:
            status = "pending"
        elif statuses == {"approved"}:
            status = "approved"
        elif statuses == {"rejected"}:
            status = "rejected"
        elif "pending" in statuses:
            status = "pending"
        else:
            status = "mixed"

        data = {
            "id": self.id,
            "org_id": self.org_id,
            "submitted_by": self.submitted_by,
            "submitter_email": self.submitter.email if self.submitter else None,
            "vendor_id": self.vendor_id,
            "vendor_name": self.vendor.name if self.vendor else None,
            "date": self.date.isoformat() if self.date else None,
            "tax_total_cents": self.tax_total_cents,
            "amount_cents": total,
            "item_count": len(items),
            "status": status,
            "has_image": bool(self.image_filename),
            "created_at": self.created_at.isoformat() if self.created_at else None,
            "type": "receipt",
        }
        if include_items:
            data["items"] = [i.to_dict() for i in items]
        return data


class Expense(db.Model):
    __tablename__ = "expenses"
    __table_args__ = (
        db.Index("ix_expense_org_date", "org_id", "date"),
        db.Index("ix_expense_org_status", "org_id", "status"),
        db.Index("ix_expense_submitted_by", "submitted_by"),
        db.Index("ix_expense_receipt", "receipt_id"),
    )

    id = db.Column(db.Integer, primary_key=True)
    org_id = db.Column(db.Integer, db.ForeignKey("organizations.id"), nullable=False)
    submitted_by = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False)
    vendor_id = db.Column(db.Integer, db.ForeignKey("vendors.id"), nullable=True)
    category_id = db.Column(db.Integer, db.ForeignKey("categories.id"), nullable=True)
    receipt_id = db.Column(db.Integer, db.ForeignKey("receipts.id"), nullable=True)
    amount_cents = db.Column(db.Integer, nullable=False)  # never Float
    date = db.Column(db.Date, nullable=False)
    notes = db.Column(db.Text, nullable=True)
    status = db.Column(db.String(32), default="pending", nullable=False)
    rejection_note = db.Column(db.Text, nullable=True)
    is_personal = db.Column(db.Boolean, default=False, nullable=False)
    image_filename = db.Column(db.String(255), nullable=True)
    created_at = db.Column(db.DateTime, default=utcnow, nullable=False)
    updated_at = db.Column(db.DateTime, default=utcnow, onupdate=utcnow, nullable=False)
    deleted_at = db.Column(db.DateTime, nullable=True)  # soft delete

    org = db.relationship("Organization", back_populates="expenses")
    submitter = db.relationship("User", foreign_keys=[submitted_by])
    vendor = db.relationship("Vendor")
    category = db.relationship("Category")
    receipt = db.relationship(
        "Receipt",
        back_populates="items",
        foreign_keys=[receipt_id],
    )

    def to_dict(self):
        return {
            "id": self.id,
            "org_id": self.org_id,
            "submitted_by": self.submitted_by,
            "submitter_email": self.submitter.email if self.submitter else None,
            "vendor_id": self.vendor_id,
            "vendor_name": self.vendor.name if self.vendor else None,
            "category_id": self.category_id,
            "category_name": self.category.name if self.category else None,
            "receipt_id": self.receipt_id,
            "amount_cents": self.amount_cents,
            "date": self.date.isoformat() if self.date else None,
            "notes": self.notes,
            "status": self.status,
            "rejection_note": self.rejection_note,
            "is_personal": self.is_personal,
            "has_image": bool(
                self.image_filename
                or (self.receipt.image_filename if self.receipt else None)
            ),
            "created_at": self.created_at.isoformat() if self.created_at else None,
            "updated_at": self.updated_at.isoformat() if self.updated_at else None,
            "type": "expense",
        }


class AuditLog(db.Model):
    __tablename__ = "audit_logs"

    id = db.Column(db.Integer, primary_key=True)
    org_id = db.Column(db.Integer, db.ForeignKey("organizations.id"), nullable=False)
    user_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False)
    action = db.Column(db.String(64), nullable=False)
    record_type = db.Column(db.String(64), nullable=False)
    record_id = db.Column(db.Integer, nullable=True)
    timestamp = db.Column(db.DateTime, default=utcnow, nullable=False)

    user = db.relationship("User")

    def to_dict(self):
        return {
            "id": self.id,
            "org_id": self.org_id,
            "user_id": self.user_id,
            "user_email": self.user.email if self.user else None,
            "action": self.action,
            "record_type": self.record_type,
            "record_id": self.record_id,
            "timestamp": self.timestamp.isoformat() if self.timestamp else None,
        }
