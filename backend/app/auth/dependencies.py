from collections.abc import Callable
from datetime import datetime, timezone
from uuid import UUID

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.auth.tokens import decode_access_token
from app.db.session import get_db
from app.models.user import User, UserRole
from app.models.refresh_token import RefreshToken


bearer_scheme = HTTPBearer(auto_error=False)


def require_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User:
    unauthorized = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Authentication required",
        headers={"WWW-Authenticate": "Bearer"},
    )
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise unauthorized
    try:
        user_id, session_id = decode_access_token(credentials.credentials)
    except (ValueError, RuntimeError):
        raise unauthorized
    refresh_session = db.get(RefreshToken, session_id)
    if refresh_session is None or refresh_session.revoked_at is not None:
        raise unauthorized
    expires_at = refresh_session.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if expires_at <= datetime.now(timezone.utc):
        raise unauthorized
    user = db.get(User, user_id)
    if user is None or not user.is_active:
        raise unauthorized
    return user


def require_role(*allowed_roles: UserRole | str) -> Callable:
    roles = {role.value if isinstance(role, UserRole) else role for role in allowed_roles}

    def dependency(user: User = Depends(require_user)) -> User:
        if user.role.value not in roles:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Insufficient role")
        return user

    return dependency


def require_facility_scope(
    facility_id: UUID,
    user: User = Depends(require_user),
) -> User:
    if user.role != UserRole.system_operator and user.facility_id != facility_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Facility access denied")
    return user
