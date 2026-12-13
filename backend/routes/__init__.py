"""Register all API blueprints."""
from routes.auth_routes import auth_bp
from routes.category_routes import category_bp
from routes.expense_routes import expense_bp
from routes.invite_routes import invite_bp
from routes.org_routes import org_bp
from routes.report_routes import report_bp


def register_blueprints(app):
    app.register_blueprint(auth_bp, url_prefix="/api")
    app.register_blueprint(org_bp, url_prefix="/api")
    app.register_blueprint(invite_bp, url_prefix="/api")
    app.register_blueprint(category_bp, url_prefix="/api")
    app.register_blueprint(expense_bp, url_prefix="/api")
    app.register_blueprint(report_bp, url_prefix="/api")
