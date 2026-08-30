// ============================================================================
// Line Constants Studio — frontend application
// ============================================================================

const PHASE_COLORS = ["#e4574f", "#e8b93e", "#4c8fd4", "#6bc6a6", "#b47fe0", "#e0a1c9"];

const SYSTEM_PRESETS = {
  single_phase: () => ([
    { id: "P1", label: "Conductor 1", color: PHASE_COLORS[0], conductors: [] },
    { id: "P2", label: "Conductor 2 (return)", color: PHASE_COLORS[2], conductors: [] },
  ]),
  three_phase: () => ([
    { id: "A", label: "Phase A", color: PHASE_COLORS[0], conductors: [] },
    { id: "B", label: "Phase B", color: PHASE_COLORS[1], conductors: [] },
    { id: "C", label: "Phase C", color: PHASE_COLORS[2], conductors: [] },
  ]),
  custom: () => ([
    { id: "P1", label: "Phase 1", color: PHASE_COLORS[0], conductors: [] },
    { id: "P2", label: "Phase 2", color: PHASE_COLORS[1], conductors: [] },
  ]),
};

// Strand / bundle configurations. `n` = number of sub-conductors placed
// per click, arranged by bundleOffsets() below relative to the click
// point (which becomes the bundle's geometric centre).
const BUNDLE_TYPES = [
  { id: "single", label: "Single conductor", n: 1, defaultSpacing: null },
  { id: "bundle2", label: "2-Bundle (twin)", n: 2, defaultSpacing: 0.40 },
  { id: "bundle3", label: "3-Bundle (triangular)", n: 3, defaultSpacing: 0.40 },
  { id: "bundle4", label: "4-Bundle (square)", n: 4, defaultSpacing: 0.40 },
  { id: "acsr_6_1", label: "6/1 ACSR (6 strands around 1 core)", n: 7, defaultSpacing: 0.02 },
  { id: "bundle7", label: "7-Bundle (hex ring + centre)", n: 7, defaultSpacing: 0.45 },
];

const state = {
  systemType: "three_phase",
  clusters: SYSTEM_PRESETS.three_phase(),
  activeClusterId: "A",
  conductorLibrary: [], // materials: [{id, name, resistivity_ohm_m, gmr_factor}]
  selectedMaterialId: "acsr",
  selectedBundleId: "single",
  selectedConductor: null, // {clusterId, conductorId}
  view: { pxPerMeter: 25, originXpx: 0, originYpx: 0 }, // origin = world (0,0), screenY grows down
  nextConductorSeq: {}, // per-cluster counter for labels
  dragging: null,
};

let svg, coordReadout, zoomLevelLabel;

// ---------------------------------------------------------------------------
// Geometry helpers: world (metres, y-up) <-> screen (px, y-down)
// ---------------------------------------------------------------------------

function worldToScreen(x, y) {
  return {
    sx: state.view.originXpx + x * state.view.pxPerMeter,
    sy: state.view.originYpx - y * state.view.pxPerMeter,
  };
}
function screenToWorld(sx, sy) {
  return {
    x: (sx - state.view.originXpx) / state.view.pxPerMeter,
    y: (state.view.originYpx - sy) / state.view.pxPerMeter,
  };
}
function snap(v, step = 0.1) {
  return Math.round(v / step) * step;
}

// ---------------------------------------------------------------------------
// Init
// ---------------------------------------------------------------------------

window.addEventListener("DOMContentLoaded", async () => {
  svg = document.getElementById("grid-svg");
  coordReadout = document.getElementById("coord-readout");
  zoomLevelLabel = document.getElementById("zoom-level");

  resetOrigin();
  await loadConductorLibrary();
  buildMaterialSelect();
  buildBundleTypeSelect();
  updateConductorPreview();
  buildPresetButtons();
  bindTopbar();
  bindCanvas();
  bindGlobalButtons();
  renderAll();
  window.addEventListener("resize", () => { resetOrigin(); renderAll(); });
});

function resetOrigin() {
  const wrap = document.querySelector(".svg-wrap");
  const w = wrap ? wrap.clientWidth : 700;
  const h = wrap ? wrap.clientHeight : 480;
  state.view.originXpx = w / 2;
  state.view.originYpx = h - 60;
}

// ---------------------------------------------------------------------------
// Conductor library
// ---------------------------------------------------------------------------

// Fallback if /api/materials can't be reached — mirrors app/conductors.py
const MATERIALS_FALLBACK = [
  { id: "acsr", name: "ACSR (Aluminium Conductor Steel-Reinforced)", resistivity_ohm_m: 3.03e-8, gmr_factor: 0.7788 },
  { id: "aluminium", name: "Aluminium (AAC / AAAC)", resistivity_ohm_m: 2.826e-8, gmr_factor: 0.7788 },
  { id: "copper", name: "Copper (hard-drawn)", resistivity_ohm_m: 1.777e-8, gmr_factor: 0.7788 },
];

async function loadConductorLibrary() {
  try {
    const res = await fetch("/api/materials");
    const data = await res.json();
    state.conductorLibrary = (data && data.length) ? data : MATERIALS_FALLBACK;
  } catch (e) {
    state.conductorLibrary = MATERIALS_FALLBACK;
  }
}

function buildMaterialSelect() {
  const sel = document.getElementById("conductor-material-select");
  sel.innerHTML = "";
  for (const m of state.conductorLibrary) {
    const opt = document.createElement("option");
    opt.value = m.id;
    opt.textContent = m.name;
    sel.appendChild(opt);
  }
  sel.value = state.selectedMaterialId;
  sel.addEventListener("change", () => {
    state.selectedMaterialId = sel.value;
    updateConductorPreview();
  });
  document.getElementById("conductor-radius").addEventListener("input", updateConductorPreview);
}

function buildBundleTypeSelect() {
  const sel = document.getElementById("bundle-type-select");
  sel.innerHTML = "";
  for (const b of BUNDLE_TYPES) {
    const opt = document.createElement("option");
    opt.value = b.id;
    opt.textContent = b.label;
    sel.appendChild(opt);
  }
  sel.value = state.selectedBundleId;
  const spacingField = document.getElementById("bundle-spacing-field");
  const spacingInput = document.getElementById("bundle-spacing");

  function syncSpacingVisibility() {
    const meta = BUNDLE_TYPES.find(b => b.id === sel.value);
    const multi = meta && meta.n > 1;
    spacingField.style.display = multi ? "flex" : "none";
    if (multi && meta.defaultSpacing != null) spacingInput.value = meta.defaultSpacing;
  }
  sel.addEventListener("change", () => {
    state.selectedBundleId = sel.value;
    syncSpacingVisibility();
  });
  syncSpacingVisibility();
}

// Derive GMR (mm) and resistance (ohm/km) for a solid conductor of the
// given material and outer radius (mm). Mirrors
// app/conductors.py:conductor_properties().
function computeConductorValues(materialId, radiusMm) {
  const mat = state.conductorLibrary.find(m => m.id === materialId) || state.conductorLibrary[0];
  const rM = radiusMm / 1000;
  const areaM2 = Math.PI * rM * rM;
  const resistance_ohm_per_km = (mat.resistivity_ohm_m / areaM2) * 1000;
  const gmr_mm = mat.gmr_factor * radiusMm;
  return {
    material_id: mat.id,
    outer_radius_mm: radiusMm,
    gmr_mm,
    resistance_ohm_per_km,
  };
}

function currentConductorTypeValues() {
  const radiusMm = parseFloat(document.getElementById("conductor-radius").value);
  return computeConductorValues(state.selectedMaterialId, radiusMm);
}

function updateConductorPreview() {
  const preview = document.getElementById("conductor-preview");
  if (!preview) return;
  const radiusMm = parseFloat(document.getElementById("conductor-radius").value);
  if (!radiusMm || radiusMm <= 0) { preview.textContent = "Enter a radius > 0."; return; }
  const v = computeConductorValues(state.selectedMaterialId, radiusMm);
  preview.textContent = `r′ (GMR) ≈ ${v.gmr_mm.toFixed(3)} mm  ·  R ≈ ${v.resistance_ohm_per_km.toFixed(4)} Ω/km`;
}

// Sub-conductor centre offsets (metres) for a bundle of the given type,
// relative to the click/centre point. Spacing = adjacent sub-conductor
// centre-to-centre distance (m).
function bundleOffsets(bundleId, spacing) {
  const s = spacing;
  switch (bundleId) {
    case "bundle2":
      return [{ dx: -s / 2, dy: 0 }, { dx: s / 2, dy: 0 }];
    case "bundle3": {
      const R = s / Math.sqrt(3);
      return [90, 210, 330].map(a => ({
        dx: R * Math.cos(a * Math.PI / 180),
        dy: R * Math.sin(a * Math.PI / 180),
      }));
    }
    case "bundle4":
      return [
        { dx: -s / 2, dy: -s / 2 }, { dx: s / 2, dy: -s / 2 },
        { dx: -s / 2, dy: s / 2 }, { dx: s / 2, dy: s / 2 },
      ];
    case "acsr_6_1":
    case "bundle7": {
      const offs = [{ dx: 0, dy: 0 }]; // centre strand
      for (let k = 0; k < 6; k++) {
        const a = k * 60 * Math.PI / 180;
        offs.push({ dx: s * Math.cos(a), dy: s * Math.sin(a) });
      }
      return offs;
    }
    case "single":
    default:
      return [{ dx: 0, dy: 0 }];
  }
}

// ---------------------------------------------------------------------------
// Topbar: system type, frequency, length, calculate
// ---------------------------------------------------------------------------

function bindTopbar() {
  document.querySelectorAll(".seg-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      const sys = btn.dataset.system;
      if (sys === state.systemType) return;
      const hasData = state.clusters.some(c => c.conductors.length > 0);
      if (hasData && !confirm("Switching system type resets the current layout. Continue?")) return;
      state.systemType = sys;
      state.clusters = SYSTEM_PRESETS[sys]();
      state.activeClusterId = state.clusters[0].id;
      state.nextConductorSeq = {};
      document.querySelectorAll(".seg-btn").forEach(b => b.classList.toggle("active", b === btn));
      document.getElementById("add-cluster-btn").style.display = sys === "custom" ? "block" : "none";
      hideResults();
      renderAll();
    });
  });

  document.getElementById("add-cluster-btn").addEventListener("click", () => {
    if (state.clusters.length >= 6) { alert("Maximum 6 phase clusters."); return; }
    const idx = state.clusters.length;
    const id = "P" + (idx + 1) + "_" + Date.now().toString(36);
    state.clusters.push({ id, label: "Phase " + (idx + 1), color: PHASE_COLORS[idx % PHASE_COLORS.length], conductors: [] });
    state.activeClusterId = id;
    renderAll();
  });

  document.getElementById("calculate-btn").addEventListener("click", runCalculation);
}

function bindGlobalButtons() {
  document.getElementById("clear-btn").addEventListener("click", () => {
    if (!confirm("Remove all placed conductors?")) return;
    state.clusters.forEach(c => c.conductors = []);
    state.selectedConductor = null;
    hideResults();
    renderAll();
  });

  document.getElementById("delete-selected-btn").addEventListener("click", () => {
    deleteSelectedConductor();
  });

  document.addEventListener("keydown", (e) => {
    if ((e.key === "Delete" || e.key === "Backspace") && state.selectedConductor) {
      const tag = document.activeElement.tagName;
      if (tag === "INPUT" || tag === "SELECT") return;
      e.preventDefault();
      deleteSelectedConductor();
    }
  });

  document.getElementById("zoom-in").addEventListener("click", () => zoom(1.25));
  document.getElementById("zoom-out").addEventListener("click", () => zoom(0.8));
  document.getElementById("zoom-fit").addEventListener("click", zoomToFit);
}

function zoom(factor, centerScreen) {
  const wrap = document.querySelector(".svg-wrap");
  const cx = centerScreen ? centerScreen.x : wrap.clientWidth / 2;
  const cy = centerScreen ? centerScreen.y : wrap.clientHeight / 2;
  const before = screenToWorld(cx, cy);
  state.view.pxPerMeter = Math.min(300, Math.max(2, state.view.pxPerMeter * factor));
  const after = worldToScreen(before.x, before.y);
  state.view.originXpx += cx - after.sx;
  state.view.originYpx += cy - after.sy;
  zoomLevelLabel.textContent = `${Math.round(state.view.pxPerMeter)} px/m`;
  renderAll();
}

function zoomToFit() {
  const all = state.clusters.flatMap(c => c.conductors);
  if (all.length === 0) { state.view.pxPerMeter = 25; resetOrigin(); renderAll(); return; }
  const xs = all.map(c => c.x), ys = all.map(c => c.y);
  const minX = Math.min(...xs, -1), maxX = Math.max(...xs, 1);
  const minY = Math.min(0, ...ys), maxY = Math.max(...ys, 1);
  const wrap = document.querySelector(".svg-wrap");
  const w = wrap.clientWidth, h = wrap.clientHeight;
  const pad = 60;
  const scaleX = (w - pad * 2) / Math.max(0.5, (maxX - minX));
  const scaleY = (h - pad * 2) / Math.max(0.5, (maxY - minY));
  state.view.pxPerMeter = Math.min(120, Math.max(2, Math.min(scaleX, scaleY)));
  state.view.originXpx = w / 2 - ((minX + maxX) / 2) * state.view.pxPerMeter;
  state.view.originYpx = h - pad - minY * state.view.pxPerMeter;
  zoomLevelLabel.textContent = `${Math.round(state.view.pxPerMeter)} px/m`;
  renderAll();
}

// ---------------------------------------------------------------------------
// Canvas interaction
// ---------------------------------------------------------------------------

function bindCanvas() {
  let panStart = null;
  let didDrag = false;

  svg.addEventListener("wheel", (e) => {
    e.preventDefault();
    const rect = svg.getBoundingClientRect();
    zoom(e.deltaY < 0 ? 1.12 : 0.9, { x: e.clientX - rect.left, y: e.clientY - rect.top });
  }, { passive: false });

  svg.addEventListener("mousemove", (e) => {
    const rect = svg.getBoundingClientRect();
    const sx = e.clientX - rect.left, sy = e.clientY - rect.top;
    const w = screenToWorld(sx, sy);
    coordReadout.textContent = `x: ${w.x.toFixed(2)} m   y: ${w.y.toFixed(2)} m`;

    if (state.dragging) {
      didDrag = true;
      const world = screenToWorld(sx, sy);
      state.dragging.conductor.x = snap(world.x);
      state.dragging.conductor.y = snap(world.y);
      renderAll(true);
    } else if (panStart) {
      didDrag = true;
      state.view.originXpx = panStart.originX + (sx - panStart.sx);
      state.view.originYpx = panStart.originY + (sy - panStart.sy);
      renderAll();
    }
  });

  svg.addEventListener("mousedown", (e) => {
    if (e.target.classList.contains("conductor-dot")) return; // handled by conductor's own listener
    didDrag = false;
    const rect = svg.getBoundingClientRect();
    panStart = { sx: e.clientX - rect.left, sy: e.clientY - rect.top, originX: state.view.originXpx, originY: state.view.originYpx };
  });

  window.addEventListener("mouseup", (e) => {
    if (state.dragging) {
      state.dragging = null;
      renderAll();
    } else if (panStart && !didDrag) {
      // treated as a click on empty canvas -> place conductor
      const rect = svg.getBoundingClientRect();
      const sx = e.clientX - rect.left, sy = e.clientY - rect.top;
      if (sx >= 0 && sy >= 0 && sx <= rect.width && sy <= rect.height) {
        placeConductorAtScreen(sx, sy);
      }
    }
    panStart = null;
  });
}

function placeConductorAtScreen(sx, sy) {
  const cluster = state.clusters.find(c => c.id === state.activeClusterId);
  if (!cluster) { alert("Select an active phase first."); return; }
  const w = screenToWorld(sx, sy);

  const radiusMm = parseFloat(document.getElementById("conductor-radius").value);
  if (!radiusMm || radiusMm <= 0) {
    alert("Enter a valid conductor outer radius (mm) > 0 before placing.");
    return;
  }
  const materialId = state.selectedMaterialId;
  const bundleMeta = BUNDLE_TYPES.find(b => b.id === state.selectedBundleId) || BUNDLE_TYPES[0];
  const spacing = bundleMeta.n > 1
    ? (parseFloat(document.getElementById("bundle-spacing").value) || bundleMeta.defaultSpacing)
    : 0;
  if (bundleMeta.n > 1 && (!spacing || spacing <= 0)) {
    alert("Enter a valid bundle spacing (m) > 0 before placing.");
    return;
  }
  const offsets = bundleOffsets(bundleMeta.id, spacing);

  state.nextConductorSeq[cluster.id] = state.nextConductorSeq[cluster.id] || 0;
  offsets.forEach(off => {
    state.nextConductorSeq[cluster.id] += 1;
    const seq = state.nextConductorSeq[cluster.id];
    const vals = computeConductorValues(materialId, radiusMm);
    cluster.conductors.push({
      id: cluster.id + seq + "_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
      label: cluster.id + seq,
      x: snap(w.x + off.dx),
      y: snap(w.y + off.dy),
      ...vals,
    });
  });
  hideResults();
  renderAll();
}

function selectConductor(clusterId, conductorId) {
  state.selectedConductor = { clusterId, conductorId };
  renderAll();
}

function deleteSelectedConductor() {
  if (!state.selectedConductor) return;
  const cluster = state.clusters.find(c => c.id === state.selectedConductor.clusterId);
  if (cluster) cluster.conductors = cluster.conductors.filter(c => c.id !== state.selectedConductor.conductorId);
  state.selectedConductor = null;
  hideResults();
  renderAll();
}

// ---------------------------------------------------------------------------
// Presets
// ---------------------------------------------------------------------------

const PRESETS = [
  {
    name: "Flat 3φ, 7 m spacing",
    systems: ["three_phase"],
    apply: () => {
      setPositions([{ c: 0, x: -7, y: 12 }, { c: 1, x: 0, y: 12 }, { c: 2, x: 7, y: 12 }]);
    },
  },
  {
    name: "Vertical 3φ, 4 m",
    systems: ["three_phase"],
    apply: () => {
      setPositions([{ c: 0, x: 0, y: 8 }, { c: 1, x: 0, y: 12 }, { c: 2, x: 0, y: 16 }]);
    },
  },
  {
    name: "Triangular 3φ",
    systems: ["three_phase"],
    apply: () => {
      setPositions([{ c: 0, x: -4, y: 10 }, { c: 1, x: 4, y: 10 }, { c: 2, x: 0, y: 15 }]);
    },
  },
  {
    name: "2-bundle each phase (0.4m)",
    systems: ["three_phase"],
    apply: () => {
      const dx = 0.2;
      setPositions([
        { c: 0, x: -7 - dx, y: 12 }, { c: 0, x: -7 + dx, y: 12 },
        { c: 1, x: -dx, y: 12 }, { c: 1, x: dx, y: 12 },
        { c: 2, x: 7 - dx, y: 12 }, { c: 2, x: 7 + dx, y: 12 },
      ]);
    },
  },
  {
    name: "Single-phase, 1 m spacing",
    systems: ["single_phase"],
    apply: () => {
      setPositions([{ c: 0, x: -0.5, y: 8 }, { c: 1, x: 0.5, y: 8 }]);
    },
  },
  {
    name: "Single-phase, 3 m spacing",
    systems: ["single_phase"],
    apply: () => {
      setPositions([{ c: 0, x: -1.5, y: 9 }, { c: 1, x: 1.5, y: 9 }]);
    },
  },
];

function setPositions(points) {
  const type = currentConductorTypeValues();
  if (!type.outer_radius_mm || !type.gmr_mm || !type.resistance_ohm_per_km) {
    alert("Enter a valid conductor radius (mm) > 0 before using a preset.");
    return;
  }
  state.clusters.forEach(c => c.conductors = []);
  state.nextConductorSeq = {};
  for (const p of points) {
    const cluster = state.clusters[p.c];
    if (!cluster) continue;
    state.nextConductorSeq[cluster.id] = (state.nextConductorSeq[cluster.id] || 0) + 1;
    const seq = state.nextConductorSeq[cluster.id];
    cluster.conductors.push({
      id: cluster.id + seq + "_" + Date.now().toString(36),
      label: cluster.id + seq,
      x: p.x, y: p.y, ...type,
    });
  }
  hideResults();
  renderAll();
  zoomToFit();
}

function buildPresetButtons() {
  const grid = document.getElementById("preset-grid");
  function refresh() {
    grid.innerHTML = "";
    PRESETS.filter(p => p.systems.includes(state.systemType)).forEach(p => {
      const btn = document.createElement("button");
      btn.className = "ghost-btn small";
      btn.textContent = p.name;
      btn.addEventListener("click", p.apply);
      grid.appendChild(btn);
    });
    if (grid.children.length === 0) {
      const note = document.createElement("p");
      note.className = "hint";
      note.textContent = "No presets for Custom N-Phase — place conductors manually.";
      grid.appendChild(note);
    }
  }
  refresh();
  const observer = new MutationObserver(refresh);
  document.getElementById("system-toggle").addEventListener("click", () => setTimeout(refresh, 0));
}

// ---------------------------------------------------------------------------
// Rendering: phase chips, cluster list, grid+conductors
// ---------------------------------------------------------------------------

function renderAll(skipLists) {
  renderPhaseChips();
  if (!skipLists) renderClusterList();
  renderGrid();
}

function renderPhaseChips() {
  const wrap = document.getElementById("phase-chips");
  wrap.innerHTML = "";
  state.clusters.forEach(cluster => {
    const chip = document.createElement("button");
    chip.className = "phase-chip" + (cluster.id === state.activeClusterId ? " active" : "");
    chip.style.color = cluster.id === state.activeClusterId ? cluster.color : "";
    chip.innerHTML = `<span class="dot" style="background:${cluster.color}"></span>${cluster.label} <span class="count">(${cluster.conductors.length})</span>`;
    chip.addEventListener("click", () => { state.activeClusterId = cluster.id; renderPhaseChips(); });
    wrap.appendChild(chip);
  });
}

function renderClusterList() {
  const wrap = document.getElementById("cluster-list");
  wrap.innerHTML = "";
  state.clusters.forEach(cluster => {
    const card = document.createElement("div");
    card.className = "cluster-card";

    const header = document.createElement("div");
    header.className = "cluster-card-header";
    header.innerHTML = `<span class="dot" style="background:${cluster.color}"></span>${cluster.label}<span class="n">${cluster.conductors.length} sub-cond.</span>`;
    card.appendChild(header);

    if (cluster.conductors.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty-cluster-note";
      empty.textContent = "No conductors placed yet.";
      card.appendChild(empty);
    }

    cluster.conductors.forEach(cond => {
      const row = document.createElement("div");
      row.className = "cluster-conductor-row";

      const label = document.createElement("span");
      label.textContent = cond.label;
      label.style.color = cluster.color;
      row.appendChild(label);

      const xInput = document.createElement("input");
      xInput.type = "number"; xInput.step = "0.05"; xInput.value = cond.x.toFixed(2);
      xInput.title = "x (m)";
      xInput.addEventListener("change", () => { cond.x = parseFloat(xInput.value) || 0; hideResults(); renderGrid(); });
      row.appendChild(xInput);

      const yInput = document.createElement("input");
      yInput.type = "number"; yInput.step = "0.05"; yInput.value = cond.y.toFixed(2);
      yInput.title = "y / height (m)";
      yInput.addEventListener("change", () => { cond.y = parseFloat(yInput.value) || 0; hideResults(); renderGrid(); });
      row.appendChild(yInput);

      const del = document.createElement("button");
      del.className = "row-del"; del.innerHTML = "✕";
      del.addEventListener("click", () => {
        cluster.conductors = cluster.conductors.filter(c => c.id !== cond.id);
        hideResults(); renderAll();
      });
      row.appendChild(del);

      card.appendChild(row);

      const row2 = document.createElement("div");
      row2.className = "cluster-conductor-row2";

      const rInput = document.createElement("input");
      rInput.type = "number"; rInput.step = "0.1"; rInput.min = "0.1";
      rInput.value = cond.outer_radius_mm.toFixed(2);
      rInput.title = "Outer radius (mm) — sets this sub-conductor's own GMR & resistance";
      rInput.addEventListener("change", () => {
        const r = parseFloat(rInput.value);
        if (!r || r <= 0) { rInput.value = cond.outer_radius_mm.toFixed(2); return; }
        Object.assign(cond, computeConductorValues(cond.material_id, r));
        hideResults(); renderAll();
      });
      row2.appendChild(rInput);

      const matSelect = document.createElement("select");
      state.conductorLibrary.forEach(m => {
        const opt = document.createElement("option");
        opt.value = m.id; opt.textContent = m.name.replace(/\s*\(.*\)$/, "");
        matSelect.appendChild(opt);
      });
      matSelect.value = cond.material_id;
      matSelect.title = "Material — recomputes this sub-conductor's GMR & resistance";
      matSelect.addEventListener("change", () => {
        Object.assign(cond, computeConductorValues(matSelect.value, cond.outer_radius_mm));
        hideResults(); renderAll();
      });
      row2.appendChild(matSelect);

      card.appendChild(row2);
    });

    wrap.appendChild(card);
  });
}

function ns(tag) { return document.createElementNS("http://www.w3.org/2000/svg", tag); }

function renderGrid() {
  const wrap = document.querySelector(".svg-wrap");
  const w = wrap.clientWidth, h = wrap.clientHeight;
  svg.setAttribute("width", w);
  svg.setAttribute("height", h);
  svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
  svg.innerHTML = "";

  const ppm = state.view.pxPerMeter;
  const gridStepM = ppm < 8 ? 10 : ppm < 20 ? 5 : ppm < 60 ? 1 : 0.5;
  const majorEvery = 5;

  const worldLeft = screenToWorld(0, 0).x, worldRight = screenToWorld(w, 0).x;
  const worldTop = screenToWorld(0, 0).y, worldBottom = screenToWorld(0, h).y;

  // vertical grid lines
  const startI = Math.floor(worldLeft / gridStepM);
  const endI = Math.ceil(worldRight / gridStepM);
  for (let i = startI; i <= endI; i++) {
    const x = i * gridStepM;
    const { sx } = worldToScreen(x, 0);
    const major = i % majorEvery === 0;
    const line = ns("line");
    line.setAttribute("x1", sx); line.setAttribute("x2", sx);
    line.setAttribute("y1", 0); line.setAttribute("y2", h);
    line.setAttribute("class", major ? "grid-line-major" : "grid-line-minor");
    svg.appendChild(line);
    if (major) {
      const t = ns("text");
      t.setAttribute("x", sx + 3); t.setAttribute("y", h - 6);
      t.setAttribute("class", "axis-label");
      t.textContent = `${x}m`;
      svg.appendChild(t);
    }
  }

  // horizontal grid lines
  const startJ = Math.floor(worldBottom / gridStepM);
  const endJ = Math.ceil(worldTop / gridStepM);
  for (let j = startJ; j <= endJ; j++) {
    const y = j * gridStepM;
    const { sy } = worldToScreen(0, y);
    const major = j % majorEvery === 0;
    const line = ns("line");
    line.setAttribute("x1", 0); line.setAttribute("x2", w);
    line.setAttribute("y1", sy); line.setAttribute("y2", sy);
    line.setAttribute("class", major ? "grid-line-major" : "grid-line-minor");
    svg.appendChild(line);
    if (major) {
      const t = ns("text");
      t.setAttribute("x", 4); t.setAttribute("y", sy - 3);
      t.setAttribute("class", "axis-label");
      t.textContent = `${y}m`;
      svg.appendChild(t);
    }
  }

  // ground line (y=0)
  const ground = worldToScreen(0, 0).sy;
  const groundLine = ns("line");
  groundLine.setAttribute("x1", 0); groundLine.setAttribute("x2", w);
  groundLine.setAttribute("y1", ground); groundLine.setAttribute("y2", ground);
  groundLine.setAttribute("class", "axis-line");
  svg.appendChild(groundLine);
  const groundLabel = ns("text");
  groundLabel.setAttribute("x", w - 60); groundLabel.setAttribute("y", ground - 6);
  groundLabel.setAttribute("class", "axis-label");
  groundLabel.textContent = "ground (y=0)";
  svg.appendChild(groundLabel);

  // conductors
  state.clusters.forEach(cluster => {
    cluster.conductors.forEach(cond => {
      const { sx, sy } = worldToScreen(cond.x, cond.y);
      const trueRadiusPx = (cond.outer_radius_mm / 1000) * ppm;
      const r = Math.max(6, Math.min(16, trueRadiusPx));

      const isSelected = state.selectedConductor &&
        state.selectedConductor.clusterId === cluster.id &&
        state.selectedConductor.conductorId === cond.id;

      const circle = ns("circle");
      circle.setAttribute("cx", sx); circle.setAttribute("cy", sy); circle.setAttribute("r", r);
      circle.setAttribute("fill", cluster.color);
      circle.setAttribute("fill-opacity", "0.85");
      circle.setAttribute("class", "conductor-dot" + (isSelected ? " selected" : ""));
      circle.addEventListener("mousedown", (e) => {
        e.stopPropagation();
        selectConductor(cluster.id, cond.id);
        state.dragging = { cluster, conductor: cond };
      });
      svg.appendChild(circle);

      const label = ns("text");
      label.setAttribute("x", sx + r + 4); label.setAttribute("y", sy - r - 2);
      label.setAttribute("class", "conductor-label");
      label.textContent = `${cond.label}  (${cond.x.toFixed(2)}, ${cond.y.toFixed(2)})`;
      svg.appendChild(label);
    });
  });

  updateSelectionInfo();
}

function updateSelectionInfo() {
  const info = document.getElementById("selection-info");
  const delBtn = document.getElementById("delete-selected-btn");
  if (!state.selectedConductor) {
    info.textContent = "No conductor selected";
    delBtn.disabled = true;
    return;
  }
  const cluster = state.clusters.find(c => c.id === state.selectedConductor.clusterId);
  const cond = cluster && cluster.conductors.find(c => c.id === state.selectedConductor.conductorId);
  if (!cond) { state.selectedConductor = null; info.textContent = "No conductor selected"; delBtn.disabled = true; return; }
  info.textContent = `Selected: ${cluster.label} / ${cond.label}  —  x=${cond.x.toFixed(2)}m, y=${cond.y.toFixed(2)}m  —  ⌀${(cond.outer_radius_mm*2).toFixed(1)}mm`;
  delBtn.disabled = false;
}

// ---------------------------------------------------------------------------
// Calculation
// ---------------------------------------------------------------------------

function hideResults() {
  document.getElementById("results-empty").style.display = "block";
  document.getElementById("results-content").style.display = "none";
}

async function runCalculation() {
  const emptyClusters = state.clusters.filter(c => c.conductors.length === 0);
  if (emptyClusters.length > 0) {
    alert(`Every phase needs at least one conductor. Empty: ${emptyClusters.map(c => c.label).join(", ")}`);
    return;
  }

  const payload = {
    system_type: state.systemType,
    frequency_hz: parseFloat(document.getElementById("freq-input").value) || 50,
    line_length_km: parseFloat(document.getElementById("length-input").value) || 1,
    clusters: state.clusters.map(c => ({
      id: c.id, label: c.label, color: c.color,
      conductors: c.conductors.map(cond => ({
        id: cond.id, x_m: cond.x, y_m: cond.y,
        outer_radius_mm: cond.outer_radius_mm, gmr_mm: cond.gmr_mm,
        resistance_ohm_per_km: cond.resistance_ohm_per_km,
      })),
    })),
  };

  const btn = document.getElementById("calculate-btn");
  btn.disabled = true; btn.textContent = "Solving…";
  try {
    const res = await fetch("/api/calculate", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      showError(data.detail || "Calculation failed.");
      return;
    }
    showResults(data);
  } catch (e) {
    showError("Could not reach the server. " + e.message);
  } finally {
    btn.disabled = false; btn.textContent = "Solve ▸";
  }
}

function showError(msg) {
  document.getElementById("results-empty").style.display = "none";
  const content = document.getElementById("results-content");
  content.style.display = "block";
  content.innerHTML = `<div class="error-box">${escapeHtml(msg)}</div>`;
}

function fmt(v, digits = 4) {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  return Number(v).toLocaleString(undefined, { maximumFractionDigits: digits, minimumFractionDigits: 0 });
}

function escapeHtml(s) {
  const div = document.createElement("div");
  div.textContent = s;
  return div.innerHTML;
}

function showResults(data) {
  document.getElementById("results-empty").style.display = "none";
  const content = document.getElementById("results-content");
  content.style.display = "block";

  let html = "";

  html += `<div class="result-group"><h3>Geometry</h3>`;
  html += row("Equivalent GMD", fmt(data.gmd_m, 4), "m");
  html += `</div>`;

  html += `<div class="result-group"><h3>Per-phase bundle GMR</h3>`;
  data.clusters.forEach(c => {
    html += row(`${c.label} (${c.n_sub_conductors} sub-cond.)`, `${fmt(c.bundle_gmr_L_mm, 3)} mm (L) / ${fmt(c.bundle_gmr_C_mm, 3)} mm (C)`, "");
  });
  html += `</div>`;

  html += `<div class="result-group"><h3>Inductance</h3>`;
  html += row("Per phase", fmt(data.inductance_mH_per_km, 4), "mH/km");
  html += row("Total (line length)", fmt(data.inductance_H_total, 4), "H");
  html += row("Reactance X꜀ₗ", fmt(data.inductive_reactance_ohm_per_km, 4), "Ω/km");
  html += row("Reactance total", fmt(data.inductive_reactance_ohm_total, 4), "Ω");
  html += `</div>`;

  html += `<div class="result-group"><h3>Capacitance</h3>`;
  html += row("Per phase (to neutral)", fmt(data.capacitance_nF_per_km, 4), "nF/km");
  html += row("Total (line length)", fmt(data.capacitance_F_total * 1e6, 4), "µF");
  html += row("Capacitive reactance", fmt(data.capacitive_reactance_Mohm_km, 4), "MΩ·km");
  if (data.charging_current_A_per_km != null) {
    html += row("Charging current @1kV/ph", fmt(data.charging_current_A_per_km, 5), "A/km");
  }
  html += `</div>`;

  html += `<div class="result-group"><h3>Resistance</h3>`;
  data.clusters.forEach(c => {
    html += row(c.label, fmt(c.resistance_ohm_per_km, 5), "Ω/km");
  });
  html += row("Total per phase (line length)", data.resistance_ohm_total_per_phase.map(v => fmt(v, 3)).join(" / "), "Ω");
  html += `</div>`;

  if (data.notes && data.notes.length) {
    html += `<div class="notes-box"><strong>Notes:</strong><ul style="margin:6px 0 0; padding-left:16px;">`;
    data.notes.forEach(n => html += `<li>${escapeHtml(n)}</li>`);
    html += `</ul></div>`;
  }

  content.innerHTML = html;
}

function row(label, value, unit) {
  return `<div class="result-row"><span class="label">${label}</span><span class="value">${value}<span class="unit">${unit}</span></span></div>`;
}
