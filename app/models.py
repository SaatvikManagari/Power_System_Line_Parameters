from __future__ import annotations

from typing import List, Literal, Optional

from pydantic import BaseModel, Field, field_validator


class ConductorIn(BaseModel):
    id: str
    x_m: float = Field(..., description="Horizontal position, metres")
    y_m: float = Field(..., description="Vertical position (height), metres")
    outer_radius_mm: float = Field(..., gt=0, description="Physical outer radius, mm")
    gmr_mm: float = Field(..., gt=0, description="Self GMR (r'), mm")
    resistance_ohm_per_km: float = Field(..., gt=0)


class ClusterIn(BaseModel):
    id: str
    label: str
    color: Optional[str] = None
    conductors: List[ConductorIn]

    @field_validator("conductors")
    @classmethod
    def must_have_conductor(cls, v: List[ConductorIn]) -> List[ConductorIn]:
        if not v:
            raise ValueError("Each cluster/phase must contain at least one conductor")
        return v


class CalculationRequest(BaseModel):
    system_type: Literal["single_phase", "three_phase", "custom"]
    frequency_hz: float = Field(50.0, gt=0)
    line_length_km: float = Field(1.0, gt=0)
    clusters: List[ClusterIn]

    @field_validator("clusters")
    @classmethod
    def cluster_count(cls, v: List[ClusterIn]) -> List[ClusterIn]:
        if len(v) < 2:
            raise ValueError("Need at least two phase clusters to compute a line")
        return v


class ClusterResult(BaseModel):
    id: str
    label: str
    n_sub_conductors: int
    bundle_gmr_L_mm: float          # self-GMD used for inductance
    bundle_gmr_C_mm: float          # self-GMD used for capacitance
    resistance_ohm_per_km: float    # after bundling (parallel sub-conductors)
    resistance_ohm_total: float     # over full line length


class PairwiseDistance(BaseModel):
    a: str
    b: str
    distance_m: float


class CalculationResult(BaseModel):
    system_type: str
    frequency_hz: float
    line_length_km: float

    clusters: List[ClusterResult]
    pairwise_distances: List[PairwiseDistance]

    gmd_m: float

    inductance_mH_per_km: float
    inductance_H_total: float
    inductive_reactance_ohm_per_km: float
    inductive_reactance_ohm_total: float

    capacitance_nF_per_km: float
    capacitance_F_total: float
    capacitive_reactance_Mohm_km: float
    charging_current_A_per_km: Optional[float] = None

    resistance_ohm_total_per_phase: List[float]

    notes: List[str] = []
