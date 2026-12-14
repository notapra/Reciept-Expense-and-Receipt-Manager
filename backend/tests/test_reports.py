from datetime import date, datetime, timezone

import pytest

from app import create_app
from models import Category, Expense, Membership, Organization, User, Vendor, db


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
        with app.test_client() as test_client:
            yield test_client
        db.drop_all()


def _seed(app):
    # Users and org
    owner = User(email="owner@test.com")
    owner.set_password("TestPass123!")
    emp = User(email="emp@test.com")
    emp.set_password("TestPass123!")
    db.session.add_all([owner, emp])
    db.session.flush()

    org = Organization(name="Acme", entity_type="llc")
    db.session.add(org)
    db.session.flush()

    db.session.add_all([
        Membership(user_id=owner.id, org_id=org.id, role="owner"),
        Membership(user_id=emp.id, org_id=org.id, role="employee"),
    ])

    # Categories and vendors
    cat_travel = Category(org_id=org.id, name="Travel", tax_line_label="Line 24a")
    cat_meals = Category(org_id=org.id, name="Meals", tax_line_label="Line 24b")
    v_delta = Vendor(org_id=org.id, name="Delta")
    v_uber = Vendor(org_id=org.id, name="Uber")
    db.session.add_all([cat_travel, cat_meals, v_delta, v_uber])
    db.session.flush()

    # 2025 active, prior-year pending, and soft-deleted expenses
    db.session.add_all([
        Expense(
            org_id=org.id, submitted_by=owner.id, category_id=cat_travel.id, vendor_id=v_delta.id,
            amount_cents=10000, date=date(2025, 1, 15), status="approved",
            is_personal=False, image_filename="r1.jpg",
        ),
        Expense(
            org_id=org.id, submitted_by=emp.id, category_id=cat_meals.id, vendor_id=v_uber.id,
            amount_cents=4000, date=date(2025, 1, 20), status="pending",
            is_personal=False, image_filename=None,
        ),
        Expense(
            org_id=org.id, submitted_by=owner.id, category_id=cat_travel.id, vendor_id=v_delta.id,
            amount_cents=6000, date=date(2025, 4, 10), status="rejected",
            is_personal=True, image_filename="r2.pdf",
        ),
        Expense(
            org_id=org.id, submitted_by=emp.id, category_id=None, vendor_id=None,
            amount_cents=2000, date=date(2025, 10, 5), status="approved",
            is_personal=True, image_filename="r3.png",
        ),
        Expense(
            org_id=org.id, submitted_by=owner.id, category_id=cat_travel.id, vendor_id=v_delta.id,
            amount_cents=9999, date=date(2024, 12, 15), status="pending",
            is_personal=False,
        ),
        Expense(
            org_id=org.id, submitted_by=emp.id, category_id=cat_meals.id, vendor_id=v_uber.id,
            amount_cents=8888, date=date(2025, 2, 1), status="pending",
            deleted_at=datetime.now(timezone.utc),
        ),
    ])

    # Ten vendors in 2023 to verify top-8 cap
    for i in range(1, 11):
        vendor = Vendor(org_id=org.id, name=f"Vendor {i:02d}")
        db.session.add(vendor)
        db.session.flush()
        db.session.add(Expense(
            org_id=org.id, submitted_by=owner.id, vendor_id=vendor.id,
            amount_cents=i * 1000, date=date(2023, 6, 1), status="approved",
        ))

    db.session.commit()
    app.config["TEST_ORG_ID"] = org.id


def _login(client, email):
    resp = client.post("/api/login", json={"email": email, "password": "TestPass123!"})
    assert resp.status_code == 200


def test_summary_enriched_keys_and_rollups(client):
    org_id = client.application.config["TEST_ORG_ID"]
    _login(client, "owner@test.com")

    resp = client.get(f"/api/orgs/{org_id}/summary?year=2025")
    assert resp.status_code == 200
    data = resp.get_json()

    assert data["year"] == 2025
    assert data["pending_count"] == 2
    assert data["totals"] == {
        "total_cents": 22000,
        "count": 4,
        "avg_cents": 5500,
        "approved_cents": 12000,
        "pending_cents": 4000,
        "rejected_cents": 6000,
        "business_cents": 14000,
        "personal_cents": 8000,
        "receipt_count": 3,
    }
    assert data["by_status"] == [
        {"status": "approved", "count": 2, "total_cents": 12000},
        {"status": "pending", "count": 1, "total_cents": 4000},
        {"status": "rejected", "count": 1, "total_cents": 6000},
    ]
    assert data["by_category"] == [
        {"category": "Travel", "tax_line_label": "Line 24a", "total_cents": 16000, "count": 2},
        {"category": "Meals", "tax_line_label": "Line 24b", "total_cents": 4000, "count": 1},
        {"category": "Uncategorized", "tax_line_label": None, "total_cents": 2000, "count": 1},
    ]
    assert data["top_vendors"] == [
        {"vendor": "Delta", "total_cents": 16000, "count": 2},
        {"vendor": "Uber", "total_cents": 4000, "count": 1},
        {"vendor": "Unassigned", "total_cents": 2000, "count": 1},
    ]
    assert data["quarterly"] == [
        {"quarter": "Q1", "total_cents": 14000, "count": 2},
        {"quarter": "Q2", "total_cents": 6000, "count": 1},
        {"quarter": "Q3", "total_cents": 0, "count": 0},
        {"quarter": "Q4", "total_cents": 2000, "count": 1},
    ]

    # Verify top-8 vendor limit
    cap_resp = client.get(f"/api/orgs/{org_id}/summary?year=2023")
    vendors = cap_resp.get_json()["top_vendors"]
    assert len(vendors) == 8
    assert vendors[0] == {"vendor": "Vendor 10", "total_cents": 10000, "count": 1}
    assert vendors[-1] == {"vendor": "Vendor 03", "total_cents": 3000, "count": 1}


def test_summary_12_month_completeness(client):
    org_id = client.application.config["TEST_ORG_ID"]
    _login(client, "owner@test.com")

    # Populated year has all 12 months in order with status splits
    data = client.get(f"/api/orgs/{org_id}/summary?year=2025").get_json()
    months = data["by_month"]
    assert [m["month"] for m in months] == list(range(1, 13))
    assert months[0] == {
        "month": 1,
        "total_cents": 14000,
        "approved_cents": 10000,
        "pending_cents": 4000,
        "rejected_cents": 0,
        "count": 2,
    }
    assert months[3] == {
        "month": 4,
        "total_cents": 6000,
        "approved_cents": 0,
        "pending_cents": 0,
        "rejected_cents": 6000,
        "count": 1,
    }
    assert months[1] == {
        "month": 2,
        "total_cents": 0,
        "approved_cents": 0,
        "pending_cents": 0,
        "rejected_cents": 0,
        "count": 0,
    }

    # Empty year still returns 12 zeroed months and 4 zeroed quarters
    empty = client.get(f"/api/orgs/{org_id}/summary?year=2020").get_json()
    assert len(empty["by_month"]) == 12
    assert all(m["total_cents"] == 0 and m["count"] == 0 for m in empty["by_month"])
    assert len(empty["quarterly"]) == 4
    assert empty["totals"]["avg_cents"] == 0
    assert empty["by_status"] == []


def test_summary_status_filter(client):
    org_id = client.application.config["TEST_ORG_ID"]
    _login(client, "owner@test.com")

    data = client.get(f"/api/orgs/{org_id}/summary?year=2025&status=approved").get_json()
    assert data["totals"] == {
        "total_cents": 12000,
        "count": 2,
        "avg_cents": 6000,
        "approved_cents": 12000,
        "pending_cents": 4000,
        "rejected_cents": 6000,
        "business_cents": 10000,
        "personal_cents": 2000,
        "receipt_count": 2,
    }
    assert [s["status"] for s in data["by_status"]] == ["approved", "pending", "rejected"]
    assert [c["category"] for c in data["by_category"]] == ["Travel", "Uncategorized"]
    assert data["by_month"][0]["total_cents"] == 10000
    assert data["by_month"][0]["pending_cents"] == 0
    assert data["by_month"][3]["total_cents"] == 0

    # status=all matches unfiltered summary
    all_data = client.get(f"/api/orgs/{org_id}/summary?year=2025&status=all").get_json()
    assert all_data["totals"]["total_cents"] == 22000


def test_summary_business_only_filter(client):
    org_id = client.application.config["TEST_ORG_ID"]
    _login(client, "owner@test.com")

    data = client.get(f"/api/orgs/{org_id}/summary?year=2025&business_only=true").get_json()
    assert data["totals"] == {
        "total_cents": 14000,
        "count": 2,
        "avg_cents": 7000,
        "approved_cents": 10000,
        "pending_cents": 4000,
        "rejected_cents": 0,
        "business_cents": 14000,
        "personal_cents": 8000,
        "receipt_count": 1,
    }
    assert data["by_status"] == [
        {"status": "approved", "count": 1, "total_cents": 10000},
        {"status": "pending", "count": 1, "total_cents": 4000},
    ]
    assert [c["category"] for c in data["by_category"]] == ["Travel", "Meals"]

    # Combined with status filter and case-insensitive truthy flag
    combo = client.get(
        f"/api/orgs/{org_id}/summary?year=2025&status=approved&business_only=YES"
    ).get_json()
    assert combo["totals"]["total_cents"] == 10000
    assert combo["totals"]["business_cents"] == 10000
    assert combo["totals"]["personal_cents"] == 2000
    assert combo["totals"]["pending_cents"] == 4000


def test_summary_invalid_status_returns_400(client):
    org_id = client.application.config["TEST_ORG_ID"]
    _login(client, "owner@test.com")

    resp = client.get(f"/api/orgs/{org_id}/summary?year=2025&status=bogus")
    assert resp.status_code == 400
    assert "error" in resp.get_json()


def test_summary_employee_scoping(client):
    org_id = client.application.config["TEST_ORG_ID"]
    _login(client, "emp@test.com")

    data = client.get(f"/api/orgs/{org_id}/summary?year=2025").get_json()
    assert data["pending_count"] == 1
    assert data["totals"] == {
        "total_cents": 6000,
        "count": 2,
        "avg_cents": 3000,
        "approved_cents": 2000,
        "pending_cents": 4000,
        "rejected_cents": 0,
        "business_cents": 4000,
        "personal_cents": 2000,
        "receipt_count": 1,
    }
    assert data["by_status"] == [
        {"status": "approved", "count": 1, "total_cents": 2000},
        {"status": "pending", "count": 1, "total_cents": 4000},
    ]
    assert [c["category"] for c in data["by_category"]] == ["Meals", "Uncategorized"]
    assert [v["vendor"] for v in data["top_vendors"]] == ["Uber", "Unassigned"]


def test_export_csv_business_only_filter(client):
    org_id = client.application.config["TEST_ORG_ID"]
    _login(client, "owner@test.com")

    all_csv = client.get(f"/api/orgs/{org_id}/export.csv?year=2025").get_data(as_text=True)
    assert "Delta" in all_csv
    assert "Uncategorized" in all_csv

    biz_csv = client.get(
        f"/api/orgs/{org_id}/export.csv?year=2025&business_only=true"
    ).get_data(as_text=True)
    assert "Delta" in biz_csv
    assert "Uncategorized" not in biz_csv
