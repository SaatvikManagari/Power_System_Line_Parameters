"""
Conductor material library.

Instead of picking a fixed named product from a catalogue, the user
chooses a MATERIAL (ACSR / Aluminium / Copper) and an outer radius for
each individual sub-conductor; GMR and resistance are then derived from
first principles:

  * Self GMR (r') = gmr_factor * outer_radius
    gmr_factor = 0.7788 = e^(-1/4) is the exact value for a solid,
    non-stranded round conductor. It is used here as the standard
    teaching approximation for stranded conductors too (ACSR / AAC),
    since exact strand-layout GMR needs manufacturer strand geometry
    that isn't available for an arbitrary user-chosen radius.

  * Resistance = resistivity / cross-sectional area, scaled to ohm/km.
    Resistivity values are typical 20 degC figures. For ACSR the
    aluminium resistivity is used (dominant conduction path); the small
    resistance reduction from the steel core is neglected, which is the
    standard simplification used in undergraduate treatments.

These figures are ACCURATE ENOUGH FOR LEARNING AND PRELIMINARY DESIGN —
verify against a manufacturer datasheet or IS 398 tables before using
this tool for a real engineering deliverable.
"""

from __future__ import annotations

import math
from typing import Dict, List, TypedDict


class MaterialSpec(TypedDict):
    id: str
    name: str
    resistivity_ohm_m: float   # at ~20 deg C
    gmr_factor: float          # r' = gmr_factor * outer_radius


# fmt: off
MATERIAL_LIBRARY: List[MaterialSpec] = [
    {"id": "acsr", "name": "ACSR (Aluminium Conductor Steel-Reinforced)",
     "resistivity_ohm_m": 3.03e-8, "gmr_factor": 0.7788},

    {"id": "aluminium", "name": "Aluminium (AAC / AAAC)",
     "resistivity_ohm_m": 2.826e-8, "gmr_factor": 0.7788},

    {"id": "copper", "name": "Copper (hard-drawn)",
     "resistivity_ohm_m": 1.777e-8, "gmr_factor": 0.7788},
]
# fmt: on

MATERIAL_BY_ID: Dict[str, MaterialSpec] = {m["id"]: m for m in MATERIAL_LIBRARY}


def conductor_properties(material_id: str, outer_radius_mm: float) -> dict:
    """Derive GMR (mm) and resistance (ohm/km) for a solid conductor of
    the given material and outer radius (mm)."""
    if material_id not in MATERIAL_BY_ID:
        raise ValueError(f"Unknown material '{material_id}'")
    if outer_radius_mm <= 0:
        raise ValueError("Outer radius must be > 0")
    mat = MATERIAL_BY_ID[material_id]
    r_m = outer_radius_mm / 1000.0
    area_m2 = math.pi * r_m * r_m
    resistance_ohm_per_km = (mat["resistivity_ohm_m"] / area_m2) * 1000.0
    gmr_mm = mat["gmr_factor"] * outer_radius_mm
    return {
        "outer_radius_mm": outer_radius_mm,
        "gmr_mm": gmr_mm,
        "resistance_ohm_per_km": resistance_ohm_per_km,
    }
