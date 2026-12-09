/*!
 * Hangzhou Live Atmospheric Weather Engine v2 (weather-hz.js)
 * 1) 精准杭州实况：中国中央气象台杭州国家站 (nmc.cn HIieJ) + Open-Meteo 实时云量/降水双源融合，精准区分「阴雨 / 阴天 / 下雪 / 晴朗」
 * 2) 高级图形美学（全 HiDPI 离屏纹理预渲染 + 物理景深粒子，零廉价贴纸）：
 *    - ❄️ 下雪：三层景深（离屏高精度六角分枝冰晶 3D 翻转 + 近景柔焦散景雪团 + 远景星尘）+ 卡片顶边真实高度场物理柔和积雪
 *    - 🌧️ 阴雨：烟雨江南顶雾 + 双层线性渐变雨丝 + 卡片/地面碰撞晶莹水珠与水冠 + 底部镜面双环椭圆涟漪
 *    - ☁️ 阴天：温润流云薄雾 + 细腻空气水汽微粒浮动
 *    - 🌿 晴朗：柔和丁达尔暖阳光束 + 3D 翻滚双瓣凹口樱花瓣/阳光散景 + 窗口底边水彩柔焦微风细草（支持鼠标微风拂动）
 * 3) 顶栏胶囊随时一键开关，或手动切换预览任意天气；导出 PNG / 录屏时自动彻底隐藏。
 */
(function (window, document) {
  "use strict";
  if (!document) return;

  var LS_WX_KEY = "chatgen-hz-weather-cfg-v2";
  // 中国中央气象台杭州国家基本气象站 (自带 Access-Control-Allow-Origin: *)
  var NMC_HZ_API = "https://www.nmc.cn/rest/weather?stationid=HIieJ";
  // Open-Meteo 杭州主城区格点 (补充分钟级云量与降水校验)
  var OM_HZ_API =
    "https://api.open-meteo.com/v1/forecast?latitude=30.25&longitude=120.17&current=temperature_2m,relative_humidity_2m,precipitation,rain,showers,snowfall,weather_code,cloud_cover,is_day&timezone=Asia%2FShanghai";

  var cfg = {
    enabled: true,
    mode: "auto" // "auto" | "rain" | "snow" | "overcast" | "sunny"
  };
  try {
    var saved = JSON.parse(localStorage.getItem(LS_WX_KEY) || "null");
    if (saved && typeof saved === "object") {
      if (typeof saved.enabled === "boolean") cfg.enabled = saved.enabled;
      if (["auto", "rain", "snow", "overcast", "sunny"].indexOf(saved.mode) >= 0) {
        cfg.mode = saved.mode;
      }
    }
  } catch (e) {}

  function saveCfg() {
    try {
      localStorage.setItem(LS_WX_KEY, JSON.stringify(cfg));
    } catch (e) {}
  }

  var liveHz = {
    temp: 8,
    humidity: 80,
    kind: "rain", // 默认杭州阴雨兜底，接口返回后毫秒级刷新
    desc: "阴有小雨",
    loaded: false
  };

  function effectiveKind() {
    return cfg.mode === "auto" ? liveHz.kind : cfg.mode;
  }

  function kindIcon(k) {
    if (k === "snow") return "❄️";
    if (k === "rain") return "🌧️";
    if (k === "overcast") return "☁️";
    return "🌿";
  }

  // ==================== 顶栏开关胶囊与样式 ====================
  function injectStyles() {
    if (document.getElementById("hzWeatherStyle")) return;
    var css = [
      "html{background:radial-gradient(1200px 620px at 18% -6%,rgba(37,99,235,.18),transparent 62%),radial-gradient(1000px 560px at 88% 12%,rgba(124,58,237,.14),transparent 60%),linear-gradient(160deg,#080b12 0%,#0c111d 52%,#0f1524 100%);min-height:100%;}",
      "html.wx-theme-light{background:linear-gradient(155deg,#f1f5fd 0%,#ebf1fb 48%,#f4f0fa 100%);}",
      "body:not(.rec-stage):not(.capturing-png){background:transparent !important;}",
      /* 仅对左侧编辑栏 aside.panel 与 footer 设 z-index:2，绝不给 .main/.wrap 设局部层叠上下文，防止右侧放大预览或左侧快捷导航被积雪层穿模！ */
      "aside.panel,.footer{position:relative;z-index:2;}",
      "#hzWxCanvas{position:fixed;left:0;top:0;right:0;bottom:0;width:100vw;height:100vh;pointer-events:none;z-index:0;transition:opacity .35s ease;}",
      "#hzWxEdgeCanvas{position:fixed;left:0;top:0;right:0;bottom:0;width:100vw;height:100vh;pointer-events:none;z-index:3;transition:opacity .25s ease;}",
      "html.wx-hide #hzWxCanvas,html.wx-hide #hzWxEdgeCanvas{opacity:0 !important;display:none !important;}",
      "html.wx-inspecting #hzWxEdgeCanvas{opacity:0 !important;}",

      ".hz-wx-ctl{position:relative;display:inline-flex;align-items:center;}",
      ".hz-wx-pill{display:inline-flex;align-items:center;gap:7px;height:44px;padding:0 13px;border-radius:13px;background:linear-gradient(135deg,rgba(255,255,255,.20),rgba(255,255,255,.09));border:1.5px solid rgba(255,255,255,.42);color:#fff;font-size:13px;font-weight:800;cursor:pointer;white-space:nowrap;box-shadow:0 3px 12px rgba(0,18,55,.25);}",
      ".hz-wx-pill:hover{background:linear-gradient(135deg,rgba(255,255,255,.32),rgba(255,255,255,.16));transform:translateY(-1.5px);}",
      ".hz-wx-pill.off{opacity:.76;border-style:dashed;}",
      ".hz-wx-dot{width:8px;height:8px;border-radius:50%;background:#38bdf8;box-shadow:0 0 8px #38bdf8;flex:0 0 8px;}",
      ".hz-wx-pill.off .hz-wx-dot{background:#94a3b8;box-shadow:none;}",
      ".hz-wx-quick-sw{display:inline-flex;align-items:center;justify-content:center;padding:2px 7px;border-radius:7px;background:rgba(0,0,0,.32);font-size:11.5px;font-weight:800;color:#7dd3fc;margin-left:2px;}",
      ".hz-wx-pill.off .hz-wx-quick-sw{color:#cbd5e1;}",
      ".hz-wx-pop{position:absolute;top:52px;right:0;width:262px;border-radius:16px;padding:12px;background:rgba(15,22,38,.97);backdrop-filter:blur(14px);border:1px solid rgba(148,163,184,.24);box-shadow:0 22px 54px rgba(0,0,0,.6);color:#f1f5f9;display:none;flex-direction:column;gap:7px;z-index:520;}",
      "body.theme-light .hz-wx-pop{background:rgba(255,255,255,.98);color:#0f172a;border-color:#cbd5e1;box-shadow:0 20px 48px rgba(15,23,42,.18);}",
      ".hz-wx-pop.on{display:flex;animation:btnPopIn .18s ease;}",
      ".hz-wx-pop-hd{display:flex;align-items:center;justify-content:space-between;font-size:12.5px;font-weight:800;color:#cbd5e1;padding-bottom:8px;border-bottom:1px solid rgba(148,163,184,.18);}",
      "body.theme-light .hz-wx-pop-hd{color:#334155;border-bottom-color:#e2e8f0;}",
      ".hz-wx-toggle-btn{padding:4px 10px;border-radius:8px;font-size:12px;font-weight:800;background:#0284c7;color:#fff;cursor:pointer;}",
      ".hz-wx-toggle-btn.off{background:#475569;color:#e2e8f0;}",
      ".hz-wx-opt{display:flex;align-items:center;gap:8px;padding:8px 10px;border-radius:10px;font-size:12.5px;font-weight:700;color:#cbd5e1;background:rgba(255,255,255,.04);border:1px solid transparent;cursor:pointer;text-align:left;}",
      ".hz-wx-opt:hover{background:rgba(255,255,255,.1);color:#fff;}",
      "body.theme-light .hz-wx-opt{color:#334155;background:#f8fafc;}",
      "body.theme-light .hz-wx-opt:hover{background:#eff6ff;color:#1d4ed8;}",
      ".hz-wx-opt.on{background:rgba(56,189,248,.18);border-color:rgba(56,189,248,.48);color:#7dd3fc;}",
      "body.theme-light .hz-wx-opt.on{background:#e0f2fe;border-color:#38bdf8;color:#0369a1;}",
      ".hz-wx-note{font-size:11px;color:#94a3b8;line-height:1.48;margin-top:2px;}",
      "body.theme-light .hz-wx-note{color:#64748b;}"
    ].join("\n");
    var st = document.createElement("style");
    st.id = "hzWeatherStyle";
    st.textContent = css;
    document.head.appendChild(st);
  }

  // ==================== 离屏高精度纹理预渲染 (Offscreen Sprites) ====================
  var sprites = { dark: null, light: null };

  function buildDendriticCrystalSprite(size, mainColor, glowColor, detailAlpha) {
    var c = document.createElement("canvas");
    c.width = size;
    c.height = size;
    var g = c.getContext("2d");
    var cx = size / 2, cy = size / 2;
    var R = size * 0.41;

    g.save();
    g.translate(cx, cy);

    // 中心柔光底晕
    var rg = g.createRadialGradient(0, 0, 0, 0, 0, R * 0.95);
    rg.addColorStop(0, glowColor);
    rg.addColorStop(0.45, "rgba(186,230,253,0.12)");
    rg.addColorStop(1, "rgba(186,230,253,0)");
    g.fillStyle = rg;
    g.beginPath();
    g.arc(0, 0, R * 0.95, 0, Math.PI * 2);
    g.fill();

    g.strokeStyle = mainColor;
    g.lineCap = "round";
    g.lineJoin = "round";
    g.shadowColor = glowColor;
    g.shadowBlur = size * 0.06;

    // 中心精巧内六角冰核
    g.globalAlpha = detailAlpha * 0.85;
    g.lineWidth = Math.max(1.1, size * 0.022);
    g.beginPath();
    var coreR = R * 0.20;
    for (var h = 0; h < 6; h++) {
      var ha = (h * Math.PI) / 3;
      var hx = Math.cos(ha) * coreR, hy = Math.sin(ha) * coreR;
      if (h === 0) g.moveTo(hx, hy);
      else g.lineTo(hx, hy);
    }
    g.closePath();
    g.stroke();

    // 6 条树枝状六角冰晶羽翼
    for (var i = 0; i < 6; i++) {
      g.save();
      g.rotate((i * Math.PI) / 3);

      // 主晶轴
      g.globalAlpha = detailAlpha;
      g.lineWidth = Math.max(1.3, size * 0.028);
      g.beginPath();
      g.moveTo(coreR * 0.65, 0);
      g.lineTo(R, 0);
      g.stroke();

      // 三级 60° 对称冰羽侧枝
      var branches = [
        { pos: 0.38, len: 0.28, w: 0.021 },
        { pos: 0.62, len: 0.34, w: 0.020 },
        { pos: 0.81, len: 0.19, w: 0.017 }
      ];
      for (var b = 0; b < branches.length; b++) {
        var br = branches[b];
        var bx = R * br.pos;
        var bl = R * br.len;
        var ang = Math.PI / 3;
        g.lineWidth = Math.max(1, size * br.w);
        g.globalAlpha = detailAlpha * 0.9;

        g.beginPath();
        g.moveTo(bx, 0);
        g.lineTo(bx + Math.cos(ang) * bl, -Math.sin(ang) * bl);
        g.moveTo(bx, 0);
        g.lineTo(bx + Math.cos(ang) * bl, Math.sin(ang) * bl);
        g.stroke();

        // 中段侧枝上的微冰刺
        if (b === 1) {
          var sx = bx + Math.cos(ang) * (bl * 0.56);
          var sy = Math.sin(ang) * (bl * 0.56);
          var sl = bl * 0.36;
          g.lineWidth = Math.max(0.8, size * 0.013);
          g.globalAlpha = detailAlpha * 0.72;
          g.beginPath();
          g.moveTo(sx, -sy);
          g.lineTo(sx + sl, -sy);
          g.moveTo(sx, sy);
          g.lineTo(sx + sl, sy);
          g.stroke();
        }
      }

      // 晶尖微星点
      g.fillStyle = mainColor;
      g.globalAlpha = detailAlpha * 0.95;
      g.beginPath();
      g.arc(R, 0, size * 0.022, 0, Math.PI * 2);
      g.fill();

      g.restore();
    }
    g.restore();
    return c;
  }

  // 星芒六瓣冰花（第二种雪花变体，丰富层次）
  function buildStarPlateCrystalSprite(size, mainColor, glowColor) {
    var c = document.createElement("canvas");
    c.width = size;
    c.height = size;
    var g = c.getContext("2d");
    var cx = size / 2, cy = size / 2, R = size * 0.39;
    g.save();
    g.translate(cx, cy);
    g.strokeStyle = mainColor;
    g.fillStyle = mainColor;
    g.lineCap = "round";
    g.shadowColor = glowColor;
    g.shadowBlur = size * 0.07;

    for (var i = 0; i < 6; i++) {
      g.save();
      g.rotate((i * Math.PI) / 3);
      g.globalAlpha = 0.88;
      g.lineWidth = size * 0.024;
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(R, 0);
      g.stroke();

      // 菱形冰翼瓣
      g.globalAlpha = 0.32;
      g.beginPath();
      g.moveTo(R * 0.22, 0);
      g.lineTo(R * 0.56, -R * 0.13);
      g.lineTo(R * 0.88, 0);
      g.lineTo(R * 0.56, R * 0.13);
      g.closePath();
      g.fill();

      g.globalAlpha = 0.82;
      g.lineWidth = size * 0.018;
      g.beginPath();
      g.moveTo(R * 0.68, 0);
      g.lineTo(R * 0.84, -R * 0.16);
      g.moveTo(R * 0.68, 0);
      g.lineTo(R * 0.84, R * 0.16);
      g.stroke();
      g.restore();
    }
    g.restore();
    return c;
  }

  // 近景浅景深柔焦雪团 (Bokeh)
  function buildSoftBokehSprite(size, r, gCol, b, peakAlpha) {
    var c = document.createElement("canvas");
    c.width = size;
    c.height = size;
    var g = c.getContext("2d");
    var half = size / 2;
    var grd = g.createRadialGradient(half, half, 0, half, half, half);
    grd.addColorStop(0, "rgba(" + r + "," + gCol + "," + b + "," + peakAlpha + ")");
    grd.addColorStop(0.38, "rgba(" + r + "," + gCol + "," + b + "," + (peakAlpha * 0.55).toFixed(3) + ")");
    grd.addColorStop(0.72, "rgba(" + r + "," + gCol + "," + b + "," + (peakAlpha * 0.16).toFixed(3) + ")");
    grd.addColorStop(1, "rgba(" + r + "," + gCol + "," + b + ",0)");
    g.fillStyle = grd;
    g.fillRect(0, 0, size, size);
    return c;
  }

  // 真实心形双瓣凹口樱花瓣纹理 (用于晴朗模式，告别简笔椭圆色块)
  function buildSakuraPetalSprite(size, isWarm) {
    var c = document.createElement("canvas");
    c.width = size;
    c.height = size;
    var g = c.getContext("2d");
    g.save();
    g.translate(size / 2, size / 2);
    var s = size * 0.38;
    var grd = g.createLinearGradient(0, -s, 0, s);
    if (isWarm) {
      grd.addColorStop(0, "rgba(255,241,246,0.95)");
      grd.addColorStop(0.55, "rgba(255,196,218,0.88)");
      grd.addColorStop(1, "rgba(251,146,184,0.82)");
    } else {
      grd.addColorStop(0, "rgba(255,250,245,0.95)");
      grd.addColorStop(0.6, "rgba(254,218,228,0.86)");
      grd.addColorStop(1, "rgba(249,168,201,0.78)");
    }
    g.fillStyle = grd;
    g.shadowColor = "rgba(255,182,210,0.35)";
    g.shadowBlur = 4;

    // 樱花瓣经典顶端小分叉凹口轮廓
    g.beginPath();
    g.moveTo(0, s * 0.95); // 花瓣基部尖端
    g.bezierCurveTo(-s * 0.78, s * 0.45, -s * 0.85, -s * 0.55, -s * 0.24, -s * 0.92);
    g.quadraticCurveTo(-s * 0.08, -s * 0.98, 0, -s * 0.72); // 顶端微凹口
    g.quadraticCurveTo(s * 0.08, -s * 0.98, s * 0.24, -s * 0.92);
    g.bezierCurveTo(s * 0.85, -s * 0.55, s * 0.78, s * 0.45, 0, s * 0.95);
    g.closePath();
    g.fill();

    // 花瓣中心柔和亮脉
    g.strokeStyle = "rgba(255,255,255,0.55)";
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(0, s * 0.7);
    g.quadraticCurveTo(-s * 0.06, 0, 0, -s * 0.5);
    g.stroke();
    g.restore();
    return c;
  }

  function getSprites(isLight) {
    var key = isLight ? "light" : "dark";
    if (sprites[key]) return sprites[key];
    if (isLight) {
      sprites[key] = {
        crystalA: buildDendriticCrystalSprite(88, "#1e90eb", "rgba(56,189,248,0.42)", 0.92),
        crystalB: buildStarPlateCrystalSprite(80, "#2589e6", "rgba(14,165,233,0.38)"),
        bokeh: buildSoftBokehSprite(56, 96, 178, 245, 0.72),
        petalA: buildSakuraPetalSprite(48, true),
        petalB: buildSakuraPetalSprite(44, false),
        sunBokeh: buildSoftBokehSprite(48, 245, 178, 66, 0.52)
      };
    } else {
      sprites[key] = {
        crystalA: buildDendriticCrystalSprite(88, "#ffffff", "rgba(186,230,253,0.45)", 0.95),
        crystalB: buildStarPlateCrystalSprite(80, "#f0f9ff", "rgba(125,211,252,0.4)"),
        bokeh: buildSoftBokehSprite(56, 232, 245, 255, 0.76),
        petalA: buildSakuraPetalSprite(48, true),
        petalB: buildSakuraPetalSprite(44, false),
        sunBokeh: buildSoftBokehSprite(48, 253, 224, 110, 0.56)
      };
    }
    return sprites[key];
  }

  // ==================== 画布、物理粒子与真实卡片高度场 ====================
  var canvas = null, ctx = null;
  var edgeCanvas = null, edgeCtx = null;
  var rafId = null, lastTs = 0, clock = 0;
  var mouse = { x: -999, y: -999, vx: 0, lastX: -999 };
  var particles = [];
  var splashes = [];
  var ripples = [];
  var meadowBlades = [];
  var cardTrackers = []; // { el, rect, snowMap: Float32Array(52) }
  var phoneScreenRect = null;
  var lastRectSync = 0;

  function ensureCanvas() {
    injectStyles();
    if (!canvas) {
      canvas = document.createElement("canvas");
      canvas.id = "hzWxCanvas";
      // 背景粒子画布 (z-index: 0)：位于页面底色之上、所有卡片和输入框之下，彻底杜绝遮挡输入框文字！
      (document.documentElement || document.body).appendChild(canvas);
      ctx = canvas.getContext("2d");

      edgeCanvas = document.createElement("canvas");
      edgeCanvas.id = "hzWxEdgeCanvas";
      // 卡片上沿外侧薄层 (z-index: 4)：仅绘制卡片顶边外沿缝隙处的柔和积雪与向上微水珠，绝不进入输入框与文字区域！
      (document.documentElement || document.body).appendChild(edgeCanvas);
      edgeCtx = edgeCanvas.getContext("2d");

      resizeCanvas();
      window.addEventListener("resize", function () {
        resizeCanvas();
        buildMeadowBlades();
      });
      window.addEventListener(
        "pointermove",
        function (e) {
          if (mouse.lastX > -900) {
            mouse.vx = Math.max(-18, Math.min(18, (e.clientX - mouse.lastX) * 0.35));
          }
          mouse.x = e.clientX;
          mouse.y = e.clientY;
          mouse.lastX = e.clientX;
        },
        { passive: true }
      );
    }
  }

  function resizeCanvas() {
    if (!canvas) return;
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    var w = Math.max(1, Math.floor(window.innerWidth * dpr));
    var h = Math.max(1, Math.floor(window.innerHeight * dpr));
    canvas.width = w;
    canvas.height = h;
    if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (edgeCanvas) {
      edgeCanvas.width = w;
      edgeCanvas.height = h;
      if (edgeCtx) edgeCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  }

  // 追踪编辑栏卡片顶边（用于物理雨滴碰撞溅水花 & 雪花真实凹凸堆积）
  function syncCardRects(now, force) {
    if (!force && now - lastRectSync < 420) return;
    lastRectSync = now;
    var scrEl = document.getElementById("screen");
    phoneScreenRect = scrEl ? scrEl.getBoundingClientRect() : null;
    var els = document.querySelectorAll(".panel .card, aside.panel");
    var existingMap = new Map();
    for (var i = 0; i < cardTrackers.length; i++) {
      existingMap.set(cardTrackers[i].el, cardTrackers[i]);
    }
    var next = [];
    for (var j = 0; j < els.length; j++) {
      var el = els[j];
      // 若 aside.panel 内已有 .card 子卡片，只对每张独立 .card 追踪，避免重复叠两层
      if (el.tagName === "ASIDE" && el.querySelector(".card")) continue;
      var r = el.getBoundingClientRect();
      if (r.width < 120 || r.height < 40) continue;
      var tr = existingMap.get(el);
      if (!tr) {
        var bins = 52;
        var arr = new Float32Array(bins);
        // 初始赋予极细微的自然有机基底（非生硬直线），随后由真实落下的雪花一粒粒堆起
        for (var b = 0; b < bins; b++) {
          var edgeFade = Math.sin((b / (bins - 1)) * Math.PI);
          arr[b] = (0.8 + Math.sin(b * 0.45 + j) * 0.45) * edgeFade;
        }
        tr = { el: el, rect: r, snowMap: arr, bins: bins };
      } else {
        tr.rect = r;
      }
      next.push(tr);
    }
    cardTrackers = next;
  }

  // 生成窗口最底边水彩柔焦细草（仅用于晴朗模式，纤细优雅如微风拂柳，绝不挡卡片）
  function buildMeadowBlades() {
    meadowBlades = [];
    var w = window.innerWidth || 1280;
    var count = Math.max(48, Math.min(130, Math.floor(w / 13)));
    for (var i = 0; i < count; i++) {
      var layer = i % 3; // 0: 远景柔雾绿, 1: 中景翠竹绿, 2: 近景微光嫩绿
      var x = (i / count) * w + (Math.random() - 0.5) * 18;
      meadowBlades.push({
        x: x,
        h: (layer === 0 ? 18 : layer === 1 ? 26 : 34) + Math.random() * 16,
        w: layer === 0 ? 2.1 : layer === 1 ? 2.6 : 3.1,
        lean: (Math.random() - 0.5) * 14,
        bend: 0,
        phase: Math.random() * Math.PI * 2,
        speed: 0.9 + Math.random() * 0.7,
        layer: layer,
        hasDew: Math.random() < 0.16
      });
    }
  }

  function resetSceneParticles() {
    particles = [];
    splashes = [];
    ripples = [];
    var kind = effectiveKind();
    var w = window.innerWidth || 1280;
    var h = window.innerHeight || 800;
    syncCardRects(performance.now(), true);
    if (kind === "sunny" && !meadowBlades.length) {
      buildMeadowBlades();
    }

    var count =
      kind === "rain" ? 115 : kind === "snow" ? 84 : kind === "overcast" ? 36 : 38;
    for (var i = 0; i < count; i++) {
      particles.push(spawnParticle(kind, w, h, true));
    }
  }

  function spawnParticle(kind, w, h, initAnywhere) {
    if (kind === "snow") {
      // 三层景深：0 = 远景微雪(38%), 1 = 中景精致六角分枝冰晶(46%), 2 = 近景柔焦大散景(16%)
      var rnd = Math.random();
      var depth = rnd < 0.38 ? 0 : rnd < 0.84 ? 1 : 2;
      var size =
        depth === 0
          ? 4.5 + Math.random() * 4.5
          : depth === 1
          ? 11 + Math.random() * 10
          : 19 + Math.random() * 13;
      return {
        x: Math.random() * (w + 80) - 40,
        y: initAnywhere ? Math.random() * h : -24 - Math.random() * 60,
        size: size,
        depth: depth,
        variant: Math.random() < 0.62 ? 0 : 1,
        vy: depth === 0 ? 0.45 + Math.random() * 0.35 : depth === 1 ? 0.82 + Math.random() * 0.55 : 1.35 + Math.random() * 0.65,
        vx: (Math.random() - 0.5) * 0.45,
        swayAmp: 0.35 + Math.random() * 0.55,
        swayFreq: 0.012 + Math.random() * 0.014,
        phase: Math.random() * Math.PI * 2,
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 0.022,
        tilt: Math.random() * Math.PI * 2,
        vTilt: 0.014 + Math.random() * 0.02,
        alpha: depth === 0 ? 0.42 + Math.random() * 0.25 : depth === 1 ? 0.72 + Math.random() * 0.26 : 0.48 + Math.random() * 0.22
      };
    }

    if (kind === "rain") {
      var near = Math.random() < 0.38;
      return {
        x: Math.random() * (w + 180) - 60,
        y: initAnywhere ? Math.random() * h : -40 - Math.random() * 120,
        len: near ? 24 + Math.random() * 16 : 13 + Math.random() * 11,
        vy: near ? 14.5 + Math.random() * 5.5 : 9.5 + Math.random() * 4.0,
        vx: near ? -2.1 - Math.random() * 0.8 : -1.35 - Math.random() * 0.6,
        near: near,
        alpha: near ? 0.42 + Math.random() * 0.26 : 0.20 + Math.random() * 0.18
      };
    }

    if (kind === "overcast") {
      // 阴天：空气中轻盈漂浮的微水汽雾尘
      return {
        x: Math.random() * w,
        y: Math.random() * h,
        size: 8 + Math.random() * 22,
        vx: 0.15 + Math.random() * 0.32,
        vy: (Math.random() - 0.5) * 0.16,
        phase: Math.random() * Math.PI * 2,
        alpha: 0.08 + Math.random() * 0.14
      };
    }

    // sunny：精致 3D 翻滚樱花瓣 (52%) + 暖金阳光柔焦光点 (48%)
    var isPetal = Math.random() < 0.52;
    return {
      x: Math.random() * (w + 60) - 30,
      y: initAnywhere ? Math.random() * h : -24 - Math.random() * 60,
      isPetal: isPetal,
      warm: Math.random() < 0.55,
      size: isPetal ? 11 + Math.random() * 8 : 10 + Math.random() * 16,
      vy: isPetal ? 0.52 + Math.random() * 0.48 : -0.15 + Math.random() * 0.42,
      vx: 0.28 + Math.random() * 0.48,
      phase: Math.random() * Math.PI * 2,
      rot: Math.random() * Math.PI * 2,
      vRot: (Math.random() - 0.5) * 0.026,
      tilt: Math.random() * Math.PI * 2,
      vTilt: 0.02 + Math.random() * 0.025,
      alpha: isPetal ? 0.68 + Math.random() * 0.26 : 0.26 + Math.random() * 0.34
    };
  }

  // ==================== 真实物理高度场积雪渲染 ====================
  function depositSnowOnCard(tr, hitX, amount) {
    var r = tr.rect;
    var pad = 16;
    if (hitX < r.left + pad || hitX > r.right - pad) return;
    var norm = (hitX - (r.left + pad)) / Math.max(1, r.width - pad * 2);
    var centerIdx = Math.round(norm * (tr.bins - 1));
    var map = tr.snowMap;
    for (var d = -3; d <= 3; d++) {
      var idx = centerIdx + d;
      if (idx <= 0 || idx >= tr.bins - 1) continue;
      var w = Math.exp(-(d * d) / 3.2);
      var edgeTaper = Math.sin((idx / (tr.bins - 1)) * Math.PI);
      var maxH = 10.5 * edgeTaper;
      map[idx] = Math.min(maxH, map[idx] + amount * w * edgeTaper);
    }
  }

  function drawOrganicCardSnowcaps(isLight) {
    var g = edgeCtx || ctx;
    var navBottom = 72;
    var navEl = document.querySelector(".topnav");
    if (navEl) navBottom = navEl.getBoundingClientRect().bottom;

    for (var i = 0; i < cardTrackers.length; i++) {
      var tr = cardTrackers[i];
      var r = tr.rect;
      if (r.top < navBottom + 4 || r.top > window.innerHeight - 20) continue;

      var pad = 16;
      var left = r.left + pad;
      var span = r.width - pad * 2;
      if (span < 60) continue;

      // 鼠标滑过卡片上沿时轻拂消融微雪，互动自然
      if (Math.abs(mouse.y - r.top) < 22 && mouse.x >= left && mouse.x <= left + span) {
        var mIdx = Math.round(((mouse.x - left) / span) * (tr.bins - 1));
        for (var md = -2; md <= 2; md++) {
          var mi = mIdx + md;
          if (mi > 0 && mi < tr.bins - 1) tr.snowMap[mi] *= 0.92;
        }
      }

      var map = tr.snowMap;
      var step = span / (tr.bins - 1);
      var baseY = r.top + 1.0;

      g.save();
      var grad = g.createLinearGradient(0, baseY - 12, 0, baseY + 2);
      if (isLight) {
        grad.addColorStop(0, "rgba(255,255,255,0.96)");
        grad.addColorStop(0.65, "rgba(214,238,255,0.88)");
        grad.addColorStop(1, "rgba(186,230,253,0.10)");
        g.shadowColor = "rgba(14,116,144,0.18)";
      } else {
        grad.addColorStop(0, "rgba(255,255,255,0.94)");
        grad.addColorStop(0.68, "rgba(219,236,255,0.78)");
        grad.addColorStop(1, "rgba(186,230,253,0.05)");
        g.shadowColor = "rgba(148,197,255,0.22)";
      }
      g.shadowBlur = 5;

      g.beginPath();
      g.moveTo(left, baseY);
      for (var k = 0; k < tr.bins - 1; k++) {
        var x0 = left + k * step;
        var y0 = baseY - map[k];
        var x1 = left + (k + 1) * step;
        var y1 = baseY - map[k + 1];
        var mx = (x0 + x1) * 0.5;
        var my = (y0 + y1) * 0.5;
        if (k === 0) g.lineTo(x0, y0);
        g.quadraticCurveTo(x0, y0, mx, my);
      }
      g.lineTo(left + span, baseY);
      g.closePath();
      g.fillStyle = grad;
      g.fill();

      // 积雪脊线柔和银白高光丝
      g.shadowBlur = 0;
      g.strokeStyle = isLight ? "rgba(125,211,252,0.55)" : "rgba(255,255,255,0.75)";
      g.lineWidth = 1;
      g.stroke();
      g.restore();
    }
  }

  // ==================== 江南烟雨：氛围顶雾、渐变雨丝、晶莹水花与双环镜面涟漪 ====================
  function drawRainAtmosphereAndPuddle(w, h, isLight, dt) {
    // 顶部柔和烟雨云雾漫射层
    var topMist = ctx.createLinearGradient(0, 0, 0, 175);
    if (isLight) {
      topMist.addColorStop(0, "rgba(148,163,184,0.22)");
      topMist.addColorStop(1, "rgba(148,163,184,0)");
    } else {
      topMist.addColorStop(0, "rgba(100,130,175,0.14)");
      topMist.addColorStop(1, "rgba(30,41,59,0)");
    }
    ctx.fillStyle = topMist;
    ctx.fillRect(0, 0, w, 175);

    // 底部微澜积水镜面薄层
    var puddleH = 38;
    var pg = ctx.createLinearGradient(0, h - puddleH, 0, h);
    if (isLight) {
      pg.addColorStop(0, "rgba(56,189,248,0)");
      pg.addColorStop(0.55, "rgba(14,165,233,0.08)");
      pg.addColorStop(1, "rgba(2,132,199,0.18)");
    } else {
      pg.addColorStop(0, "rgba(56,189,248,0)");
      pg.addColorStop(0.55, "rgba(56,189,248,0.06)");
      pg.addColorStop(1, "rgba(14,165,233,0.16)");
    }
    ctx.fillStyle = pg;
    ctx.fillRect(0, h - puddleH, w, puddleH);

    // 绘制双环透视椭圆水波纹
    for (var i = ripples.length - 1; i >= 0; i--) {
      var rp = ripples[i];
      rp.r += rp.vr * dt;
      rp.alpha -= 0.016 * dt;
      if (rp.alpha <= 0) {
        ripples.splice(i, 1);
        continue;
      }
      ctx.save();
      // 外波环
      ctx.strokeStyle = isLight
        ? "rgba(2,132,199," + (rp.alpha * 0.65).toFixed(3) + ")"
        : "rgba(186,230,253," + (rp.alpha * 0.68).toFixed(3) + ")";
      ctx.lineWidth = 1.15;
      ctx.beginPath();
      ctx.ellipse(rp.x, rp.y, rp.r, rp.r * 0.26, 0, 0, Math.PI * 2);
      ctx.stroke();

      // 内回波环
      if (rp.r > 9) {
        ctx.strokeStyle = isLight
          ? "rgba(14,165,233," + (rp.alpha * 0.34).toFixed(3) + ")"
          : "rgba(224,242,254," + (rp.alpha * 0.35).toFixed(3) + ")";
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        ctx.ellipse(rp.x, rp.y, rp.r * 0.56, rp.r * 0.145, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  // ==================== 纯阴天：流云轻雾漫射 ====================
  function drawOvercastMist(w, h, isLight, sp) {
    var shift = Math.sin(clock * 0.0005) * 90;
    var g1 = ctx.createRadialGradient(w * 0.28 + shift, 40, 10, w * 0.28 + shift, 40, w * 0.55);
    var c1 = isLight ? "rgba(100,116,139,0.13)" : "rgba(148,163,184,0.09)";
    g1.addColorStop(0, c1);
    g1.addColorStop(1, "rgba(148,163,184,0)");
    ctx.fillStyle = g1;
    ctx.fillRect(0, 0, w, 280);

    var g2 = ctx.createRadialGradient(w * 0.76 - shift, 60, 10, w * 0.76 - shift, 60, w * 0.48);
    g2.addColorStop(0, c1);
    g2.addColorStop(1, "rgba(148,163,184,0)");
    ctx.fillStyle = g2;
    ctx.fillRect(0, 0, w, 280);

    for (var i = 0; i < particles.length; i++) {
      var p = particles[i];
      p.phase += 0.012;
      p.x += p.vx;
      p.y += p.vy + Math.sin(p.phase) * 0.12;
      if (p.x > w + 40) p.x = -40;
      if (p.y < -30) p.y = h + 20;
      if (p.y > h + 30) p.y = -20;
      ctx.save();
      ctx.globalAlpha = p.alpha;
      ctx.drawImage(sp.bokeh, p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
      ctx.restore();
    }
  }

  // ==================== 晴朗模式：丁达尔暖阳 + 3D 樱花瓣 + 底边水彩微风柔草 ====================
  function drawSunnyScene(w, h, isLight, sp, dt) {
    // 右上角柔和呼吸丁达尔暖阳光晕
    var pulse = 0.88 + Math.sin(clock * 0.0012) * 0.12;
    var sunG = ctx.createRadialGradient(w * 0.88, -30, 10, w * 0.88, -30, 460);
    sunG.addColorStop(0, "rgba(253,224,71," + (0.18 * pulse).toFixed(3) + ")");
    sunG.addColorStop(0.42, "rgba(251,146,60," + (0.07 * pulse).toFixed(3) + ")");
    sunG.addColorStop(1, "rgba(251,146,60,0)");
    ctx.fillStyle = sunG;
    ctx.fillRect(w * 0.35, 0, w * 0.65, 440);

    // 底部柔和草甸雾光衬底
    var baseGlow = ctx.createLinearGradient(0, h - 54, 0, h);
    baseGlow.addColorStop(0, "rgba(34,197,94,0)");
    baseGlow.addColorStop(1, isLight ? "rgba(34,197,94,0.10)" : "rgba(34,197,94,0.08)");
    ctx.fillStyle = baseGlow;
    ctx.fillRect(0, h - 54, w, 54);

    // 水彩柔焦微风细草（三层景深曲线叶尖 + 鼠标微风低垂互动）
    var windWave = clock * 0.0018;
    for (var layer = 0; layer < 3; layer++) {
      for (var i = 0; i < meadowBlades.length; i++) {
        var b = meadowBlades[i];
        if (b.layer !== layer) continue;

        if (isOverPhoneScreen(b.x, h - 10)) continue;
        // 鼠标靠近底部草尖时温柔顺风弯腰
        var targetBend = 0;
        if (h - mouse.y < 85 && Math.abs(mouse.x - b.x) < 70) {
          var distRatio = 1 - Math.abs(mouse.x - b.x) / 70;
          targetBend = (mouse.vx !== 0 ? Math.sign(mouse.vx) * 14 : (b.x > mouse.x ? 11 : -11)) * distRatio;
        }
        b.bend += (targetBend - b.bend) * 0.12 * dt;

        var sway =
          Math.sin(windWave * b.speed + b.x * 0.012 + b.phase) * 6.5 +
          Math.sin(windWave * 0.55 + b.phase) * 3.0 +
          b.lean +
          b.bend;

        var x0 = b.x;
        var y0 = h + 2;
        var tipX = x0 + sway;
        var tipY = h - b.h;
        var ctrlX = x0 + sway * 0.36;
        var ctrlY = h - b.h * 0.54;

        ctx.save();
        var alpha = layer === 0 ? 0.26 : layer === 1 ? 0.44 : 0.62;
        var bladeGrad = ctx.createLinearGradient(x0, y0, tipX, tipY);
        if (isLight) {
          bladeGrad.addColorStop(0, "rgba(21,128,61," + alpha + ")");
          bladeGrad.addColorStop(1, "rgba(74,222,128," + (alpha * 0.92).toFixed(2) + ")");
        } else {
          bladeGrad.addColorStop(0, "rgba(22,101,52," + alpha + ")");
          bladeGrad.addColorStop(1, "rgba(134,239,172," + (alpha * 0.95).toFixed(2) + ")");
        }
        ctx.fillStyle = bladeGrad;

        // 用收锋毛笔弧线绘制修长自然的草叶，绝非火柴棍直线
        var hw = b.w * 0.5;
        ctx.beginPath();
        ctx.moveTo(x0 - hw, y0);
        ctx.quadraticCurveTo(ctrlX - hw * 0.45, ctrlY, tipX, tipY);
        ctx.quadraticCurveTo(ctrlX + hw * 0.45, ctrlY, x0 + hw, y0);
        ctx.closePath();
        ctx.fill();

        // 偶有晶莹晨露微光点缀在草尖
        if (b.hasDew && layer === 2) {
          ctx.fillStyle = isLight ? "rgba(250,204,21,0.65)" : "rgba(254,240,138,0.62)";
          ctx.beginPath();
          ctx.arc(tipX, tipY, 1.3, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }

    // 空中 3D 翻滚樱花瓣 & 阳光散景微光
    for (var fi = 0; fi < particles.length; fi++) {
      var fp = particles[fi];
      fp.phase += 0.018 * dt;
      fp.rot += fp.vRot * dt;
      fp.tilt += fp.vTilt * dt;
      fp.x += (fp.vx + Math.sin(fp.phase) * 0.48) * dt;
      fp.y += (fp.vy + Math.cos(fp.phase * 0.7) * 0.15) * dt;

      ctx.save();
      ctx.globalAlpha = fp.alpha;
      if (fp.isPetal) {
        ctx.translate(fp.x, fp.y);
        ctx.rotate(fp.rot);
        // 3D 空中翻转透视压缩
        ctx.scale(0.45 + Math.abs(Math.cos(fp.tilt)) * 0.55, 0.75 + Math.abs(Math.sin(fp.tilt * 0.8)) * 0.25);
        var pImg = fp.warm ? sp.petalA : sp.petalB;
        ctx.drawImage(pImg, -fp.size / 2, -fp.size / 2, fp.size, fp.size);
      } else {
        var twinkle = 0.7 + Math.sin(fp.phase * 1.6) * 0.3;
        ctx.globalAlpha = fp.alpha * twinkle;
        ctx.drawImage(sp.sunBokeh, fp.x - fp.size / 2, fp.y - fp.size / 2, fp.size, fp.size);
      }
      ctx.restore();

      if (fp.y > h + 24 || fp.x > w + 36 || fp.y < -80) {
        particles[fi] = spawnParticle("sunny", w, h, false);
      }
    }
  }

  // ==================== 主渲染循环 ====================
  function tick(now) {
    if (!cfg.enabled) {
      rafId = null;
      return;
    }
    rafId = window.requestAnimationFrame(tick);
    if (
      document.hidden ||
      document.body.classList.contains("rec-stage") ||
      document.body.classList.contains("capturing-png")
    ) {
      if (ctx) ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      if (edgeCtx) edgeCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      return;
    }

    var dt = Math.min(2.1, Math.max(0.5, (now - (lastTs || now)) / 16.67));
    lastTs = now;
    clock += 16.67 * dt;
    mouse.vx *= 0.92;

    var w = window.innerWidth, h = window.innerHeight;
    ctx.clearRect(0, 0, w, h);
    if (edgeCtx) edgeCtx.clearRect(0, 0, w, h);

    var kind = effectiveKind();
    var isLight = document.body.classList.contains("theme-light");
    var isInspecting =
      !!document.querySelector(".stage.inspect-on") ||
      !!document.querySelector(".modal-mask.show") ||
      !!document.querySelector(".sc-qr-mask.show");
    document.documentElement.classList.toggle("wx-theme-light", isLight);
    document.documentElement.classList.toggle("wx-inspecting", isInspecting);
    var sp = getSprites(isLight);
    syncCardRects(now, false);

    var navBottom = 72;
    var navEl = document.querySelector(".topnav");
    if (navEl) navBottom = navEl.getBoundingClientRect().bottom;

    // -------- 1. 电影级三层景深雪景 + 高度场柔和积雪 --------
    if (kind === "snow") {
      drawOrganicCardSnowcaps(isLight);

      var globalWind = Math.sin(clock * 0.00045) * 0.38;
      for (var i = 0; i < particles.length; i++) {
        var p = particles[i];
        p.phase += p.swayFreq * dt;
        p.rot += p.vRot * dt;
        p.tilt += p.vTilt * dt;

        // 鼠标微风推力场（柔顺排开雪花）
        var pushX = 0, pushY = 0;
        var dx = p.x - mouse.x, dy = p.y - mouse.y;
        var distSq = dx * dx + dy * dy;
        if (distSq < 11000 && distSq > 4) {
          var dist = Math.sqrt(distSq);
          var force = (1 - dist / 105) * 1.35;
          pushX = (dx / dist) * force + mouse.vx * 0.08;
          pushY = (dy / dist) * force * 0.5;
        }

        var prevY = p.y;
        p.x += (p.vx + globalWind + Math.sin(p.phase) * p.swayAmp + pushX) * dt;
        p.y += (p.vy + pushY) * dt;

        // 检测中景雪花落到编辑卡片顶边 -> 融入真实高度场积雪
        var landed = false;
        if (p.depth === 1) {
          for (var ci = 0; ci < cardTrackers.length; ci++) {
            var tr = cardTrackers[ci];
            var cr = tr.rect;
            if (cr.top > navBottom + 6 && prevY <= cr.top && p.y >= cr.top && p.x >= cr.left + 16 && p.x <= cr.right - 16) {
              depositSnowOnCard(tr, p.x, 0.42);
              landed = true;
              break;
            }
          }
        }
        if (landed) {
          particles[i] = spawnParticle("snow", w, h, false);
          continue;
        }

        ctx.save();
        ctx.globalAlpha = isOverPhoneScreen(p.x, p.y) ? p.alpha * 0.22 : p.alpha;
        if (p.depth === 1) {
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          var flipScale = 0.58 + Math.abs(Math.cos(p.tilt)) * 0.42;
          ctx.scale(flipScale, 1);
          var tex = p.variant === 0 ? sp.crystalA : sp.crystalB;
          ctx.drawImage(tex, -p.size / 2, -p.size / 2, p.size, p.size);
        } else {
          ctx.drawImage(sp.bokeh, p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
        }
        ctx.restore();

        if (p.y > h + 24 || p.x < -50 || p.x > w + 50) {
          particles[i] = spawnParticle("snow", w, h, false);
        }
      }
      return;
    }

    // -------- 2. 杭州江南烟雨：渐变雨丝 + 水珠水冠飞溅 + 双环镜面涟漪 --------
    if (kind === "rain") {
      drawRainAtmosphereAndPuddle(w, h, isLight, dt);

      ctx.lineCap = "round";
      for (var ri = 0; ri < particles.length; ri++) {
        var rp = particles[ri];
        var prevRy = rp.y;
        rp.x += rp.vx * dt;
        rp.y += rp.vy * dt;

        var tailX = rp.x - rp.vx * (rp.len / rp.vy);
        var tailY = rp.y - rp.len;
        var overPhone = isOverPhoneScreen(rp.x, rp.y);
        var effAlpha = overPhone ? rp.alpha * 0.22 : rp.alpha;
        var rg = ctx.createLinearGradient(tailX, tailY, rp.x, rp.y);
        if (isLight) {
          rg.addColorStop(0, "rgba(2,132,199,0)");
          rg.addColorStop(0.55, "rgba(2,132,199," + (effAlpha * 0.55).toFixed(3) + ")");
          rg.addColorStop(1, "rgba(14,116,144," + Math.min(0.85, effAlpha * 1.25).toFixed(3) + ")");
        } else {
          rg.addColorStop(0, "rgba(186,230,253,0)");
          rg.addColorStop(0.55, "rgba(186,230,253," + (effAlpha * 0.55).toFixed(3) + ")");
          rg.addColorStop(1, "rgba(224,242,254," + Math.min(0.88, effAlpha * 1.28).toFixed(3) + ")");
        }
        ctx.strokeStyle = rg;
        ctx.lineWidth = rp.near ? 1.45 : 0.95;
        ctx.beginPath();
        ctx.moveTo(tailX, tailY);
        ctx.lineTo(rp.x, rp.y);
        ctx.stroke();

        // 碰撞检测：地面水面 or 编辑栏卡片顶边
        var hitY = null;
        var hitGround = false;
        var groundLine = h - 8 - Math.random() * 18;
        if (rp.y >= groundLine) {
          hitY = groundLine;
          hitGround = true;
        } else if (rp.near) {
          for (var cj = 0; cj < cardTrackers.length; cj++) {
            var cr2 = cardTrackers[cj].rect;
            if (cr2.top > navBottom + 6 && prevRy <= cr2.top && rp.y >= cr2.top && rp.x >= cr2.left + 10 && rp.x <= cr2.right - 10) {
              hitY = cr2.top;
              break;
            }
          }
        }

        if (hitY !== null) {
          if (hitGround && ripples.length < 22 && Math.random() < (rp.near ? 0.52 : 0.18)) {
            ripples.push({
              x: rp.x,
              y: hitY,
              r: 2.5,
              vr: 0.42 + Math.random() * 0.25,
              alpha: rp.near ? 0.85 : 0.55
            });
          }
          if (splashes.length < 110 && (rp.near || Math.random() < 0.35)) {
            var drops = rp.near ? 3 + Math.floor(Math.random() * 2) : 2;
            for (var dn = 0; dn < drops; dn++) {
              var ang = -Math.PI * (0.18 + Math.random() * 0.64);
              var spd = 1.4 + Math.random() * 2.4;
              splashes.push({
                x: rp.x,
                y: hitY,
                vx: Math.cos(ang) * spd,
                vy: Math.sin(ang) * spd,
                r: 0.9 + Math.random() * 0.9,
                onCard: !hitGround,
                life: 1
              });
            }
          }
          particles[ri] = spawnParticle("rain", w, h, false);
        } else if (rp.x < -90 || rp.x > w + 90) {
          particles[ri] = spawnParticle("rain", w, h, false);
        }
      }

      // 绘制飞溅晶莹小水珠（地面水珠在背景层，卡片上沿向上迸出的微水珠在边缘层且仅限卡片顶边上方，绝不挡卡片内文字）
      for (var si = splashes.length - 1; si >= 0; si--) {
        var spDrop = splashes[si];
        spDrop.x += spDrop.vx * dt;
        spDrop.y += spDrop.vy * dt;
        spDrop.vy += 0.22 * dt;
        spDrop.life -= 0.052 * dt;
        if (spDrop.life <= 0) {
          splashes.splice(si, 1);
          continue;
        }
        var targetCtx = (spDrop.onCard && spDrop.vy < 0.8 && edgeCtx) ? edgeCtx : ctx;
        targetCtx.fillStyle = isLight
          ? "rgba(2,132,199," + (spDrop.life * 0.78).toFixed(3) + ")"
          : "rgba(224,242,254," + (spDrop.life * 0.82).toFixed(3) + ")";
        targetCtx.beginPath();
        targetCtx.arc(spDrop.x, spDrop.y, spDrop.r, 0, Math.PI * 2);
        targetCtx.fill();
      }
      return;
    }

    // -------- 3. 纯阴天流云轻雾 --------
    if (kind === "overcast") {
      drawOvercastMist(w, h, isLight, sp);
      return;
    }

    // -------- 4. 晴朗微风樱瓣与底边水彩细草 --------
    drawSunnyScene(w, h, isLight, sp, dt);
  }

  // ==================== 状态切换与顶栏 UI ====================
  function isOverPhoneScreen(x, y) {
    if (!phoneScreenRect) return false;
    return (
      x >= phoneScreenRect.left &&
      x <= phoneScreenRect.right &&
      y >= phoneScreenRect.top &&
      y <= phoneScreenRect.bottom
    );
  }

  function applyWeatherState() {
    ensureCanvas();
    var kind = effectiveKind();
    document.body.classList.toggle("wx-off", !cfg.enabled);
    document.documentElement.classList.toggle("wx-hide", !cfg.enabled);
    document.body.classList.remove("wx-kind-snow", "wx-kind-rain", "wx-kind-overcast", "wx-kind-sunny");
    document.body.classList.add("wx-kind-" + kind);
    resetSceneParticles();
    syncPillUI();
    if (cfg.enabled && !rafId) {
      lastTs = performance.now();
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
        : cfg.mode === "snow"
        ? "唯美冰晶落雪"
        : cfg.mode === "rain"
        ? "江南烟雨涟漪"
        : cfg.mode === "overcast"
        ? "阴天流云轻雾"
        : "晴朗微风樱草";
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
        ? "跟随杭州实时：" + Math.round(liveHz.temp) + "°C " + liveHz.desc
        : "跟随中国杭州实时天气";
    }
  }

  function mountTopnavControl() {
    if (document.getElementById("hzWxCtl")) return;
    var host = document.getElementById("cntCtl") || document.querySelector(".topnav .tn-act");
    if (!host) return;

    var wrap = document.createElement("div");
    wrap.className = "hz-wx-ctl";
    wrap.id = "hzWxCtl";
    wrap.innerHTML =
      '<button type="button" class="hz-wx-pill" id="hzWxPill" title="实时同步中国杭州气象站数据，点击可切换预览或随时关闭特效">' +
        '<span class="hz-wx-dot"></span>' +
        '<span id="hzWxIc">🌧️</span>' +
        '<span id="hzWxTxt">杭州天气</span>' +
        '<span class="hz-wx-quick-sw" id="hzWxSw" title="直接点此一键开/关天气特效">特效开</span>' +
      "</button>" +
      '<div class="hz-wx-pop" id="hzWxPop">' +
        '<div class="hz-wx-pop-hd">' +
          '<span>🌏 杭州实时天气特效</span>' +
          '<button type="button" class="hz-wx-toggle-btn" id="hzWxToggleBtn">点击关闭特效</button>' +
        "</div>" +
        '<button type="button" class="hz-wx-opt" data-wxmode="auto">📡 <span id="hzLiveSummary">跟随中国杭州实时天气</span></button>' +
        '<button type="button" class="hz-wx-opt" data-wxmode="rain">🌧️ 阴雨模式（烟雨渐变雨丝 + 水珠涟漪）</button>' +
        '<button type="button" class="hz-wx-opt" data-wxmode="snow">❄️ 下雪模式（六角分枝冰晶 + 真实积雪）</button>' +
        '<button type="button" class="hz-wx-opt" data-wxmode="overcast">☁️ 阴天模式（江南流云薄雾 + 水汽微尘）</button>' +
        '<button type="button" class="hz-wx-opt" data-wxmode="sunny">🌿 晴朗模式（暖阳樱瓣 + 底边柔焦细草）</button>' +
        '<div class="hz-wx-note">数据源：中国中央气象台杭州国家站实况 · 特效绝不进入导出的截图与录屏。</div>' +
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
        cardTrackers = []; // 切换模式重置积雪高度场从柔和初态开始自然累积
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

  // ==================== 双源融合精准获取中国杭州实时天气 ====================
  function fetchHangzhouWeather() {
    var nmcJob = fetch(NMC_HZ_API, { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .catch(function () { return null; });

    var omJob = fetch(OM_HZ_API, { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .catch(function () { return null; });

    Promise.all([nmcJob, omJob]).then(function (res) {
      var nmc = res[0] && res[0].data ? res[0].data : null;
      var om = res[1] && res[1].current ? res[1].current : null;
      if (!nmc && !om) {
        syncPillUI();
        return;
      }

      // 1) 优先采用中国中央气象台杭州站实测气温与湿度
      var temp = null;
      var humidity = 75;
      var nmcRain1h = 0;
      var nmcRealInfo = "";
      var nmcPeriodInfo = "";
      var nmcDayPredRain = 0;

      if (nmc && nmc.real && nmc.real.weather) {
        var rw = nmc.real.weather;
        if (typeof rw.temperature === "number" && rw.temperature < 900) temp = rw.temperature;
        if (typeof rw.humidity === "number" && rw.humidity <= 100) humidity = rw.humidity;
        if (typeof rw.rain === "number" && rw.rain > 0 && rw.rain < 900) nmcRain1h = rw.rain;
        if (rw.info && rw.info !== "-" && rw.info !== "9999") nmcRealInfo = String(rw.info).trim();
      }
      if (nmc && nmc.predict && nmc.predict.detail && nmc.predict.detail[0]) {
        var today = nmc.predict.detail[0];
        var cnHour = new Date(Date.now() + 8 * 3600 * 1000).getUTCHours();
        var isDayCN = cnHour >= 6 && cnHour < 18;
        var slot = isDayCN ? today.day : today.night;
        if (slot && slot.weather && slot.weather.info && slot.weather.info !== "9999") {
          nmcPeriodInfo = String(slot.weather.info).trim();
        }
        // 白天时段若刚刚转入傍晚 18~19 点但白天一直有小雨且高湿全阴，也纳入参考
        if (!isDayCN && cnHour < 20 && today.day && today.day.weather && /雨|雪/.test(today.day.weather.info || "")) {
          if (!/雨|雪/.test(nmcPeriodInfo) && humidity >= 78) {
            nmcPeriodInfo = String(today.day.weather.info).trim();
          }
        }
        if (typeof today.precipitation === "number" && today.precipitation > 0) {
          nmcDayPredRain = today.precipitation;
        }
      }

      if (temp === null && om && typeof om.temperature_2m === "number") {
        temp = om.temperature_2m;
      }
      if (om && typeof om.relative_humidity_2m === "number" && !nmc) {
        humidity = om.relative_humidity_2m;
      }

      var omCode = om ? Number(om.weather_code) || 0 : 0;
      var omCloud = om && typeof om.cloud_cover === "number" ? om.cloud_cover : 50;
      var omRain = om ? (Number(om.precipitation) || 0) + (Number(om.rain) || 0) + (Number(om.showers) || 0) : 0;
      var omSnow = om ? Number(om.snowfall) || 0 : 0;

      var wxText = nmcRealInfo || nmcPeriodInfo || "";
      var kind = "sunny";
      var desc = wxText || "多云";

      // A) 判定下雪
      if (
        /雪|冻雨|冰粒|雨夹雪/.test(wxText) ||
        omSnow > 0 ||
        (omCode >= 71 && omCode <= 77) ||
        omCode === 85 ||
        omCode === 86
      ) {
        kind = "snow";
        desc = /雪/.test(wxText) ? wxText : "小雪";
      }
      // B) 判定下雨 / 阴有小雨（中国中央气象台报雨、或实测雨量 > 0、或高云量阴天伴随当日降水）
      else if (
        /雨/.test(wxText) ||
        nmcRain1h > 0 ||
        omRain > 0 ||
        (omCode >= 51 && omCode <= 67) ||
        (omCode >= 80 && omCode <= 82) ||
        omCode >= 95 ||
        (omCloud >= 90 && humidity >= 78 && nmcDayPredRain > 0)
      ) {
        kind = "rain";
        if (omCloud >= 85 && (!wxText || wxText === "小雨" || wxText === "阵雨" || wxText === "阴")) {
          desc = "阴有小雨";
        } else {
          desc = /雨/.test(wxText) ? wxText : "小雨";
        }
      }
      // C) 判定纯阴天（绝不误报成晴天长草！）
      else if (/阴|雾|霾/.test(wxText) || omCode === 3 || omCode === 45 || omCode === 48 || omCloud >= 82) {
        kind = "overcast";
        desc = /雾/.test(wxText) ? wxText : "阴天";
      }
      // D) 晴朗 / 少云 / 晴间多云
      else {
        kind = "sunny";
        desc = wxText || (omCode <= 1 ? "晴朗" : "多云");
      }

      var prevKind = liveHz.kind;
      if (temp !== null) liveHz.temp = temp;
      liveHz.humidity = humidity;
      liveHz.kind = kind;
      liveHz.desc = desc;
      liveHz.loaded = true;

      if (cfg.mode === "auto" && prevKind !== kind) {
        applyWeatherState();
      } else {
        syncPillUI();
      }
    });
  }

  function syncRootThemeClass() {
    if (!document.body) return;
    document.documentElement.classList.toggle(
      "wx-theme-light",
      document.body.classList.contains("theme-light")
    );
  }

  function init() {
    mountTopnavControl();
    syncRootThemeClass();
    if (typeof MutationObserver !== "undefined" && document.body) {
      new MutationObserver(syncRootThemeClass).observe(document.body, {
        attributes: true,
        attributeFilter: ["class"]
      });
    }
    applyWeatherState();
    fetchHangzhouWeather();
    setInterval(fetchHangzhouWeather, 10 * 60 * 1000);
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
      cardTrackers = [];
      saveCfg();
      applyWeatherState();
    },
    toggle: function (on) {
      cfg.enabled = typeof on === "boolean" ? on : !cfg.enabled;
      saveCfg();
      applyWeatherState();
    },
    getLive: function () {
      return liveHz;
    }
  };
})(typeof window !== "undefined" ? window : globalThis, typeof document !== "undefined" ? document : null);
