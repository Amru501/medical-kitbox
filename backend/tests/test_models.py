from datetime import date
from uuid import uuid4

import pytest
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db.session import Base
from app.models import Facility, Household, Person, User, UserRole


def test_identity_models_and_unique_constraints(test_engine):
    Base.metadata.create_all(test_engine)
    suffix = uuid4().hex

    with test_engine.connect() as connection:
        transaction = connection.begin()
        with Session(bind=connection) as session:
            facility = Facility(
                name="Synthetic Community Clinic",
                code=f"TEST-{suffix}",
                facility_type="clinic",
                address="Synthetic test address",
            )
            session.add(facility)
            session.flush()

            worker = User(
                facility_id=facility.id,
                full_name="Synthetic Worker",
                email=f"worker-{suffix}@example.test",
                password_hash="synthetic-test-hash",
                role=UserRole.worker,
            )
            session.add(worker)
            session.flush()

            household = Household(
                house_name="Synthetic Household",
                building_number="TEST-1",
                village_or_ward="Synthetic Ward",
                primary_facility_id=facility.id,
            )
            session.add(household)
            session.flush()

            session.add_all(
                [
                    Person(
                        household_id=household.id,
                        full_name="Synthetic Adult",
                        date_of_birth=date(1980, 1, 1),
                        sex="unspecified",
                        relationship_to_head="head",
                        blood_group="unknown",
                    ),
                    Person(
                        household_id=household.id,
                        full_name="Synthetic Child",
                        date_of_birth=date(2015, 1, 1),
                        sex="unspecified",
                        relationship_to_head="child",
                        blood_group="unknown",
                    ),
                ]
            )
            session.flush()
            assert session.query(Person).filter_by(household_id=household.id).count() == 2

            with pytest.raises(IntegrityError):
                with session.begin_nested():
                    session.add(
                        User(
                            facility_id=facility.id,
                            full_name="Duplicate Synthetic Worker",
                            email=worker.email,
                            password_hash="synthetic-test-hash",
                            role=UserRole.worker,
                        )
                    )
                    session.flush()

            with pytest.raises(IntegrityError):
                with session.begin_nested():
                    session.add(
                        Facility(
                            name="Duplicate Synthetic Facility",
                            code=facility.code,
                            facility_type="clinic",
                            address="Synthetic test address",
                        )
                    )
                    session.flush()

        transaction.rollback()
