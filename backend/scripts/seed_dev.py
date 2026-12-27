"""Create synthetic development facilities and one user for each role."""

from argon2 import PasswordHasher, Type
from sqlalchemy import select

from app.config import settings
from app.db.session import SessionLocal
from app.models import Facility, User, UserRole


def main() -> None:
    password = settings.dev_seed_password
    if not password:
        raise SystemExit("Set DEV_SEED_PASSWORD in the environment before running this script.")

    hasher = PasswordHasher(type=Type.ID)
    with SessionLocal.begin() as db:
        facilities = {
            "DEV-CENTRAL": ("Synthetic Central Facility", "hospital", "Synthetic address A"),
            "DEV-CLINIC": ("Synthetic Community Clinic", "clinic", "Synthetic address B"),
        }
        facility_by_code: dict[str, Facility] = {}
        for code, (name, facility_type, address) in facilities.items():
            facility = db.scalar(select(Facility).where(Facility.code == code))
            if facility is None:
                facility = Facility(
                    name=name,
                    code=code,
                    facility_type=facility_type,
                    address=address,
                )
                db.add(facility)
                db.flush()
            facility_by_code[code] = facility

        seed_users = (
            ("worker", "Synthetic Worker", "worker@example.test", UserRole.worker, "DEV-CLINIC"),
            ("doctor", "Synthetic Doctor", "doctor@example.test", UserRole.doctor, "DEV-CENTRAL"),
            (
                "hospital-admin",
                "Synthetic Hospital Admin",
                "hospital-admin@example.test",
                UserRole.hospital_admin,
                "DEV-CENTRAL",
            ),
            (
                "system-operator",
                "Synthetic System Operator",
                "system-operator@example.test",
                UserRole.system_operator,
                None,
            ),
            (
                "doctor-clinic",
                "Synthetic Clinic Doctor",
                "doctor-clinic@example.test",
                UserRole.doctor,
                "DEV-CLINIC",
            ),
            (
                "admin-clinic",
                "Synthetic Clinic Admin",
                "admin-clinic@example.test",
                UserRole.hospital_admin,
                "DEV-CLINIC",
            ),
            ("worker2", "Synthetic Worker Two", "worker2@example.test", UserRole.worker, "DEV-CLINIC"),
        )
        for _, full_name, email, role, facility_code in seed_users:
            existing = db.scalar(select(User).where(User.email == email))
            if existing is None:
                db.add(
                    User(
                        facility_id=(facility_by_code[facility_code].id if facility_code else None),
                        full_name=full_name,
                        email=email,
                        password_hash=hasher.hash(password),
                        role=role,
                    )
                )
    print("Seeded synthetic development facilities and users.")


if __name__ == "__main__":
    main()
