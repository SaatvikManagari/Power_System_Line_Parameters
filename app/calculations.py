"""
Core electromagnetic calculations for overhead transmission-line parameters.

All internal math is done in SI units (metres, ohms/metre, farads/metre,
henries/metre). The API layer converts to more conventional engineering
units (ohm/km, mH/km, uF/km) for display.

References for the formulas used:
- Glover, Sarma, Overbye, "Power System Analysis and Design"
- Grainger & Stevenson, "Power System Analysis"

Key idea: every conductor bundle ("cluster") is reduced to two scalar
quantities:
  * D_sL  - the bundle's self geometric mean distance (GMR) used for
            INDUCTANCE. The "self term" for each conductor is its own
            GMR (r' = 0.7788 * r for a solid round conductor).
  * D_sC  - the bundle's self geometric mean distance used for
            CAPACITANCE. The "self term" here is the conductor's actual
            outer radius r (not r'), because capacitance depends on the
            physical surface, not flux linkage inside the conductor.

Both are computed with the same general formula (the geometric mean of
all n^2 pairwise distances within the bundle, using the self-term on the
diagonal). This is the exact formula for an arbitrarily-shaped bundle,
not just a symmetric ring of sub-conductors.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from itertools import combinations
from typing import List, Sequence

MU0 = 4 * math.pi * 1e-7        # H/m, permeability of free space
EPS0 = 8.8541878128e-12         # F/m, permittivity of free space


# --------------------------------------------------------------------------
# Geometry primitives
# --------------------------------------------------------------------------

@dataclass(frozen=True)
class Point:
    x: float
    y: float

    def distance_to(self, other: "Point") -> float:
        return math.hypot(self.x - other.x, self.y - other.y)


def geometric_mean(values: Sequence[float]) -> float:
    """Geometric mean of a list of positive numbers, computed in log-space
    for numerical stability."""
    if not values:
        raise ValueError("Cannot take geometric mean of an empty sequence")
    log_sum = sum(math.log(v) for v in values)
    return math.exp(log_sum / len(values))


# --------------------------------------------------------------------------
# Bundle (cluster) self-distance -> GMR
# --------------------------------------------------------------------------

def bundle_self_gmd(positions: Sequence[Point], self_term: float) -> float:
    """
    General self geometric-mean-distance of a bundle of n sub-conductors.

    D_s = ( prod_{i=1..n} prod_{j=1..n} d_ij )^(1 / n^2)

    where d_ii = self_term (the individual conductor's GMR for inductance,
    or its physical outer radius for capacitance) and d_ij (i != j) is the
    actual centre-to-centre distance between sub-conductors i and j.

    This reduces to the textbook symmetric-bundle formulas
    (n * r' * R^(n-1))^(1/n) when the sub-conductors are evenly spaced on
    a circle of radius R, but works for ANY arrangement, which is what a
    free-placement tool needs.
    """
    n = len(positions)
    if n == 0:
        raise ValueError("Bundle must contain at least one conductor")
    if n == 1:
        return self_term

    log_sum = 0.0
    for i in range(n):
        for j in range(n):
            d = self_term if i == j else positions[i].distance_to(positions[j])
            if d <= 0:
                raise ValueError(
                    "Two sub-conductors in the same bundle occupy the same "
                    "point (zero spacing). Move them apart."
                )
            log_sum += math.log(d)
    return math.exp(log_sum / (n * n))


# --------------------------------------------------------------------------
# Mutual distance between two bundles -> GMD
# --------------------------------------------------------------------------

def mutual_gmd(positions_a: Sequence[Point], positions_b: Sequence[Point]) -> float:
    """
    Geometric mean distance between two bundles (e.g. phase A and phase B):

    D_ab = ( prod_{i in A} prod_{j in B} d_ij )^(1 / (n_A * n_B))
    """
    na, nb = len(positions_a), len(positions_b)
    if na == 0 or nb == 0:
        raise ValueError("Both bundles must contain at least one conductor")

    log_sum = 0.0
    for p in positions_a:
        for q in positions_b:
            d = p.distance_to(q)
            if d <= 0:
                raise ValueError(
                    "Two conductors in different phases occupy the same "
                    "point (zero spacing). Move them apart."
                )
            log_sum += math.log(d)
    return math.exp(log_sum / (na * nb))


def equivalent_gmd(cluster_positions: Sequence[Sequence[Point]]) -> float:
    """
    Equivalent (line-to-line) GMD across N phase clusters, generalised as
    the geometric mean of every pairwise mutual GMD.

    For the classic 3-phase case this is exactly the familiar
        GMD = (D_ab * D_bc * D_ca) ^ (1/3)
    For 2 clusters (single-phase) it is simply D_ab.
    """
    n = len(cluster_positions)
    if n < 2:
        raise ValueError("Need at least two phase clusters to compute a GMD")

    pairwise = [
        mutual_gmd(cluster_positions[i], cluster_positions[j])
        for i, j in combinations(range(n), 2)
    ]
    return geometric_mean(pairwise)


# --------------------------------------------------------------------------
# Line constants: L, C, R
# --------------------------------------------------------------------------

def inductance_per_metre(gmd: float, gmr: float) -> float:
    """Series inductance per phase, per metre of line (H/m)."""
    if gmd <= gmr:
        raise ValueError(
            "GMD must be greater than the bundle GMR. Your phase spacing is "
            "too small relative to the conductor/bundle geometry."
        )
    return (MU0 / (2 * math.pi)) * math.log(gmd / gmr)


def capacitance_per_metre(gmd: float, gmr_cap: float) -> float:
    """Shunt capacitance to neutral per phase, per metre of line (F/m)."""
    if gmd <= gmr_cap:
        raise ValueError(
            "GMD must be greater than the bundle's capacitive GMR. Your "
            "phase spacing is too small relative to the conductor geometry."
        )
    return (2 * math.pi * EPS0) / math.log(gmd / gmr_cap)


def bundle_resistance_per_metre(conductor_r_ohm_per_m: float, n_sub: int) -> float:
    """Resistance of a bundle of n identical, parallel sub-conductors, per
    metre of line."""
    if n_sub <= 0:
        raise ValueError("Bundle must contain at least one conductor")
    return conductor_r_ohm_per_m / n_sub
