/*!
 * Hangzhou Live Seasonal & Weather Engine (weather-hz.js)
 * 跟随中国杭州 (30.2741°N, 120.1551°E) 实时天气，为编辑栏页面提供：
 * 1) 下雪 (snow)：多层六角雪花随风飘落 + 编辑卡片顶边真实立体白雪堆积
 * 2) 下雨 (rain)：斜雨丝落下 + 撞击卡片顶边与地面溅起水花粒子 + 底部与卡片微光积水涟漪
 * 3) 晴朗 (sunny)：暖阳光晕与飞舞花瓣/蒲公英 + 卡片顶边与页面底部破土长出随风摇曳的花花草草
 * 支持顶栏一键随时开关，以及手动体验任意天气模式；导出 PNG / 录制视频时自动隐藏零干扰。
 */
(function (window, document) {
  "use strict";
  if (!document) return;

  var LS_WX_KEY = "chatgen-hz-weather-cfg-v1";
  var HZ_API =
    "https://api.open-meteo.com/v1/forecast?latitude=30.2741&longitude=120.1551&current=temperature_2m,weather_code,is_day&timezone=Asia%2FShanghai";

  var cfg = {
    enabled: true,
    mode: "auto" // "auto" | "snow" | "rain" | "sunny"
  };
  try {
    var saved = JSON.parse(localStorage.getItem(LS_WX_KEY) || "null");
    if (saved && typeof saved === "object") {
      if (typeof saved.enabled === "boolean") cfg.enabled = saved.enabled;
      if (["auto", "snow", "rain", "sunny"].indexOf(saved.mode) >= 0) cfg.mode = saved.mode;
    }
  } catch (e) {}

  function saveCfg() {
    try {
      localStorage.setItem(LS_WX_KEY, JSON.stringify(cfg));
    } catch (e) {}
  }

  var liveHz = {
    temp: 16,
    code: 0,
    isDay: 1,
    kind: "sunny", // "snow" | "rain" | "sunny"
    desc: "晴朗",
    loaded: false
  };

  // WMO 天气代码映射为三大特效场景
  function mapWmoToKind(code) {
    code = Number(code) || 0;
    // 雪 / 雨夹雪 / 冰粒: 71,73,75,77,85,86
    if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
      return { kind: "snow", desc: code >= 75 ? "大雪" : "小雪" };
    }
    // 毛毛雨 / 雨 / 冻雨 / 阵雨 / 雷阵雨: 51..67, 80..82, 95..99
    if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95) {
      return { kind: "rain", desc: code >= 95 ? "雷阵雨" : (code >= 63 || code >= 81 ? "中到大雨" : "小雨") };
    }
    if (code === 0 || code === 1) return { kind: "sunny", desc: "晴朗" };
    if (code === 2) return { kind: "sunny", desc: "多云间晴" };
    if (code === 3) return { kind: "sunny", desc: "多云" };
    return { kind: "sunny", desc: "轻雾微晴" };
  }

  function effectiveKind() {
    return cfg.mode === "auto" ? liveHz.kind : cfg.mode;
  }

  function kindIcon(k) {
    if (k === "snow") return "❄️";
    if (k === "rain") return "🌧️";
    return "🌸";
  }

  // 注入样式：全屏粒子画布 + 卡片积雪层 + 底部/卡片积水涟漪 + 破土生长摇曳花草 + 顶栏控制胶囊
  function injectStyles() {
    if (document.getElementById("hzWeatherStyle")) return;
    var css = [
      "#hzWxCanvas{position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:185;transition:opacity .35s ease;}",
      "body.rec-stage #hzWxCanvas,body.capturing-png #hzWxCanvas,body.wx-off #hzWxCanvas{opacity:0 !important;display:none !important;}",
      "body:not(.rec-stage):not(.capturing-png) #hzWxCanvas{zoom:1;}",

      /* 底部环境层（积雪坡 / 积水倒影池 / 芳草花甸） */
      "#hzWxGround{position:fixed;left:0;right:0;bottom:0;height:78px;pointer-events:none;z-index:184;overflow:hidden;transition:opacity .4s ease;}",
      "body.rec-stage #hzWxGround,body.capturing-png #hzWxGround,body.wx-off #hzWxGround{opacity:0 !important;display:none !important;}",

      /* 1) 下雪：卡片顶边渐渐堆起的柔和积雪层 + 底部雪坡 */
      ".wx-card-deco{position:absolute;left:10px;right:10px;top:-7px;height:18px;pointer-events:none;z-index:6;opacity:0;transition:opacity .8s ease,transform .8s ease;}",
      "body.wx-kind-snow:not(.wx-off):not(.rec-stage):not(.capturing-png) .wx-card-deco.deco-snow{opacity:1;}",
      ".wx-snow-drift{width:100%;height:14px;background:linear-gradient(180deg,#ffffff 0%,#dbeafe 72%,rgba(220,235,255,0) 100%);border-radius:14px 14px 50% 50%/10px 10px 8px 8px;filter:drop-shadow(0 2px 4px rgba(15,35,75,.28));transform-origin:bottom center;transform:scaleY(var(--snow-grow,0.25));transition:transform 1.2s ease;}",
      "body.theme-light .wx-snow-drift{background:linear-gradient(180deg,#f0f9ff 0%,#bae6fd 72%,rgba(186,230,253,0) 100%);filter:drop-shadow(0 2px 4px rgba(2,132,199,.25));}",
      ".wx-ground-snow{position:absolute;left:-4%;right:-4%;bottom:-10px;height:34px;background:radial-gradient(ellipse at 22% 100%,#fff 0%,#e2eeff 58%,transparent 72%),radial-gradient(ellipse at 55% 100%,#fff 0%,#dbeafe 62%,transparent 75%),radial-gradient(ellipse at 84% 100%,#fff 0%,#e2eeff 58%,transparent 72%);opacity:.88;filter:drop-shadow(0 -3px 10px rgba(186,230,253,.35));transform-origin:bottom;transform:scaleY(var(--snow-grow,0.3));transition:transform 1.2s ease;}",
      "body.theme-light .wx-ground-snow{background:radial-gradient(ellipse at 22% 100%,#e0f2fe 0%,#bae6fd 58%,transparent 72%),radial-gradient(ellipse at 55% 100%,#e0f2fe 0%,#7dd3fc 62%,transparent 75%),radial-gradient(ellipse at 84% 100%,#e0f2fe 0%,#bae6fd 58%,transparent 72%);filter:drop-shadow(0 -3px 10px rgba(14,165,233,.28));}",

      /* 2) 下雨：卡片顶边湿润水光 + 底部微光积水层与动态扩散水圈涟漪 */
      "body.wx-kind-rain:not(.wx-off):not(.rec-stage):not(.capturing-png) .wx-card-deco.deco-rain{opacity:1;}",
      ".wx-rain-film{width:100%;height:7px;margin-top:5px;border-radius:999px;background:linear-gradient(90deg,transparent 2%,rgba(125,211,252,.48) 22%,rgba(186,230,253,.78) 50%,rgba(125,211,252,.45) 80%,transparent 98%);box-shadow:0 0 10px rgba(56,189,248,.38);}",
      "body.theme-light .wx-rain-film{background:linear-gradient(90deg,transparent 2%,rgba(14,165,233,.45) 22%,rgba(2,132,199,.68) 50%,rgba(14,165,233,.45) 80%,transparent 98%);box-shadow:0 0 8px rgba(2,132,199,.28);}",
      ".wx-ground-puddle{position:absolute;left:0;right:0;bottom:0;height:36px;background:linear-gradient(180deg,transparent 0%,rgba(56,189,248,.12) 38%,rgba(14,165,233,.28) 100%);backdrop-filter:blur(1.5px);}",
      "body.theme-light .wx-ground-puddle{background:linear-gradient(180deg,transparent 0%,rgba(14,165,233,.14) 38%,rgba(2,132,199,.28) 100%);}",
      "@keyframes wxRippleAnim{0%{transform:translate(-50%,-50%) scale(.15);opacity:.88;}100%{transform:translate(-50%,-50%) scale(1.65);opacity:0;}}",
      ".wx-ripple{position:absolute;width:48px;height:13px;border-radius:50%;border:1.5px solid rgba(186,230,253,.78);pointer-events:none;animation:wxRippleAnim 1.45s cubic-bezier(.16,1,.3,1) forwards;}",
      "body.theme-light .wx-ripple{border-color:rgba(2,132,199,.68);}",

      /* 3) 晴朗：破土缓缓长出并随风摇曳的花花草草（卡片顶边小嫩芽 + 页面底部花草丛） */
      "@keyframes wxSproutUp{0%{transform:scaleY(0) translateY(8px);opacity:0;}65%{transform:scaleY(1.06) translateY(0);opacity:1;}100%{transform:scaleY(1) translateY(0);opacity:1;}}",
      "@keyframes wxSway{0%,100%{transform:rotate(-3.2deg);}50%{transform:rotate(3.6deg);}}",
      "body.wx-kind-sunny:not(.wx-off):not(.rec-stage):not(.capturing-png) .wx-card-deco.deco-Flora{opacity:1;}",
      ".wx-flora-strip{display:flex;align-items:flex-end;justify-content:space-around;width:100%;height:24px;margin-top:-9px;transform-origin:bottom center;animation:wxSproutUp 1.4s cubic-bezier(.22,1,.36,1) both;}",
      ".wx-plant{display:inline-block;transform-origin:bottom center;animation:wxSway var(--sway-d,3.6s) ease-in-out infinite;animation-delay:var(--sway-dl,0s);}",
      ".wx-ground-meadow{position:absolute;left:0;right:0;bottom:0;height:66px;display:flex;align-items:flex-end;justify-content:space-between;padding:0 18px;pointer-events:none;}",
      ".wx-sun-glow{position:fixed;top:-90px;right:8%;width:380px;height:380px;border-radius:50%;background:radial-gradient(circle,rgba(253,224,71,.22) 0%,rgba(251,146,60,.09) 42%,transparent 72%);pointer-events:none;z-index:183;display:none;}",
      "body.wx-kind-sunny:not(.wx-off):not(.rec-stage):not(.capturing-png) .wx-sun-glow{display:block;}",

      /* 顶栏杭州天气胶囊 + 弹出菜单 */
      ".hz-wx-ctl{position:relative;display:inline-flex;align-items:center;}",
      ".hz-wx-pill{display:inline-flex;align-items:center;gap:7px;height:44px;padding:0 13px;border-radius:13px;background:linear-gradient(135deg,rgba(255,255,255,.20),rgba(255,255,255,.09));border:1.5px solid rgba(255,255,255,.42);color:#fff;font-size:13px;font-weight:800;cursor:pointer;white-space:nowrap;box-shadow:0 3px 12px rgba(0,18,55,.25);}",
      ".hz-wx-pill:hover{background:linear-gradient(135deg,rgba(255,255,255,.32),rgba(255,255,255,.16));transform:translateY(-1.5px);}",
      ".hz-wx-pill.off{opacity:.76;border-style:dashed;}",
      ".hz-wx-dot{width:8px;height:8px;border-radius:50%;background:#34d399;box-shadow:0 0 8px #34d399;flex:0 0 8px;}",
      ".hz-wx-pill.off .hz-wx-dot{background:#94a3b8;box-shadow:none;}",
      ".hz-wx-quick-sw{display:inline-flex;align-items:center;justify-content:center;padding:2px 7px;border-radius:7px;background:rgba(0,0,0,.32);font-size:11.5px;font-weight:800;color:#a7f3d0;margin-left:2px;}",
      ".hz-wx-pill.off .hz-wx-quick-sw{color:#cbd5e1;}",
      ".hz-wx-pop{position:absolute;top:52px;right:0;width:248px;border-radius:16px;padding:12px;background:#131a2b;border:1px solid rgba(255,255,255,.14);box-shadow:0 20px 50px rgba(0,0,0,.55);color:#f1f5f9;display:none;flex-direction:column;gap:7px;z-index:520;}",
      ".hz-wx-pop.on{display:flex;animation:btnPopIn .18s ease;}",
      ".hz-wx-pop-hd{display:flex;align-items:center;justify-content:space-between;font-size:12.5px;font-weight:800;color:#cbd5e1;padding-bottom:7px;border-bottom:1px solid rgba(255,255,255,.1);}",
      ".hz-wx-toggle-btn{padding:4px 10px;border-radius:8px;font-size:12px;font-weight:800;background:#10b981;color:#fff;cursor:pointer;}",
      ".hz-wx-toggle-btn.off{background:#475569;color:#e2e8f0;}",
      ".hz-wx-opt{display:flex;align-items:center;gap:8px;padding:8px 10px;border-radius:10px;font-size:12.5px;font-weight:700;color:#cbd5e1;background:rgba(255,255,255,.04);border:1px solid transparent;cursor:pointer;text-align:left;}",
      ".hz-wx-opt:hover{background:rgba(255,255,255,.1);color:#fff;}",
      ".hz-wx-opt.on{background:rgba(56,189,248,.18);border-color:rgba(56,189,248,.45);color:#7dd3fc;}",
      ".hz-wx-note{font-size:11px;color:#94a3b8;line-height:1.45;margin-top:2px;}"
    ].join("\n");
    var st = document.createElement("style");
    st.id = "hzWeatherStyle";
    st.textContent = css;
    document.head.appendChild(st);
  }

  // 生成精致小草簇 + 小花朵 SVG（晴朗天气破土长出）
  var FLOWER_COLORS = ["#ff7eb3", "#fde047", "#a78bfa", "#fb7185", "#38bdf8", "#ffffff"];
  function makePlantSvg(seed, tall) {
    var h = tall ? (28 + (seed % 20)) : (15 + (seed % 8));
    var w = tall ? 30 : 22;
    var hasFlower = (seed % 2 === 0);
    var fc = FLOWER_COLORS[seed % FLOWER_COLORS.length];
    var d = (3.1 + (seed % 5) * 0.45).toFixed(2) + "s";
    var dl = ((seed % 7) * 0.32).toFixed(2) + "s";
    var flowerSvg = hasFlower
      ? '<g transform="translate(15,6)">' +
          '<circle cx="0" cy="-3.3" r="2.5" fill="' + fc + '"/>' +
          '<circle cx="3.2" cy="-1" r="2.5" fill="' + fc + '"/>' +
          '<circle cx="2" cy="2.7" r="2.5" fill="' + fc + '"/>' +
          '<circle cx="-2" cy="2.7" r="2.5" fill="' + fc + '"/>' +
          '<circle cx="-3.2" cy="-1" r="2.5" fill="' + fc + '"/>' +
          '<circle cx="0" cy="0" r="2" fill="#facc15"/>' +
        "</g>"
      : "";
    return (
      '<span class="wx-plant" style="--sway-d:' + d + ";--sway-dl:" + dl + ';">' +
      '<svg width="' + w + '" height="' + h + '" viewBox="0 0 30 34" fill="none" aria-hidden="true">' +
      '<path d="M15 34 Q11 22 6 14 Q12 20 15 34Z" fill="#22c55e" opacity=".92"/>' +
      '<path d="M15 34 Q19 20 24 12 Q18 19 15 34Z" fill="#16a34a" opacity=".9"/>' +
      '<path d="M15 34 Q15 19 15 7" stroke="#4ade80" stroke-width="2.1" stroke-linecap="round"/>' +
      flowerSvg +
      "</svg></span>"
    );
  }

  var canvas = null, ctx = null, groundEl = null, sunGlowEl = null;
  var particles = [], splashes = [];
  var rafId = null;
  var snowAccum = 0.22; // 0.22 -> 1.0 随时间柔和堆积
  var lastFrameTs = 0;
  var cardRects = [];
  var lastRectMeasure = 0;

  function ensureStageDom() {
    injectStyles();
    if (!sunGlowEl) {
      sunGlowEl = document.createElement("div");
      sunGlowEl.className = "wx-sun-glow";
      document.body.appendChild(sunGlowEl);
    }
    if (!groundEl) {
      groundEl = document.createElement("div");
      groundEl.id = "hzWxGround";
      document.body.appendChild(groundEl);
    }
    if (!canvas) {
      canvas = document.createElement("canvas");
      canvas.id = "hzWxCanvas";
      document.body.appendChild(canvas);
      ctx = canvas.getContext("2d");
      resizeCanvas();
      window.addEventListener("resize", resizeCanvas);
    }
    decorateEditorCards();
  }

  function resizeCanvas() {
    if (!canvas) return;
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.max(1, Math.floor(window.innerWidth * dpr));
    canvas.height = Math.max(1, Math.floor(window.innerHeight * dpr));
    if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function decorateEditorCards() {
    var cards = document.querySelectorAll(".panel .card, aside.panel .sec");
    for (var i = 0; i < cards.length; i++) {
      var c = cards[i];
      if (c.dataset.wxDeco === "1") continue;
      c.dataset.wxDeco = "1";
      var cs = window.getComputedStyle(c);
      if (cs.position === "static") c.style.position = "relative";

      var sDiv = document.createElement("div");
      sDiv.className = "wx-card-deco deco-snow";
      sDiv.innerHTML = '<div class="wx-snow-drift"></div>';
      c.appendChild(sDiv);

      var rDiv = document.createElement("div");
      rDiv.className = "wx-card-deco deco-rain";
      rDiv.innerHTML = '<div class="wx-rain-film"></div>';
      c.appendChild(rDiv);

      var fDiv = document.createElement("div");
      fDiv.className = "wx-card-deco deco-Flora";
      var plants = "";
      for (var p = 0; p < 7; p++) plants += makePlantSvg(i * 7 + p, false);
      fDiv.innerHTML = '<div class="wx-flora-strip">' + plants + "</div>";
      c.appendChild(fDiv);
    }
  }

  function rebuildGroundForKind(kind) {
    if (!groundEl) return;
    if (groundEl.dataset.kind === kind) return;
    groundEl.dataset.kind = kind;
    if (kind === "snow") {
      groundEl.innerHTML = '<div class="wx-ground-snow"></div>';
    } else if (kind === "rain") {
      groundEl.innerHTML = '<div class="wx-ground-puddle" id="hzPuddleBox"></div>';
    } else {
      var meadow = '<div class="wx-ground-meadow">';
      var count = Math.max(18, Math.min(42, Math.floor(window.innerWidth / 44)));
      for (var i = 0; i < count; i++) {
        meadow += makePlantSvg(i + 3, true);
      }
      meadow += "</div>";
      groundEl.innerHTML = meadow;
    }
  }

  function spawnRipple(xPx) {
    var box = document.getElementById("hzPuddleBox");
    if (!box || box.childElementCount > 14) return;
    var r = document.createElement("span");
    r.className = "wx-ripple";
    r.style.left = Math.round(xPx) + "px";
    r.style.top = Math.round(10 + Math.random() * 20) + "px";
    box.appendChild(r);
    setTimeout(function () {
      if (r.parentNode) r.parentNode.removeChild(r);
    }, 1450);
  }

  function refreshCardTopRects(now) {
    if (now - lastRectMeasure < 900) return;
    lastRectMeasure = now;
    cardRects = [];
    var cards = document.querySelectorAll(".panel .card, aside.panel");
    for (var i = 0; i < cards.length; i++) {
      var r = cards[i].getBoundingClientRect();
      if (r.bottom > 70 && r.top < window.innerHeight - 20 && r.width > 120) {
        cardRects.push({ left: r.left + 8, right: r.right - 8, top: r.top });
      }
    }
  }

  function resetParticles() {
    particles = [];
    splashes = [];
    var kind = effectiveKind();
    var w = window.innerWidth, h = window.innerHeight;
    var count = kind === "rain" ? 95 : (kind === "snow" ? 72 : 34);
    for (var i = 0; i < count; i++) {
      particles.push(makeParticle(kind, w, h, true));
    }
  }

  function makeParticle(kind, w, h, randomY) {
    if (kind === "snow") {
      var r = 1.8 + Math.random() * 4.2;
      return {
        x: Math.random() * w,
        y: randomY ? Math.random() * h : -12 - Math.random() * 40,
        r: r,
        vy: 0.55 + r * 0.24,
        vx: -0.25 + Math.random() * 0.5,
        phase: Math.random() * Math.PI * 2,
        spin: Math.random() * Math.PI * 2,
        vSpin: (Math.random() - 0.5) * 0.025,
        alpha: 0.48 + Math.random() * 0.48
      };
    }
    if (kind === "rain") {
      var len = 13 + Math.random() * 14;
      return {
        x: Math.random() * (w + 140) - 70,
        y: randomY ? Math.random() * h : -30 - Math.random() * 80,
        len: len,
        vy: 10.5 + Math.random() * 6.5,
        vx: -1.8 - Math.random() * 1.1,
        alpha: 0.28 + Math.random() * 0.36
      };
    }
    // sunny: 轻舞花瓣与暖金微光蒲公英孢子
    var isPetal = Math.random() < 0.62;
    return {
      x: Math.random() * w,
      y: randomY ? Math.random() * h : -16 - Math.random() * 50,
      r: isPetal ? (3.5 + Math.random() * 3.5) : (1.8 + Math.random() * 2.2),
      vy: 0.35 + Math.random() * 0.55,
      vx: 0.2 + Math.random() * 0.5,
      phase: Math.random() * Math.PI * 2,
      rot: Math.random() * Math.PI * 2,
      vRot: (Math.random() - 0.5) * 0.03,
      isPetal: isPetal,
      color: isPetal
        ? (Math.random() < 0.5 ? "rgba(255,182,210,0.78)" : "rgba(254,215,170,0.75)")
        : "rgba(253,224,71,0.72)"
    };
  }

  function drawSnowflake(x, y, r, spin, alpha, isLight) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(spin);
    ctx.globalAlpha = isLight ? Math.min(0.96, alpha + 0.16) : alpha;
    var color = isLight ? "#38bdf8" : "#ffffff";
    if (isLight) {
      ctx.shadowColor = "rgba(2,132,199,0.35)";
      ctx.shadowBlur = 4;
    }
    if (r >= 3.6) {
      ctx.strokeStyle = color;
      ctx.lineWidth = isLight ? 1.35 : 1.15;
      ctx.lineCap = "round";
      for (var k = 0; k < 3; k++) {
        ctx.beginPath();
        ctx.moveTo(-r, 0);
        ctx.lineTo(r, 0);
        ctx.stroke();
        ctx.rotate(Math.PI / 3);
      }
    } else {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function tick(now) {
    if (!cfg.enabled) {
      rafId = null;
      return;
    }
    rafId = window.requestAnimationFrame(tick);
    if (document.hidden || document.body.classList.contains("rec-stage") || document.body.classList.contains("capturing-png")) {
      return;
    }
    var dt = Math.min(2.2, Math.max(0.5, (now - (lastFrameTs || now)) / 16.67));
    lastFrameTs = now;

    var w = window.innerWidth, h = window.innerHeight;
    ctx.clearRect(0, 0, w, h);
    var kind = effectiveKind();
    var isLight = document.body.classList.contains("theme-light");
    refreshCardTopRects(now);

    if (kind === "snow") {
      if (snowAccum < 1) {
        snowAccum = Math.min(1, snowAccum + 0.0007 * dt);
        document.documentElement.style.setProperty("--snow-grow", snowAccum.toFixed(3));
      }
      for (var i = 0; i < particles.length; i++) {
        var p = particles[i];
        p.phase += 0.018 * dt;
        p.spin += p.vSpin * dt;
        p.x += (p.vx + Math.sin(p.phase) * 0.45) * dt;
        p.y += p.vy * dt;
        drawSnowflake(p.x, p.y, p.r, p.spin, p.alpha, isLight);
        if (p.y > h + 12 || p.x < -20 || p.x > w + 20) {
          particles[i] = makeParticle("snow", w, h, false);
        }
      }
      return;
    }

    if (kind === "rain") {
      ctx.lineCap = "round";
      ctx.lineWidth = isLight ? 1.4 : 1.25;
      for (var rIdx = 0; rIdx < particles.length; rIdx++) {
        var rp = particles[rIdx];
        var prevY = rp.y;
        rp.x += rp.vx * dt;
        rp.y += rp.vy * dt;

        ctx.strokeStyle = isLight
          ? ("rgba(2,132,199," + Math.min(0.72, rp.alpha + 0.14).toFixed(2) + ")")
          : ("rgba(186,230,253," + rp.alpha.toFixed(2) + ")");
        ctx.beginPath();
        ctx.moveTo(rp.x, rp.y);
        ctx.lineTo(rp.x - rp.vx * 1.15, rp.y - rp.len);
        ctx.stroke();

        // 检测雨滴撞击编辑卡片顶边或地面水洼 -> 溅起真实小水花！
        var hitY = null;
        if (rp.y >= h - 14) {
          hitY = h - 12;
          if (Math.random() < 0.22) spawnRipple(rp.x);
        } else {
          for (var ci = 0; ci < cardRects.length; ci++) {
            var cr = cardRects[ci];
            if (cr.top > 76 && prevY <= cr.top && rp.y >= cr.top && rp.x >= cr.left && rp.x <= cr.right) {
              hitY = cr.top;
              break;
            }
          }
        }
        if (hitY !== null) {
          if (splashes.length < 90) {
            var dropN = 2 + Math.floor(Math.random() * 3);
            for (var dn = 0; dn < dropN; dn++) {
              splashes.push({
                x: rp.x,
                y: hitY,
                vx: (Math.random() - 0.5) * 3.4,
                vy: -1.6 - Math.random() * 2.6,
                life: 1
              });
            }
          }
          particles[rIdx] = makeParticle("rain", w, h, false);
        }
      }
      // 绘制溅起的水花微粒
      for (var si = splashes.length - 1; si >= 0; si--) {
        var sp = splashes[si];
        sp.x += sp.vx * dt;
        sp.y += sp.vy * dt;
        sp.vy += 0.24 * dt;
        sp.life -= 0.055 * dt;
        if (sp.life <= 0) {
          splashes.splice(si, 1);
          continue;
        }
        ctx.fillStyle = isLight
          ? ("rgba(2,132,199," + (sp.life * 0.85).toFixed(2) + ")")
          : ("rgba(191,236,255," + (sp.life * 0.85).toFixed(2) + ")");
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 1.45, 0, Math.PI * 2);
        ctx.fill();
      }
      return;
    }

    // sunny: 轻盈花瓣与暖阳微尘
    for (var fi = 0; fi < particles.length; fi++) {
      var fp = particles[fi];
      fp.phase += 0.02 * dt;
      fp.rot += fp.vRot * dt;
      fp.x += (fp.vx + Math.sin(fp.phase) * 0.5) * dt;
      fp.y += fp.vy * dt;
      ctx.save();
      ctx.translate(fp.x, fp.y);
      ctx.rotate(fp.rot);
      ctx.fillStyle = fp.color;
      if (fp.isPetal) {
        ctx.beginPath();
        ctx.ellipse(0, 0, fp.r, fp.r * 0.56, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, fp.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      if (fp.y > h + 16 || fp.x > w + 24) {
        particles[fi] = makeParticle("sunny", w, h, false);
      }
    }
  }

  function applyWeatherState() {
    ensureStageDom();
    var kind = effectiveKind();
    document.body.classList.toggle("wx-off", !cfg.enabled);
    document.body.classList.remove("wx-kind-snow", "wx-kind-rain", "wx-kind-sunny");
    document.body.classList.add("wx-kind-" + kind);
    if (kind === "snow") {
      snowAccum = Math.max(0.28, snowAccum);
      document.documentElement.style.setProperty("--snow-grow", snowAccum.toFixed(3));
    }
    rebuildGroundForKind(kind);
    resetParticles();
    syncPillUI();
    if (cfg.enabled && !rafId) {
      lastFrameTs = performance.now();
      rafId = window.requestAnimationFrame(tick);
    }
  }

  function syncPillUI() {
    var pill = document.getElementById("hzWxPill");
    if (!pill) return;
    var kind = effectiveKind();
    pill.classList.toggle("off", !cfg.enabled);
    var ic = document.getElementById("hzWxIc");
    var tx = document.getElementById("hzWxTxt");
    var sw = document.getElementById("hzWxSw");
    if (ic) ic.textContent = kindIcon(kind);
    var modeLabel =
      cfg.mode === "auto"
        ? "杭州 " + Math.round(liveHz.temp) + "°C·" + liveHz.desc
        : (cfg.mode === "snow" ? "雪天积雪" : (cfg.mode === "rain" ? "雨天积水" : "晴朗花草"));
    if (tx) tx.textContent = modeLabel;
    if (sw) sw.textContent = cfg.enabled ? "特效开" : "已关";

    var tBtn = document.getElementById("hzWxToggleBtn");
    if (tBtn) {
      tBtn.classList.toggle("off", !cfg.enabled);
      tBtn.textContent = cfg.enabled ? "点击关闭特效" : "点击开启特效";
    }
    var opts = document.querySelectorAll("#hzWxPop [data-wxmode]");
    for (var i = 0; i < opts.length; i++) {
      opts[i].classList.toggle("on", opts[i].getAttribute("data-wxmode") === cfg.mode);
    }
    var autoSpan = document.getElementById("hzLiveSummary");
    if (autoSpan) {
      autoSpan.textContent = liveHz.loaded
        ? ("杭州实时：" + Math.round(liveHz.temp) + "°C " + liveHz.desc)
        : "跟随中国杭州实时天气";
    }
  }

  function mountTopnavControl() {
    if (document.getElementById("hzWxCtl")) return;
    var host =
      document.getElementById("cntCtl") ||
      document.querySelector(".topnav .tn-act");
    if (!host) return;

    var wrap = document.createElement("div");
    wrap.className = "hz-wx-ctl";
    wrap.id = "hzWxCtl";
    wrap.innerHTML =
      '<button type="button" class="hz-wx-pill" id="hzWxPill" title="点击切换杭州天气环境特效或一键关闭">' +
        '<span class="hz-wx-dot"></span>' +
        '<span id="hzWxIc">🌸</span>' +
        '<span id="hzWxTxt">杭州天气</span>' +
        '<span class="hz-wx-quick-sw" id="hzWxSw" title="直接点此快速开/关特效">特效开</span>' +
      "</button>" +
      '<div class="hz-wx-pop" id="hzWxPop">' +
        '<div class="hz-wx-pop-hd">' +
          '<span>🌏 编辑页天气特效</span>' +
          '<button type="button" class="hz-wx-toggle-btn" id="hzWxToggleBtn">点击关闭特效</button>' +
        "</div>" +
        '<button type="button" class="hz-wx-opt" data-wxmode="auto">📡 <span id="hzLiveSummary">跟随中国杭州实时天气</span></button>' +
        '<button type="button" class="hz-wx-opt" data-wxmode="snow">❄️ 下雪模式（雪花飘落 + 卡片积雪）</button>' +
        '<button type="button" class="hz-wx-opt" data-wxmode="rain">🌧️ 下雨模式（雨丝水花 + 积水涟漪）</button>' +
        '<button type="button" class="hz-wx-opt" data-wxmode="sunny">🌸 晴朗模式（暖阳微风 + 花草生长）</button>' +
        '<div class="hz-wx-note">仅美化左侧编辑页背景与卡片，绝不进入导出的截图与录屏。</div>' +
      "</div>";

    if (host.id === "cntCtl") {
      host.appendChild(wrap);
    } else {
      host.insertBefore(wrap, host.firstChild);
    }

    var pill = document.getElementById("hzWxPill");
    var sw = document.getElementById("hzWxSw");
    var pop = document.getElementById("hzWxPop");
    var tBtn = document.getElementById("hzWxToggleBtn");

    // 点击胶囊右侧「特效开/已关」小徽章直接一键开关；点击胶囊主体展开模式选择
    sw.addEventListener("click", function (e) {
      e.stopPropagation();
      cfg.enabled = !cfg.enabled;
      saveCfg();
      applyWeatherState();
    });
    pill.addEventListener("click", function (e) {
      e.stopPropagation();
      pop.classList.toggle("on");
    });
    tBtn.addEventListener("click", function (e) {
      e.stopPropagation();
      cfg.enabled = !cfg.enabled;
      saveCfg();
      applyWeatherState();
    });
    wrap.querySelectorAll("[data-wxmode]").forEach(function (btn) {
      btn.addEventListener("click", function (e) {
        e.stopPropagation();
        cfg.mode = btn.getAttribute("data-wxmode") || "auto";
        cfg.enabled = true;
        if (cfg.mode === "snow") snowAccum = 0.25;
        saveCfg();
        applyWeatherState();
        pop.classList.remove("on");
      });
    });
    document.addEventListener("click", function (e) {
      if (!pop.classList.contains("on")) return;
      if (wrap.contains(e.target)) return;
      pop.classList.remove("on");
    });
  }

  function fetchHangzhouWeather() {
    fetch(HZ_API, { cache: "no-store" })
      .then(function (r) {
        return r.ok ? r.json() : null;
      })
      .then(function (data) {
        if (!data || !data.current) return;
        var c = data.current;
        if (typeof c.temperature_2m === "number") liveHz.temp = c.temperature_2m;
        liveHz.isDay = c.is_day != null ? c.is_day : 1;
        var mapped = mapWmoToKind(c.weather_code);
        liveHz.code = c.weather_code;
        liveHz.kind = mapped.kind;
        liveHz.desc = mapped.desc;
        liveHz.loaded = true;
        if (cfg.mode === "auto") {
          applyWeatherState();
        } else {
          syncPillUI();
        }
      })
      .catch(function () {
        syncPillUI();
      });
  }

  function init() {
    mountTopnavControl();
    applyWeatherState();
    fetchHangzhouWeather();
    setInterval(fetchHangzhouWeather, 15 * 60 * 1000);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

  window.HangzhouWeather = {
    setMode: function (m) {
      cfg.mode = m;
      cfg.enabled = true;
      saveCfg();
      applyWeatherState();
    },
    toggle: function (on) {
      cfg.enabled = typeof on === "boolean" ? on : !cfg.enabled;
      saveCfg();
      applyWeatherState();
    }
  };
})(typeof window !== "undefined" ? window : globalThis, typeof document !== "undefined" ? document : null);
