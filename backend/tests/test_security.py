"""Security tests: employee 403 on approve, tenant isolation, unauthenticated 401."""
import pytest

from app import create_app
from models import Category, Expense, Membership, Organization, User, db


@pytest.fixture
def client():
    app = create_app({
        "TESTING": True,
        "SQLALCHEMY_DATABASE_URI": "sqlite:///:memory:",
        "WTF_CSRF_ENABLED": False,
        "SECRET_KEY": "test-secret",
        "SESSION_COOKIE_SECURE": False,
        "FRONTEND_ORIGIN": "http://localhost:5173",
    })
    with app.app_context():
        db.create_all()
        _seed(app)
        with app.test_client() as client:
            yield client
        db.drop_all()


def _seed(app):
    """Two orgs with separate users for isolation tests."""
    # Org A
    owner_a = User(email="owner_a@test.com")
    owner_a.set_password("TestPass123!")
    emp_a = User(email="emp_a@test.com")
    emp_a.set_password("TestPass123!")
    admin_a = User(email="admin_a@test.com")
    admin_a.set_password("TestPass123!")

    # Org B
    owner_b = User(email="owner_b@test.com")
    owner_b.set_password("TestPass123!")

    for u in (owner_a, emp_a, admin_a, owner_b):
        db.session.add(u)
    db.session.flush()

    org_a = Organization(name="Org A", entity_type="llc")
    org_b = Organization(name="Org B", entity_type="llc")
    db.session.add_all([org_a, org_b])
    db.session.flush()

    db.session.add(Membership(user_id=owner_a.id, org_id=org_a.id, role="owner"))
    db.session.add(Membership(user_id=emp_a.id, org_id=org_a.id, role="employee"))
    db.session.add(Membership(user_id=admin_a.id, org_id=org_a.id, role="admin"))
    db.session.add(Membership(user_id=owner_b.id, org_id=org_b.id, role="owner"))

    cat_a = Category(org_id=org_a.id, name="Travel")
    cat_b = Category(org_id=org_b.id, name="Travel")
    db.session.add_all([cat_a, cat_b])
    db.session.flush()

    from datetime import date

    # Expense in Org A submitted by emp_a
    exp_a = Expense(
        org_id=org_a.id,
        submitted_by=emp_a.id,
        category_id=cat_a.id,
        amount_cents=5000,
        date=date.today(),
        status="pending",
    )
    # Expense in Org B
    exp_b = Expense(
        org_id=org_b.id,
        submitted_by=owner_b.id,
        category_id=cat_b.id,
        amount_cents=9000,
        date=date.today(),
        status="pending",
    )
    db.session.add_all([exp_a, exp_b])
    db.session.commit()

    # Stash ids on module for tests
    client_ids = {
        "org_a": org_a.id,
        "org_b": org_b.id,
        "exp_a": exp_a.id,
        "exp_b": exp_b.id,
        "emp_a": emp_a.id,
    }
    app.config["TEST_IDS"] = client_ids


def _login(client, email):
    return client.post(
        "/api/login",
        json={"email": email, "password": "TestPass123!"},
    )


def test_unauthenticated_gets_401(client):
    """Unauthenticated request to a protected route returns 401."""
    ids = client.application.config["TEST_IDS"]
    resp = client.get(f"/api/orgs/{ids['org_a']}/expenses")
    assert resp.status_code == 401


def test_employee_cannot_approve(client):
    """Employee gets 403 when trying to approve an expense."""
    ids = client.application.config["TEST_IDS"]
    _login(client, "emp_a@test.com")
    resp = client.post(
        f"/api/orgs/{ids['org_a']}/expenses/{ids['exp_a']}/approve"
    )
    assert resp.status_code == 403


def test_cross_org_expense_isolation(client):
    """User from Org A gets 404 (or 403) when accessing Org B's expense via Org A URL,
    and 403/404 when trying Org B routes without membership."""
    ids = client.application.config["TEST_IDS"]
    _login(client, "emp_a@test.com")

    # Wrong org_id in URL for expense that belongs to org B → 404 (tenant check)
    resp = client.get(
        f"/api/orgs/{ids['org_a']}/expenses/{ids['exp_b']}"
    )
    assert resp.status_code == 404

    # Accessing org B entirely without membership → 403
    resp = client.get(f"/api/orgs/{ids['org_b']}/expenses")
    assert resp.status_code == 403

    # Direct org B expense URL without membership → 403
    resp = client.get(
        f"/api/orgs/{ids['org_b']}/expenses/{ids['exp_b']}"
    )
    assert resp.status_code == 403
