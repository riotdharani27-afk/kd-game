(() => {
  "use strict";

  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");

  const hudLevel = document.getElementById("hud-level");
  const hudScore = document.getElementById("hud-score");
  const hudTimer = document.getElementById("hud-timer");
  const btnRestart = document.getElementById("btn-restart");
  const btnMute = document.getElementById("btn-mute");
  const btnHowto = document.getElementById("btn-howto");
  const howtoOverlay = document.getElementById("howto-overlay");
  const btnHowtoClose = document.getElementById("btn-howto-close");

  const overlay = document.getElementById("overlay");
  const overlayTitle = document.getElementById("overlay-title");
  const overlaySubtitle = document.getElementById("overlay-subtitle");
  const btnOverlayPrimary = document.getElementById("btn-overlay-primary");
  const btnOverlaySecondary = document.getElementById("btn-overlay-secondary");

  const WIDTH = canvas.width;
  const HEIGHT = canvas.height;

  const PHYSICS = {
    gravity: 210,
    airDrag: 0.992,
    maxSpeed: 540,
    restitution: 0.55,
  };

  const STATE = {
    MENU: "MENU",
    PLAYING: "PLAYING",
    LEVEL_COMPLETE: "LEVEL_COMPLETE",
    VICTORY: "VICTORY",
    GAME_OVER: "GAME_OVER",
  };

  let gameState = STATE.MENU;
  let currentLevelIndex = 0;
  let score = 0;
  let timeLeft = null;
  let spawnTimer = 0;
  let muted = false;

  let objects = [];
  let fans = [];
  let walls = [];
  let movingBlockers = [];
  let windParticles = [];
  let goalZone = null;
  let spawner = null;
  let targetScore = 3;
  let spawnInterval = 2.4;

  let activeFan = null;
  let dragStart = null;
  let didDrag = false;
  let lastTime = 0;

  // --- Lightweight Web Audio Synthesizer ---
  let audioCtx = null;
  function playTone(freq, duration, type = "sine", volume = 0.08) {
    if (muted) return;
    try {
      if (!audioCtx) {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      }
      if (audioCtx.state === "suspended") audioCtx.resume();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
      gain.gain.setValueAtTime(volume, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + duration);
    } catch (_) {
      // Ignore audio errors if blocked by browser policy
    }
  }

  // --- Level Definitions ---
  const LEVELS = [
    {
      name: "Level 1: Training Tunnel",
      description: "No time pressure! Aim the fans to guide 3 gliders into the green Goal Zone.",
      targetScore: 3,
      timeLimit: null,
      spawnInterval: 2.3,
      spawner: { x: 90, y: 120, vx: 120, vy: 0 },
      goal: { x: 790, y: 110, w: 110, h: 120 },
      fans: [
        { x: 260, y: 430, angle: -Math.PI / 3, strength: 620, range: 360, halfCone: 0.44, active: true },
        { x: 580, y: 410, angle: -Math.PI / 2.5, strength: 640, range: 360, halfCone: 0.44, active: true },
      ],
      walls: [
        { x: 0, y: 510, w: WIDTH, h: 30 },
        { x: 0, y: 0, w: WIDTH, h: 20 },
        { x: 420, y: 20, w: 30, h: 210 },
      ],
      movingBlockers: [],
    },
    {
      name: "Level 2: Crosswind Gauntlet",
      description: "Moving blockers & tighter timing! Guide 4 gliders to the goal before time runs out.",
      targetScore: 4,
      timeLimit: 45,
      spawnInterval: 2.0,
      spawner: { x: 80, y: 380, vx: 110, vy: -40 },
      goal: { x: 810, y: 80, w: 100, h: 110 },
      fans: [
        { x: 200, y: 450, angle: -Math.PI / 2.4, strength: 680, range: 360, halfCone: 0.42, active: true },
        { x: 480, y: 450, angle: -Math.PI / 2.2, strength: 700, range: 380, halfCone: 0.42, active: true },
        { x: 690, y: 320, angle: -Math.PI / 3.2, strength: 650, range: 340, halfCone: 0.42, active: true },
      ],
      walls: [
        { x: 0, y: 510, w: WIDTH, h: 30 },
        { x: 0, y: 0, w: WIDTH, h: 20 },
        { x: 330, y: 20, w: 28, h: 170 },
        { x: 600, y: 300, w: 28, h: 210 },
      ],
      movingBlockers: [
        { x: 430, y: 150, w: 26, h: 110, baseY: 150, ampY: 90, speed: 2.1, phase: 0 },
        { x: 730, y: 170, w: 26, h: 95, baseY: 170, ampY: 85, speed: 2.6, phase: 1.5 },
      ],
    },
  ];

  function loadLevel(index) {
    const lvl = LEVELS[index];
    currentLevelIndex = index;
    score = 0;
    timeLeft = lvl.timeLimit;
    targetScore = lvl.targetScore;
    spawnInterval = lvl.spawnInterval;
    spawnTimer = 0.4;

    spawner = { ...lvl.spawner };
    goalZone = { ...lvl.goal };
    fans = lvl.fans.map((f) => ({ ...f, bladeAngle: 0 }));
    walls = lvl.walls.map((w) => ({ ...w }));
    movingBlockers = lvl.movingBlockers.map((b) => ({ ...b }));
    objects = [];
    windParticles = [];

    updateHUD();
  }

  function spawnObject() {
    objects.push({
      x: spawner.x,
      y: spawner.y,
      vx: spawner.vx,
      vy: spawner.vy,
      radius: 13,
      tilt: 0,
      alive: true,
    });
    playTone(320, 0.08, "triangle", 0.04);
  }

  function updateHUD() {
    hudLevel.textContent = `Level ${currentLevelIndex + 1} / ${LEVELS.length}`;
    hudScore.textContent = `${score} / ${targetScore}`;
    hudTimer.textContent = timeLeft === null ? "∞" : `${Math.ceil(timeLeft)}s`;
    hudTimer.style.color = timeLeft !== null && timeLeft <= 10 ? "#f87171" : "#f8fafc";
  }

  function showOverlay(state, title, subtitle, primaryText, secondaryText = null) {
    gameState = state;
    overlayTitle.textContent = title;
    overlaySubtitle.textContent = subtitle;
    btnOverlayPrimary.textContent = primaryText;
    if (secondaryText) {
      btnOverlaySecondary.textContent = secondaryText;
      btnOverlaySecondary.classList.remove("hidden");
    } else {
      btnOverlaySecondary.classList.add("hidden");
    }
    overlay.classList.remove("hidden");
  }

  function hideOverlay() {
    overlay.classList.add("hidden");
  }

  // --- Physics & Collisions ---
  function applyWindForces(dt) {
    for (const obj of objects) {
      for (const fan of fans) {
        if (!fan.active) continue;
        const dx = obj.x - fan.x;
        const dy = obj.y - fan.y;
        const dist = Math.hypot(dx, dy);
        if (dist > fan.range || dist < 1) continue;

        const dirX = Math.cos(fan.angle);
        const dirY = Math.sin(fan.angle);
        const dot = (dx / dist) * dirX + (dy / dist) * dirY;
        const angleDiff = Math.acos(Math.max(-1, Math.min(1, dot)));

        if (angleDiff <= fan.halfCone) {
          const falloff = 1 - dist / fan.range;
          const coneFactor = 1 - (angleDiff / fan.halfCone) * 0.4;
          const accel = fan.strength * falloff * coneFactor;
          obj.vx += dirX * accel * dt;
          obj.vy += dirY * accel * dt;
        }
      }
    }
  }

  function resolveCircleRect(obj, rect) {
    const closestX = Math.max(rect.x, Math.min(obj.x, rect.x + rect.w));
    const closestY = Math.max(rect.y, Math.min(obj.y, rect.y + rect.h));
    const dx = obj.x - closestX;
    const dy = obj.y - closestY;
    const distSq = dx * dx + dy * dy;

    if (distSq < obj.radius * obj.radius) {
      const dist = Math.sqrt(distSq) || 0.001;
      const nx = dx / dist;
      const ny = dy / dist;
      const overlap = obj.radius - dist;
      obj.x += nx * overlap;
      obj.y += ny * overlap;

      const vn = obj.vx * nx + obj.vy * ny;
      if (vn < 0) {
        obj.vx -= (1 + PHYSICS.restitution) * vn * nx;
        obj.vy -= (1 + PHYSICS.restitution) * vn * ny;
        playTone(180, 0.05, "sine", 0.03);
      }
    }
  }

  function update(dt, elapsed) {
    if (gameState !== STATE.PLAYING) return;

    if (timeLeft !== null) {
      timeLeft -= dt;
      if (timeLeft <= 0) {
        timeLeft = 0;
        updateHUD();
        playTone(150, 0.35, "sawtooth", 0.08);
        showOverlay(
          STATE.GAME_OVER,
          "Time's Up!",
          "The wind tunnel closed before enough gliders reached the goal.",
          "Retry Level"
        );
        return;
      }
    }

    spawnTimer -= dt;
    if (spawnTimer <= 0 && objects.length < 5) {
      spawnObject();
      spawnTimer = spawnInterval;
    }

    for (const blocker of movingBlockers) {
      blocker.y = blocker.baseY + Math.sin(elapsed * blocker.speed + blocker.phase) * blocker.ampY;
    }

    for (const fan of fans) {
      if (fan.active) {
        fan.bladeAngle += dt * 14;
        if (Math.random() < 0.45) {
          const spread = (Math.random() - 0.5) * fan.halfCone * 1.6;
          const a = fan.angle + spread;
          windParticles.push({
            x: fan.x + Math.cos(a) * 24,
            y: fan.y + Math.sin(a) * 24,
            vx: Math.cos(a) * (220 + Math.random() * 140),
            vy: Math.sin(a) * (220 + Math.random() * 140),
            life: 0.55 + Math.random() * 0.35,
            maxLife: 0.9,
          });
        }
      }
    }

    for (let i = windParticles.length - 1; i >= 0; i--) {
      const p = windParticles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      if (p.life <= 0) windParticles.splice(i, 1);
    }

    applyWindForces(dt);

    for (const obj of objects) {
      obj.vy += PHYSICS.gravity * dt;
      obj.vx *= PHYSICS.airDrag;
      obj.vy *= PHYSICS.airDrag;

      const speed = Math.hypot(obj.vx, obj.vy);
      if (speed > PHYSICS.maxSpeed) {
        obj.vx = (obj.vx / speed) * PHYSICS.maxSpeed;
        obj.vy = (obj.vy / speed) * PHYSICS.maxSpeed;
      }

      obj.x += obj.vx * dt;
      obj.y += obj.vy * dt;
      obj.tilt = Math.atan2(obj.vy, obj.vx);

      for (const wall of walls) resolveCircleRect(obj, wall);
      for (const blocker of movingBlockers) resolveCircleRect(obj, blocker);

      // Goal check
      if (
        obj.x >= goalZone.x &&
        obj.x <= goalZone.x + goalZone.w &&
        obj.y >= goalZone.y &&
        obj.y <= goalZone.y + goalZone.h
      ) {
        obj.alive = false;
        score += 1;
        playTone(587.33, 0.14, "sine", 0.09);
        updateHUD();

        if (score >= targetScore) {
          if (currentLevelIndex < LEVELS.length - 1) {
            playTone(783.99, 0.25, "triangle", 0.1);
            showOverlay(
              STATE.LEVEL_COMPLETE,
              "Level 1 Complete!",
              "Great wind control! Ready for moving blockers and a timer in Level 2?",
              "Next Level",
              "Replay Level 1"
            );
          } else {
            playTone(880, 0.35, "triangle", 0.1);
            showOverlay(
              STATE.VICTORY,
              "You Beat Wind Tunnel!",
              "You mastered both levels and guided the gliders through every obstacle.",
              "Play Again"
            );
          }
          return;
        }
      }

      // Out of bounds
      if (obj.x < -40 || obj.x > WIDTH + 40 || obj.y > HEIGHT + 40 || obj.y < -60) {
        obj.alive = false;
      }
    }

    objects = objects.filter((o) => o.alive);
    updateHUD();
  }

  // --- Rendering ---
  function draw() {
    ctx.clearRect(0, 0, WIDTH, HEIGHT);

    // Subtle grid
    ctx.strokeStyle = "rgba(148, 163, 184, 0.06)";
    ctx.lineWidth = 1;
    for (let x = 0; x < WIDTH; x += 40) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, HEIGHT);
      ctx.stroke();
    }
    for (let y = 0; y < HEIGHT; y += 40) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(WIDTH, y);
      ctx.stroke();
    }

    // Goal Zone
    ctx.fillStyle = "rgba(34, 197, 94, 0.16)";
    ctx.strokeStyle = "#22c55e";
    ctx.lineWidth = 2;
    ctx.fillRect(goalZone.x, goalZone.y, goalZone.w, goalZone.h);
    ctx.strokeRect(goalZone.x, goalZone.y, goalZone.w, goalZone.h);
    ctx.fillStyle = "#86efac";
    ctx.font = "bold 13px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("GOAL ZONE", goalZone.x + goalZone.w / 2, goalZone.y + goalZone.h / 2 + 4);

    // Spawner
    ctx.fillStyle = "#38bdf8";
    ctx.beginPath();
    ctx.arc(spawner.x, spawner.y, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#bae6fd";
    ctx.font = "11px system-ui, sans-serif";
    ctx.fillText("SPAWN", spawner.x, spawner.y - 16);

    // Wind cones
    for (const fan of fans) {
      if (!fan.active) continue;
      const grad = ctx.createRadialGradient(fan.x, fan.y, 10, fan.x, fan.y, fan.range);
      grad.addColorStop(0, "rgba(56, 189, 248, 0.25)");
      grad.addColorStop(1, "rgba(56, 189, 248, 0.0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(fan.x, fan.y);
      ctx.arc(fan.x, fan.y, fan.range, fan.angle - fan.halfCone, fan.angle + fan.halfCone);
      ctx.closePath();
      ctx.fill();
    }

    // Wind particles
    for (const p of windParticles) {
      ctx.strokeStyle = `rgba(186, 230, 253, ${(p.life / p.maxLife) * 0.65})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x - p.vx * 0.03, p.y - p.vy * 0.03);
      ctx.stroke();
    }

    // Walls
    ctx.fillStyle = "#334155";
    ctx.strokeStyle = "#475569";
    ctx.lineWidth = 2;
    for (const w of walls) {
      ctx.fillRect(w.x, w.y, w.w, w.h);
      ctx.strokeRect(w.x, w.y, w.w, w.h);
    }

    // Moving Blockers
    ctx.fillStyle = "#f43f5e";
    ctx.strokeStyle = "#fda4af";
    for (const b of movingBlockers) {
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.strokeRect(b.x, b.y, b.w, b.h);
    }

    // Fans
    for (const fan of fans) {
      ctx.save();
      ctx.translate(fan.x, fan.y);

      // Base ring
      ctx.fillStyle = fan.active ? "#0284c7" : "#475569";
      ctx.strokeStyle = fan.active ? "#7dd3fc" : "#94a3b8";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, 20, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Aim arrow
      ctx.rotate(fan.angle);
      ctx.fillStyle = fan.active ? "#e0f2fe" : "#94a3b8";
      ctx.beginPath();
      ctx.moveTo(26, 0);
      ctx.lineTo(16, -6);
      ctx.lineTo(16, 6);
      ctx.closePath();
      ctx.fill();

      // Spinning blades
      ctx.rotate(fan.bladeAngle);
      ctx.strokeStyle = "#f8fafc";
      ctx.lineWidth = 2.5;
      for (let i = 0; i < 3; i++) {
        ctx.rotate((Math.PI * 2) / 3);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(12, 0);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Lightweight Objects (Paper Gliders)
    for (const obj of objects) {
      ctx.save();
      ctx.translate(obj.x, obj.y);
      ctx.rotate(obj.tilt);

      ctx.fillStyle = "#fef08a";
      ctx.strokeStyle = "#eab308";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(15, 0);
      ctx.lineTo(-11, -9);
      ctx.lineTo(-6, 0);
      ctx.lineTo(-11, 9);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.restore();
    }
  }

  // --- Input Handling ---
  function getCanvasPos(e) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * WIDTH,
      y: ((e.clientY - rect.top) / rect.height) * HEIGHT,
    };
  }

  canvas.addEventListener("pointerdown", (e) => {
    if (gameState !== STATE.PLAYING) return;
    const pos = getCanvasPos(e);
    for (const fan of fans) {
      if (Math.hypot(pos.x - fan.x, pos.y - fan.y) <= 28) {
        activeFan = fan;
        dragStart = pos;
        didDrag = false;
        canvas.setPointerCapture(e.pointerId);
        break;
      }
    }
  });

  canvas.addEventListener("pointermove", (e) => {
    if (!activeFan) return;
    const pos = getCanvasPos(e);
    if (Math.hypot(pos.x - dragStart.x, pos.y - dragStart.y) > 6) {
      didDrag = true;
    }
    if (didDrag) {
      activeFan.angle = Math.atan2(pos.y - activeFan.y, pos.x - activeFan.x);
    }
  });

  canvas.addEventListener("pointerup", () => {
    if (activeFan && !didDrag) {
      activeFan.active = !activeFan.active;
      playTone(activeFan.active ? 440 : 220, 0.08, "sine", 0.05);
    }
    activeFan = null;
  });

  btnRestart.addEventListener("click", () => {
    loadLevel(currentLevelIndex);
    hideOverlay();
    gameState = STATE.PLAYING;
  });

  btnMute.addEventListener("click", () => {
    muted = !muted;
    btnMute.textContent = muted ? "🔇 Muted" : "🔊 Sound";
  });

  btnHowto.addEventListener("click", () => {
    howtoOverlay.classList.remove("hidden");
  });

  btnHowtoClose.addEventListener("click", () => {
    howtoOverlay.classList.add("hidden");
  });

  btnOverlayPrimary.addEventListener("click", () => {
    if (gameState === STATE.MENU || gameState === STATE.GAME_OVER) {
      loadLevel(currentLevelIndex);
    } else if (gameState === STATE.LEVEL_COMPLETE) {
      loadLevel(currentLevelIndex + 1);
    } else if (gameState === STATE.VICTORY) {
      loadLevel(0);
    }
    hideOverlay();
    gameState = STATE.PLAYING;
  });

  btnOverlaySecondary.addEventListener("click", () => {
    loadLevel(currentLevelIndex);
    hideOverlay();
    gameState = STATE.PLAYING;
  });

  // --- Main Loop ---
  function loop(timestamp) {
    if (!lastTime) lastTime = timestamp;
    const dt = Math.min(0.05, (timestamp - lastTime) / 1000);
    lastTime = timestamp;

    update(dt, timestamp / 1000);
    draw();
    requestAnimationFrame(loop);
  }

  loadLevel(0);
  showOverlay(
    STATE.MENU,
    "G0406: Wind Tunnel",
    LEVELS[0].description,
    "Start Level 1"
  );
  requestAnimationFrame(loop);
})();
