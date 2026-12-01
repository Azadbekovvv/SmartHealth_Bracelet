import asyncio
import logging
import os
from contextlib import asynccontextmanager
from pathlib import Path
from fastapi.staticfiles import StaticFiles

from fastapi import FastAPI
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from backend import models
from backend.database import engine
from backend.routers.bracelets import router as bracelets_router
from backend.routers.auth import router as auth_router
from backend.routers.measurements import router as measurements_router
from backend.routers.locations import router as locations_router
from backend.routers.alert_rules import router as alert_rules_router
from backend.routers.notifications import router as notifications_router
from backend.routers.geofences import router as geofences_router
from backend.routers.google_auth import router as google_auth_router
from backend.routers.activity import router as activity_router
from backend.routers.air_quality import router as air_quality_router
from backend.routers.assistant import router as assistant_router
from backend.routers.planner import router as planner_router
from backend.routers.settings import router as settings_router
from backend.routers.device_events import router as device_events_router
from backend.origins import allowed_origins
from backend.delivery import cleanup_expired_auth_records, deliver_push, deliver_sos_email
from fastapi.middleware.cors import CORSMiddleware

async def maintenance(stop: asyncio.Event):
    cycle = 0
    while not stop.is_set():
        try:
            await asyncio.wait_for(stop.wait(), timeout=10)
            return
        except TimeoutError:
            pass
        cycle += 1
        jobs = [deliver_push, deliver_sos_email]
        if cycle % 30 == 0:
            jobs.append(cleanup_expired_auth_records)
        for job in jobs:
            try:
                await asyncio.to_thread(job)
            except Exception:
                logging.getLogger(__name__).warning("Background job failed: %s", job.__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    stop = asyncio.Event()
    task = asyncio.create_task(maintenance(stop)) if os.getenv("SMARTHEALTH_BACKGROUND", "1") == "1" else None
    try:
        yield
    finally:
        if task is not None:
            stop.set()
            await task
        engine.dispose()


app = FastAPI(
    title="Smart Bracelet API",
    description="Сервер проекта «Умный браслет»",
    version="0.1.0",
    lifespan=lifespan,
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins(),
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Device-Key"],
)

app.include_router(auth_router)
app.include_router(google_auth_router)
app.include_router(activity_router)
app.include_router(air_quality_router)
app.include_router(assistant_router)
app.include_router(planner_router)
app.include_router(settings_router)
app.include_router(device_events_router)
app.include_router(bracelets_router)
app.include_router(measurements_router)
app.include_router(locations_router)
app.include_router(alert_rules_router)
app.include_router(notifications_router)
app.include_router(geofences_router)


@app.exception_handler(RequestValidationError)
async def validation_error(_request, exc: RequestValidationError):
    return JSONResponse(status_code=422, content={
        "detail": [
            {"loc": error["loc"], "msg": error["msg"], "type": error["type"]}
            for error in exc.errors()
        ],
    })


@app.get("/")
def home():
    return {"message": "Сервер умного браслета работает!"}

FRONTEND_DIST = (
    Path(__file__).resolve().parent.parent / "frontend" / "dist"
)

if FRONTEND_DIST.is_dir():
    app.mount(
        "/site",
        StaticFiles(directory=str(FRONTEND_DIST), html=True),
        name="site",
    )
