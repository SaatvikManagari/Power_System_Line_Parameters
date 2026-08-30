import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app import calculations as calc
from app.models import CalculationRequest
from app.service import run_calculation


def test_geometric_mean():
    assert math.isclose(calc.geometric_mean([4, 9]), 6.0, rel_tol=1e-9)


def test_bundle_self_gmd_single_conductor_returns_self_term():
    p = [calc.Point(0, 0)]
    assert calc.bundle_self_gmd(p, 0.01) == 0.01


def test_mutual_gmd_single_pair_equals_distance():
    a = [calc.Point(0, 0)]
    b = [calc.Point(3, 4)]
    assert math.isclose(calc.mutual_gmd(a, b), 5.0, rel_tol=1e-9)


def test_equivalent_gmd_three_phase_matches_classic_formula():
    a = [calc.Point(0, 0)]
    b = [calc.Point(5, 0)]
    c = [calc.Point(5, 5)]
    dab = calc.mutual_gmd(a, b)
    dbc = calc.mutual_gmd(b, c)
    dca = calc.mutual_gmd(c, a)
    expected = (dab * dbc * dca) ** (1 / 3)
    got = calc.equivalent_gmd([a, b, c])
    assert math.isclose(got, expected, rel_tol=1e-9)


def test_drake_flat_spacing_matches_textbook():
    """Classic example: ACSR Drake, flat horizontal spacing 7 m / 14 m,
    60 Hz. Expected L ~= 1.33 mH/km, X_L ~= 0.50 ohm/mile-ish depending on
    source; here we check against the SI (per km) figures which are the
    standard Glover/Sarma textbook result: GMD = 8.82 m, L ~ 1.33 mH/km."""
    req = CalculationRequest(
        system_type="three_phase",
        frequency_hz=60,
        line_length_km=1,
        clusters=[
            {"id": "A", "label": "A", "conductors": [
                {"id": "A1", "x_m": 0, "y_m": 0, "outer_radius_mm": 14.07,
                 "gmr_mm": 11.28, "resistance_ohm_per_km": 0.0803}]},
            {"id": "B", "label": "B", "conductors": [
                {"id": "B1", "x_m": 7, "y_m": 0, "outer_radius_mm": 14.07,
                 "gmr_mm": 11.28, "resistance_ohm_per_km": 0.0803}]},
            {"id": "C", "label": "C", "conductors": [
                {"id": "C1", "x_m": 14, "y_m": 0, "outer_radius_mm": 14.07,
                 "gmr_mm": 11.28, "resistance_ohm_per_km": 0.0803}]},
        ],
    )
    res = run_calculation(req)
    assert math.isclose(res.gmd_m, 8.82, rel_tol=2e-3)
    assert math.isclose(res.inductance_mH_per_km, 1.33, rel_tol=2e-2)


def test_bundle_reduces_gmr_and_resistance():
    """A 2-conductor bundle should have a larger self-GMR than a single
    conductor (geometric mean pulls it up towards the spacing) and exactly
    half the resistance of one sub-conductor."""
    single = calc.bundle_self_gmd([calc.Point(0, 0)], 0.01)
    bundle = calc.bundle_self_gmd([calc.Point(-0.2, 0), calc.Point(0.2, 0)], 0.01)
    assert bundle > single

    r = calc.bundle_resistance_per_metre(0.0008, 2)
    assert math.isclose(r, 0.0004, rel_tol=1e-9)


def test_single_phase_two_wire():
    req = CalculationRequest(
        system_type="single_phase",
        frequency_hz=50,
        line_length_km=10,
        clusters=[
            {"id": "P1", "label": "Go", "conductors": [
                {"id": "g1", "x_m": -0.5, "y_m": 8, "outer_radius_mm": 5,
                 "gmr_mm": 3.9, "resistance_ohm_per_km": 0.5}]},
            {"id": "P2", "label": "Return", "conductors": [
                {"id": "r1", "x_m": 0.5, "y_m": 8, "outer_radius_mm": 5,
                 "gmr_mm": 3.9, "resistance_ohm_per_km": 0.5}]},
        ],
    )
    res = run_calculation(req)
    assert math.isclose(res.gmd_m, 1.0, rel_tol=1e-9)
    assert res.inductance_mH_per_km > 0
    assert res.capacitance_nF_per_km > 0


def test_zero_spacing_raises():
    a = [calc.Point(0, 0)]
    b = [calc.Point(0, 0)]
    try:
        calc.mutual_gmd(a, b)
        assert False, "should have raised"
    except ValueError:
        pass
