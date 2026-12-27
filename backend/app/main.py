from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.admin.routes import router as admin_router
from app.audit.routes import router as audit_router
from app.auth.dependencies import require_user
from app.auth.routes import router as auth_router
from app.auth.schemas import CurrentUserResponse
from app.config import settings
from app.consents.routes import router as consents_router
from app.db.session import get_db
from app.hospital.routes import router as hospital_router
from app.households.routes import router as households_router
from app.models.user import User
from app.patient.routes import router as patient_router
from app.reports.routes import router as reports_router
from app.security import (
    RequestSizeLimitMiddleware,
    SecurityHeadersMiddleware,
    register_error_handlers,
)
from app.sync.routes import router as sync_router
from app.visits.routes import router as visits_router


app = FastAPI(
    title="Smart Medical Kitbox API",
    description="The consent endpoints implement a prototype workflow and are not a legally certified system.",
)
register_error_handlers(app)

# Narrow CORS allowlist loaded from environment settings (wildcards are rejected).
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "Accept"],
)
app.add_middleware(RequestSizeLimitMiddleware, max_bytes=settings.max_request_body_bytes)
app.add_middleware(SecurityHeadersMiddleware)

app.include_router(admin_router)
app.include_router(auth_router)
app.include_router(audit_router)
app.include_router(households_router)
app.include_router(visits_router)
app.include_router(sync_router)
app.include_router(hospital_router)
app.include_router(consents_router)
app.include_router(patient_router)
app.include_router(reports_router)


@app.get("/api/v1/health")
def health(db: Session = Depends(get_db)) -> dict[str, str]:
    db.execute(text("SELECT 1"))
    return {"status": "ok"}


@app.get("/api/v1/ready")
def readiness(db: Session = Depends(get_db)) -> JSONResponse:
    """Readiness probe verifying database connectivity and required non-dev secrets."""
    checks: dict[str, str] = {}
    ready = True

    try:
        db.execute(text("SELECT 1"))
        checks["database"] = "ok"
    except Exception:
        checks["database"] = "error"
        ready = False

    if settings.environment.casefold() != "development":
        secret = settings.auth_signing_secret
        if len(secret.encode("utf-8")) < 32 or secret.startswith("replace-with-"):
            checks["auth_secret"] = "error"
            ready = False
        else:
            checks["auth_secret"] = "ok"

    return JSONResponse(
        status_code=200 if ready else 503,
        content={"status": "ready" if ready else "not_ready", "checks": checks},
    )


@app.get("/api/v1/me", response_model=CurrentUserResponse)
def get_current_user(user: User = Depends(require_user)) -> User:
    return user
