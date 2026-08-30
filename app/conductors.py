"""
A small library of standard ACSR (Aluminium Conductor Steel Reinforced)
conductor types, for convenience so users don't have to look up GMR/
resistance/diameter from scratch.

Values are widely-published textbook / manufacturer catalogue figures
(60 Hz, 25 deg C AC resistance) and are ACCURATE ENOUGH FOR LEARNING AND
PRELIMINARY DESIGN, but should be re-verified against a manufacturer
datasheet or IS 398 tables before use in a real engineering deliverable.

All dimensions are stored in metres and ohms/metre internally.
"""

from __future__ import annotations

from typing import Dict, List, TypedDict


class ConductorSpec(TypedDict):
    id: str
    name: str
    type: str
    outer_diameter_mm: float
    gmr_mm: float                 # self GMR (r'), for inductance
    resistance_ohm_per_km: float  # AC, 60 Hz, 25 deg C (approx.)


# fmt: off
CONDUCTOR_LIBRARY: List[ConductorSpec] = [
    {"id": "custom", "name": "Custom (enter values manually)", "type": "-",
     "outer_diameter_mm": 0, "gmr_mm": 0, "resistance_ohm_per_km": 0},

    {"id": "acsr_sparrow", "name": "ACSR Sparrow (25 mm²)", "type": "ACSR",
     "outer_diameter_mm": 6.30, "gmr_mm": 2.35, "resistance_ohm_per_km": 1.370},

    {"id": "acsr_raccoon", "name": "ACSR Raccoon (80 mm²)", "type": "ACSR",
     "outer_diameter_mm": 11.70, "gmr_mm": 4.42, "resistance_ohm_per_km": 0.3959},

    {"id": "acsr_dog", "name": "ACSR Dog (100 mm², 6/4.72+7/1.57)", "type": "ACSR",
     "outer_diameter_mm": 14.15, "gmr_mm": 5.35, "resistance_ohm_per_km": 0.2792},

    {"id": "acsr_panther", "name": "ACSR Panther (200 mm²)", "type": "ACSR",
     "outer_diameter_mm": 21.00, "gmr_mm": 8.01, "resistance_ohm_per_km": 0.1390},

    {"id": "acsr_zebra", "name": "ACSR Zebra (420 mm²)", "type": "ACSR",
     "outer_diameter_mm": 28.62, "gmr_mm": 10.90, "resistance_ohm_per_km": 0.0676},

    {"id": "acsr_moose", "name": "ACSR Moose (520 mm²)", "type": "ACSR",
     "outer_diameter_mm": 31.77, "gmr_mm": 12.24, "resistance_ohm_per_km": 0.0570},

    {"id": "acsr_drake", "name": "ACSR Drake (795 kcmil, 26/7)", "type": "ACSR",
     "outer_diameter_mm": 28.14, "gmr_mm": 11.28, "resistance_ohm_per_km": 0.0803},

    {"id": "acsr_cardinal", "name": "ACSR Cardinal (954 kcmil, 54/7)", "type": "ACSR",
     "outer_diameter_mm": 30.38, "gmr_mm": 12.30, "resistance_ohm_per_km": 0.0684},

    {"id": "aaac_generic", "name": "AAAC generic (150 mm²)", "type": "AAAC",
     "outer_diameter_mm": 15.90, "gmr_mm": 6.19, "resistance_ohm_per_km": 0.2130},

    {"id": "copper_hard_drawn", "name": "Hard-drawn copper (round, 100 mm²)",
     "type": "Cu", "outer_diameter_mm": 11.28,
     "gmr_mm": 4.39,  # 0.7788 * r for a solid non-stranded round conductor
     "resistance_ohm_per_km": 0.1741},
]
# fmt: on


CONDUCTOR_BY_ID: Dict[str, ConductorSpec] = {c["id"]: c for c in CONDUCTOR_LIBRARY}
