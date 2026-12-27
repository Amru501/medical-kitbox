from datetime import datetime, timezone
from uuid import UUID

from argon2 import PasswordHasher, Type
from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.admin.schemas import AdminUserCreate, AdminUserPatch, AdminUserRead
from app.auth.dependencies import require_role
from app.db.session import get_db
from app.models.refresh_token import RefreshToken
from app.models.user import User, UserRole
from app.security import enforce_sensitive_rate_limit
from app.services.audit import record_audit

router = APIRouter(prefix="/api/v1/admin/users", tags=["admin user management"])
_password_hasher = PasswordHasher(type=Type.ID)


def _facility_id(user: User) -> UUID:
    if user.facility_id is None:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Facility access denied")
    return user.facility_id


@router.get("", response_model=list[AdminUserRead])
def list_facility_users(
    admin: User = Depends(require_role(UserRole.hospital_admin)),
    db: Session = Depends(get_db),
) -> list[AdminUserRead]:
    facility_id = _facility_id(admin)
    users = db.scalars(
        select(User)
        .where(User.facility_id == facility_id)
        .order_by(User.created_at.desc(), User.id.desc())
    ).all()
    record_audit(
        db,
        actor_id=admin.id,
        action="admin.users_listed",
        resource_type="user",
        resource_id=None,
        facility_id=facility_id,
        result="success",
    )
    db.commit()
    return [AdminUserRead.model_validate(row) for row in users]


@router.post("", response_model=AdminUserRead, status_code=status.HTTP_201_CREATED)
def create_facility_user(
    payload: AdminUserCreate,
    request: Request,
    admin: User = Depends(require_role(UserRole.hospital_admin)),
    db: Session = Depends(get_db),
) -> AdminUserRead:
    enforce_sensitive_rate_limit(request, "admin_user_create")
    facility_id = _facility_id(admin)
    normalized_email = payload.email.casefold()
    existing = db.scalar(select(User.id).where(User.email == normalized_email))
    if existing is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Email is already registered")

    created = User(
        facility_id=facility_id,
        full_name=payload.full_name,
        email=normalized_email,
        password_hash=_password_hasher.hash(payload.password),
        role=UserRole(payload.role),
        is_active=True,
        totp_enabled=False,
    )
    db.add(created)
    db.flush()
    record_audit(
        db,
        actor_id=admin.id,
        action="admin.user_created",
        resource_type="user",
        resource_id=created.id,
        facility_id=facility_id,
        result="success",
    )
    db.commit()
    db.refresh(created)
    return AdminUserRead.model_validate(created)


@router.patch("/{user_id}", response_model=AdminUserRead)
def update_facility_user(
    user_id: UUID,
    payload: AdminUserPatch,
    request: Request,
    admin: User = Depends(require_role(UserRole.hospital_admin)),
    db: Session = Depends(get_db),
) -> AdminUserRead:
    enforce_sensitive_rate_limit(request, "admin_user_update")
    facility_id = _facility_id(admin)
    target = db.scalar(select(User).where(User.id == user_id).with_for_update())
    if target is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    if target.facility_id != facility_id or target.role == UserRole.system_operator:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Facility access denied")
    if target.id == admin.id and payload.is_active is False:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="You cannot deactivate your own account")

    if payload.full_name is not None:
        target.full_name = payload.full_name
    if payload.role is not None:
        target.role = UserRole(payload.role)
    if payload.is_active is not None:
        was_active = target.is_active
        target.is_active = payload.is_active
        if was_active and not payload.is_active:
            now = datetime.now(timezone.utc)
            db.execute(
                update(RefreshToken)
                .where(RefreshToken.user_id == target.id, RefreshToken.revoked_at.is_(None))
                .values(revoked_at=now)
            )

    record_audit(
        db,
        actor_id=admin.id,
        action="admin.user_updated",
        resource_type="user",
        resource_id=target.id,
        facility_id=facility_id,
        result="success",
    )
    db.commit()
    db.refresh(target)
    return AdminUserRead.model_validate(target)
