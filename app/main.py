from __future__ import annotations

from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import ValidationError

from .conductors import CONDUCTOR_LIBRARY
from .models import CalculationRequest, CalculationResult
from .service import run_calculation

BASE_DIR = Path(__file__).resolve().parent.parent
STATIC_DIR = BASE_DIR / "static"

app = FastAPI(
    title="Line Constants Studio",
    description="Solve GMR, GMD, inductance, capacitance and resistance for "
    "arbitrary overhead conductor arrangements.",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/conductors")
def get_conductor_library():
    return CONDUCTOR_LIBRARY


@app.post("/api/calculate", response_model=CalculationResult)
def calculate(req: CalculationRequest) -> CalculationResult:
    try:
        return run_calculation(req)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@app.get("/healthz")
def healthz():
    return {"status": "ok"}


# --- static frontend --------------------------------------------------------
app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


@app.get("/")
def index():
    return FileResponse(str(STATIC_DIR / "index.html"))
