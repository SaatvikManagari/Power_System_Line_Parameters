# Line Constants Studio

An interactive tool for computing overhead transmission-line parameters —
**GMR**, **GMD**, **inductance**, **capacitance**, and **resistance** — from
an arbitrary conductor layout that you draw on a free-placement grid.

Place conductors anywhere. Group them into clusters (bundles) that
represent one phase. Switch between single-phase and three-phase (or a
free N-phase "custom" mode). Hit **Solve** and get every standard line
constant, computed from first principles rather than a lookup table.

## How it works

- **Grid** — an SVG canvas in real-world metres. The grid extends both
  above and below `y = 0` for placement flexibility (y is conductor
  height above the reference line; negative values are allowed). Click
  empty space to drop a conductor (or a whole bundle pattern, centred on
  the click) into the active phase; drag any placed sub-conductor to
  reposition it individually; edit exact coordinates numerically in the
  side panel.
- **Conductor material & radius** — pick a **material** (ACSR, Aluminium,
  or Copper) and an **outer radius (mm)**. GMR and resistance are derived
  from first principles (`r' = 0.7788·r`, `R = ρ/A`) rather than looked
  up from a fixed product catalogue, so any radius can be modelled. Each
  placed sub-conductor's radius and material can be edited individually
  afterwards in the **Phase clusters** panel — bundles don't have to be
  uniform.
- **Strand / bundle configuration** — choose how many sub-conductors are
  placed per click and how they're arranged: *Single*, *2-Bundle*
  (twin), *3-Bundle* (triangular), *4-Bundle* (square), *6/1 ACSR* (6
  strands in a hexagonal ring around 1 core), or *7-Bundle* (hex ring +
  centre). A **bundle spacing** field sets the centre-to-centre distance
  between adjacent sub-conductors in the pattern.
- **Clusters** — each phase is a *cluster* of one or more sub-conductors
  (a "bundle"). A cluster with 2+ closely-spaced sub-conductors models a
  bundled EHV conductor; a cluster with 1 sub-conductor models a plain
  single wire.
- **System type** — *Single Phase* gives you exactly 2 clusters (go/return
  conductor). *Three Phase* gives you the classic A/B/C. *Custom N-Phase*
  lets you add up to 6 clusters for teaching or non-standard geometries.

## The physics

All formulas are the standard ones from Grainger & Stevenson / Glover &
Sarma, generalised to work for *any* bundle geometry (not just a
symmetric ring of sub-conductors):

- **Bundle self-GMD (GMR of a cluster)**

  ![](https://latex.codecogs.com/svg.image?D_s=\left(\prod_{i=1}^{n}\prod_{j=1}^{n}d_{ij}\right)^{1/n^2})

  where the diagonal term `d_ii` is each sub-conductor's own GMR (for
  inductance) or its physical outer radius (for capacitance), and
  off-diagonal terms are the actual centre-to-centre spacing.

- **Mutual GMD between two clusters**

  `D_xy = ( prod over all sub-conductor pairs of d_ij ) ^ (1 / (n_x * n_y))`

- **Equivalent (line) GMD** across phases — the geometric mean of every
  pairwise cluster-to-cluster GMD. For the classic 3-phase case this is
  exactly `(D_ab * D_bc * D_ca)^(1/3)`.

- **Series inductance per phase**: `L = (μ₀ / 2π) · ln(GMD / GMR)` H/m

- **Shunt capacitance to neutral**: `C = 2π ε₀ / ln(GMD / GMR_C)` F/m

- **Resistance**: each bundle's sub-conductor resistance combined in
  parallel, then scaled by line length.

The engine (`app/calculations.py`) is unit-tested against the classic
ACSR "Drake", 7 m flat-spacing textbook example (`tests/test_calculations.py`).

## Project layout

```
power-line-calc/
├── app/
│   ├── main.py          FastAPI app & routes
│   ├── models.py         Pydantic request/response schemas
│   ├── calculations.py   Pure-math physics engine (GMR/GMD/L/C/R)
│   ├── service.py        Glue between API models and the physics engine
│   └── conductors.py     ACSR/Aluminium/Copper material formulas (GMR, R)
├── static/
│   ├── index.html         Frontend shell
│   ├── app.js             Grid interaction + API calls
│   └── style.css          Visual design
├── tests/
│   └── test_calculations.py
├── requirements.txt
├── render.yaml            Render.com deploy blueprint
└── README.md
```

## Run locally

```bash
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
uvicorn app.main:app --reload
```

Open http://127.0.0.1:8000 — the frontend is served directly by FastAPI,
no separate build step needed.

Run the physics test suite:

```bash
pip install pytest
pytest tests/ -v
```

## Deploy to Render, from GitHub

1. **Push this project to a new GitHub repo.**

   ```bash
   cd power-line-calc
   git init
   git add .
   git commit -m "Line Constants Studio"
   git branch -M main
   git remote add origin https://github.com/<your-username>/<repo-name>.git
   git push -u origin main
   ```

2. **Create the Render service.**
   - Go to https://dashboard.render.com → **New** → **Blueprint**.
   - Connect your GitHub account and pick the repo you just pushed.
     Render will detect `render.yaml` automatically and configure the
     service (build command, start command, health check) for you.
   - Alternatively, without the blueprint: **New → Web Service**, pick the
     repo, and set:
     - **Build command:** `pip install -r requirements.txt`
     - **Start command:** `uvicorn app.main:app --host 0.0.0.0 --port $PORT`
     - **Instance type:** Free is fine to start.

3. **Deploy.** Render builds and serves the app at
   `https://<your-service-name>.onrender.com`. Every push to `main`
   redeploys automatically.

   Note: on Render's free tier the service spins down after periods of
   inactivity, so the first request after idle time may take ~30–60s to
   wake up.

## Extending it

- Add more materials (id, name, resistivity, GMR factor) to
  `MATERIAL_LIBRARY` in `app/conductors.py` — they show up in the
  frontend material dropdown automatically.
- Add more bundle/strand layouts by extending `BUNDLE_TYPES` and
  `bundleOffsets()` in `app.js` (each entry just needs a sub-conductor
  count and an offset-generating function).
- The N-phase "custom" mode already supports up to 6 clusters in the UI;
  `equivalent_gmd()` in `calculations.py` is fully general, so raising
  that cap is a one-line change (`state.clusters.length >= 6` in `app.js`).
- Skin-effect / temperature-corrected AC resistance, exact stranded-conductor
  GMR (rather than the solid-conductor 0.7788·r approximation), or
  per-conductor sag/tension, are natural next additions to
  `app/conductors.py` and `app/service.py`.

## Accuracy note

GMR and resistance in `app/conductors.py` are derived from the chosen
material and radius using standard textbook approximations (`r' =
0.7788·r` for GMR; `R = ρ/A` for resistance), not exact manufacturer
strand geometry. These are ACCURATE ENOUGH FOR LEARNING AND PRELIMINARY
DESIGN. Verify against a manufacturer datasheet or IS 398 tables before
using this tool for a real engineering deliverable.
