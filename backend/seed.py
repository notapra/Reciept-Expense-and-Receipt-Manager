"""Seed demo data for ReceiptWise. Run: python seed.py"""
import random
from datetime import date, timedelta

from app import app
from models import (
    Category,
    Expense,
    Membership,
    Organization,
    User,
    Vendor,
    db,
)

DEMO_PASSWORD = "DemoPass123!"

VENDORS = [
    "Amazon Business", "Staples", "Uber", "Delta Airlines", "WeWork",
    "Adobe", "Google Workspace", "Office Depot", "Starbucks", "FedEx",
    "Zoom", "Slack", "Home Depot", "Shell Gas", "Hilton Hotels",
]

NOTES = [
    "Monthly subscription", "Client meeting", "Office restock",
    "Conference travel", "Software license", "Team lunch",
    "Shipping supplies", "Equipment", "Cloud services", None,
]


def seed():
    with app.app_context():
        db.drop_all()
        db.create_all()

        # Platform admin
        platform_admin = User(email="platform@receiptwise.demo", is_platform_admin=True)
        platform_admin.set_password(DEMO_PASSWORD)
        db.session.add(platform_admin)

        # Org users
        owner = User(email="owner@demo.com")
        owner.set_password(DEMO_PASSWORD)
        admin = User(email="admin@demo.com")
        admin.set_password(DEMO_PASSWORD)
        emp1 = User(email="employee1@demo.com")
        emp1.set_password(DEMO_PASSWORD)
        emp2 = User(email="employee2@demo.com")
        emp2.set_password(DEMO_PASSWORD)
        accountant = User(email="accountant@demo.com")
        accountant.set_password(DEMO_PASSWORD)

        for u in (owner, admin, emp1, emp2, accountant):
            db.session.add(u)
        db.session.flush()

        org = Organization(name="Demo S-Corp LLC", entity_type="s_corp")
        db.session.add(org)
        db.session.flush()

        for user, role in (
            (owner, "owner"),
            (admin, "admin"),
            (emp1, "employee"),
            (emp2, "employee"),
            (accountant, "accountant"),
        ):
            db.session.add(Membership(user_id=user.id, org_id=org.id, role=role))

        # Default categories
        cat_names = [
            "Rent", "Utilities", "Travel", "Meals", "Office Supplies",
            "Software", "Marketing", "Professional Services", "Other",
        ]
        categories = []
        for name in cat_names:
            c = Category(org_id=org.id, name=name)
            db.session.add(c)
            categories.append(c)
        db.session.flush()

        vendors = []
        for name in VENDORS:
            v = Vendor(org_id=org.id, name=name)
            db.session.add(v)
            vendors.append(v)
        db.session.flush()

        # ~30 fake expenses across statuses and months
        submitters = [emp1, emp2, admin, owner]
        statuses = (
            ["pending"] * 8 + ["approved"] * 16 + ["rejected"] * 6
        )
        random.seed(42)
        today = date.today()

        for i in range(30):
            submitter = random.choice(submitters)
            status = statuses[i]
            months_ago = random.randint(0, 11)
            day = random.randint(1, 28)
            exp_date = date(today.year, today.month, 1) - timedelta(days=months_ago * 28)
            exp_date = exp_date.replace(day=min(day, 28))

            expense = Expense(
                org_id=org.id,
                submitted_by=submitter.id,
                vendor_id=random.choice(vendors).id,
                category_id=random.choice(categories).id,
                amount_cents=random.randint(500, 250000),
                date=exp_date,
                notes=random.choice(NOTES),
                status=status,
                rejection_note="Does not meet policy" if status == "rejected" else None,
                is_personal=random.random() < 0.1,
            )
            db.session.add(expense)

        db.session.commit()

        print("=" * 50)
        print("ReceiptWise demo data seeded!")
        print("=" * 50)
        print(f"Org: Demo S-Corp LLC (id={org.id})")
        print(f"Password for all demo users: {DEMO_PASSWORD}")
        print()
        print("  platform@receiptwise.demo  (platform admin)")
        print("  owner@demo.com             (owner)")
        print("  admin@demo.com             (admin)")
        print("  employee1@demo.com         (employee)")
        print("  employee2@demo.com         (employee)")
        print("  accountant@demo.com        (accountant)")
        print("=" * 50)


if __name__ == "__main__":
    seed()
