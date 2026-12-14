"""Flask-Admin — platform admins only."""
from flask import abort
from flask_admin import Admin, AdminIndexView, expose
from flask_admin.contrib.sqla import ModelView
from flask_login import current_user

from models import Category, Expense, Membership, Organization, Receipt, User, db


class SecureAdminIndexView(AdminIndexView):
    @expose("/")
    def index(self):
        if not current_user.is_authenticated or not current_user.is_platform_admin:
            abort(403)
        return super().index()

    def is_accessible(self):
        return current_user.is_authenticated and current_user.is_platform_admin

    def inaccessible_callback(self, name, **kwargs):
        abort(403)


class SecureModelView(ModelView):
    def is_accessible(self):
        return current_user.is_authenticated and current_user.is_platform_admin

    def inaccessible_callback(self, name, **kwargs):
        abort(403)


class UserAdmin(SecureModelView):
    column_exclude_list = ["password_hash"]
    form_excluded_columns = ["password_hash", "memberships"]
    column_searchable_list = ["email"]


class OrgAdmin(SecureModelView):
    column_searchable_list = ["name"]


class MembershipAdmin(SecureModelView):
    column_list = ["id", "user_id", "org_id", "role"]


class CategoryAdmin(SecureModelView):
    column_list = ["id", "org_id", "name", "tax_line_label"]


class ExpenseAdmin(SecureModelView):
    column_list = [
        "id", "org_id", "submitted_by", "receipt_id", "amount_cents", "date",
        "status", "is_personal", "created_at", "deleted_at",
    ]
    column_filters = ["status", "org_id"]


class ReceiptAdmin(SecureModelView):
    column_list = [
        "id", "org_id", "submitted_by", "vendor_id", "date",
        "tax_total_cents", "created_at",
    ]
    column_filters = ["org_id"]


def init_admin(app):
    admin = Admin(
        app,
        name="ReceiptWise Admin",
        index_view=SecureAdminIndexView(),
        url="/admin",
        template_mode="bootstrap4",
    )
    admin.add_view(UserAdmin(User, db.session))
    admin.add_view(OrgAdmin(Organization, db.session))
    admin.add_view(MembershipAdmin(Membership, db.session))
    admin.add_view(CategoryAdmin(Category, db.session))
    admin.add_view(ReceiptAdmin(Receipt, db.session))
    admin.add_view(ExpenseAdmin(Expense, db.session))
    return admin
