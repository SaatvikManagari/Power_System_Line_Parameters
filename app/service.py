from __future__ import annotations

import math
from itertools import combinations
from typing import List

from . import calculations as calc
from .models import (
    CalculationRequest,
    CalculationResult,
    ClusterIn,
    ClusterResult,
    PairwiseDistance,
)


def _positions(cluster: ClusterIn) -> List[calc.Point]:
    return [calc.Point(c.x_m, c.y_m) for c in cluster.conductors]


def run_calculation(req: CalculationRequest) -> CalculationResult:
    notes: List[str] = []

    # --- per-cluster (per-phase bundle) reduction ------------------------
    cluster_results: List[ClusterResult] = []
    cluster_position_lists: List[List[calc.Point]] = []
    cluster_gmr_L: List[float] = []       # metres
    cluster_gmr_C: List[float] = []       # metres

    for cluster in req.clusters:
        positions = _positions(cluster)
        cluster_position_lists.append(positions)

        # self GMR for inductance: diagonal term = each sub-conductor's own GMR
        self_terms_L = [c.gmr_mm / 1000.0 for c in cluster.conductors]
        # self GMR for capacitance: diagonal term = each sub-conductor's outer radius
        self_terms_C = [c.outer_radius_mm / 1000.0 for c in cluster.conductors]

        if len(cluster.conductors) == 1:
            d_sL = self_terms_L[0]
            d_sC = self_terms_C[0]
        else:
            # Bundle formula assumes identical sub-conductors sharing the
            # bundle's self term; if they differ we average the self term
            # (documented approximation, noted for the user).
            if len(set(round(x, 9) for x in self_terms_L)) > 1:
                notes.append(
                    f"Cluster '{cluster.label}': sub-conductors have different "
                    "GMR values; using their average as the bundle self-term "
                    "(standard formula assumes identical sub-conductors)."
                )
            avg_gmr_L = sum(self_terms_L) / len(self_terms_L)
            avg_gmr_C = sum(self_terms_C) / len(self_terms_C)
            d_sL = calc.bundle_self_gmd(positions, avg_gmr_L)
            d_sC = calc.bundle_self_gmd(positions, avg_gmr_C)

        cluster_gmr_L.append(d_sL)
        cluster_gmr_C.append(d_sC)

        n_sub = len(cluster.conductors)
        # resistance: parallel sub-conductors (identical assumption -> average)
        avg_r_per_km = sum(c.resistance_ohm_per_km for c in cluster.conductors) / n_sub
        r_bundle_per_km = avg_r_per_km / n_sub
        r_total = r_bundle_per_km * req.line_length_km

        cluster_results.append(
            ClusterResult(
                id=cluster.id,
                label=cluster.label,
                n_sub_conductors=n_sub,
                bundle_gmr_L_mm=d_sL * 1000.0,
                bundle_gmr_C_mm=d_sC * 1000.0,
                resistance_ohm_per_km=r_bundle_per_km,
                resistance_ohm_total=r_total,
            )
        )

    # --- pairwise centre-to-centre distances between EVERY conductor -----
    pairwise: List[PairwiseDistance] = []
    all_conductors = [
        (f"{cl.label}:{c.id}", calc.Point(c.x_m, c.y_m))
        for cl in req.clusters
        for c in cl.conductors
    ]
    for (name_a, pa), (name_b, pb) in combinations(all_conductors, 2):
        pairwise.append(
            PairwiseDistance(a=name_a, b=name_b, distance_m=pa.distance_to(pb))
        )

    # --- equivalent GMD across phase clusters -----------------------------
    gmd = calc.equivalent_gmd(cluster_position_lists)

    if req.system_type == "three_phase" and len(req.clusters) != 3:
        notes.append(
            "Three-phase mode normally uses exactly 3 phase clusters; the "
            "generalised (average pairwise) GMD formula was used instead of "
            "the classic (D_ab * D_bc * D_ca)^(1/3) form."
        )
    if req.system_type == "single_phase" and len(req.clusters) != 2:
        notes.append(
            "Single-phase mode normally uses exactly 2 clusters (go & "
            "return conductor); extra clusters were still included in the "
            "generalised GMD."
        )

    # --- inductance / capacitance per phase --------------------------------
    # Use the geometric mean of each cluster's own self-GMR as the
    # "representative" bundle GMR for a balanced multi-phase result. For
    # 2 or 3 identical clusters this equals each cluster's own GMR; for
    # dissimilar bundles it is the standard equivalent-phase simplification.
    gmr_L_equiv = calc.geometric_mean(cluster_gmr_L)
    gmr_C_equiv = calc.geometric_mean(cluster_gmr_C)

    if len(set(round(x, 12) for x in cluster_gmr_L)) > 1:
        notes.append(
            "Phase bundles are not geometrically identical; L and C are "
            "computed using the geometric mean of the per-phase bundle GMRs "
            "(equivalent balanced-line approximation). Per-phase bundle GMR "
            "values are listed individually below."
        )

    L_per_m = calc.inductance_per_metre(gmd, gmr_L_equiv)
    C_per_m = calc.capacitance_per_metre(gmd, gmr_C_equiv)

    line_length_m = req.line_length_km * 1000.0
    L_total = L_per_m * line_length_m
    C_total = C_per_m * line_length_m

    omega = 2 * math.pi * req.frequency_hz
    X_L_per_km = omega * (L_per_m * 1000.0)          # ohm/km
    X_L_total = omega * L_total                       # ohm

    X_C_Mohm_km = 1.0 / (omega * (C_per_m * 1000.0)) / 1e6  # M ohm * km
    charging_current_A_per_km = None
    try:
        # Approx phase charging current for a nominal 1 kV (per-unit-voltage
        # figure); real charging current scales linearly with actual
        # line-to-neutral voltage, so we report a per-kV figure.
        charging_current_A_per_km = omega * (C_per_m * 1000.0) * 1000.0
    except Exception:
        pass

    resistance_per_phase_total = [cr.resistance_ohm_total for cr in cluster_results]

    return CalculationResult(
        system_type=req.system_type,
        frequency_hz=req.frequency_hz,
        line_length_km=req.line_length_km,
        clusters=cluster_results,
        pairwise_distances=pairwise,
        gmd_m=gmd,
        inductance_mH_per_km=L_per_m * 1000.0 * 1000.0,
        inductance_H_total=L_total,
        inductive_reactance_ohm_per_km=X_L_per_km,
        inductive_reactance_ohm_total=X_L_total,
        capacitance_nF_per_km=C_per_m * 1000.0 * 1e9,
        capacitance_F_total=C_total,
        capacitive_reactance_Mohm_km=X_C_Mohm_km,
        charging_current_A_per_km=charging_current_A_per_km,
        resistance_ohm_total_per_phase=resistance_per_phase_total,
        notes=notes,
    )
