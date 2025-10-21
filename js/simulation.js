/*
  Solar System Simulation (AU, year units)
  - Distance unit: AU
  - Time unit: year
  - Gravitational parameter GM_sun = 4*pi^2 (AU^3 / year^2)
  - Integrator: Velocity Verlet
  - Interactions: Planets feel only Sun's gravity (stable, simple)
*/
(function() {
  const canvas = document.getElementById('canvas');
  const ctx = canvas.getContext('2d');

  // UI elements
  const toggleBtn = document.getElementById('toggleBtn');
  const resetBtn = document.getElementById('resetBtn');
  const speedSlider = document.getElementById('speed');
  const speedLabel = document.getElementById('speedLabel');
  const showTrailsEl = document.getElementById('showTrails');
  const showOrbitsEl = document.getElementById('showOrbits');
  const showLabelsEl = document.getElementById('showLabels');
  const legendEl = document.getElementById('legend');

  // Physical constants
  const TWO_PI = Math.PI * 2;
  const DAYS_PER_YEAR = 365.25;
  const MU = 4 * Math.PI * Math.PI; // AU^3 / year^2

  // View
  let dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 2));
  let width = 0, height = 0, centerX = 0, centerY = 0, scale = 1; // px per AU

  // Simulation state
  let paused = false;
  let planets = [];
  let time = 0; // years since start
  let lastTs = 0; // ms
  let accumulatorDays = 0; // days to advance

  const BASE_STEP_DAYS = 0.25; // physics step size in days
  const MAX_TRAIL_POINTS = 1400;

  const PLANET_DATA = [
    { name: 'Mercury 水星', a: 0.387, color: '#c0b7a8', radiusPx: 3 },
    { name: 'Venus 金星',   a: 0.723, color: '#d9b48f', radiusPx: 5 },
    { name: 'Earth 地球',   a: 1.000, color: '#4ea1ff', radiusPx: 6 },
    { name: 'Mars 火星',    a: 1.524, color: '#ff6b4a', radiusPx: 4 },
    { name: 'Jupiter 木星', a: 5.203, color: '#f0d2a1', radiusPx: 8 },
    { name: 'Saturn 土星',  a: 9.537, color: '#ecd9a2', radiusPx: 7 },
    { name: 'Uranus 天王',  a: 19.191, color: '#8ad9ff', radiusPx: 6 },
    { name: 'Neptune 海王', a: 30.068, color: '#6aa8ff', radiusPx: 6 }
  ];

  // Utility: vector ops
  function len(x, y) { return Math.hypot(x, y); }
  function accSun(rx, ry) {
    const r2 = rx*rx + ry*ry;
    const r = Math.sqrt(r2);
    const invr3 = 1 / (r2 * r + 1e-12);
    const f = -MU * invr3;
    return { ax: f * rx, ay: f * ry };
  }

  function createPlanets() {
    return PLANET_DATA.map(p => {
      const r = p.a; // AU
      const v = Math.sqrt(MU / r); // AU/year
      const body = {
        name: p.name,
        color: p.color,
        displayR: p.radiusPx,
        aRef: r,
        // world coords in AU
        rx: r, ry: 0,
        // initial tangential vel +y
        vx: 0, vy: v,
        // acceleration cache
        ax: 0, ay: 0,
        trail: []
      };
      const a0 = accSun(body.rx, body.ry);
      body.ax = a0.ax; body.ay = a0.ay;
      return body;
    });
  }

  function reset() {
    planets = createPlanets();
    time = 0;
    accumulatorDays = 0;
    paused = false;
    toggleBtn.textContent = '暂停';
    updateLegend();
  }

  function updateLegend() {
    legendEl.innerHTML = '';
    planets.forEach(p => {
      const periodYears = TWO_PI * Math.sqrt(Math.pow(p.aRef, 3) / MU);
      const row = document.createElement('div');
      row.style.display = 'contents';

      const sw = document.createElement('div');
      sw.className = 'swatch';
      sw.style.background = p.color;

      const name = document.createElement('div');
      name.textContent = p.name;

      const meta = document.createElement('div');
      meta.className = 'small';
      meta.style.textAlign = 'right';
      meta.textContent = `${periodYears.toFixed(2)} 年 (~${Math.round(periodYears * DAYS_PER_YEAR)} 天)`;

      legendEl.appendChild(sw);
      legendEl.appendChild(name);
      legendEl.appendChild(meta);
    });
  }

  function resize() {
    dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 2));
    const viewport = document.getElementById('viewport');
    const rect = viewport.getBoundingClientRect();
    width = Math.max(320, Math.floor(rect.width));
    height = Math.max(240, Math.floor(rect.height));

    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = width + 'px';
    canvas.style.height = height + 'px';

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    centerX = width / 2;
    centerY = height / 2;

    // scale to fit Neptune with margin
    const maxR = PLANET_DATA[PLANET_DATA.length - 1].a;
    const margin = 24; // px
    scale = Math.min((width - margin*2) / (2 * maxR), (height - margin*2) / (2 * maxR));
  }

  function worldToScreen(rx, ry) {
    return { x: centerX + rx * scale, y: centerY + ry * scale };
  }

  function drawOrbits() {
    if (!showOrbitsEl.checked) return;
    ctx.save();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(180, 200, 240, 0.12)';
    PLANET_DATA.forEach(p => {
      const rpx = p.a * scale;
      ctx.beginPath();
      ctx.arc(centerX, centerY, rpx, 0, TWO_PI);
      ctx.stroke();
    });
    ctx.restore();
  }

  function drawTrails() {
    if (!showTrailsEl.checked) return;
    ctx.save();
    ctx.lineWidth = 1.2;
    planets.forEach(p => {
      if (p.trail.length < 2) return;
      const grad = ctx.createLinearGradient(0, 0, width, 0);
      grad.addColorStop(0, p.color);
      grad.addColorStop(1, 'rgba(255,255,255,0.25)');
      ctx.strokeStyle = p.color + 'cc';

      ctx.beginPath();
      for (let i = 0; i < p.trail.length; i++) {
        const pt = p.trail[i];
        const s = worldToScreen(pt.rx, pt.ry);
        if (i === 0) ctx.moveTo(s.x, s.y); else ctx.lineTo(s.x, s.y);
      }
      ctx.stroke();
    });
    ctx.restore();
  }

  function drawBodies() {
    // Sun
    ctx.save();
    const sunR = 10;
    const sunGrad = ctx.createRadialGradient(centerX, centerY, 0, centerX, centerY, sunR*3);
    sunGrad.addColorStop(0, '#ffeb9b');
    sunGrad.addColorStop(0.6, '#ffb347');
    sunGrad.addColorStop(1, 'rgba(255, 179, 71, 0)');
    ctx.fillStyle = sunGrad;
    ctx.beginPath();
    ctx.arc(centerX, centerY, sunR*3, 0, TWO_PI);
    ctx.fill();

    ctx.fillStyle = '#ffcf52';
    ctx.beginPath();
    ctx.arc(centerX, centerY, sunR, 0, TWO_PI);
    ctx.fill();
    ctx.restore();

    // Planets
    planets.forEach(p => {
      const s = worldToScreen(p.rx, p.ry);

      // Glow
      ctx.save();
      ctx.shadowColor = p.color;
      ctx.shadowBlur = 12;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(s.x, s.y, p.displayR, 0, TWO_PI);
      ctx.fill();
      ctx.restore();

      // Label
      if (showLabelsEl && showLabelsEl.checked) {
        ctx.save();
        ctx.fillStyle = 'rgba(230,237,243,0.9)';
        ctx.font = '12px ui-sans-serif, system-ui, -apple-system';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(p.name, s.x + p.displayR + 4, s.y);
        ctx.restore();
      }
    });
  }

  function clearBackground() {
    // Starfield backdrop subtle
    ctx.clearRect(0, 0, width, height);
    // optional tiny stars
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    for (let i = 0; i < 60; i++) {
      const x = (i*73 % width);
      const y = (i*199 % height);
      const r = (i % 3) * 0.4 + 0.2;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TWO_PI);
      ctx.fill();
    }
    ctx.restore();
  }

  function integrate(dtYears) {
    // Velocity Verlet for each planet under Sun gravity
    for (let i = 0; i < planets.length; i++) {
      const p = planets[i];
      // half kick
      const hvx = p.vx + 0.5 * p.ax * dtYears;
      const hvy = p.vy + 0.5 * p.ay * dtYears;
      // drift
      const nrx = p.rx + hvx * dtYears;
      const nry = p.ry + hvy * dtYears;
      // new acceleration
      const a1 = accSun(nrx, nry);
      const nvx = hvx + 0.5 * a1.ax * dtYears;
      const nvy = hvy + 0.5 * a1.ay * dtYears;

      p.rx = nrx; p.ry = nry;
      p.vx = nvx; p.vy = nvy;
      p.ax = a1.ax; p.ay = a1.ay;

      // trail
      if (showTrailsEl.checked) {
        p.trail.push({ rx: p.rx, ry: p.ry });
        if (p.trail.length > MAX_TRAIL_POINTS) p.trail.shift();
      } else if (p.trail.length) {
        p.trail.length = 0;
      }
    }
  }

  function update(simAdvanceDays) {
    // break into fixed steps for stability
    accumulatorDays += simAdvanceDays;
    const stepDays = BASE_STEP_DAYS;
    const stepYears = stepDays / DAYS_PER_YEAR;
    while (accumulatorDays >= stepDays) {
      integrate(stepYears);
      accumulatorDays -= stepDays;
      time += stepYears;
    }
  }

  function render(ts) {
    if (!lastTs) lastTs = ts;
    const deltaMs = ts - lastTs;
    lastTs = ts;

    const daysPerSec = parseFloat(speedSlider.value);
    speedLabel.textContent = `${daysPerSec.toFixed(1)} 天/秒`;

    if (!paused) {
      const advanceDays = Math.min(40 * DAYS_PER_YEAR, (deltaMs / 1000) * daysPerSec); // cap huge tab-jumps
      update(advanceDays);
    }

    clearBackground();
    drawOrbits();
    drawTrails();
    drawBodies();

    requestAnimationFrame(render);
  }

  // UI handlers
  toggleBtn.addEventListener('click', () => {
    paused = !paused;
    toggleBtn.textContent = paused ? '继续' : '暂停';
  });
  resetBtn.addEventListener('click', reset);
  speedSlider.addEventListener('input', () => {
    // label updates in render
  });
  showTrailsEl.addEventListener('change', () => {
    if (!showTrailsEl.checked) planets.forEach(p => p.trail.length = 0);
  });

  // Keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space') { e.preventDefault(); toggleBtn.click(); }
    if (e.code === 'Enter') { e.preventDefault(); resetBtn.click(); }
  });

  // Resize
  window.addEventListener('resize', resize);

  // Init
  resize();
  reset();
  requestAnimationFrame(render);
})();
