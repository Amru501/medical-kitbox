from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.audit.routes import router as audit_router
from app.auth.dependencies import require_user
from app.auth.routes import router as auth_router
from app.auth.schemas import CurrentUserResponse
from app.db.session import get_db
from app.households.routes import router as households_router
from app.models.user import User
from app.visits.routes import router as visits_router
from app.sync.routes import router as sync_router
from app.hospital.routes import router as hospital_router
from app.consents.routes import router as consents_router


app = FastAPI(
    title="Smart Medical Kitbox API",
    description="The consent endpoints implement a prototype workflow and are not a legally certified system.",
)
# Browser and Capacitor WebView clients. Native CapacitorHttp does not use CORS.
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "https://localhost",
        "http://localhost",
        "http://localhost:5173",
        "https://localhost:5173",
        "capacitor://localhost",
    ],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(auth_router)
app.include_router(audit_router)
app.include_router(households_router)
app.include_router(visits_router)
app.include_router(sync_router)
app.include_router(hospital_router)
app.include_router(consents_router)


@app.get("/api/v1/health")
def health(db: Session = Depends(get_db)) -> dict[str, str]:
    db.execute(text("SELECT 1"))
    return {"status": "ok"}


@app.get("/api/v1/me", response_model=CurrentUserResponse)
def get_current_user(user: User = Depends(require_user)) -> User:
    return user
