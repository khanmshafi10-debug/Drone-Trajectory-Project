// ═══════════════════════════════════════════════
// STARFIELD
// ═══════════════════════════════════════════════
const sfC = document.getElementById('starfield');
const sfX = sfC.getContext('2d');
let SFW, SFH;
function sfResize(){ SFW = sfC.width = innerWidth; SFH = sfC.height = innerHeight; }
sfResize(); addEventListener('resize', sfResize);

const STARS = Array.from({length:320}, () => ({
  x: Math.random(), y: Math.random(),
  r: Math.random()*1.3+0.2,
  a: Math.random()*0.7+0.15,
  da: (Math.random()-0.5)*0.007,
  vx: (Math.random()-0.5)*0.00008,
}));
// A few brighter "hero" stars
const HSTARS = Array.from({length:12}, () => ({
  x: Math.random(), y: Math.random()*0.6,
  r: Math.random()*1.8+1.2,
  a: Math.random()*0.5+0.4,
  phase: Math.random()*Math.PI*2,
}));

function sfDraw(){
  sfX.clearRect(0,0,SFW,SFH);
  const g = sfX.createLinearGradient(0,0,0,SFH);
  g.addColorStop(0,'#010308'); g.addColorStop(0.6,'#030710'); g.addColorStop(1,'#020508');
  sfX.fillStyle=g; sfX.fillRect(0,0,SFW,SFH);
  const now = Date.now()*0.001;
  HSTARS.forEach(s => {
    const pulse = Math.sin(now*0.8+s.phase)*0.2+0.7;
    sfX.beginPath(); sfX.arc(s.x*SFW, s.y*SFH, s.r, 0, Math.PI*2);
    sfX.fillStyle = `rgba(200,230,255,${s.a*pulse})`;
    sfX.fill();
    // Lens flare cross
    sfX.strokeStyle = `rgba(180,220,255,${s.a*pulse*0.3})`;
    sfX.lineWidth = 0.5;
    sfX.beginPath(); sfX.moveTo(s.x*SFW-s.r*3,s.y*SFH); sfX.lineTo(s.x*SFW+s.r*3,s.y*SFH); sfX.stroke();
    sfX.beginPath(); sfX.moveTo(s.x*SFW,s.y*SFH-s.r*3); sfX.lineTo(s.x*SFW,s.y*SFH+s.r*3); sfX.stroke();
  });
  STARS.forEach(s => {
    s.a += s.da; if(s.a>0.85||s.a<0.1) s.da*=-1;
    s.x += s.vx; if(s.x>1) s.x=0; if(s.x<0) s.x=1;
    sfX.beginPath(); sfX.arc(s.x*SFW, s.y*SFH, s.r, 0, Math.PI*2);
    sfX.fillStyle = `rgba(190,220,255,${s.a})`;
    sfX.fill();
  });
  requestAnimationFrame(sfDraw);
}
sfDraw();

// ═══════════════════════════════════════════════
// THREE.JS SCENE
// ═══════════════════════════════════════════════
const scene = new THREE.Scene();
// ── Render-loop gate ──
// While the loader or the demo video is covering the simulator there is no
// point spending GPU cycles rendering the 3D scene — Three.js + the water
// and sky shaders would compete with the video decoder for the same budget
// and cause the demo video to stutter. We start with rendering DISABLED and
// flip it on the instant the demo video begins dismissing (so the simulator
// has the full fade window to warm up and be ready when the video clears).
let _renderActive = false;

// ── Cinematic intro state ──
// After the demo video, the camera flies through a short scripted sequence
// (close-up of drone → orbit pull-back → high aerial map view → settle to
// default sim view) before the dashboard UI fades back in.
let _cinematicActive       = false;
let _cinematicPhase        = 0;
let _cinematicPhaseStart   = 0;
const _cinematicKeyframes  = [];
const _cinematicStartPos   = new THREE.Vector3();
const _cinematicStartLook  = new THREE.Vector3();
const _cinematicTempLook   = new THREE.Vector3();
// Hide the dashboard from the very start; it'll fade back in only when the
// cinematic flythrough finishes.
document.body.classList.add('cinematic-mode');
const camera = new THREE.PerspectiveCamera(58, innerWidth/innerHeight, 0.05, 12000);
camera.position.set(5.5, 4.5, 9.0);
camera.lookAt(0, 2.5, 0);

// ═══════════════════════════════════════════════
// ADAPTIVE QUALITY — scale the renderer to the device so it stays smooth.
//   high   = desktop / dedicated GPU → full effects (shadows, reflective water, sky, AA)
//   medium = laptop iGPU / tablet    → no shadows, no reflective water, AA off, dpr≤1.5
//   low    = phones / weak / low-RAM → lightweight forest, no shadows/water/sky, dpr 1
// Override for testing with ?quality=high|medium|low
// ═══════════════════════════════════════════════
const QUALITY = (function(){
  const nav = navigator || {};
  const ua  = nav.userAgent || '';
  const mobile = /Mobi|Android|iPhone|iPad|iPod|Windows Phone/i.test(ua)
              || (nav.maxTouchPoints > 1 && /Macintosh/.test(ua));   // iPadOS reports as Mac
  const mem   = nav.deviceMemory || (mobile ? 3 : 8);
  const cores = nav.hardwareConcurrency || (mobile ? 4 : 8);
  const minScr = Math.min(screen.width || 9999, screen.height || 9999);
  const conn  = nav.connection || nav.mozConnection || nav.webkitConnection || {};
  const slowNet = !!conn.saveData || /(^|\b)(slow-2g|2g|3g)$/.test(conn.effectiveType || '');

  let tier;
  if (mobile || minScr <= 820 || mem <= 3 || cores <= 3 || slowNet) tier = 'low';
  else if (mem <= 4 || cores <= 4 || minScr <= 1280)                tier = 'medium';
  else                                                              tier = 'high';

  const q = new URLSearchParams(location.search).get('quality');
  if (q === 'high' || q === 'medium' || q === 'low') tier = q;

  const T = {
    tier, mobile,
    pixelRatio:  tier === 'low' ? 1 : tier === 'medium' ? Math.min(devicePixelRatio, 1.5) : Math.min(devicePixelRatio, 2),
    antialias:   tier === 'high',
    shadows:     tier === 'high',
    water:       tier === 'high',     // THREE.Water renders the whole scene a 2nd time — costly
    sky:         tier !== 'low',      // Preetham sky scattering shader
    heavyForest: tier !== 'low',      // false → use the lightweight procedural forest instead of the 117 MB GLB
  };
  try { console.log('[Quality] tier=' + tier + '  dpr=' + T.pixelRatio + '  shadows=' + T.shadows + '  water=' + T.water + '  heavyForest=' + T.heavyForest); } catch(e){}
  return T;
})();
window.QUALITY = QUALITY;

const renderer = new THREE.WebGLRenderer({antialias:QUALITY.antialias, alpha:true, powerPreference:'high-performance'});
renderer.setPixelRatio(QUALITY.pixelRatio);
renderer.setSize(innerWidth, innerHeight);
renderer.setClearColor(0x000000, 0);
document.getElementById('three-wrap').appendChild(renderer.domElement);

const controls = new THREE.OrbitControls(camera, renderer.domElement);
controls.enableDamping    = true;
controls.dampingFactor    = 0.06;
controls.target.set(0, 2.5, 0);
controls.minDistance      = 0.4;   // allow close-up zoom into terrain/trees
controls.maxDistance      = 65;    // allow full world overview
controls.maxPolarAngle    = Math.PI * 0.88;
controls.enableZoom       = true;
controls.zoomSpeed        = 1.2;
controls.screenSpacePanning = false;

// ── FREE EXPLORE MODE ─────────────────────────────────────────────────────────
// When the user manually scrolls / orbits, pause the drone-tracking target lerp
// so they can zoom anywhere in the environment without the camera fighting back.
// Tracking auto-resumes 2.5 s after the user stops interacting.
let _manualCamera      = false;
let _manualCameraTimer = null;
controls.addEventListener('start', () => {
  _manualCamera = true;
  if (_manualCameraTimer) { clearTimeout(_manualCameraTimer); _manualCameraTimer = null; }
});
controls.addEventListener('end', () => {
  _manualCameraTimer = setTimeout(() => {
    _manualCamera = false;
    _manualCameraTimer = null;
  }, 2500);
});

addEventListener('resize', () => {
  camera.aspect = innerWidth/innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// (Grid removed — open world replaces it)

// ═══════════════════════════════════════════════
// OPEN WORLD — Daytime · Sky · Sun · Clouds · Forest Road GLB · Birds
// ═══════════════════════════════════════════════
// Daytime atmospheric fog
scene.fog = new THREE.Fog(0xc8dceb, 22, 75);
renderer.setClearColor(0xb8d8ea, 1);
renderer.physicallyCorrectLights = true;
renderer.toneMapping             = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure     = 1.05;
renderer.outputEncoding          = THREE.sRGBEncoding;
renderer.shadowMap.enabled       = QUALITY.shadows;
renderer.shadowMap.type          = THREE.PCFSoftShadowMap;

const _rng = (a, b) => a + Math.random() * (b - a);

// ═══════════════════════════════════════════════
// CINEMATIC GAME-STYLE LOADING SCREEN
//   • Full-screen overlay, no scroll
//   • 4 background art frames (drone pic loader/1-4.png) crossfade as progress climbs
//   • Animated flare/glare progress bar, stage dots, rotating mission tips
//   • Drives off the same _setAssetProgress() / _finishAsset() API
// ═══════════════════════════════════════════════

// ── Preload the demo video as a Blob during the loader's window ──
//    `preload="auto"` only buffers a few seconds, which leaves long videos
//    stuttering as playback overtakes the buffer. Instead we `fetch()` the
//    entire file into memory and create a Blob URL — the browser then has
//    100 % of the stream available locally before playback starts, so it
//    can decode without ever waiting on the network or disk.
const _DEMO_VIDEO_PATH = 'drone%20video/mission-brief-web.mp4';   // 1080p H.264 web build (~3.4 MB, plays on every device)
let   _demoVideoSrc        = _DEMO_VIDEO_PATH;   // updates to a blob: URL when ready
let   _demoVideoBlobReady  = false;

// ── Detect weak devices / slow or metered connections ──────────────────
// On these we skip the heavy 85 MB "Mission Brief" video entirely and stream
// (never blob-load) so phones and low-RAM machines stay smooth and responsive.
const _LOW_END_DEVICE = (function(){
  try {
    const nav  = navigator || {};
    const conn = nav.connection || nav.mozConnection || nav.webkitConnection || null;
    const saveData = !!(conn && conn.saveData);
    const slowNet  = !!(conn && /(^|\b)(slow-2g|2g|3g)$/.test(conn.effectiveType || ''));
    const mobile   = /Mobi|Android|iPhone|iPad|iPod|Windows Phone/i.test(nav.userAgent || '');
    const lowMem   = (nav.deviceMemory || 8) <= 3;
    const lowCores = (nav.hardwareConcurrency || 8) <= 3;
    const smallScr = Math.min(screen.width || 9999, screen.height || 9999) <= 540;
    return saveData || slowNet || lowMem || (mobile && (lowCores || smallScr));
  } catch(e){ return false; }
})();
window._LOW_END_DEVICE = _LOW_END_DEVICE;

(function _preloadDemoVideoBlob(){
  // Skip the in-RAM blob preload on weak devices — streaming is lighter there.
  if (_LOW_END_DEVICE){
    console.log('[DemoVideo] low-end device → skipping 85 MB blob preload (will stream/skip)');
    return;
  }
  try {
    fetch(_DEMO_VIDEO_PATH)
      .then(r => {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.blob();
      })
      .then(blob => {
        _demoVideoSrc       = URL.createObjectURL(blob);
        _demoVideoBlobReady = true;
        console.log('[DemoVideo] preloaded ' + (blob.size/1024/1024).toFixed(1) + ' MB into memory');
      })
      .catch(err => {
        // Falls back to live streaming from the direct URL — still works,
        // just no longer immune to buffer stalls on first viewing.
        console.warn('[DemoVideo] blob preload failed, will stream:', err && err.message);
      });
  } catch(e){ /* ignore — direct URL fallback handles it */ }
})();

// ── Kill the legacy chapter-intro overlay immediately ────────────────
// The chapter intro lives in index.html; by the time the user has reached
// the simulator (home.html), it is finished business. If we let it remain
// in the DOM, it shows up the moment our loader fades out and blocks the
// 3D scene. Hide + tear down the overlay, pause the video, and release the
// scroll lock here so nothing can revive it later.
(function _killLegacyIntro(){
  const ov = document.getElementById('intro-overlay');
  if (!ov) return;
  ov.style.display = 'none';
  ov.style.pointerEvents = 'none';
  ov.setAttribute('aria-hidden', 'true');
  const v = document.getElementById('intro-video');
  if (v){
    try {
      v.pause();
      v.removeAttribute('autoplay');
      v.removeAttribute('src');
      v.load();                    // release the loaded video stream
    } catch(e){ /* ignore */ }
  }
  document.body.classList.remove('intro-lock');
  // Remove from DOM on the next frame so any later code that queries it
  // still gets a non-null reference and can no-op gracefully.
  requestAnimationFrame(() => { try { ov.remove(); } catch(e){} });
})();

const _loadDiv = document.createElement('div');
_loadDiv.id = '_gameLoader';
_loadDiv.innerHTML = `
<style>
  @keyframes _glScan      { 0%{transform:translateX(-120%);} 100%{transform:translateX(220%);} }
  @keyframes _glPulse     { 0%,100%{opacity:.55;transform:scale(1);} 50%{opacity:1;transform:scale(1.08);} }
  @keyframes _glRingSpin  { to{transform:rotate(360deg);} }
  @keyframes _glRingSpinR { to{transform:rotate(-360deg);} }
  @keyframes _glKenBurns  { 0%{transform:scale(1.05) translate(0,0);} 50%{transform:scale(1.12) translate(-1.2%,1.0%);} 100%{transform:scale(1.05) translate(0,0);} }
  @keyframes _glTitleIn   { from{opacity:0;letter-spacing:14px;} to{opacity:1;letter-spacing:8px;} }
  @keyframes _glDotBlink  { 0%,100%{opacity:.25;} 50%{opacity:1;} }
  @keyframes _glGlowPulse { 0%,100%{box-shadow:0 0 14px rgba(60,180,255,.45),0 0 32px rgba(60,180,255,.25),inset 0 0 12px rgba(255,255,255,.18);}
                            50%   {box-shadow:0 0 22px rgba(120,210,255,.85),0 0 60px rgba(60,180,255,.55),inset 0 0 18px rgba(255,255,255,.35);} }
  @keyframes _glTickerIn  { from{opacity:0;transform:translateY(8px);} to{opacity:.85;transform:translateY(0);} }

  #_gameLoader{
    position:fixed;inset:0;z-index:99999;
    overflow:hidden;
    background:#02060f;
    font-family:'Orbitron',monospace;
    color:#dff3ff;
    transition:opacity .9s ease, filter .9s ease;
    will-change:opacity,filter;
  }
  #_gameLoader.gl-hide{ opacity:0; filter:blur(8px); pointer-events:none; }

  /* ── Stacked art frames (each shown for one quartile of progress) ── */
  #_gameLoader .gl-art-layer{
    position:absolute;inset:0;
    background-position:center;
    background-size:cover;
    background-repeat:no-repeat;
    opacity:0;
    transition:opacity 1.1s cubic-bezier(.22,.61,.36,1);
    will-change:opacity,transform;
    animation:_glKenBurns 14s ease-in-out infinite;
  }
  #_gameLoader .gl-art-layer.is-active{ opacity:1; }

  /* ── Cinematic overlays on top of art ── */
  #_gameLoader .gl-vignette{
    position:absolute;inset:0;pointer-events:none;
    background:
      radial-gradient(ellipse at center, transparent 28%, rgba(0,8,22,.55) 70%, rgba(0,4,12,.95) 100%),
      linear-gradient(180deg, rgba(0,6,18,.55) 0%, transparent 22%, transparent 70%, rgba(0,6,18,.85) 100%);
  }
  #_gameLoader .gl-tint{
    position:absolute;inset:0;pointer-events:none;
    background:
      radial-gradient(ellipse at 18% 12%, rgba(0,180,255,.18), transparent 55%),
      radial-gradient(ellipse at 82% 88%, rgba(80,140,255,.16), transparent 55%);
    mix-blend-mode:screen;
  }
  #_gameLoader .gl-scan{
    position:absolute;inset:0;pointer-events:none;opacity:.18;
    background-image:repeating-linear-gradient(
      to bottom,
      rgba(180,220,255,.12) 0px,
      rgba(180,220,255,.12) 1px,
      transparent 1px,
      transparent 3px);
    mix-blend-mode:overlay;
  }
  #_gameLoader .gl-grain{
    position:absolute;inset:0;pointer-events:none;opacity:.06;mix-blend-mode:overlay;
    background-image:url("data:image/svg+xml;utf8,<svg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.95' numOctaves='2' stitchTiles='stitch'/></filter><rect width='100%25' height='100%25' filter='url(%23n)'/></svg>");
  }

  /* ── HUD frame corners (sci-fi brackets) ── */
  #_gameLoader .gl-frame{position:absolute;inset:28px;pointer-events:none;}
  #_gameLoader .gl-frame::before,
  #_gameLoader .gl-frame::after,
  #_gameLoader .gl-frame > i,
  #_gameLoader .gl-frame > b{
    content:'';position:absolute;width:46px;height:46px;
    border:1.5px solid rgba(120,210,255,.55);
    box-shadow:0 0 14px rgba(60,180,255,.35);
  }
  #_gameLoader .gl-frame::before{top:0;left:0;border-right:none;border-bottom:none;}
  #_gameLoader .gl-frame::after {top:0;right:0;border-left:none;border-bottom:none;}
  #_gameLoader .gl-frame > i    {bottom:0;left:0;border-right:none;border-top:none;}
  #_gameLoader .gl-frame > b    {bottom:0;right:0;border-left:none;border-top:none;}

  /* ── Top HUD label ── */
  #_gameLoader .gl-tophud{
    position:absolute;top:46px;left:50%;transform:translateX(-50%);
    display:flex;align-items:center;gap:14px;
    font-size:10px;letter-spacing:4px;color:rgba(180,220,255,.78);
    text-transform:uppercase;
  }
  #_gameLoader .gl-tophud .gl-dot{
    width:8px;height:8px;border-radius:50%;background:#3cb4ff;
    box-shadow:0 0 10px #3cb4ff,0 0 22px rgba(60,180,255,.6);
    animation:_glDotBlink 1.4s ease-in-out infinite;
  }
  #_gameLoader .gl-tophud .gl-divider{width:42px;height:1px;background:linear-gradient(90deg,transparent,rgba(120,210,255,.6),transparent);}

  /* ── Center stack: rings + title + progress ── */
  #_gameLoader .gl-center{
    position:absolute;inset:0;
    display:flex;flex-direction:column;align-items:center;justify-content:center;
    padding:80px 24px;
  }

  /* Rotating dual-ring (replaces a logo lock-up) */
  #_gameLoader .gl-rings{
    position:relative;width:96px;height:96px;margin-bottom:36px;
    filter:drop-shadow(0 0 14px rgba(60,180,255,.6));
  }
  #_gameLoader .gl-rings::before,
  #_gameLoader .gl-rings::after{
    content:'';position:absolute;inset:0;border-radius:50%;
    border:1.5px solid transparent;
    border-top-color:#7ad3ff;border-right-color:rgba(120,210,255,.35);
    animation:_glRingSpin 2.4s linear infinite;
  }
  #_gameLoader .gl-rings::after{
    inset:14px;
    border-top-color:transparent;border-right-color:transparent;
    border-bottom-color:#3cb4ff;border-left-color:rgba(60,180,255,.4);
    animation:_glRingSpinR 1.7s linear infinite;
  }
  #_gameLoader .gl-rings .gl-core{
    position:absolute;inset:30px;border-radius:50%;
    background:radial-gradient(circle at 50% 35%, #cfeeff 0%, #3cb4ff 45%, #0a2e5a 100%);
    box-shadow:0 0 18px rgba(120,210,255,.85),inset 0 0 12px rgba(255,255,255,.4);
    animation:_glPulse 2.2s ease-in-out infinite;
  }

  #_gameLoader .gl-title{
    font-size:clamp(20px,2.6vw,30px);
    font-weight:800;letter-spacing:8px;text-transform:uppercase;
    background:linear-gradient(90deg,#ffffff 0%,#9ad8ff 45%,#ffffff 100%);
    background-size:200% 100%;
    -webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;
    text-shadow:0 0 22px rgba(60,180,255,.45);
    animation:_glTitleIn 1.2s ease-out both;
    margin-bottom:8px;text-align:center;
  }
  #_gameLoader .gl-sub{
    font-size:10.5px;letter-spacing:5px;color:rgba(180,220,255,.7);
    text-transform:uppercase;margin-bottom:38px;text-align:center;
  }

  /* ── Progress bar with sweeping flare ── */
  #_gameLoader .gl-prog{
    width:min(560px,80vw);
    display:flex;flex-direction:column;gap:10px;
  }
  #_gameLoader .gl-prog-head{
    display:flex;justify-content:space-between;align-items:flex-end;
    font-size:10px;letter-spacing:3px;color:rgba(180,220,255,.78);
    text-transform:uppercase;
  }
  #_gameLoader .gl-prog-head .gl-pct{
    font-size:14px;font-weight:700;color:#ffffff;letter-spacing:2px;
    text-shadow:0 0 12px rgba(60,180,255,.7);
  }
  #_gameLoader .gl-prog-track{
    position:relative;height:6px;border-radius:3px;
    background:linear-gradient(180deg,rgba(8,16,32,.85),rgba(0,4,12,.85));
    border:1px solid rgba(120,210,255,.28);
    overflow:hidden;
    animation:_glGlowPulse 2.4s ease-in-out infinite;
  }
  #_gameLoader .gl-prog-fill{
    position:absolute;inset:0 auto 0 0;width:0%;
    background:
      linear-gradient(90deg,
        rgba(0,160,255,.7)  0%,
        rgba(80,200,255,.95) 45%,
        rgba(200,240,255,1)  75%,
        rgba(255,255,255,1)  100%);
    box-shadow:0 0 14px rgba(120,210,255,.9), inset 0 0 6px rgba(255,255,255,.6);
    border-radius:3px;
  }
  #_gameLoader .gl-prog-flare{
    position:absolute;top:-3px;bottom:-3px;width:42%;
    background:linear-gradient(90deg,
      transparent 0%,
      rgba(255,255,255,.0)  20%,
      rgba(180,230,255,.55) 48%,
      rgba(255,255,255,.95) 50%,
      rgba(180,230,255,.55) 52%,
      rgba(255,255,255,.0)  80%,
      transparent 100%);
    filter:blur(1px);
    animation:_glScan 2.3s cubic-bezier(.5,.0,.5,1) infinite;
    pointer-events:none;
  }
  #_gameLoader .gl-prog-cap{
    position:absolute;top:-4px;bottom:-4px;width:14px;
    left:calc(0% - 7px);
    background:radial-gradient(circle, rgba(255,255,255,1) 0%, rgba(120,210,255,.85) 40%, rgba(60,180,255,0) 70%);
    filter:blur(2px);
    pointer-events:none;
  }
  @media (max-width:640px){
    #_gameLoader .gl-tophud{top:28px;font-size:9px;letter-spacing:3px;}
    #_gameLoader .gl-frame{inset:14px;}
    #_gameLoader .gl-rings{width:78px;height:78px;margin-bottom:24px;}
    #_gameLoader .gl-title{letter-spacing:5px;}
    #_gameLoader .gl-sub{letter-spacing:3px;margin-bottom:26px;}
  }
</style>

<div class="gl-art-layer is-active" data-stage="0"></div>
<div class="gl-art-layer" data-stage="1"></div>
<div class="gl-art-layer" data-stage="2"></div>
<div class="gl-art-layer" data-stage="3"></div>

<div class="gl-tint"></div>
<div class="gl-scan"></div>
<div class="gl-grain"></div>
<div class="gl-vignette"></div>
<div class="gl-frame"><i></i><b></b></div>

<div class="gl-tophud">
  <span class="gl-dot"></span>
  <span>System Online</span>
  <span class="gl-divider"></span>
  <span>Mission Boot Sequence</span>
</div>

<div class="gl-center">
  <div class="gl-rings"><div class="gl-core"></div></div>

  <div class="gl-title">Drone Mission Planner</div>
  <div class="gl-sub">Forest Flight Simulator · Initializing</div>

  <div class="gl-prog">
    <div class="gl-prog-head">
      <span id="_gl_status">Loading Assets</span>
      <span class="gl-pct" id="_gl_pct">0%</span>
    </div>
    <div class="gl-prog-track">
      <div class="gl-prog-fill" id="_ldfill"></div>
      <div class="gl-prog-cap"   id="_gl_cap"></div>
      <div class="gl-prog-flare"></div>
    </div>
  </div>
</div>
<span id="_ldpct" style="display:none">0 %</span>
`;
document.body.appendChild(_loadDiv);

// ── Wire the 4 background art frames to images on disk ──
(function _glWireArt(){
  const base = 'drone%20pic%20loader/';
  _loadDiv.querySelectorAll('.gl-art-layer').forEach((el, i) => {
    const img = new Image();
    img.onload  = () => { el.style.backgroundImage = `url('${base}${i+1}.png')`; };
    img.onerror = () => { /* silent — vignette/tint still produce a clean look */ };
    img.src = `${base}${i+1}.png`;
  });
})();

// ── Timed image cycler: each picture displays for exactly 3 seconds ──
//   Pic 1: t = 0    → 3000ms   (progress  0% →  25%)
//   Pic 2: t = 3000 → 6000ms   (progress 25% →  50%)
//   Pic 3: t = 6000 → 9000ms   (progress 50% →  75%)
//   Pic 4: t = 9000 → 12000ms  (progress 75% → 100%)
//   Progress bar is driven entirely by the time clock — NOT by raw asset
//   load — so the user always sees a smooth, evenly-distributed climb across
//   all four pictures. If loading isn't finished by t=12s, the bar holds
//   at 99% and the picture cycle loops until both assets are ready.
const _GL_FRAME_MS       = 3000;
const _glArtLayers       = _loadDiv.querySelectorAll('.gl-art-layer');
const _GL_MIN_VISIBLE_MS = _GL_FRAME_MS * _glArtLayers.length;   // 12000ms = 4 × 3s
const _glStart           = performance.now();
let   _glActiveStage     = 0;
let   _glExitScheduled   = false;

function _glShowStage(stage){
  if (stage === _glActiveStage) return;
  _glActiveStage = stage;
  _glArtLayers.forEach(el => {
    el.classList.toggle('is-active', Number(el.dataset.stage) === stage);
  });
}
const _glCycleTimer = setInterval(() => {
  if (!_loadDiv.isConnected){ clearInterval(_glCycleTimer); return; }
  _glShowStage((_glActiveStage + 1) % _glArtLayers.length);
}, _GL_FRAME_MS);

// Cache progress-bar elements once
const _glFillEl   = _loadDiv.querySelector('#_ldfill');
const _glCapEl    = _loadDiv.querySelector('#_gl_cap');
const _glPctEl    = _loadDiv.querySelector('#_gl_pct');
const _glBotEl    = _loadDiv.querySelector('#_ldpct');
const _glStatusEl = _loadDiv.querySelector('#_gl_status');

const _assetLoad = { environment: 0, drone: 0, environmentDone: false, droneDone: false };

// ── Time-driven progress bar (decoupled from raw asset load) ──
// Bar fills linearly from 0 → 100% over the 12-second visible window.
// While the bar is at 100% but assets aren't ready, we hold at 99%.
let _glProgRAF = null;
function _glTickProgress(){
  if (!_loadDiv.isConnected){ if (_glProgRAF) cancelAnimationFrame(_glProgRAF); return; }
  const elapsed  = performance.now() - _glStart;
  let   pct      = Math.min(100, (elapsed / _GL_MIN_VISIBLE_MS) * 100);
  const bothDone = _assetLoad.environmentDone && _assetLoad.droneDone;
  if (!bothDone && pct >= 99) pct = 99;
  if (_glFillEl) _glFillEl.style.width  = pct + '%';
  if (_glCapEl)  _glCapEl.style.left    = 'calc(' + pct + '% - 7px)';
  const rounded = Math.round(pct);
  if (_glPctEl)  _glPctEl.textContent   = rounded + '%';
  if (_glBotEl)  _glBotEl.textContent   = rounded + ' %';
  _glProgRAF = requestAnimationFrame(_glTickProgress);
}
_glProgRAF = requestAnimationFrame(_glTickProgress);

// _setAssetProgress now only tracks load state + updates the status label;
// the visual bar is driven by the time clock above.
function _setAssetProgress(kind, pct, label){
  _assetLoad[kind] = Math.max(_assetLoad[kind] || 0, Math.min(100, pct));
  if (_glStatusEl && label) _glStatusEl.textContent = label;
}
function _glRunExit(){
  if (!_loadDiv.isConnected) return;
  if (_glProgRAF){ cancelAnimationFrame(_glProgRAF); _glProgRAF = null; }
  // Force a clean 100% on exit so the bar lands perfectly on the final tick
  if (_glFillEl) _glFillEl.style.width  = '100%';
  if (_glCapEl)  _glCapEl.style.left    = 'calc(100% - 7px)';
  if (_glPctEl)  _glPctEl.textContent   = '100%';
  if (_glBotEl)  _glBotEl.textContent   = '100 %';
  if (_glStatusEl) _glStatusEl.textContent = 'Launch Ready';
  setTimeout(() => {
    // Drop the demo video overlay BEHIND the loader at full opacity.
    // The loader (z=99999) keeps hiding it during the fade; as the loader
    // dissolves, the (already-opaque, black) video surface is revealed —
    // so the simulator is never visible in between.
    // Playback is deferred until the loader is fully gone, so the user
    // doesn't miss the opening of the video.
    _playDemoVideo(950);
    _loadDiv.classList.add('gl-hide');
    setTimeout(() => {
      clearInterval(_glCycleTimer);
      _loadDiv.remove();
    }, 950);
  }, 520);
}

// ═══════════════════════════════════════════════
// DEMO VIDEO — plays once after the loader, before the simulator becomes interactive
//   • Full-screen, muted+playsinline (broad autoplay compatibility)
//   • "Skip" button always available, top-right
//   • Auto-dismisses on `ended`, on load `error`, or if autoplay is blocked
//   • Safety cap: dismisses after 90 s even if `ended` never fires
//   • Every code path wrapped so it can never block entry into the simulator
// ═══════════════════════════════════════════════
function _playDemoVideo(playDelayMs){
  playDelayMs = typeof playDelayMs === 'number' ? playDelayMs : 0;

  // The brief is now a lightweight ~3.4 MB H.264/faststart clip, so it streams
  // instantly and plays on every device (phones included, muted+playsinline).
  // If anything goes wrong loading it, the 'error' handler below falls straight
  // through to the lightweight cinematic camera intro.

  let dismissed = false;
  let wrap = null;
  try {
    wrap = document.createElement('div');
    wrap.id = '_demoVideoWrap';
    wrap.innerHTML = `
<style>
  /* Overlay is created already-opaque so the loader can fade out *into* it.
     Black background covers the simulator until playback starts. */
  #_demoVideoWrap{
    position:fixed;inset:0;z-index:99998;
    background:#000;
    display:flex;align-items:center;justify-content:center;
    opacity:1;
    transition:opacity .9s ease, filter .9s ease;
    will-change:opacity,filter;
    overflow:hidden;
  }
  #_demoVideoWrap.dv-hide { opacity:0; filter:blur(6px); pointer-events:none; }
  #_demoVideoEl{
    position:absolute;inset:0;
    width:100%;height:100%;object-fit:cover;
    background:#000;
    opacity:0;
    transition:opacity .35s ease;
    /* Force the video into its own GPU compositing layer so the decoder
       runs on the GPU pipeline and never blocks on page repaints. */
    transform:translateZ(0);
    will-change:transform,opacity;
    backface-visibility:hidden;
  }
  #_demoVideoEl.dv-live{ opacity:1; }
  #_demoVideoVignette{
    position:absolute;inset:0;pointer-events:none;
    background:
      linear-gradient(180deg, rgba(0,4,12,.45) 0%, transparent 14%, transparent 80%, rgba(0,4,12,.85) 100%),
      radial-gradient(ellipse at center, transparent 45%, rgba(0,4,12,.55) 100%);
  }
  /* Glowing spinner shown while the video buffers, hidden once playback begins */
  #_demoVideoBuffer{
    position:absolute;width:54px;height:54px;border-radius:50%;
    border:3px solid rgba(120,210,255,.18);
    border-top-color:#7ad3ff;border-right-color:#3cb4ff;
    animation:_glRingSpin .9s linear infinite;
    box-shadow:0 0 24px rgba(120,210,255,.3);
    opacity:1;transition:opacity .35s ease;
  }
  #_demoVideoBuffer.dv-hide-spinner{ opacity:0; }
  #_demoVideoSkip,#_demoVideoSound{
    position:absolute;
    background:rgba(8,16,32,.55);
    border:1px solid rgba(120,210,255,.55);
    color:#cfeeff;
    font-family:'Orbitron',monospace;
    font-size:11px;letter-spacing:3px;text-transform:uppercase;font-weight:600;
    padding:10px 22px;border-radius:50px;
    cursor:pointer;
    backdrop-filter:blur(10px);
    -webkit-backdrop-filter:blur(10px);
    box-shadow:0 6px 22px rgba(0,15,55,.4);
    transition:background .25s, border-color .25s, box-shadow .25s, transform .25s, opacity .3s;
    z-index:2;
  }
  #_demoVideoSkip{top:30px;right:36px;}
  #_demoVideoSound{
    bottom:30px;right:36px;
    display:flex;align-items:center;gap:8px;
    border-color:rgba(255,210,90,.6);color:#fff5d6;
    background:rgba(40,30,8,.55);
    box-shadow:0 6px 22px rgba(60,40,0,.4),0 0 18px rgba(255,210,90,.25);
    opacity:0;pointer-events:none;
  }
  #_demoVideoSound.dv-show{ opacity:1;pointer-events:auto; animation:_glDotBlink 2.4s ease-in-out infinite; }
  #_demoVideoSound:hover,#_demoVideoSkip:hover{
    background:rgba(60,180,255,.25);
    border-color:#7ad3ff;
    box-shadow:0 0 18px rgba(120,210,255,.6);
    transform:translateY(-1px);
  }
  #_demoVideoHud{
    position:absolute;left:36px;top:32px;
    display:flex;gap:12px;align-items:center;
    font-family:'Orbitron',monospace;font-size:10px;letter-spacing:3.5px;
    color:rgba(180,220,255,.78);text-transform:uppercase;
    pointer-events:none;z-index:2;
  }
  #_demoVideoHud .gl-dot{
    width:8px;height:8px;border-radius:50%;background:#3cb4ff;
    box-shadow:0 0 10px #3cb4ff,0 0 22px rgba(60,180,255,.6);
    animation:_glDotBlink 1.4s ease-in-out infinite;
  }
</style>
<div id="_demoVideoVignette"></div>
<div id="_demoVideoBuffer"></div>
<div id="_demoVideoHud"><span class="gl-dot"></span><span>Mission Brief</span></div>
<button id="_demoVideoSkip"  type="button">Skip ▸</button>
<button id="_demoVideoSound" type="button">🔊 Sound</button>
`;

    // Build a fresh <video> and point it at the in-memory Blob URL — the
    // entire file is already in RAM by this point (or we fall back to the
    // direct URL if the fetch failed).
    const video = document.createElement('video');
    video.id          = '_demoVideoEl';
    video.preload     = 'auto';
    video.playsInline = true;
    video.controls    = false;
    video.src         = _demoVideoSrc;
    // Insert as first child so the vignette / HUD / buttons sit on top
    wrap.insertBefore(video, wrap.firstChild);
    document.body.appendChild(wrap);

    const skipBtn  = wrap.querySelector('#_demoVideoSkip');
    const soundBtn = wrap.querySelector('#_demoVideoSound');
    const bufferEl = wrap.querySelector('#_demoVideoBuffer');

    function dismiss(){
      if (dismissed) return;
      dismissed = true;
      // Resume the 3D render loop NOW so the simulator can warm up during
      // the 950ms fade-out and be ready the instant the overlay clears.
      _renderActive = true;
      // Kick off the post-video cinematic camera intro — runs on rails for
      // ~10 s, then the dashboard fades in.
      try { _startCinematicIntro(); } catch(e){ console.warn('[Cinematic] init failed:', e && e.message); document.body.classList.remove('cinematic-mode'); }
      try { video.pause(); } catch(e){}
      try { video.removeAttribute('src'); video.load(); } catch(e){}
      // Release the Blob from memory once playback is done
      if (_demoVideoBlobReady && _demoVideoSrc && _demoVideoSrc.indexOf('blob:') === 0){
        try { URL.revokeObjectURL(_demoVideoSrc); } catch(e){}
        _demoVideoSrc = _DEMO_VIDEO_PATH;
        _demoVideoBlobReady = false;
      }
      wrap.classList.add('dv-hide');
      setTimeout(() => { try { wrap.remove(); } catch(e){} }, 950);
    }

    // Hide the buffer spinner & reveal the video the moment a frame is ready
    function revealVideo(){
      video.classList.add('dv-live');
      if (bufferEl) bufferEl.classList.add('dv-hide-spinner');
    }

    // Hook lifecycle events
    video.addEventListener('ended',  dismiss,                                                                   { once:true });
    video.addEventListener('error',  () => { console.warn('[DemoVideo] load error → skipping'); dismiss(); },   { once:true });
    video.addEventListener('playing', revealVideo,                                                              { once:true });

    skipBtn.addEventListener('click', dismiss);
    soundBtn.addEventListener('click', () => {
      try {
        video.muted  = false;
        video.volume = 1.0;
        soundBtn.classList.remove('dv-show');
        // Some browsers pause when un-muting is requested mid-play — re-kick
        const p = video.play();
        if (p && typeof p.catch === 'function') p.catch(()=>{});
      } catch(e){}
    });

    // Skip via keyboard, but only after playback actually starts so an
    // accidental key during the loader fade can't dismiss the video.
    const keyHandler = (e) => {
      if (dismissed) return;
      if (e.key === 'Escape' || e.key === ' ' || e.key === 'Enter'){
        e.preventDefault();
        dismiss();
      }
    };
    const cleanupObs = new MutationObserver(() => {
      if (!wrap.isConnected){ removeEventListener('keydown', keyHandler); cleanupObs.disconnect(); }
    });
    cleanupObs.observe(document.body, { childList:true });

    function startPlayback(){
      if (dismissed || !wrap.isConnected) return;
      // First attempt: play with audio (no muted attribute).
      video.muted  = false;
      video.volume = 1.0;
      const tryAudio = video.play();
      if (tryAudio && typeof tryAudio.catch === 'function'){
        tryAudio.catch(err => {
          // Autoplay-with-sound is blocked → play muted + offer one-click unmute
          console.warn('[DemoVideo] sound-autoplay blocked, starting muted:', err && err.message);
          try {
            video.muted = true;
            const tryMuted = video.play();
            if (tryMuted && typeof tryMuted.catch === 'function'){
              tryMuted.catch(err2 => {
                console.warn('[DemoVideo] even muted play failed, skipping:', err2 && err2.message);
                dismiss();
              });
            }
            soundBtn.classList.add('dv-show');
          } catch(e){ dismiss(); }
        });
      }
      addEventListener('keydown', keyHandler);
    }

    // Once the loader's fade is done, wait for HAVE_ENOUGH_DATA (the browser
    // is confident it can play through to the end without buffering) before
    // starting playback. With the Blob preload this fires nearly instantly.
    setTimeout(() => {
      if (dismissed || !wrap.isConnected) return;
      if (video.readyState >= 3 /* HAVE_FUTURE_DATA — enough to start now */){
        startPlayback();
      } else {
        const onReady = () => {
          video.removeEventListener('canplay', onReady);
          startPlayback();
        };
        video.addEventListener('canplay', onReady, { once:true });
        // Don't wait forever — start within 2.5 s no matter what
        setTimeout(() => { if (!dismissed && video.paused) startPlayback(); }, 2500);
      }
    }, playDelayMs);

    // Safety net: never let the demo video linger longer than 90 s of playback
    setTimeout(dismiss, 90000 + playDelayMs);

  } catch (e) {
    console.warn('[DemoVideo] disabled (init failed):', e && e.message);
    if (wrap){ try { wrap.remove(); } catch(_){} }
  }
}
function _finishAsset(kind, label){
  _assetLoad[kind] = 100;
  _assetLoad[`${kind}Done`] = true;
  _setAssetProgress(kind, 100, label || 'Ready');
  if (_assetLoad.environmentDone && _assetLoad.droneDone && _loadDiv.isConnected && !_glExitScheduled) {
    _glExitScheduled = true;
    const elapsed   = performance.now() - _glStart;
    const remaining = Math.max(0, _GL_MIN_VISIBLE_MS - elapsed);
    setTimeout(_glRunExit, remaining);
  }
}

// ── SUN POSITION (single source of truth for Sky + Water + light) ──
const sunPos = new THREE.Vector3(-35, 30, -45);
const _sunDir = sunPos.clone().normalize();   // for Sky/Water shader uniforms

// ── ATMOSPHERIC SKY (Preetham scattering) ────
// Produces a physically-based daytime sky with proper horizon haze, so the
// edges of the forest GLB dissolve naturally into atmosphere instead of a
// hard white seam. Wrapped in try/catch so a bad CDN response can never
// take down the simulator — a gradient fallback dome is used instead.
let skyMesh = null;
try {
  if (typeof THREE.Sky === 'function' && QUALITY.sky){
    skyMesh = new THREE.Sky();
    skyMesh.scale.setScalar(8000);
    const u = skyMesh.material.uniforms;
    if (u.turbidity)       u.turbidity.value       = 4.2;
    if (u.rayleigh)        u.rayleigh.value        = 1.6;
    if (u.mieCoefficient)  u.mieCoefficient.value  = 0.005;
    if (u.mieDirectionalG) u.mieDirectionalG.value = 0.85;
    if (u.sunPosition)     u.sunPosition.value.copy(_sunDir);
    scene.add(skyMesh);
  } else {
    throw new Error('THREE.Sky not available');
  }
} catch (e) {
  console.warn('[Sky] using gradient fallback:', e.message);
  const skyGeo = new THREE.SphereGeometry(2000, 32, 18);
  const sky = new THREE.Mesh(skyGeo, new THREE.MeshBasicMaterial({
    color: 0xb8d8ea, side: THREE.BackSide, fog: false, depthWrite: false
  }));
  scene.add(sky);
}

// Update fog colour to match the Sky's horizon haze so the water plane
// dissolves seamlessly into the sky at the far distance.
if (scene.fog) scene.fog.color.set(0xc4d6e6);
renderer.setClearColor(0xc4d6e6, 1);

// ── SUN + glow halos ─────────────────────────
{
  const sun = new THREE.Mesh(
    new THREE.SphereGeometry(2.2, 24, 24),
    new THREE.MeshBasicMaterial({ color: 0xfff5d6, fog: false })
  );
  sun.position.copy(sunPos); scene.add(sun);
  const halos = [[3.6, 0xffeeaa, 0.38], [5.8, 0xffdf95, 0.22], [9, 0xffd078, 0.12], [14, 0xffc060, 0.06]];
  halos.forEach(([r, c, op]) => {
    const h = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 16),
      new THREE.MeshBasicMaterial({
        color: c, transparent: true, opacity: op,
        blending: THREE.AdditiveBlending, depthWrite: false, fog: false
      }));
    h.position.copy(sunPos); scene.add(h);
  });
}
const sunLight = new THREE.DirectionalLight(0xfff4dd, 1.6);
sunLight.position.copy(sunPos);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(1024, 1024);
sunLight.shadow.camera.near = 0.5;
sunLight.shadow.camera.far  = 60;
sunLight.shadow.camera.left = -8;
sunLight.shadow.camera.right =  8;
sunLight.shadow.camera.top   =  8;
sunLight.shadow.camera.bottom = -8;
sunLight.shadow.bias = -0.0006;
scene.add(sunLight);
// Soft fill light from opposite side (rim light) — gives drone definition
const _fillLight = new THREE.DirectionalLight(0xb4d2ff, 0.45);
_fillLight.position.set(-sunPos.x*0.6, sunPos.y*0.5, -sunPos.z*0.6);
scene.add(_fillLight);

// ── CLOUDS (drifting puffs) ──────────────────
const clouds = [];
function makeCloud(x, y, z, scale) {
  const g = new THREE.Group();
  const m = new THREE.MeshLambertMaterial({
    color: 0xffffff, transparent: true, opacity: 0.92, fog: true
  });
  const puffs = [
    [0, 0, 0, 1.6], [1.4, 0.15, 0.3, 1.3], [-1.2, 0.05, -0.25, 1.35],
    [0.55, -0.3, 0.6, 0.95], [-0.65, -0.2, -0.45, 1.05],
    [0.3, 0.45, -0.55, 1.15], [-0.45, 0.32, 0.5, 0.9],
  ];
  puffs.forEach(([px, py, pz, pr]) => {
    const p = new THREE.Mesh(new THREE.SphereGeometry(pr, 9, 7), m);
    p.position.set(px, py, pz); g.add(p);
  });
  g.position.set(x, y, z);
  g.scale.setScalar(scale);
  g.userData.driftSpeed = _rng(0.005, 0.013);
  scene.add(g); clouds.push(g);
}
for (let i = 0; i < 22; i++) {
  makeCloud(_rng(-55, 55), _rng(11, 24), _rng(-55, 55), _rng(0.8, 1.7));
}
function animClouds() {
  for (let i = 0; i < clouds.length; i++) {
    const c = clouds[i];
    c.position.x += c.userData.driftSpeed;
    if (c.position.x > 60) c.position.x = -60;
  }
}

// ── TERRAIN (daytime — banded by elevation) ──
// FOREST ROAD ENVIRONMENT (Sketchfab GLB)
const FOREST_ASSET_URL = 'free_dirt_road_through_forest.glb';
const forestWorld = new THREE.Group();
forestWorld.name = 'Forest dirt road environment';
scene.add(forestWorld);

const FLIGHT_ZONE = {
  origin: new THREE.Vector3(0.75, 4.0, 0.15),    // fallback Y; real value detected after GLB loads via raycast
  xzScale: 0.80,                                  // tight radius — stays inside road clearing, never merges with trees
  yScale: 3.55                                    // climbs from ground to sky in one helix
};
const WORLD_FIT_DIAMETER = 22;
const WORLD_GROUND_Y = -0.08;
const WORLD_Z_OFFSET = 0.35;
let forestModel = null;

function polishForestMaterial(mat){
  if (!mat) return;
  const maps = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap'];
  maps.forEach(key => {
    if (mat[key]) mat[key].anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  });
  if (mat.isMeshStandardMaterial || mat.isMeshPhysicalMaterial) {
    mat.envMapIntensity = 0.55;
    mat.roughness = Math.max(mat.roughness ?? 0.72, 0.58);
  }
  if (mat.transparent && mat.opacity >= 0.98) {
    mat.alphaTest = Math.max(mat.alphaTest || 0, 0.18);
    mat.depthWrite = true;
  }
  mat.needsUpdate = true;
}

function fitForestToFlightArea(model){
  const rawBox = new THREE.Box3().setFromObject(model);
  const rawSize = rawBox.getSize(new THREE.Vector3());
  const longestXZ = Math.max(rawSize.x, rawSize.z, 0.001);
  model.scale.setScalar(WORLD_FIT_DIAMETER / longestXZ);
  model.rotation.y = 0;
  model.updateMatrixWorld(true);

  const fittedBox = new THREE.Box3().setFromObject(model);
  const center = fittedBox.getCenter(new THREE.Vector3());
  model.position.set(-center.x, WORLD_GROUND_Y - fittedBox.min.y, -center.z + WORLD_Z_OFFSET);
  model.updateMatrixWorld(true);

  const finalBox = new THREE.Box3().setFromObject(model);
  const finalSize = finalBox.getSize(new THREE.Vector3());
  console.log('Forest environment fitted:', {
    size: finalSize.toArray().map(v => v.toFixed(2)),
    center: finalBox.getCenter(new THREE.Vector3()).toArray().map(v => v.toFixed(2))
  });
}

function buildForestFallback(){
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 24, 1, 1),
    new THREE.MeshLambertMaterial({ color: 0x3f6f35 })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = WORLD_GROUND_Y - 0.01;
  ground.receiveShadow = true;
  forestWorld.add(ground);

  const road = new THREE.Mesh(
    new THREE.PlaneGeometry(4.2, 24, 1, 1),
    new THREE.MeshLambertMaterial({ color: 0x8a6a45 })
  );
  road.rotation.x = -Math.PI / 2;
  road.position.set(0, WORLD_GROUND_Y + 0.01, WORLD_Z_OFFSET);
  road.receiveShadow = true;
  forestWorld.add(road);

  const dummy = new THREE.Object3D();
  const trunks = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.08, 0.13, 1.1, 7),
    new THREE.MeshLambertMaterial({ color: 0x5a341d }),
    48
  );
  const crowns = new THREE.InstancedMesh(
    new THREE.ConeGeometry(0.62, 2.1, 8),
    new THREE.MeshLambertMaterial({ color: 0x2d6f35 }),
    48
  );
  for (let i = 0; i < 48; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const lane = 2.9 + Math.random() * 5.0;
    const z = -10.5 + Math.floor(i / 2) * 0.9 + Math.random() * 0.25;
    const x = side * lane;
    const s = 0.85 + Math.random() * 0.65;
    dummy.position.set(x, WORLD_GROUND_Y + 0.55 * s, z);
    dummy.scale.setScalar(s);
    dummy.rotation.y = Math.random() * Math.PI * 2;
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);
    dummy.position.set(x, WORLD_GROUND_Y + 1.75 * s, z);
    dummy.updateMatrix();
    crowns.setMatrixAt(i, dummy.matrix);
  }
  trunks.instanceMatrix.needsUpdate = true;
  crowns.instanceMatrix.needsUpdate = true;
  forestWorld.add(trunks, crowns);
}

// ── DYNAMIC TERRAIN HEIGHT DETECTION ──────────────────────────────────────────
// After the GLB mesh loads we raycast straight down at several points around the
// flight-zone origin.  The highest hit = real ground surface → drone launches from
// just above it instead of being buried underground.
function detectTerrainHeight() {
  if (!forestModel) return;
  forestModel.updateMatrixWorld(true);               // ensure world matrices are fresh

  const rc   = new THREE.Raycaster();
  rc.far     = 200;
  const dn   = new THREE.Vector3(0, -1, 0);
  const meshes = [];
  forestModel.traverse(c => { if (c.isMesh) meshes.push(c); });
  if (!meshes.length) return;

  // Sample a ring of points around the origin — take the highest surface hit
  const ox = FLIGHT_ZONE.origin.x, oz = FLIGHT_ZONE.origin.z;
  const tests = [
    [ox,      oz      ],
    [0,       0       ],   // absolute scene centre
    [ox+0.45, oz      ],
    [ox-0.45, oz      ],
    [ox,      oz+0.45 ],
    [ox,      oz-0.45 ],
  ];

  let maxY = null;
  for (const [x, z] of tests) {
    rc.set(new THREE.Vector3(x, 80, z), dn);
    const hits = rc.intersectObjects(meshes, true);
    if (hits.length > 0) {
      const y = hits[0].point.y;
      if (maxY === null || y > maxY) maxY = y;
    }
  }

  if (maxY !== null) {
    FLIGHT_ZONE.origin.y = maxY + 0.32;            // 32 cm above terrain = launch pad
    buildTube();                                    // rebuild path with corrected origin

    // Re-aim camera so it sees the real launch point and mid-climb
    const launchY = FLIGHT_ZONE.origin.y;
    const topY    = launchY + traj.altitude * FLIGHT_ZONE.yScale;
    const midY    = launchY + (topY - launchY) * 0.35;
    controls.target.set(0, midY, 0);
    camera.position.set(5.5, midY + 3.8, 9.0);
    controls.update();

    console.log('[Terrain] surface=' + maxY.toFixed(2)
              + '  launch=' + launchY.toFixed(2)
              + '  top='    + topY.toFixed(2));
  }
}

// After terrain loads: raycast straight down at every road waypoint and set its Y
// so the drone always cruises safely above the actual road surface — no underground clipping.
const _ROAD_CRUISE_OFFSET = 2.2;   // metres above road surface
function detectRoadAltitudes(){
  if (!forestModel || !TrajectoryAPI._roadWaypoints) return;
  forestModel.updateMatrixWorld(true);
  const rc = new THREE.Raycaster();
  rc.far = 300;
  const dn = new THREE.Vector3(0, -1, 0);
  const meshes = [];
  forestModel.traverse(c => { if (c.isMesh) meshes.push(c); });
  if (!meshes.length) return;

  let patched = 0;
  TrajectoryAPI._roadWaypoints.forEach((wp, i) => {
    rc.set(new THREE.Vector3(wp.x, 80, wp.z), dn);
    const hits = rc.intersectObjects(meshes, true);
    const surfY = hits.length > 0 ? hits[0].point.y : WORLD_GROUND_Y;
    // Place the waypoint at cruise + its per-point lift, but NEVER above the
    // drone's reachable climb band — otherwise the checkpoint ring would float
    // higher than the player can fly and the mission becomes impossible.
    const aglCap = _MAX_AGL - 1.2;                          // keep ~1.2 m of headroom under the ceiling
    const agl    = Math.min(_ROAD_CRUISE_OFFSET + (wp.lift || 0), aglCap);
    wp.y = surfY + agl;                                     // per-waypoint climb/dive (reach-clamped)
    patched++;
  });
  TrajectoryAPI.invalidateRoad();
  if (traj.type === 'road_patrol') buildTube();
  console.log('[Road] altitude-corrected ' + patched + ' waypoints (offset +' + _ROAD_CRUISE_OFFSET + ' m)');
}

const forestLoader = new THREE.GLTFLoader();

// ── Shared handlers (same logic whether loaded whole or from split parts) ──
function _onForestLoaded(gltf){
  forestModel = gltf.scene;
  forestModel.name = 'free_dirt_road_through_forest';
  forestModel.traverse(child => {
    if (!child.isMesh) return;
    child.receiveShadow = true;
    child.castShadow = false;
    const mats = Array.isArray(child.material) ? child.material : [child.material];
    mats.forEach(polishForestMaterial);
  });
  fitForestToFlightArea(forestModel);
  forestWorld.add(forestModel);
  detectTerrainHeight();                          // ← find real ground, reposition drone
  detectRoadAltitudes();                          // ← patch road waypoint Y above terrain
  _rebuildTerrainMeshes();                         // ← cache meshes for per-frame ground collision
  _finishAsset('environment', 'FOREST READY');
}
function _onForestFailed(err){
  console.warn('Forest GLB failed, using lightweight fallback:', err);
  buildForestFallback();
  _rebuildTerrainMeshes();                         // ← cache fallback meshes for ground collision
  _finishAsset('environment', 'FOREST FALLBACK');
}

// ── The forest terrain GLB (123 MB) exceeds GitHub's 100 MB/file limit, so it
//    is committed as byte-identical sub-50 MB parts and reassembled here in the
//    browser. Same-origin fetches → works on GitHub Pages (no CORS), and the
//    concatenated bytes are identical to the original file (no quality loss).
//    Falls back to the single whole file if the parts aren't present (local dev).
const FOREST_GLB_PARTS = [
  'glb-parts/forest.part00',
  'glb-parts/forest.part01',
  'glb-parts/forest.part02',
];
(function loadForestGLB(){
  // Low-end devices: don't download/render the 117 MB photoreal forest at all —
  // it would stall the phone and exhaust memory. Use the lightweight procedural
  // environment instead so the scene stays smooth.
  // Deferred to a later tick: globals declared further down this file (e.g.
  // _terrainMeshes) are still in their temporal dead zone during initial
  // evaluation, so building/caching the fallback synchronously here would throw
  // and freeze the loader. setTimeout runs it after the script finishes loading.
  if (!QUALITY.heavyForest){
    setTimeout(function(){
      try {
        console.log('[Forest] low tier → lightweight procedural forest (skipping 117 MB GLB)');
        buildForestFallback();
        _rebuildTerrainMeshes();
      } catch(e){
        console.warn('[Forest] fallback build issue:', e && e.message);
      }
      _finishAsset('environment', 'FOREST READY');   // always finish so the loader can never stick
    }, 0);
    return;
  }
  const totals = new Array(FOREST_GLB_PARTS.length).fill(0);
  const loaded = new Array(FOREST_GLB_PARTS.length).fill(0);
  function reportProgress(){
    const t = totals.reduce((a,b)=>a+b,0);
    const l = loaded.reduce((a,b)=>a+b,0);
    if (t > 0) _setAssetProgress('environment', Math.min(99, Math.round(l / t * 100)), 'FOREST');
  }
  // Fetch every part in parallel, streaming bytes so the loader bar still moves.
  Promise.all(FOREST_GLB_PARTS.map((url, idx) =>
    fetch(url).then(res => {
      if (!res.ok) throw new Error('HTTP ' + res.status + ' for ' + url);
      totals[idx] = +res.headers.get('content-length') || 0;
      if (!res.body || !res.body.getReader){
        return res.arrayBuffer().then(buf => { loaded[idx] = buf.byteLength; reportProgress(); return buf; });
      }
      const reader = res.body.getReader();
      const chunks = [];
      return (function pump(){
        return reader.read().then(({done, value}) => {
          if (done) return new Blob(chunks).arrayBuffer();
          chunks.push(value);
          loaded[idx] += value.length;
          reportProgress();
          return pump();
        });
      })();
    })
  ))
  .then(buffers => {
    // Concatenate the parts back into the original binary GLB, then parse it.
    let total = 0; buffers.forEach(b => total += b.byteLength);
    const merged = new Uint8Array(total);
    let off = 0; buffers.forEach(b => { merged.set(new Uint8Array(b), off); off += b.byteLength; });
    forestLoader.parse(merged.buffer, '', _onForestLoaded, _onForestFailed);
  })
  .catch(err => {
    // Parts missing/unreachable → try the original whole file (local dev), else fallback terrain.
    console.warn('[Forest] split-part load failed, trying whole file:', err && err.message);
    forestLoader.load(FOREST_ASSET_URL, _onForestLoaded,
      xhr => { if (xhr.total) _setAssetProgress('environment', Math.round(xhr.loaded / xhr.total * 100), 'FOREST'); },
      _onForestFailed);
  });
})();

const roadShadowPlane = new THREE.Mesh(
  new THREE.PlaneGeometry(11, 11, 1, 1),
  new THREE.ShadowMaterial({ color: 0x000000, opacity: 0.18, transparent: true })
);
roadShadowPlane.rotation.x = -Math.PI / 2;
roadShadowPlane.position.set(0, WORLD_GROUND_Y + 0.025, WORLD_Z_OFFSET);
roadShadowPlane.receiveShadow = true;
scene.add(roadShadowPlane);

// ═══════════════════════════════════════════════
// REALISTIC OCEAN AROUND THE FOREST ISLAND
//   • THREE.Water shader — real-time reflections, normal-map ripples, sun glint
//   • Sized 6000×6000 so it always extends past the visible horizon
//   • Sits 0.45 m below WORLD_GROUND_Y so the forest GLB sits naturally on it
// ═══════════════════════════════════════════════
let oceanMesh = null;
try {
  if (typeof THREE.Water === 'function' && QUALITY.water){
    const _waterGeo = new THREE.PlaneGeometry(6000, 6000);
    const _waterNormals = new THREE.TextureLoader().load(
      'https://threejs.org/examples/textures/waternormals.jpg',
      tex => { tex.wrapS = tex.wrapT = THREE.RepeatWrapping; }
    );
    oceanMesh = new THREE.Water(_waterGeo, {
      textureWidth: 512,
      textureHeight: 512,
      waterNormals: _waterNormals,
      sunDirection: _sunDir,
      sunColor: 0xfff4dd,
      waterColor: 0x1a6db5,
      distortionScale: 2.6,
      fog: scene.fog !== undefined,
      alpha: 1.0
    });
    oceanMesh.rotation.x = -Math.PI / 2;
    oceanMesh.position.y = WORLD_GROUND_Y - 0.45;
    oceanMesh.receiveShadow = false;
    scene.add(oceanMesh);
  }
} catch (e) {
  console.warn('[Water] disabled:', e.message);
  oceanMesh = null;
}

// Push fog further out so we can see the ocean meet the sky at the horizon,
// while still hiding any hard model edge in mid-distance haze.
if (scene.fog){ scene.fog.near = 28; scene.fog.far = 260; }

function animWater(now){
  try {
    if (oceanMesh && oceanMesh.material && oceanMesh.material.uniforms && oceanMesh.material.uniforms['time']){
      oceanMesh.material.uniforms['time'].value = now * 0.6;
    }
  } catch(e){ /* never let water animation kill the render loop */ }
}

// ═══════════════════════════════════════════════
// PUBG-STYLE BLUE ZONE — circular boundary visible from a distance
//   • Translucent cylinder around the map edge
//   • Normal-blended (no white-out on the sky)
//   • Distance-based alpha — invisible up close, visible from afar so
//     the far rim reads as a soft glowing arc on the horizon
//   • No surface ring (it created a hard horizon line from above)
// ═══════════════════════════════════════════════
let blueZoneMesh = null;
try {
  const _zoneRadius = 13.5;
  const _zoneHeight = 30;
  const _zoneBottom = WORLD_GROUND_Y - 0.6;

  const zoneGeo = new THREE.CylinderGeometry(_zoneRadius, _zoneRadius, _zoneHeight, 128, 8, true);
  const zoneMat = new THREE.ShaderMaterial({
    uniforms: {
      time: { value: 0 },
      colA: { value: new THREE.Color(0x4ab8ff) },
      colB: { value: new THREE.Color(0x1166ff) }
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main(){
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float time;
      uniform vec3 colA;
      uniform vec3 colB;
      varying vec2 vUv;
      varying vec3 vWorldPos;

      float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

      void main(){
        // Scrolling vertical energy bands
        float band1 = sin(vUv.y * 12.0 + time * 1.6) * 0.5 + 0.5;
        float band2 = sin(vUv.y *  5.0 - time * 1.0 + vUv.x * 9.42) * 0.5 + 0.5;

        // Subtle lightning bolts — tinted blue, not white
        float boltRow  = floor(vUv.y * 22.0);
        float boltTick = floor(time * 5.0);
        float boltOn   = step(0.992, hash(vec2(boltRow * 7.3, boltTick)));
        float boltLine = 1.0 - smoothstep(0.0, 0.06, abs(fract(vUv.y * 22.0) - 0.5));
        float bolt     = boltOn * boltLine;

        // Vertical envelope — bright at base, fades to nothing well below the top
        // (both smoothsteps use edge0 < edge1 — GLSL-spec safe)
        float baseFade = smoothstep(0.0, 0.05, vUv.y);
        float topFade  = 1.0 - smoothstep(0.05, 0.55, vUv.y);
        float vFade    = baseFade * topFade;

        // Distance-based fade — invisible <6m, visible >22m
        float dist = length(vWorldPos - cameraPosition);
        float distFade = smoothstep(6.0, 22.0, dist);

        vec3 col = mix(colB, colA, band1);
        col += colA * bolt * 0.5;

        float alpha = (0.18 + band1 * 0.18 + band2 * 0.06 + bolt * 0.35) * vFade * distFade;
        alpha = clamp(alpha, 0.0, 0.55);

        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    side:        THREE.DoubleSide,
    depthWrite:  false,
    blending:    THREE.NormalBlending
    // fog omitted — raw ShaderMaterial doesn't auto-include fog chunks
  });
  blueZoneMesh = new THREE.Mesh(zoneGeo, zoneMat);
  blueZoneMesh.position.y = _zoneBottom + _zoneHeight / 2;
  blueZoneMesh.renderOrder = 10;
  scene.add(blueZoneMesh);
} catch (e) {
  console.warn('[BlueZone] disabled:', e.message);
  blueZoneMesh = null;
}

function animBlueZone(now){
  try {
    if (blueZoneMesh && blueZoneMesh.material && blueZoneMesh.material.uniforms && blueZoneMesh.material.uniforms.time){
      blueZoneMesh.material.uniforms.time.value = now;
    }
  } catch(e){ /* never let zone animation kill the render loop */ }
}

if (false) {
const terrainGeo = new THREE.PlaneGeometry(76, 76, 100, 100);
terrainGeo.rotateX(-Math.PI / 2);
{
  const pos = terrainGeo.attributes.position;
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const dist = Math.sqrt(x * x + z * z);
    const flat = Math.max(0, 1 - dist / 7.5);
    const h = (
      Math.sin(x * 0.27) * Math.cos(z * 0.22) * 2.1 +
      Math.sin(x * 0.11 + 0.8) * Math.sin(z * 0.17) * 1.4 +
      Math.cos(x * 0.53 + 1.2) * Math.sin(z * 0.44) * 0.55 +
      Math.sin(x * 0.068) * Math.cos(z * 0.063) * 3.3
    ) * (1 - flat * 0.97);
    pos.setY(i, h);

    // Color bands by elevation
    let r, g, b;
    if (h < -0.9) {
      // Underwater seabed — sandy
      const u = Math.max(0, (h + 2.2) / 1.3);
      r = 0.50 + u * 0.15; g = 0.46 + u * 0.16; b = 0.32 + u * 0.10;
    } else if (h < 0.4) {
      // Beach / lowland grass
      const u = (h + 0.9) / 1.3;
      r = 0.42 + u * 0.10; g = 0.55 + u * 0.18; b = 0.30 + u * 0.05;
    } else if (h < 2.4) {
      // Mid hill — vibrant forest green
      const u = (h - 0.4) / 2.0;
      r = 0.30 + u * 0.10; g = 0.55 + u * 0.08; b = 0.22 + u * 0.05;
    } else {
      // High rocky ridge — gray-tan
      const u = Math.min(1, (h - 2.4) / 2);
      r = 0.48 + u * 0.18; g = 0.52 + u * 0.15; b = 0.42 + u * 0.13;
    }
    // Micro-noise for texture
    const n = (Math.sin(x * 7.3 + z * 6.7) * 0.5 + 0.5) * 0.06 - 0.025;
    col[i*3] = Math.max(0, r + n); col[i*3+1] = Math.max(0, g + n); col[i*3+2] = Math.max(0, b + n);
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  terrainGeo.computeVertexNormals();
}
const terrainMesh = new THREE.Mesh(terrainGeo, new THREE.MeshLambertMaterial({ vertexColors: true }));
terrainMesh.position.y = -0.06;
terrainMesh.receiveShadow = true;
scene.add(terrainMesh);

// ── TERRAIN HELPERS (sample height, detect land vs water) ──
const TERRAIN_OFFSET_Y = -0.06;
const WATER_LEVEL_Y = -1.18;
function terrainH(x, z) {
  const dist = Math.sqrt(x * x + z * z);
  const flat = Math.max(0, 1 - dist / 7.5);
  return (
    Math.sin(x * 0.27) * Math.cos(z * 0.22) * 2.1 +
    Math.sin(x * 0.11 + 0.8) * Math.sin(z * 0.17) * 1.4 +
    Math.cos(x * 0.53 + 1.2) * Math.sin(z * 0.44) * 0.55 +
    Math.sin(x * 0.068) * Math.cos(z * 0.063) * 3.3
  ) * (1 - flat * 0.97);
}
function getSurfaceY(x, z) { return terrainH(x, z) + TERRAIN_OFFSET_Y; }
// Buffer above waterline so trees never have wet feet
function isLand(x, z) { return getSurfaceY(x, z) > WATER_LEVEL_Y + 0.25; }

// ── WATER (daytime cerulean + sun glint) ─────
const _WS = 22;
const waterGeo = new THREE.PlaneGeometry(76, 76, _WS, _WS);
waterGeo.rotateX(-Math.PI / 2);
const waterMesh = new THREE.Mesh(waterGeo, new THREE.MeshLambertMaterial({
  color: 0x2d80b8, transparent: true, opacity: 0.78, depthWrite: false,
}));
waterMesh.position.y = -1.18;
scene.add(waterMesh);

// Sun glint overlay (additive blending)
const shimMesh = new THREE.Mesh(
  new THREE.PlaneGeometry(76, 76, 5, 5),
  new THREE.MeshBasicMaterial({
    color: 0xfff3b0, blending: THREE.AdditiveBlending,
    transparent: true, opacity: 0.20, depthWrite: false, fog: false,
  })
);
shimMesh.rotation.x = -Math.PI / 2;
shimMesh.position.y = -1.15;
scene.add(shimMesh);

function legacyAnimWater(t) {
  const p = waterGeo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const wx = p.getX(i), wz = p.getZ(i);
    p.setY(i, Math.sin(wx * 0.55 + t * 0.9) * 0.06 + Math.cos(wz * 0.44 + t * 0.72) * 0.045);
  }
  p.needsUpdate = true;
  shimMesh.material.opacity = 0.14 + Math.sin(t * 1.5) * 0.07;
}

// ── TREES — Pines + Broadleaf, land-only + surface-aligned ──
{
  const dummy = new THREE.Object3D();

  // PINES (cone-stack layers)
  const PINE_MAX = 90;
  const L1 = new THREE.InstancedMesh(new THREE.ConeGeometry(1,    2.5, 7), new THREE.MeshLambertMaterial({ color: 0x2e6a32 }), PINE_MAX);
  const L2 = new THREE.InstancedMesh(new THREE.ConeGeometry(0.78, 1.9, 7), new THREE.MeshLambertMaterial({ color: 0x3c803f }), PINE_MAX);
  const L3 = new THREE.InstancedMesh(new THREE.ConeGeometry(0.48, 1.4, 7), new THREE.MeshLambertMaterial({ color: 0x4a9a4d }), PINE_MAX);
  const TK = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.13, 0.2, 1.25, 6), new THREE.MeshLambertMaterial({ color: 0x4a2810 }), PINE_MAX);
  let pPlaced = 0, pTries = 0;
  while (pPlaced < PINE_MAX && pTries < 2500) {
    pTries++;
    const ang = _rng(0, Math.PI * 2), dist = _rng(5.5, 32);
    const tx = Math.cos(ang) * dist, tz = Math.sin(ang) * dist;
    if (!isLand(tx, tz)) continue;                 // skip water
    const sy = getSurfaceY(tx, tz);                // actual ground height here
    const sc = _rng(0.42, 1.2), ry = _rng(0, Math.PI * 2);
    dummy.rotation.set(0, ry, 0); dummy.scale.setScalar(sc);
    dummy.position.set(tx, sy + 0.62 * sc, tz); dummy.updateMatrix(); TK.setMatrixAt(pPlaced, dummy.matrix);
    dummy.position.set(tx, sy + 1.55 * sc, tz); dummy.updateMatrix(); L1.setMatrixAt(pPlaced, dummy.matrix);
    dummy.scale.setScalar(sc * 0.82);
    dummy.position.set(tx, sy + 2.35 * sc, tz); dummy.updateMatrix(); L2.setMatrixAt(pPlaced, dummy.matrix);
    dummy.scale.setScalar(sc * 0.62);
    dummy.position.set(tx, sy + 3.05 * sc, tz); dummy.updateMatrix(); L3.setMatrixAt(pPlaced, dummy.matrix);
    pPlaced++;
  }
  L1.count = pPlaced; L2.count = pPlaced; L3.count = pPlaced; TK.count = pPlaced;
  [L1, L2, L3, TK].forEach(m => { m.instanceMatrix.needsUpdate = true; scene.add(m); });

  // BROADLEAF (round canopy)
  const BL_MAX = 55;
  const LF1 = new THREE.InstancedMesh(new THREE.SphereGeometry(0.95, 10, 8), new THREE.MeshLambertMaterial({ color: 0x4a8c3a }), BL_MAX);
  const LF2 = new THREE.InstancedMesh(new THREE.SphereGeometry(0.7,  10, 8), new THREE.MeshLambertMaterial({ color: 0x60a850 }), BL_MAX);
  const TK2 = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.15, 0.22, 1.0, 6), new THREE.MeshLambertMaterial({ color: 0x5a3018 }), BL_MAX);
  let bPlaced = 0, bTries = 0;
  while (bPlaced < BL_MAX && bTries < 2000) {
    bTries++;
    const ang = _rng(0, Math.PI * 2), dist = _rng(6.5, 28);
    const tx = Math.cos(ang) * dist, tz = Math.sin(ang) * dist;
    if (!isLand(tx, tz)) continue;
    const sy = getSurfaceY(tx, tz);
    const sc = _rng(0.55, 1.2), ry = _rng(0, Math.PI * 2);
    dummy.rotation.set(0, ry, 0); dummy.scale.setScalar(sc);
    dummy.position.set(tx, sy + 0.5 * sc, tz); dummy.updateMatrix(); TK2.setMatrixAt(bPlaced, dummy.matrix);
    dummy.position.set(tx, sy + 1.4 * sc, tz); dummy.updateMatrix(); LF1.setMatrixAt(bPlaced, dummy.matrix);
    dummy.position.set(tx + 0.32 * sc, sy + 1.75 * sc, tz - 0.22 * sc);
    dummy.updateMatrix(); LF2.setMatrixAt(bPlaced, dummy.matrix);
    bPlaced++;
  }
  LF1.count = bPlaced; LF2.count = bPlaced; TK2.count = bPlaced;
  [LF1, LF2, TK2].forEach(m => { m.instanceMatrix.needsUpdate = true; scene.add(m); });
}

// ── MOUNTAINS (daytime — rock + snow caps) ───
[
  [-22,-26,11,17], [-9,-32, 8,13], [ 7,-28,11,17], [22,-22, 9,14],
  [ 30, -6, 7,11], [-28,  6, 9,15], [ 24, 20, 8,12], [-18, 26,10,16],
  [  0, 33, 9,13], [-33,-11, 7,10], [ 33, 11, 8,12], [ -5,-36,10,15],
].forEach(([mx, mz, mr, mh]) => {
  const rock = new THREE.Color().setHSL(0.62 + Math.random() * 0.06, 0.18, 0.32 + Math.random() * 0.10);
  const peak = new THREE.Mesh(new THREE.ConeGeometry(mr, mh, 8),
    new THREE.MeshLambertMaterial({ color: rock }));
  peak.position.set(mx, mh / 2 - 1.9, mz);
  scene.add(peak);
  const snow = new THREE.Mesh(new THREE.ConeGeometry(mr * 0.36, mh * 0.27, 8),
    new THREE.MeshLambertMaterial({ color: 0xfaf8f5 }));
  snow.position.set(mx, mh - 2.0, mz);
  scene.add(snow);
});

// ── DISTANT FOREST RIDGE (land-only, surface-aligned) ──
{
  const SC_MAX = 180, dummy = new THREE.Object3D();
  const sInst = new THREE.InstancedMesh(
    new THREE.ConeGeometry(0.8, 3.6, 6),
    new THREE.MeshLambertMaterial({ color: 0x4a7048, transparent: true, opacity: 0.94 }), SC_MAX
  );
  let placed = 0, tries = 0;
  while (placed < SC_MAX && tries < 3000) {
    tries++;
    const sa = _rng(0, Math.PI * 2), sd = _rng(22, 38);
    const sx = Math.cos(sa) * sd, sz = Math.sin(sa) * sd;
    if (!isLand(sx, sz)) continue;
    const sy = getSurfaceY(sx, sz);
    dummy.position.set(sx, sy + _rng(0.6, 1.7), sz);
    dummy.scale.setScalar(_rng(0.5, 1.7));
    dummy.rotation.y = Math.random() * Math.PI * 2;
    dummy.updateMatrix(); sInst.setMatrixAt(placed, dummy.matrix);
    placed++;
  }
  sInst.count = placed;
  sInst.instanceMatrix.needsUpdate = true; scene.add(sInst);
}

// ── ROCKS (scattered boulders on land) ───────
{
  const RK_MAX = 55, dummy = new THREE.Object3D();
  const rInst = new THREE.InstancedMesh(
    new THREE.DodecahedronGeometry(0.25, 0),
    new THREE.MeshLambertMaterial({ color: 0x756558 }), RK_MAX
  );
  let placed = 0, tries = 0;
  while (placed < RK_MAX && tries < 2000) {
    tries++;
    const ang = _rng(0, Math.PI * 2), dist = _rng(4.5, 30);
    const rx = Math.cos(ang) * dist, rz = Math.sin(ang) * dist;
    if (!isLand(rx, rz)) continue;
    const sy = getSurfaceY(rx, rz);
    const sc = _rng(0.35, 1.25);
    dummy.position.set(rx, sy + 0.1 * sc, rz);
    dummy.scale.set(sc, sc * _rng(0.6, 1.2), sc);
    dummy.rotation.set(_rng(0, Math.PI), _rng(0, Math.PI * 2), _rng(0, Math.PI));
    dummy.updateMatrix(); rInst.setMatrixAt(placed, dummy.matrix);
    placed++;
  }
  rInst.count = placed;
  rInst.instanceMatrix.needsUpdate = true; scene.add(rInst);
}

// ── BUSHES / SHRUBS (ground cover on land) ───
{
  const BU_MAX = 70, dummy = new THREE.Object3D();
  const buInst = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.3, 8, 6),
    new THREE.MeshLambertMaterial({ color: 0x3d8030 }), BU_MAX
  );
  let placed = 0, tries = 0;
  while (placed < BU_MAX && tries < 2000) {
    tries++;
    const ang = _rng(0, Math.PI * 2), dist = _rng(4, 30);
    const bx = Math.cos(ang) * dist, bz = Math.sin(ang) * dist;
    if (!isLand(bx, bz)) continue;
    const sy = getSurfaceY(bx, bz);
    const sc = _rng(0.4, 1.05);
    dummy.position.set(bx, sy + 0.18 * sc, bz);
    dummy.scale.set(sc, sc * 0.7, sc);
    dummy.rotation.y = _rng(0, Math.PI * 2);
    dummy.updateMatrix(); buInst.setMatrixAt(placed, dummy.matrix);
    placed++;
  }
  buInst.count = placed;
  buInst.instanceMatrix.needsUpdate = true; scene.add(buInst);
}
}

// ── BIRDS (flying with flapping wings) ───────
const birds = [];
function makeBird() {
  const g = new THREE.Group();
  const wmat = new THREE.MeshBasicMaterial({ color: 0x141414, side: THREE.DoubleSide });
  const lG = new THREE.BufferGeometry();
  lG.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
    0, 0, 0,  -0.55, 0, 0.20,  -0.55, 0, -0.20,
  ]), 3));
  lG.setIndex([0, 1, 2]);
  const rG = new THREE.BufferGeometry();
  rG.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
    0, 0, 0,  0.55, 0, 0.20,  0.55, 0, -0.20,
  ]), 3));
  rG.setIndex([0, 2, 1]);
  const lw = new THREE.Mesh(lG, wmat);
  const rw = new THREE.Mesh(rG, wmat);
  g.add(lw, rw);
  g.userData.lw = lw; g.userData.rw = rw;
  return g;
}
for (let i = 0; i < 24; i++) {
  const b = makeBird();
  b.userData.r       = _rng(8, 28);
  b.userData.spd     = _rng(0.0008, 0.0022) * (Math.random() < 0.5 ? 1 : -1);
  b.userData.ang     = _rng(0, Math.PI * 2);
  b.userData.height  = _rng(6, 13);
  b.userData.bobAmp  = _rng(0.2, 0.55);
  b.userData.bobFreq = _rng(0.45, 1.2);
  b.userData.fFreq   = _rng(8, 14);
  b.userData.phase   = _rng(0, Math.PI * 2);
  b.scale.setScalar(_rng(0.7, 1.35));
  scene.add(b); birds.push(b);
}
function animBirds(t) {
  for (let i = 0; i < birds.length; i++) {
    const b = birds[i], d = b.userData;
    d.ang += d.spd;
    const px = Math.cos(d.ang) * d.r;
    const pz = Math.sin(d.ang) * d.r;
    const py = d.height + Math.sin(t * d.bobFreq + d.phase) * d.bobAmp;
    b.position.set(px, py, pz);
    const sign = d.spd > 0 ? 1 : -1;
    b.rotation.y = Math.atan2(-Math.sin(d.ang) * sign, Math.cos(d.ang) * sign);
    const flap = Math.sin(t * d.fFreq + d.phase) * 0.65;
    d.lw.rotation.z = -flap;
    d.rw.rotation.z = flap;
  }
}

// ── DUST MOTES (daytime atmosphere) ──────────
{
  const DC = 180;
  const dPos = new Float32Array(DC * 3);
  for (let i = 0; i < DC; i++) {
    const fa = _rng(0, Math.PI * 2), fd = _rng(2, 24);
    dPos[i*3]     = Math.cos(fa) * fd;
    dPos[i*3 + 1] = _rng(0.3, 6);
    dPos[i*3 + 2] = Math.sin(fa) * fd;
  }
  const dGeo = new THREE.BufferGeometry();
  dGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
  const dMat = new THREE.PointsMaterial({
    color: 0xfff8e8, size: 0.04, transparent: true, opacity: 0.45,
    blending: THREE.AdditiveBlending, depthWrite: false, fog: true,
  });
  scene.add(new THREE.Points(dGeo, dMat));
}

// Daytime lighting (warm ambient + drone accent — sunLight added in open-world below)
scene.add(new THREE.AmbientLight(0xfff5e8, 0.85));
const skyHemiLight = new THREE.HemisphereLight(0xb8d8ea, 0x3d6b3a, 0.65);
scene.add(skyHemiLight);
const droneLight = new THREE.PointLight(0x00d4ff, 1.1, 3.2);
scene.add(droneLight);

// ═══════════════════════════════════════════════
// TRAJECTORY API — extensible registry of parametric curves
//   • Built-in famous space curves (helix, knot, spiral, rose, lemniscate, …)
//   • TrajectoryAPI.register({id, name, equation, fn, ...})  for plugins
//   • TrajectoryAPI.customFromFormulas({x, y, z}) for safe user-defined formulas
//   • Every curve falls back to the circular helix on error → no crashes.
// ═══════════════════════════════════════════════
const TrajectoryAPI = (function(){
  const registry = new Map();

  function register(def){
    if (!def || !def.id || typeof def.fn !== 'function'){
      console.warn('[TrajectoryAPI] register requires {id, fn}');
      return false;
    }
    const full = Object.assign({
      category: 'Custom',
      equation: 'r(t) = custom',
      description: '',
      defaults: {R:1.0, H:2.0, turns:2},
      tMaxFn: (turns) => turns * 2 * Math.PI
    }, def);
    registry.set(def.id, full);
    return true;
  }
  function get(id){ return registry.get(id); }
  function list(){ return Array.from(registry.values()); }
  function listByCategory(){
    const g = {};
    for (const t of registry.values()){
      const c = t.category || 'Other';
      (g[c] = g[c] || []).push(t);
    }
    return g;
  }
  function has(id){ return registry.has(id); }
  function remove(id){ return registry.delete(id); }

  // ── Safe expression parser ─────────────────────────────
  // Whitelisted identifiers only — disallows window, document, eval, etc.
  const ALLOWED_IDENTS = new Set([
    't','sin','cos','tan','asin','acos','atan','atan2',
    'exp','log','sqrt','abs','pow','min','max','sign','floor','ceil','round',
    'pi','PI','e','E'
  ]);
  function _parseExpr(src){
    if (typeof src !== 'string' || !src.trim()) throw new Error('Empty expression');
    let s = src.replace(/π/g,'pi').replace(/\^/g,'**');
    // Reject any character outside a safe set
    if (/[^0-9a-zA-Z_+\-*/().,\s]/.test(s)) throw new Error('Disallowed character');
    // Verify every identifier is whitelisted
    const idents = s.match(/[a-zA-Z_]\w*/g) || [];
    for (const id of idents){
      if (!ALLOWED_IDENTS.has(id)) throw new Error('Disallowed identifier: ' + id);
    }
    // Bind constants and Math.* functions
    const body = s
      .replace(/\b(PI|pi)\b/g, '(Math.PI)')
      .replace(/\b(E|e)\b(?!\w)/g, '(Math.E)')
      .replace(/\b(sin|cos|tan|asin|acos|atan|atan2|exp|log|sqrt|abs|pow|min|max|sign|floor|ceil|round)\b/g, 'Math.$1');
    try {
      return new Function('t', '"use strict"; return (' + body + ');');
    } catch(err){
      throw new Error('Parse error: ' + err.message);
    }
  }

  function customFromFormulas(spec){
    if (!spec || !spec.x || !spec.y || !spec.z) throw new Error('Need x, y, z formulas');
    const fx = _parseExpr(spec.x);
    const fy = _parseExpr(spec.y);
    const fz = _parseExpr(spec.z);
    // Sanity-check at t=0 and t=1 so user gets immediate feedback on broken math
    [0, 1].forEach(tv => {
      const vx = fx(tv), vy = fy(tv), vz = fz(tv);
      if (!Number.isFinite(vx) || !Number.isFinite(vy) || !Number.isFinite(vz)){
        throw new Error('Expression produces non-finite values');
      }
    });
    const id = spec.id || ('custom_' + Date.now() + '_' + Math.floor(Math.random()*1000));
    register({
      id,
      name: spec.name || 'Custom Trajectory',
      category: 'Custom',
      equation: `r(t) = ⟨${spec.x}, ${spec.y}, ${spec.z}⟩`,
      description: spec.description || 'User-defined parametric curve.',
      defaults: spec.defaults || {R:1.0, H:2.0, turns:2},
      _formulas: {x: spec.x, y: spec.y, z: spec.z},   // remembered for edit + persistence
      fn: (t /*, T, p */) => new THREE.Vector3(fx(t), fy(t), fz(t))
    });
    _persist();
    return id;
  }

  // ── UPDATE ──
  function updateCustom(id, spec){
    if (!registry.has(id)) throw new Error('Trajectory not found: ' + id);
    const existing = registry.get(id);
    if (existing.category !== 'Custom') throw new Error('Built-in trajectories cannot be edited');
    registry.delete(id);
    try {
      return customFromFormulas(Object.assign({}, spec, {id}));
    } catch(err){
      // Roll back so the user doesn't lose their original on a parse error
      registry.set(id, existing);
      _persist();
      throw err;
    }
  }

  // ── DELETE ── built-ins are protected.
  function deleteCustom(id){
    const t = registry.get(id);
    if (!t) return false;
    if (t.category !== 'Custom') return false;
    const ok = registry.delete(id);
    if (ok) _persist();
    return ok;
  }

  // ── PERSISTENCE (localStorage) ──
  const STORAGE_KEY = 'dmp_custom_trajectories_v1';
  function _persist(){
    try {
      const data = list()
        .filter(t => t.category === 'Custom' && t._formulas)
        .map(t => ({
          id: t.id,
          name: t.name,
          description: t.description,
          x: t._formulas.x, y: t._formulas.y, z: t._formulas.z
        }));
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch(e){ /* ignore quota / privacy-mode errors */ }
  }
  function _loadFromStorage(){
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const arr = JSON.parse(raw);
      if (!Array.isArray(arr)) return;
      arr.forEach(spec => {
        try {
          // Suspend re-persist to avoid N writes during bulk hydrate
          const fx = _parseExpr(spec.x);
          const fy = _parseExpr(spec.y);
          const fz = _parseExpr(spec.z);
          register({
            id: spec.id || ('custom_' + Date.now()),
            name: spec.name || 'Custom Trajectory',
            category: 'Custom',
            equation: `r(t) = ⟨${spec.x}, ${spec.y}, ${spec.z}⟩`,
            description: spec.description || 'User-defined parametric curve.',
            defaults: {R:1.0, H:2.0, turns:2},
            _formulas: {x: spec.x, y: spec.y, z: spec.z},
            fn: (t) => new THREE.Vector3(fx(t), fy(t), fz(t))
          });
        } catch(e){ console.warn('[TrajectoryAPI] skipped invalid saved custom', spec && spec.id, e && e.message); }
      });
    } catch(e){ /* ignore */ }
  }

  // ── Built-in trajectories ──────────────────────────────
  register({
    id:'helix', name:'Circular Helix', category:'Helix',
    equation:'r(t) = ⟨R cos t, (t/T)·H, R sin t⟩',
    description:'Constant-radius helix with linear vertical rise.',
    fn:(t,T,p)=>{ const f=t/T; return new THREE.Vector3(p.R*Math.cos(t), f*p.H, p.R*Math.sin(t)); }
  });
  register({
    id:'circle', name:'Planar Circle', category:'Planar',
    equation:'r(t) = ⟨R cos t, H/2, R sin t⟩',
    description:'Flat circular loop at fixed altitude — zero torsion, constant curvature 1/R.',
    fn:(t,T,p)=> new THREE.Vector3(p.R*Math.cos(t), p.H*0.5, p.R*Math.sin(t))
  });
  register({
    id:'wave', name:'Sinusoidal Helix', category:'Helix',
    equation:'r(t) = ⟨R cos t, (t/T)·H + 0.3H sin 1.5t, 0.7R sin 2t⟩',
    description:'Helix with vertical oscillation — altitude varies during climb.',
    fn:(t,T,p)=>{ const f=t/T;
      return new THREE.Vector3(p.R*Math.cos(t), f*p.H + Math.sin(t*1.5)*0.3*p.H, p.R*0.7*Math.sin(2*t)); }
  });
  register({
    id:'spiral', name:'Conical Spiral', category:'Spiral',
    equation:'r(t) = ⟨R(t/T) cos t, (t/T)·H, R(t/T) sin t⟩',
    description:'Cone-shaped path — radius grows linearly with altitude.',
    fn:(t,T,p)=>{ const f=t/T;
      return new THREE.Vector3(p.R*f*Math.cos(t), f*p.H, p.R*f*Math.sin(t)); }
  });
  register({
    id:'figure8', name:'Lissajous Figure-8', category:'Lissajous',
    equation:'r(t) = ⟨R sin t, (t/T)·H, (R/2) sin 2t⟩',
    description:'Closed figure-eight with linear climb — 2:1 Lissajous frequency ratio.',
    fn:(t,T,p)=>{ const f=t/T;
      return new THREE.Vector3(p.R*Math.sin(t), f*p.H, p.R*0.5*Math.sin(2*t)); }
  });
  register({
    id:'trefoil', name:'Trefoil Knot', category:'Knot',
    equation:'r(t) = ⟨(R + r·cos 3t)·cos 2t, H/2 + r·sin 3t, (R + r·cos 3t)·sin 2t⟩',
    description:'Simplest nontrivial knot — closes on itself with three crossings.',
    tMaxFn:(turns)=> turns * 2 * Math.PI,
    fn:(t,T,p)=>{ const r2 = p.R*0.4;
      return new THREE.Vector3(
        (p.R + r2*Math.cos(3*t)) * Math.cos(2*t) * 0.85,
        p.H*0.5 + r2*Math.sin(3*t),
        (p.R + r2*Math.cos(3*t)) * Math.sin(2*t) * 0.85
      ); }
  });
  register({
    id:'torus', name:'Toroidal Helix', category:'Helix',
    equation:'r(t) = ⟨(R + r·cos qt)·cos t, H/2 + r·sin qt, (R + r·cos qt)·sin t⟩',
    description:'Helix wound on the surface of a torus — two interleaved periodicities.',
    fn:(t,T,p)=>{ const r2 = p.R*0.35, q = 5;
      return new THREE.Vector3(
        (p.R + r2*Math.cos(q*t)) * Math.cos(t),
        p.H*0.5 + r2*Math.sin(q*t),
        (p.R + r2*Math.cos(q*t)) * Math.sin(t)
      ); }
  });
  register({
    id:'rose', name:'Rose Curve (3D)', category:'Planar',
    equation:'r(t) = ⟨R cos(kt) cos t, (t/T)·H, R cos(kt) sin t⟩',
    description:'A k-petalled rose lifted into a vertical climb.',
    fn:(t,T,p)=>{ const k = 4, r = p.R*Math.cos(k*t), f = t/T;
      return new THREE.Vector3(r*Math.cos(t), f*p.H, r*Math.sin(t)); }
  });
  register({
    id:'viviani', name:"Viviani's Curve", category:'Classic',
    equation:'r(t) = ⟨R(1+cos t) − R, R sin(t/2), R sin t⟩',
    description:'Intersection of a sphere and a tangent cylinder — figure-eight space curve.',
    tMaxFn:(turns)=> turns * 4 * Math.PI,
    fn:(t,T,p)=>{
      return new THREE.Vector3(
        p.R * (1 + Math.cos(t)) - p.R,
        p.H*0.5 + p.R*Math.sin(t/2),
        p.R * Math.sin(t)
      ); }
  });
  register({
    id:'lemniscate', name:'Lemniscate of Bernoulli', category:'Lissajous',
    equation:'r(t) = ⟨R cos t /(1+sin²t), (t/T)·H, R cos t · sin t /(1+sin²t)⟩',
    description:'Bernoulli lemniscate — figure-eight with elegant inflection points.',
    fn:(t,T,p)=>{ const s = Math.sin(t), d = 1 + s*s, f = t/T;
      return new THREE.Vector3(p.R*Math.cos(t)/d * 1.6, f*p.H, p.R*Math.cos(t)*s/d * 1.6); }
  });
  register({
    id:'logspiral', name:'Logarithmic Spiral', category:'Spiral',
    equation:'r(t) = ⟨R·e^(0.1t) cos t, (t/T)·H, R·e^(0.1t) sin t⟩',
    description:'Geometrically growing spiral — nautilus shells, galaxies, weather systems.',
    fn:(t,T,p)=>{ const r = p.R * 0.5 * Math.exp(0.1*t), f = t/T;
      return new THREE.Vector3(r*Math.cos(t), f*p.H, r*Math.sin(t)); }
  });
  register({
    id:'astroid', name:'Astroid (3D)', category:'Planar',
    equation:'r(t) = ⟨R cos³t, (t/T)·H, R sin³t⟩',
    description:'Four-cusped hypocycloid — sharp inflections at cardinal directions.',
    fn:(t,T,p)=>{ const c=Math.cos(t), s=Math.sin(t), f=t/T;
      return new THREE.Vector3(p.R*c*c*c, f*p.H, p.R*s*s*s); }
  });
  register({
    id:'cardioid', name:'Cardioid (3D)', category:'Planar',
    equation:'r(t) = ⟨R(1−cos t) cos t, (t/T)·H, R(1−cos t) sin t⟩',
    description:'Heart-shaped curve — traced by a point on a rolling circle.',
    fn:(t,T,p)=>{ const r = p.R*(1 - Math.cos(t)), f = t/T;
      return new THREE.Vector3(r*Math.cos(t), f*p.H, r*Math.sin(t)); }
  });
  register({
    id:'epicycloid', name:'Epicycloid', category:'Cycloid',
    equation:'r(t) = ⟨(R+r)cos t − r·cos((R+r)t/r), (t/T)·H, (R+r)sin t − r·sin((R+r)t/r)⟩',
    description:'Curve traced by a point on a circle rolling around another circle.',
    fn:(t,T,p)=>{ const R=p.R, r=R*0.25, k=(R+r)/r, f=t/T;
      return new THREE.Vector3(
        ((R+r)*Math.cos(t) - r*Math.cos(k*t)) * 0.55,
        f*p.H,
        ((R+r)*Math.sin(t) - r*Math.sin(k*t)) * 0.55
      ); }
  });
  register({
    id:'hypotrochoid', name:'Hypotrochoid', category:'Cycloid',
    equation:'r(t) = ⟨(R−r)cos t + d·cos((R−r)t/r), (t/T)·H, (R−r)sin t − d·sin((R−r)t/r)⟩',
    description:'Spirograph-style curve — point fixed on a circle rolling inside another.',
    fn:(t,T,p)=>{ const R=p.R, r=R*0.35, d=R*0.6, k=(R-r)/r, f=t/T;
      return new THREE.Vector3(
        ((R-r)*Math.cos(t) + d*Math.cos(k*t)) * 0.6,
        f*p.H,
        ((R-r)*Math.sin(t) - d*Math.sin(k*t)) * 0.6
      ); }
  });

  // ── MISSION LIBRARY ──────────────────────────────────────────────────────
  // Ten hand-tuned flight missions through the forest world. Each mission is a
  // list of XZ waypoints; Y is auto-set to (terrain + cruise offset + per-point
  // `.lift`) by detectRoadAltitudes() after the terrain loads, so climbs/dives
  // hug the landscape no matter where they roam.
  //
  // worldSpace:true means rV() uses these positions directly (no FLIGHT_ZONE
  // scaling). The ACTIVE mission's points live in _ROAD_WAYPOINTS — the road
  // curve, checkpoints and minimap all read that array, so switching missions
  // is just swapping its contents + flushing the curve cache.
  function _wp(x, z, lift){
    const v = new THREE.Vector3(x, 4.5, z);
    if (lift) v.lift = lift;
    return v;
  }
  // Generators keep the geometric tracks smooth and compact.
  function _gen(n, fn){ const a = []; for (let i = 0; i <= n; i++) a.push(fn(i, i / n)); return a; }

  const MISSION_LIBRARY = [
    {
      id:'forest_trail', name:'Forest Trail', icon:'🌲',
      subtitle:'Follow the winding dirt road · gentle cruise',
      diff:1, tension:0.45,
      tip:'Hug the orange road line. Easy pace — perfect to learn the controls.',
      build:()=>[
        _wp(-2.8, -10.2), _wp(-3.5, -9.2), _wp(-4.3, -8.1), _wp(-4.8, -6.9),
        _wp(-4.5, -5.7),  _wp(-3.4, -4.5), _wp(-2.4, -3.2), _wp(-2.2, -2.1),
        _wp(-2.8, -0.9),  _wp(-3.8,  0.2), _wp(-4.7,  1.4), _wp(-4.8,  2.5),
        _wp(-4.2,  3.6),  _wp(-3.1,  4.7), _wp(-3.6,  5.9), _wp(-4.5,  7.0),
        _wp(-4.7,  8.1),  _wp(-4.0,  9.2), _wp(-2.9, 10.1),
      ]
    },
    {
      id:'lakeside_slalom', name:'Lakeside Slalom', icon:'🌊',
      subtitle:'Rhythmic S-curves across the clearing',
      diff:2, tension:0.5,
      tip:'Ride the rhythm — bank left, bank right. Smooth beats fast.',
      build:()=>_gen(16, (i)=> _wp(-1.2 + 3.1*Math.sin(i*0.78), -9.2 + i*(18.4/16), 0))
    },
    {
      id:'canopy_climb', name:'Canopy Climb', icon:'🪂',
      subtitle:'Spiral up through the treetops',
      diff:2, tension:0.5,
      tip:'A rising spiral — keep climbing with SPACE as you circle.',
      build:()=>_gen(18, (i)=>{ const a=i*0.7, r=1.3+i*0.11; return _wp(Math.cos(a)*r, -7.5 + i*0.82, 1 + i*0.28); })
    },
    {
      id:'valley_sweep', name:'Valley Sweep', icon:'∞',
      subtitle:'A sweeping figure-eight over the valley',
      diff:3, tension:0.55,
      tip:'Cross through the middle each lap — watch the lines weave.',
      build:()=>_gen(28, (i)=>{ const t=-Math.PI + i*(2*Math.PI/28), s=Math.sin(t), c=Math.cos(t), d=1+s*s; return _wp(3.5*c/d, (9.0*s*c)/d, 1.2*(1+s)); })
    },
    {
      id:'mountain_pass', name:'Mountain Pass', icon:'⛰',
      subtitle:'Winding ridgeline with steep climbs & dips',
      diff:3, tension:0.5,
      tip:'Altitude changes every gate — feather throttle and stay centred.',
      build:()=>_gen(20, (i)=> _wp(2.5*Math.sin(i*0.55) - 0.6, -9.5 + i*(19/20), 2.4*(1+Math.sin(i*0.95))))
    },
    {
      id:'perimeter_patrol', name:'Perimeter Patrol', icon:'🛡',
      subtitle:'Guard the borders — full lap of the map edge',
      diff:2, tension:0.35,
      tip:'Square loop. Take the corners wide so you don\'t miss a gate.',
      build:()=>{
        const c=[[-4,-9],[0,-9],[4,-9],[4,-4.5],[4,0],[4,4.5],[4,9],[0,9],[-4,9],[-4,4.5],[-4,0],[-4,-4.5],[-4,-9]];
        return c.map(p=> _wp(p[0], p[1], 0));
      }
    },
    {
      id:'treetop_weave', name:'Treetop Weave', icon:'🍃',
      subtitle:'High & tight — thread the canopy gaps',
      diff:4, tension:0.6,
      tip:'Fast tight weave at altitude. Short, sharp inputs win here.',
      build:()=>_gen(18, (i)=> _wp(2.9*Math.sin(i*1.25), -8.5 + i*(17/18), 4.5 + Math.sin(i*0.6)*1.3))
    },
    {
      id:'ravine_run', name:'Ravine Run', icon:'🏁',
      subtitle:'Low & fast — a flowing speed line',
      diff:3, tension:0.45,
      tip:'Stay low and carry speed. Minimal corrections — let it flow.',
      build:()=>_gen(15, (i)=> _wp(1.3*Math.sin(i*0.5), -9 + i*(18/15), 0.4))
    },
    {
      id:'spiral_tower', name:'Spiral Tower', icon:'🌀',
      subtitle:'Corkscrew straight up the sky tower',
      diff:4, tension:0.5,
      tip:'Tight corkscrew climb — pure vertical skill. Keep the radius steady.',
      build:()=>_gen(26, (i)=>{ const a=i*0.62, r=2.7; return _wp(Math.cos(a)*r, Math.sin(a)*r, 1 + i*0.21); })
    },
    {
      id:'grand_circuit', name:'Grand Circuit', icon:'👑',
      subtitle:'The championship lap — everything, at altitude',
      diff:5, tension:0.55,
      tip:'The big one. A full elliptical lap with rolling altitude — go for gold.',
      build:()=>_gen(32, (i)=>{ const t=i/32*2*Math.PI; return _wp(4.0*Math.cos(t), 9.0*Math.sin(t), 2.5 + Math.sin(t*3)*2); })
    },
  ];

  let _activeMission = 0;
  // The live waypoint array the road curve reads. Seeded with mission 0.
  const _ROAD_WAYPOINTS = MISSION_LIBRARY[0].build();
  let _roadCurveCached = null;
  function _getRoadCurve(){
    if (_roadCurveCached) return _roadCurveCached;
    const tension = MISSION_LIBRARY[_activeMission] ? MISSION_LIBRARY[_activeMission].tension : 0.45;
    _roadCurveCached = new THREE.CatmullRomCurve3(_ROAD_WAYPOINTS, false, 'catmullrom', tension);
    return _roadCurveCached;
  }
  function _loadMission(idx){
    if (idx < 0 || idx >= MISSION_LIBRARY.length) return false;
    _activeMission = idx;
    const pts = MISSION_LIBRARY[idx].build();
    _ROAD_WAYPOINTS.length = 0;
    pts.forEach(p => _ROAD_WAYPOINTS.push(p));
    _roadCurveCached = null;   // flush so the new tension + points take effect
    return true;
  }
  register({
    id:'road_patrol', name:'🛣 Road Patrol (Mission)', category:'Mission',
    equation:'r(t) = waypoint-spline along the marked forest road',
    description:'Follows the winding dirt road through the forest at a safe cruise altitude.',
    worldSpace:true,
    tMaxFn:(turns)=> Math.max(1, turns) * 2 * Math.PI,
    fn:(t,T,p)=>{
      const curve = _getRoadCurve();
      const u = Math.max(0, Math.min(1, t / T));
      const pt = curve.getPoint(u);
      // Y already contains terrain-corrected altitude from detectRoadAltitudes().
      // Interpolate Y from waypoints the same way CatmullRom does for XZ, then add
      // a gentle altitude-sinusoidal "bob" for organic feel without ground clipping.
      const bob = Math.sin(u * Math.PI * 8) * 0.12;
      return new THREE.Vector3(pt.x, pt.y + bob, pt.z);
    }
  });
  // Rehydrate any previously-saved customs from localStorage.
  // Done after built-ins so saved-ID collisions with built-ins are avoided.
  _loadFromStorage();

  // Expose internals so detectRoadAltitudes() can patch Y values post-terrain-load.
  return {
    register, get, list, listByCategory, has, remove,
    customFromFormulas, updateCustom, deleteCustom,
    _parseExpr,
    _roadWaypoints: _ROAD_WAYPOINTS,
    invalidateRoad(){ _roadCurveCached = null; },
    // ── Mission library access ──
    missions: MISSION_LIBRARY,
    loadMission: _loadMission,
    get activeMission(){ return _activeMission; },
    get activeMissionMeta(){ return MISSION_LIBRARY[_activeMission]; }
  };
})();
window.TrajectoryAPI = TrajectoryAPI;

// ═══════════════════════════════════════════════
// TRAJECTORY STATE
// ═══════════════════════════════════════════════
const traj = {type:'helix', radius:1.0, altitude:2.0, turns:2, speed:1.0};
let T_MAX = 4*Math.PI, animT = 0, playing = true, showAxes = false, showTrail = true, trackDrone = true;
const BASE_SPD = 0.013;
let missionStart = Date.now(), totalArcLen = 0, prevT = 0;

function updateTMax(){
  const def = TrajectoryAPI.get(traj.type);
  T_MAX = (def && typeof def.tMaxFn === 'function')
    ? def.tMaxFn(traj.turns)
    : traj.turns * 2 * Math.PI;
}
updateTMax();

function rMathV(ti){
  const def = TrajectoryAPI.get(traj.type);
  if (def && typeof def.fn === 'function'){
    try {
      const params = {R: traj.radius, H: traj.altitude, turns: traj.turns};
      const v = def.fn(ti, T_MAX, params);
      if (v && Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z)){
        return v;
      }
    } catch(err){
      console.warn('[Trajectory] evaluation failed for', traj.type, err);
    }
  }
  // Safe fallback — circular helix never throws
  const r = traj.radius, h = traj.altitude, frac = ti/T_MAX;
  return new THREE.Vector3(r*Math.cos(ti), frac*h, r*Math.sin(ti));
}
function rV(ti){
  const p = rMathV(ti);
  // worldSpace trajectories (e.g. road_patrol) already produce world coords —
  // bypass the FLIGHT_ZONE scaling so the path lands exactly on the marked road.
  const def = TrajectoryAPI.get(traj.type);
  if (def && def.worldSpace) return p.clone();
  return new THREE.Vector3(
    FLIGHT_ZONE.origin.x + p.x * FLIGHT_ZONE.xzScale,
    FLIGHT_ZONE.origin.y + p.y * FLIGHT_ZONE.yScale,
    FLIGHT_ZONE.origin.z + p.z * FLIGHT_ZONE.xzScale
  );
}
function rpV(ti){
  const dt=0.001;
  return rV(ti+dt).sub(rV(ti-dt)).multiplyScalar(1/(2*dt));
}
function tangV(ti){ return rpV(ti).normalize(); }
function normV(ti){
  const dt=0.001;
  const v = tangV(ti+dt).sub(tangV(ti-dt)).multiplyScalar(1/(2*dt));
  return v.lengthSq()<1e-8 ? new THREE.Vector3(0,1,0) : v.normalize();
}
function kappa(ti){
  const dt=0.001, v=rpV(ti);
  const p1=rV(ti+dt), p0=rV(ti), pm=rV(ti-dt);
  const a=new THREE.Vector3((p1.x-2*p0.x+pm.x)/(dt*dt),(p1.y-2*p0.y+pm.y)/(dt*dt),(p1.z-2*p0.z+pm.z)/(dt*dt));
  const cross=new THREE.Vector3().crossVectors(v,a);
  const vl=v.length();
  return vl<0.001 ? 0 : cross.length()/(vl*vl*vl);
}

// ═══════════════════════════════════════════════
// HELIX TUBE (additive blending = bloom)
// ═══════════════════════════════════════════════
let tubeA, tubeB, tubeC;
function buildTube(){
  [tubeA,tubeB,tubeC].forEach(m=>{if(m){scene.remove(m);m.geometry.dispose();m.material.dispose();}});
  const pts=[]; for(let i=0;i<=320;i++) pts.push(rV(i/320*T_MAX));
  const curve=new THREE.CatmullRomCurve3(pts);
  // Daytime: solid bright orange path — pops against blue sky + green hills
  const mkTube=(segs,rad,col,op,order)=>{
    const m=new THREE.Mesh(
      new THREE.TubeGeometry(curve,segs,rad,8,false),
      new THREE.MeshBasicMaterial({color:col,transparent:true,opacity:op,depthWrite:false,depthTest:false})
    );
    m.renderOrder = order;
    scene.add(m); return m;
  };
  tubeC = mkTube(200, 0.22, 0xffc88a, 0.14, 0);   // outer pale halo
  tubeB = mkTube(280, 0.085, 0xff9a5a, 0.45, 1);  // mid glow
  tubeA = mkTube(320, 0.032, 0xff5722, 1.0,  2);  // bright solid core
}
buildTube();

// ═══════════════════════════════════════════════
// TRAIL (pre-allocated buffer)
// ═══════════════════════════════════════════════
const TMAX_PTS = 220;
const trailPos = new Float32Array(TMAX_PTS*3);
const trailCol = new Float32Array(TMAX_PTS*3);
const trailGeo = new THREE.BufferGeometry();
trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPos,3));
trailGeo.setAttribute('color',    new THREE.BufferAttribute(trailCol,3));
const trailLine = new THREE.Line(trailGeo, new THREE.LineBasicMaterial({
  vertexColors:true, transparent:true, opacity:0.95, depthWrite:false, depthTest:false, linewidth:3
}));
scene.add(trailLine);
let trailPts = [];

function updateTrailBuf(pos){
  trailPts.push(pos.clone());
  if(trailPts.length>TMAX_PTS) trailPts.shift();
  const n=trailPts.length;
  for(let i=0;i<n;i++){
    const p=trailPts[i], f=i/n;
    trailPos[i*3]=p.x; trailPos[i*3+1]=p.y; trailPos[i*3+2]=p.z;
    // Bright magenta→yellow gradient — high visibility against blue sky
    trailCol[i*3]=1; trailCol[i*3+1]=0.15+f*0.55; trailCol[i*3+2]=0.45-f*0.4;
  }
  trailGeo.setDrawRange(0,n);
  trailGeo.attributes.position.needsUpdate=true;
  trailGeo.attributes.color.needsUpdate=true;
}

// ═══════════════════════════════════════════════
// DRONE — Real GLB + smart propeller detection
// ═══════════════════════════════════════════════
const drone = new THREE.Group();
scene.add(drone);

const droneBeaconMat = new THREE.MeshBasicMaterial({
  color: 0x00d4ff,
  transparent: true,
  opacity: 0.72,
  depthTest: false,
  depthWrite: false,
  blending: THREE.AdditiveBlending
});
const droneBeacon = new THREE.Mesh(new THREE.TorusGeometry(0.30, 0.011, 8, 52), droneBeaconMat);
droneBeacon.rotation.x = Math.PI / 2;
droneBeacon.position.y = -0.046;
droneBeacon.renderOrder = 90;
drone.add(droneBeacon);

function mkBas(geo, mat){ return new THREE.Mesh(geo, new THREE.MeshBasicMaterial(mat)); }

// GLB STATE
let droneModel     = null;
const propGroups   = [];   // objects rotated every frame (real GLB prop parents)
const _shimmerMats = [];   // tiny shimmer disc materials (nearly invisible, just motion hint)
let droneReady     = false;
let _droneYaw      = 0;
/*

// ── LOADING OVERLAY ─────────────────────────────
const _loadDiv = document.createElement('div');
_loadDiv.style.cssText = [
  'position:fixed;top:50%;left:50%;transform:translate(-50%,-50%)',
  'z-index:9998;text-align:center',
  'color:#00d4ff;font-family:Orbitron,monospace;font-size:11px;letter-spacing:3px',
  'text-shadow:0 0 14px rgba(0,212,255,.7)',
  'background:rgba(4,10,26,.9);padding:20px 30px;border-radius:14px',
  'border:1px solid rgba(0,212,255,.4);backdrop-filter:blur(12px)'
].join(';');
_loadDiv.innerHTML = `LOADING FOREST FLIGHT SIMULATOR
  <div style="margin-top:10px;height:3px;background:rgba(0,212,255,.15);border-radius:2px;overflow:hidden;width:220px">
    <div id="_ldfill" style="height:100%;width:0%;background:linear-gradient(90deg,rgba(0,212,255,.5),#00d4ff);border-radius:2px;transition:width .2s"></div>
  </div>
  <div id="_ldpct" style="font-size:8px;opacity:.72;letter-spacing:2px;margin-top:6px">0 %</div>`;
document.body.appendChild(_loadDiv);

// ── GLTFLoader ──────────────────────────────────
*/
const _gltfLoader = new THREE.GLTFLoader();
_gltfLoader.load(
  'drone%203%20d%20model.glb',

  /* ════ onLoad ════ */
  function(gltf){
    droneModel = gltf.scene;

    /* 1 ── Auto-scale: fit inside 0.58 units — medium, clearly visible drone
             (≈ DJI Phantom size in 22-unit world; well above road-level clearance) */
    const _b0   = new THREE.Box3().setFromObject(droneModel);
    const _sz0  = _b0.getSize(new THREE.Vector3());
    const _sf   = 0.58 / Math.max(_sz0.x, _sz0.y, _sz0.z);
    droneModel.scale.setScalar(_sf);

    /* 2 ── Pivot at geometric centre */
    const _ctr0 = _b0.getCenter(new THREE.Vector3()).multiplyScalar(_sf);
    droneModel.position.sub(_ctr0);

    /* 3 ── PBR material polish — high-quality PBR like the reference render */
    const _allNames = [];
    droneModel.traverse(child => {
      if (!child.isMesh) return;
      child.castShadow    = true;
      child.receiveShadow = true;
      _allNames.push(child.name || '(unnamed)');
      const _mats = Array.isArray(child.material) ? child.material : [child.material];
      _mats.forEach(m => {
        if (!m) return;
        if (m.isMeshStandardMaterial || m.isMeshPhysicalMaterial){
          m.envMapIntensity = 2.0;
          // Slight roughness bump for matte carbon-fibre look
          m.roughness = Math.min((m.roughness ?? 0.5) + 0.02, 1.0);
          if (m.metalness !== undefined) m.metalness = Math.max(m.metalness, 0.35);
          m.needsUpdate = true;
        }
      });
    });

    // Generate an environment map from the sky for reflections (huge realism boost)
    const _pmrem = new THREE.PMREMGenerator(renderer);
    _pmrem.compileEquirectangularShader();
    // Build a simple gradient cube map for reflection
    const _envScene = new THREE.Scene();
    _envScene.background = new THREE.Color(0xb8d8ea);
    const _envTex = _pmrem.fromScene(_envScene, 0.04).texture;
    scene.environment = _envTex;
    _pmrem.dispose();

    /* 4 ── Add model to drone group (needed for world-space position queries) */
    drone.add(droneModel);
    drone.updateMatrixWorld(true);   // force world matrices so getWorldPosition works
    droneReady = true;
    _finishAsset('drone', 'DRONE READY');

    console.log('All mesh names:', _allNames);

    /* 5 ── STRICT propeller detection: name-based keywords ONLY.
       Avoids false positives (body panels, motor caps) that look like "extra fans". */
    const _S1keys = ['propeller','prop_','propellor','rotor','blade',
                     'helice','hélice','hélix','airfoil','rotore'];
    droneModel.traverse(child => {
      if (!child.isMesh) return;
      const _nm = (child.name || '').toLowerCase();
      if (_S1keys.some(k => _nm.includes(k))){
        const _t = (child.parent && child.parent !== droneModel) ? child.parent : child;
        if (!propGroups.includes(_t)){ propGroups.push(_t); console.log('Propeller:', _t.name); }
      }
    });

    /* 6 ── REFINED position-based: ONLY runs as backup IF S1 found nothing.
       Strict criteria — must be flat AND above center AND in outer corner. */
    if (propGroups.length === 0){
      const _b   = new THREE.Box3().setFromObject(droneModel);
      const _ctr = _b.getCenter(new THREE.Vector3());
      const _sz  = _b.getSize(new THREE.Vector3());
      const _maxXZ = Math.max(_sz.x, _sz.z) * 0.5;

      const _candidates = [];
      droneModel.traverse(c => {
        if (!c.isMesh) return;
        if (!c.geometry.boundingBox) c.geometry.computeBoundingBox();
        const _gs = c.geometry.boundingBox.getSize(new THREE.Vector3());
        const _mn = Math.min(_gs.x, _gs.y, _gs.z);
        const _mx = Math.max(_gs.x, _gs.y, _gs.z);
        // STRICT: must be very flat (aspect < 0.10) and at least 5cm wide
        if (_mx < 0.05 || _mn / _mx > 0.10) return;
        const _wp = new THREE.Vector3();
        c.getWorldPosition(_wp);
        const _xz = Math.sqrt((_wp.x-_ctr.x)**2 + (_wp.z-_ctr.z)**2);
        // STRICT: must be far out (outer 55%+) AND above the body center
        if (_xz < _maxXZ * 0.55 || _wp.y < _ctr.y) return;
        _candidates.push({
          mesh: c, xzD: _xz,
          quad: Math.floor(((Math.atan2(_wp.z-_ctr.z, _wp.x-_ctr.x)*180/Math.PI)+360)%360/90)%4
        });
      });

      // Pick farthest candidate per quadrant — max one propeller per corner
      const _best = {};
      _candidates.forEach(c => {
        if (!_best[c.quad] || c.xzD > _best[c.quad].xzD) _best[c.quad] = c;
      });
      // Only adopt if we found ALL FOUR — otherwise risk false positives
      const _found = Object.values(_best);
      if (_found.length === 4){
        _found.forEach(c => {
          const _t = (c.mesh.parent && c.mesh.parent !== droneModel) ? c.mesh.parent : c.mesh;
          if (!propGroups.includes(_t)){ propGroups.push(_t); console.log('Propeller (geom):', _t.name); }
        });
      }
    }

    console.log(`Total propeller targets: ${propGroups.length} (0 = static drone, intentional)`);
  },

  /* ════ onProgress ════ */
  xhr => {
    if (xhr.total){
      const _p = Math.round(xhr.loaded / xhr.total * 100);
      _setAssetProgress('drone', _p, 'DRONE');
    }
  },

  /* ════ onError ════ */
  err => {
    console.warn('GLB failed (open via Live Server):', err);
    _buildFallbackDrone();
    droneReady = true;
    _finishAsset('drone', 'DRONE FALLBACK');
  }
);

/* ── Fallback drone geometry if GLB fails to load (scaled to match 0.58-unit medium drone) ── */
function _buildFallbackDrone(){
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(0.21, 0.060, 0.21),
    new THREE.MeshLambertMaterial({ color: 0x222233 })
  );
  drone.add(body);
  [[0.135,0,0.135],[-0.135,0,0.135],[0.135,0,-0.135],[-0.135,0,-0.135]].forEach((p, i) => {
    const pg = new THREE.Group();
    pg.position.set(...p);
    const bm = new THREE.MeshBasicMaterial({
      color: 0xaaccff, transparent: true, opacity: 0.22, side: THREE.DoubleSide
    });
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.080, 28), bm);
    disc.rotation.x = -Math.PI / 2;
    pg.add(disc);
    _shimmerMats.push(bm);
    propGroups.push(pg);
    drone.add(pg);
  });
}

// ═══════════════════════════════════════════════
// ARROW HELPERS
// ═══════════════════════════════════════════════
const mkArrow=(col)=>{
  const a=new THREE.ArrowHelper(new THREE.Vector3(1,0,0),new THREE.Vector3(),0.5,col,0.14,0.07);
  a.line.material.linewidth=3;
  a.line.material.transparent=false;
  a.cone.material.transparent=false;
  return a;
};
const arrT=mkArrow(0x00d4ff), arrN=mkArrow(0xff6b35), arrV=mkArrow(0x00ff88);
scene.add(arrT,arrN,arrV);

// ═══════════════════════════════════════════════
// CHART.JS
// ═══════════════════════════════════════════════
const altHistory=new Array(50).fill(0);
const altChart=new Chart(document.getElementById('alt-chart').getContext('2d'),{
  type:'line',
  data:{
    labels:new Array(50).fill(''),
    datasets:[{
      data:altHistory.slice(),
      borderColor:'#00d4ff', borderWidth:1.5,
      fill:true,
      backgroundColor:(ctx)=>{
        const g=ctx.chart.ctx.createLinearGradient(0,0,0,56);
        g.addColorStop(0,'rgba(0,212,255,0.22)'); g.addColorStop(1,'rgba(0,212,255,0)'); return g;
      },
      tension:0.45, pointRadius:0,
    }]
  },
  options:{
    animation:false, responsive:true, maintainAspectRatio:false,
    scales:{x:{display:false},y:{display:false}},
    plugins:{legend:{display:false}},
  }
});

// ═══════════════════════════════════════════════
// SMOOTH DISPLAY VALUES
// ═══════════════════════════════════════════════
const disp={alt:0,spd:0,batt:100,hdg:0,cpu:35,sig:87,kap:0,arc:0};
const tgt ={alt:0,spd:0,batt:100,hdg:0,cpu:35,sig:87,kap:0,arc:0};
function lerp(k,f=0.1){ disp[k]+=(tgt[k]-disp[k])*f; }

// ═══════════════════════════════════════════════
// UI UPDATE
// ═══════════════════════════════════════════════
function fmtVec(v){ return `⟨${v.x.toFixed(3)}, ${v.y.toFixed(3)}, ${v.z.toFixed(3)}⟩`; }

function updateUI(){
  const pos=rV(animT), vel=rpV(animT);
  const Tv=tangV(animT), Nv=normV(animT);

  tgt.alt = pos.y*25;
  tgt.spd = vel.length()*8;
  tgt.batt= Math.max(4, 100-(animT/T_MAX)*90);
  // heading: atan2 on XZ plane
  const rawHdg=((Math.atan2(vel.z,vel.x)*180/Math.PI)+360)%360;
  tgt.hdg = rawHdg;
  tgt.cpu = 28+Math.sin(animT*2.4)*18;
  tgt.sig = 73+Math.sin(animT*0.6)*22;
  tgt.kap = isFinite(kappa(animT)) ? kappa(animT) : disp.kap;
  if(playing){ tgt.arc += pos.distanceTo(rV(prevT))*10; }
  prevT=animT;

  // Lerp
  ['alt','spd','batt','hdg','cpu','sig','kap','arc'].forEach(k=>lerp(k));

  // Mission time  H:MM:SS
  const elapsed=(Date.now()-missionStart)/1000;
  const hh=Math.floor(elapsed/3600);
  const mm=String(Math.floor((elapsed%3600)/60)).padStart(2,'0');
  const ss=String(Math.floor(elapsed%60)).padStart(2,'0');
  document.getElementById('mtime').textContent=`${hh}:${mm}:${ss}`;
  document.getElementById('mdist').textContent=(animT*2.5*traj.radius).toFixed(2);
  document.getElementById('mwp').textContent=`${Math.min(12,Math.floor(animT/T_MAX*12))} / 12`;
  document.getElementById('curvature').textContent=disp.kap.toFixed(4);
  document.getElementById('arclen').textContent=disp.arc.toFixed(1);

  // Position coordinates
  document.getElementById('pos-x').textContent=pos.x.toFixed(3);
  document.getElementById('pos-y').textContent=pos.y.toFixed(3);
  document.getElementById('pos-z').textContent=pos.z.toFixed(3);
  document.getElementById('vel-mag').textContent=vel.length().toFixed(3);

  // Vectors
  document.getElementById('vec-t').textContent=fmtVec(Tv);
  document.getElementById('vec-n').textContent=fmtVec(Nv);
  document.getElementById('vec-v').textContent=fmtVec(vel);

  // Equation panel live values
  document.getElementById('eq-kap-val').textContent=disp.kap.toFixed(4);
  document.getElementById('eq-arc-val').textContent=disp.arc.toFixed(1);
  document.getElementById('eq-px').textContent=pos.x.toFixed(3);
  document.getElementById('eq-py').textContent=pos.y.toFixed(3);
  document.getElementById('eq-pz').textContent=pos.z.toFixed(3);
  document.getElementById('eq-vel').textContent=vel.length().toFixed(3);

  // Compass
  document.getElementById('compass-needle').setAttribute('transform',`rotate(${disp.hdg.toFixed(1)},50,50)`);
  document.getElementById('compass-hdg').textContent=`${Math.round(disp.hdg).toString().padStart(3,'0')}°`;

  // Telemetry cells
  document.getElementById('t-alt').innerHTML=`${disp.alt.toFixed(1)}<span class="tu">m</span>`;
  document.getElementById('t-spd').innerHTML=`${disp.spd.toFixed(1)}<span class="tu">m/s</span>`;
  document.getElementById('t-hdg').textContent=`${Math.round(disp.hdg).toString().padStart(3,'0')}°`;
  const gpsQ=Math.sin(animT*0.4)*0.3+0.7;
  const gEl=document.getElementById('t-gps');
  if(gpsQ>0.75){gEl.textContent='LOCK';gEl.style.color='var(--ok)';}
  else if(gpsQ>0.45){gEl.textContent='GOOD';gEl.style.color='var(--accent)';}
  else{gEl.textContent='WEAK';gEl.style.color='var(--warn)';}

  // Battery arc (dasharray=160 for semicircle r≈51)
  const offset=(160*(1-disp.batt/100)).toFixed(1);
  document.getElementById('batt-arc').setAttribute('stroke-dashoffset',offset);
  document.getElementById('batt-pct').textContent=Math.round(disp.batt)+'%';
  document.getElementById('batt-pct').style.fill=disp.batt>30?'#00ff88':disp.batt>15?'#ff6b35':'#ff4444';

  // Meters
  document.getElementById('cpu-pct').textContent=`${Math.round(disp.cpu)}%`;
  document.getElementById('cpu-bar').style.width=`${disp.cpu}%`;
  document.getElementById('sig-pct').textContent=`${Math.round(disp.sig)}%`;
  document.getElementById('sig-bar').style.width=`${disp.sig}%`;

  // Progress
  const pct=(animT/T_MAX*100);
  document.getElementById('prog-fill').style.width=`${pct.toFixed(1)}%`;
  document.getElementById('prog-pct').textContent=`${Math.round(pct)}%`;

  // Chart
  altHistory.push(disp.alt); altHistory.shift();
  altChart.data.datasets[0].data=altHistory.slice();
  altChart.update('none');
}

// ═══════════════════════════════════════════════
// ANIMATION LOOP
// ═══════════════════════════════════════════════
// ═══════════════════════════════════════════════
// CINEMATIC CAMERA INTRO — kicked off the moment the demo video dismisses.
//   Phase 1: Tight close-up of the drone (2.6 s)
//   Phase 2: Slow pull-back / orbit around the drone (2.6 s)
//   Phase 3: High aerial reveal of the entire map (3.4 s)
//   Phase 4: Settle smoothly into the default simulator view (2.0 s)
// ═══════════════════════════════════════════════
function _startCinematicIntro(){
  if (_cinematicActive) return;

  // Lock user input — camera is on rails for the next ~10 s
  controls.enabled = false;

  // Find the drone's current world position; fall back to a sane default
  // if the GLB hasn't quite finished landing in the scene yet.
  const dronePos = new THREE.Vector3();
  try { drone.getWorldPosition(dronePos); } catch(e){ dronePos.set(0, 2, 0); }
  if (!isFinite(dronePos.x) || dronePos.lengthSq() < 0.001) dronePos.set(0, 2, 0);

  _cinematicKeyframes.length = 0;
  _cinematicKeyframes.push(
    // Phase 1 — Drone close-up (slightly above & to the side, looking at it)
    { duration:2600, endPos:new THREE.Vector3(dronePos.x + 0.80, dronePos.y + 0.28, dronePos.z + 0.95), endLook:dronePos.clone() },
    // Phase 2 — Pull-back and orbit so road/trees come into frame
    { duration:2600, endPos:new THREE.Vector3(dronePos.x - 2.40, dronePos.y + 1.30, dronePos.z + 3.60), endLook:dronePos.clone() },
    // Phase 3 — High aerial reveal of the whole forest island + ocean
    { duration:3400, endPos:new THREE.Vector3(3.0, 18.5, 17.0),                                       endLook:new THREE.Vector3(0, 0.5, 0) },
    // Phase 4 — Settle to the default simulator orbit view
    { duration:2000, endPos:new THREE.Vector3(5.5, 4.5, 9.0),                                          endLook:new THREE.Vector3(0, 2.5, 0) }
  );

  _cinematicStartPos.copy(camera.position);
  _cinematicStartLook.copy(controls.target);
  _cinematicPhase = 0;
  _cinematicPhaseStart = performance.now();
  _cinematicActive = true;
}

function _runCinematicCamera(){
  if (_cinematicPhase >= _cinematicKeyframes.length){
    // Final snap onto the last keyframe, hand camera back to OrbitControls,
    // then fade the dashboard in.
    const final = _cinematicKeyframes[_cinematicKeyframes.length - 1];
    camera.position.copy(final.endPos);
    controls.target.copy(final.endLook);
    camera.lookAt(final.endLook);
    controls.update();
    controls.enabled = true;
    _cinematicActive = false;
    document.body.classList.remove('cinematic-mode');
    return;
  }
  const phase   = _cinematicKeyframes[_cinematicPhase];
  const elapsed = performance.now() - _cinematicPhaseStart;
  const t       = Math.min(1, elapsed / phase.duration);
  // Smooth ease-in-out — no robotic linear motion
  const eased   = t < 0.5 ? 2*t*t : 1 - 2*(1 - t)*(1 - t);

  camera.position.lerpVectors(_cinematicStartPos, phase.endPos, eased);
  _cinematicTempLook.lerpVectors(_cinematicStartLook, phase.endLook, eased);
  camera.lookAt(_cinematicTempLook);

  if (t >= 1){
    _cinematicStartPos.copy(phase.endPos);
    _cinematicStartLook.copy(phase.endLook);
    _cinematicPhase++;
    _cinematicPhaseStart = performance.now();
  }
}

// ═══════════════════════════════════════════════
// GAME MODE — manual pilot controls + minimap spawn marker
//   • Press 🎮 GAME MODE to enter; sidebars hide, drone becomes player-controlled
//   • WASD = horizontal · Space/Shift = up/down · Q/E = yaw
//   • Click the minimap to set a spawn marker; drone teleports there on Spawn/Respawn
//   • Esc exits game mode and resumes trajectory simulation
// ═══════════════════════════════════════════════
const game = {
  enabled: false,
  spawn: null,                                 // THREE.Vector3 of spawn marker (world space)
  vel: new THREE.Vector3(),
  maxSpeed: 0.14,                              // top speed (units/frame) — responsive but controllable
  accel: 0.020,                                // acceleration per frame — snappy throttle response
  damp: 0.90,                                  // velocity retention when no key (higher = more glide)
  yawSpeed: 0.045,                             // turn rate (rad/frame)
  keys: Object.create(null),
  // Mission state
  autoFlight: false,                           // true while the drone is auto-flying the road
  missionActive: false,                        // true between START → mission end
  countdownActive: false                       // true while 3-2-1 overlay is running
};

// Camera mode: 'orbit' (free), 'tpp' (third-person chase), 'fpp' (first-person nose-cam)
let cameraMode = 'orbit';
function setCameraMode(mode){
  if (!['orbit','tpp','fpp'].includes(mode)) return;
  cameraMode = mode;
  document.querySelectorAll('.gh-cam-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.cam === mode);
  });
  // OrbitControls only run in orbit mode — disable elsewhere so we don't fight the camera
  if (typeof controls !== 'undefined'){
    controls.enabled = (mode === 'orbit');
  }
  // Engage/release mouse-look. requestPointerLock only succeeds inside a user
  // gesture (e.g. clicking the TPP/FPP button) — harmless otherwise.
  const cv = _gameCanvas && _gameCanvas();
  if (mode === 'orbit'){
    if (document.pointerLockElement) document.exitPointerLock();
  } else if (game.enabled && cv && cv.requestPointerLock){
    try { cv.requestPointerLock(); } catch(e){ /* needs a click first */ }
  }
}
window.setCameraMode = setCameraMode;
const _tppCamPos  = new THREE.Vector3();
const _tppLookAt  = new THREE.Vector3();
const _fppCamPos  = new THREE.Vector3();
const _fppLookAt  = new THREE.Vector3();

function _applyCameraMode(){
  if (cameraMode === 'orbit') return;
  const dp = drone.position;
  if (cameraMode === 'tpp'){
    // Third-person: camera trails 3.8m behind, 1.6m above, looks ahead.
    // Mouse pitch raises/lowers both the camera height and the look target.
    const back    = 3.8;
    const pitchCamLift = -Math.sin(_camPitch) * 2.2;   // look down → camera rises a touch
    const tgtX    = dp.x - Math.sin(_droneYaw) * back;
    const tgtZ    = dp.z - Math.cos(_droneYaw) * back;
    const tgtY    = dp.y + 1.6 + pitchCamLift;
    _tppCamPos.set(tgtX, tgtY, tgtZ);
    camera.position.lerp(_tppCamPos, 0.12);
    // Look ahead of drone; pitch tilts the target up/down
    const lookFwd  = 2.5;
    const lookLift = Math.tan(_camPitch) * lookFwd;
    _tppLookAt.set(
      dp.x + Math.sin(_droneYaw) * lookFwd,
      dp.y - 0.10 + lookLift,
      dp.z + Math.cos(_droneYaw) * lookFwd
    );
    camera.lookAt(_tppLookAt);
  } else if (cameraMode === 'fpp'){
    // First-person: mounted at nose, looks far ahead along flight direction.
    const fwd  = 0.22;
    const noseX = dp.x + Math.sin(_droneYaw) * fwd;
    const noseZ = dp.z + Math.cos(_droneYaw) * fwd;
    const noseY = dp.y + 0.08;
    _fppCamPos.set(noseX, noseY, noseZ);
    camera.position.lerp(_fppCamPos, 0.28);   // tighter lerp = snappier FPP feel
    const lookDist = 12;
    const lookLift = Math.tan(_camPitch) * lookDist;
    _fppLookAt.set(
      dp.x + Math.sin(_droneYaw) * lookDist,
      dp.y - 0.12 + lookLift,
      dp.z + Math.cos(_droneYaw) * lookDist
    );
    camera.lookAt(_fppLookAt);
  }
}

// ── 3-2-1-GO COUNTDOWN ─────────────────────────────
function showCountdown(from, onDone){
  const overlay = document.getElementById('mission-countdown');
  const numEl   = document.getElementById('mc-number');
  if (!overlay || !numEl){ if (onDone) onDone(); return; }
  game.countdownActive = true;
  overlay.classList.add('open');
  let count = from;
  function step(){
    if (!game.countdownActive){          // canceled (e.g. user exited)
      overlay.classList.remove('open');
      return;
    }
    if (count > 0){
      numEl.dataset.kind = 'num';
      numEl.textContent = String(count);
      numEl.style.animation = 'none'; void numEl.offsetWidth;
      numEl.style.animation = 'mcPop 1s cubic-bezier(.22,.61,.36,1)';
      count--;
      setTimeout(step, 1000);
    } else {
      numEl.dataset.kind = 'go';
      numEl.textContent = 'GO!';
      numEl.style.animation = 'none'; void numEl.offsetWidth;
      numEl.style.animation = 'mcGo 1.2s cubic-bezier(.22,.61,.36,1)';
      setTimeout(() => {
        overlay.classList.remove('open');
        game.countdownActive = false;
        if (onDone) onDone();
      }, 900);
    }
  }
  step();
}
function cancelCountdown(){
  game.countdownActive = false;
  const overlay = document.getElementById('mission-countdown');
  if (overlay) overlay.classList.remove('open');
}

// ═══════════════════════════════════════════════
// CHECKPOINT SYSTEM
// ═══════════════════════════════════════════════
const _checkpointMeshes  = [];   // THREE.Mesh rings in the world
const _checkpointPassed  = [];   // bool flags
const _CP_RADIUS         = 1.05; // detection radius (units)
const _CP_RING_SIZE      = 0.85; // visual ring radius
let   _cpTotal           = 0;
let   _cpCollected       = 0;
let   _missionStartTime  = 0;
let   _missionSpeedSum   = 0;
let   _missionSpeedCount = 0;

function _buildCheckpoints(){
  // Remove old checkpoint meshes
  _checkpointMeshes.forEach(m => { scene.remove(m); m.geometry.dispose(); m.material.dispose(); });
  _checkpointMeshes.length = 0;
  _checkpointPassed.length = 0;

  // Place checkpoints at every other road waypoint (skipping start + end)
  const wps = TrajectoryAPI._roadWaypoints;
  if (!wps || !wps.length) return;
  const step = 2; // every 2nd waypoint
  for (let i = step; i < wps.length - step; i += step){
    const wp = wps[i];
    // Outer glow ring
    const ringGeo  = new THREE.TorusGeometry(_CP_RING_SIZE, 0.045, 12, 64);
    const ringMat  = new THREE.MeshBasicMaterial({
      color: 0xff7733, transparent: true, opacity: 0.82,
      depthWrite: false, blending: THREE.AdditiveBlending
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.set(wp.x, wp.y + 0.1, wp.z);
    ring.rotation.x = Math.PI / 2;  // lay flat — drone flies through it
    ring.renderOrder = 5;
    scene.add(ring);
    _checkpointMeshes.push(ring);
    _checkpointPassed.push(false);

    // Inner fill disc (faint)
    const discGeo = new THREE.CircleGeometry(_CP_RING_SIZE * 0.85, 48);
    const discMat = new THREE.MeshBasicMaterial({
      color: 0xff9944, transparent: true, opacity: 0.08,
      depthWrite: false, side: THREE.DoubleSide
    });
    const disc = new THREE.Mesh(discGeo, discMat);
    disc.position.copy(ring.position);
    disc.rotation.x = ring.rotation.x;
    disc.renderOrder = 4;
    scene.add(disc);
    ring.userData.disc = disc;
    ring.userData.waypointIndex = i;
  }
  _cpTotal     = _checkpointMeshes.length;
  _cpCollected = 0;
  _updateCPHUD();
}

function _animateCheckpoints(){
  const now = Date.now() * 0.001;
  _checkpointMeshes.forEach((ring, idx) => {
    if (_checkpointPassed[idx]){
      // Passed: fade to green
      ring.material.color.setHex(0x00ff88);
      ring.material.opacity = Math.max(0, ring.material.opacity - 0.006);
      if (ring.userData.disc) ring.userData.disc.material.opacity = Math.max(0, ring.userData.disc.material.opacity - 0.004);
    } else {
      // Pending: pulse orange/amber
      const pulse = 0.65 + Math.sin(now * 3.5 + idx * 1.2) * 0.25;
      ring.material.opacity = pulse;
      ring.rotation.z += 0.012;  // slow spin around vertical axis
    }
  });
}

function _checkCheckpoints(){
  if (!game.missionActive) return;
  const dp = drone.position;
  _checkpointMeshes.forEach((ring, idx) => {
    if (_checkpointPassed[idx]) return;
    const dx = dp.x - ring.position.x;
    const dy = dp.y - ring.position.y;
    const dz = dp.z - ring.position.z;
    const dist = Math.sqrt(dx*dx + dy*dy + dz*dz);
    if (dist < _CP_RADIUS){
      _checkpointPassed[idx] = true;
      _cpCollected++;
      _updateCPHUD();
      _flashCheckpoint(ring);
    }
  });
  // MANUAL mission completes when the player has flown through every checkpoint
  if (_cpTotal > 0 && _cpCollected >= _cpTotal && game.missionActive){
    game.missionActive = false;
    _showMissionComplete();
    const pgBtn = document.getElementById('btn-play-game');
    if (pgBtn) pgBtn.classList.remove('active');
  }
}

function _flashCheckpoint(ring){
  // Brief scale+opacity flash
  let frames = 0;
  const flash = () => {
    frames++;
    const s = 1 + Math.sin(frames * 0.35) * 0.35;
    ring.scale.setScalar(s);
    ring.material.color.setHex(0x00ff88);
    ring.material.opacity = 0.95 - frames * 0.03;
    if (frames < 30) requestAnimationFrame(flash);
    else { ring.scale.setScalar(1); }
  };
  requestAnimationFrame(flash);
}

function _updateCPHUD(){
  const el = document.getElementById('gh-cp');
  if (el) el.textContent = _cpCollected + '/' + _cpTotal;
}

function _updateMissionTimer(){
  if (!game.missionActive || !_missionStartTime) return;
  const elapsed = Math.floor((Date.now() - _missionStartTime) / 1000);
  const mm = Math.floor(elapsed / 60);
  const ss = String(elapsed % 60).padStart(2, '0');
  const el = document.getElementById('gh-time');
  if (el) el.textContent = mm + ':' + ss;
}

function _showMissionComplete(){
  const elapsed = Math.floor((Date.now() - _missionStartTime) / 1000);
  const mm = Math.floor(elapsed / 60);
  const ss = String(elapsed % 60).padStart(2, '0');
  const avgSpd = _missionSpeedCount > 0
    ? (_missionSpeedSum / _missionSpeedCount).toFixed(1) : '0.0';
  const pct = _cpTotal > 0 ? _cpCollected / _cpTotal : 1;
  const stars = pct >= 1.0 ? '★★★' : pct >= 0.6 ? '★★☆' : '★☆☆';

  // Persist a personal-best time for a fully-completed run.
  let isRecord = false;
  const meta = TrajectoryAPI.activeMissionMeta;
  if (meta && pct >= 1.0){
    isRecord = _saveBestTime(meta.id, elapsed);
  }

  const el = id => document.getElementById(id);
  if (el('mc-time-val'))   el('mc-time-val').textContent   = (isRecord ? '🏆 ' : '') + mm + ':' + ss;
  if (el('mc-cp-val'))     el('mc-cp-val').textContent     = _cpCollected + '/' + _cpTotal;
  if (el('mc-spd-val'))    el('mc-spd-val').textContent    = avgSpd + ' u/s';
  if (el('mc-rating-val')) el('mc-rating-val').textContent = stars;
  if (el('mc-mission-name') && meta){
    el('mc-mission-name').textContent = meta.subtitle + (isRecord ? '  ·  NEW RECORD!' : '');
  }

  // Release the mouse so the player can click RETRY / EXIT
  if (document.pointerLockElement) document.exitPointerLock();

  setTimeout(() => {
    const ov = document.getElementById('mission-complete');
    if (ov) ov.classList.add('open');
  }, 800);
}
// ═══════════════════════════════════════════════
// MISSION LIBRARY UI  (10 selectable flight tracks)
// ═══════════════════════════════════════════════
const _MISSION_BEST_KEY = 'droneMissionBest_v1';
function _loadBestTimes(){
  try { return JSON.parse(localStorage.getItem(_MISSION_BEST_KEY)) || {}; }
  catch(e){ return {}; }
}
function _saveBestTime(missionId, seconds){
  const all = _loadBestTimes();
  if (all[missionId] == null || seconds < all[missionId]){
    all[missionId] = seconds;
    try { localStorage.setItem(_MISSION_BEST_KEY, JSON.stringify(all)); } catch(e){}
    return true;   // new record
  }
  return false;
}
function _fmtTime(sec){
  if (sec == null) return '—';
  const m = Math.floor(sec / 60), s = String(sec % 60).padStart(2, '0');
  return m + ':' + s;
}
// Checkpoints land on every 2nd waypoint (skipping the first/last step), so we
// can preview the count on each card without building the meshes.
function _missionCpCount(meta){
  const wps = meta.build();
  const step = 2;
  let n = 0;
  for (let i = step; i < wps.length - step; i += step) n++;
  return n;
}
function renderMissionCards(){
  const grid = document.getElementById('ms-grid');
  if (!grid) return;
  const best = _loadBestTimes();
  const active = TrajectoryAPI.activeMission;
  grid.innerHTML = TrajectoryAPI.missions.map((m, i) => {
    const cp   = _missionCpCount(m);
    const dots = Array.from({length:5}, (_, d) =>
      `<i class="${d < m.diff ? 'on' : ''}"></i>`).join('');
    const bt   = best[m.id];
    const bestHtml = bt != null
      ? `<div class="ms-best">★ BEST ${_fmtTime(bt)}</div>`
      : `<div class="ms-best none">○ NOT FLOWN YET</div>`;
    return `
      <div class="ms-tile${i === active ? ' ms-current' : ''}" onclick="beginMission(${i})">
        <span class="ms-num">${String(i+1).padStart(2,'0')}</span>
        <span class="ms-icon">${m.icon}</span>
        <div class="ms-name">${m.name}</div>
        <div class="ms-desc">${m.subtitle}</div>
        <div class="ms-foot">
          <span class="ms-diff">${dots}</span>
          <span class="ms-cp"><b>${cp}</b> CP</span>
        </div>
        ${bestHtml}
        <span class="ms-go"></span>
      </div>`;
  }).join('');
}
function openMissionSelect(){
  // Make sure the game HUD is up so the world is visible behind the picker
  if (!game.enabled) toggleGameMode();
  // Pause any in-flight mission + free the mouse so the player can click a card
  cancelCountdown();
  game.missionActive = false;
  game.autoFlight = false;
  if (document.pointerLockElement) document.exitPointerLock();
  const mcOv = document.getElementById('mission-complete');
  if (mcOv) mcOv.classList.remove('open');
  renderMissionCards();
  const ov = document.getElementById('mission-select');
  if (ov) ov.classList.add('open');
}
function closeMissionSelect(){
  const ov = document.getElementById('mission-select');
  if (ov) ov.classList.remove('open');
}
window.openMissionSelect  = openMissionSelect;
window.closeMissionSelect = closeMissionSelect;

// Update the HUD / overlay labels to match the active mission.
function _applyMissionLabels(){
  const m = TrajectoryAPI.activeMissionMeta;
  if (!m) return;
  const nm = document.getElementById('gh-mission-name');
  if (nm) nm.textContent = m.name.toUpperCase();
  const cs = document.getElementById('mc-subtitle');
  if (cs) cs.textContent = m.name.toUpperCase() + ' · GET READY';
  const ms = document.getElementById('mc-mission-name');
  if (ms) ms.textContent = m.subtitle;
}

// ── BEGIN a specific mission: load its track, then launch ──
function beginMission(idx){
  closeMissionSelect();
  TrajectoryAPI.loadMission(idx);
  // Re-raycast the new waypoints onto the terrain (no-op until the GLB loads).
  if (typeof detectRoadAltitudes === 'function') detectRoadAltitudes();
  TrajectoryAPI.invalidateRoad();
  _applyMissionLabels();
  _launchActiveMission();
}
window.beginMission = beginMission;

function nextMission(){
  const n = TrajectoryAPI.missions.length;
  beginMission((TrajectoryAPI.activeMission + 1) % n);
}
window.nextMission = nextMission;

// ── LAUNCH the active mission: countdown → manual flight ──
function _launchActiveMission(){
  // Close mission-complete if open
  const mcOv = document.getElementById('mission-complete');
  if (mcOv) mcOv.classList.remove('open');

  if (!game.enabled){
    toggleGameMode();   // ensure HUD is up before countdown
  }
  // Switch to road trajectory and reset
  const sel = document.getElementById('pathType');
  if (sel){
    sel.value = 'road_patrol';
    syncCtrls();
  }
  _applyMissionLabels();
  animT = 0;
  playing = false;                       // hold position during countdown
  game.autoFlight = false;
  game.missionActive = false;

  // Rebuild checkpoints (uses latest waypoint Y from detectRoadAltitudes)
  _buildCheckpoints();

  // Place drone at the start of the road and orient down-road
  try {
    const startPos = rV(0);
    drone.position.copy(startPos);
    game.spawn = startPos.clone();        // ↺ Respawn returns to road start
    const ahead = rV(0.05);
    _droneYaw = Math.atan2(ahead.x - startPos.x, ahead.z - startPos.z);
    drone.rotation.y = _droneYaw;
    // Aim camera at start of road
    if (typeof controls !== 'undefined'){
      controls.target.copy(startPos);
      controls.update();
    }
  } catch(e){ /* fallback handled by rMathV */ }

  // Update play-game button state
  const pgBtn = document.getElementById('btn-play-game');
  if (pgBtn) pgBtn.classList.add('active');

  // Default to TPP chase-cam for the kick-off (best for manual piloting)
  if (cameraMode === 'orbit') setCameraMode('tpp');

  // Reset mission stats + velocity so the drone starts at rest
  _missionSpeedSum   = 0;
  _missionSpeedCount = 0;
  game.vel.set(0, 0, 0);
  game.keys = Object.create(null);
  _camPitch = 0;   // start with a level view

  // Countdown → hand control to the PLAYER (manual flight)
  showCountdown(3, () => {
    playing            = false;   // not used in manual mode
    game.autoFlight    = false;   // ← MANUAL: player pilots with WASD/Space/Shift/Q-E
    game.missionActive = true;
    _missionStartTime  = Date.now();
    game.vel.set(0, 0, 0);
  });
}
// Back-compat alias: the old entry point now opens the mission picker.
function startRoadMission(){ openMissionSelect(); }
window.startRoadMission     = startRoadMission;
window._launchActiveMission = _launchActiveMission;

function retryMission(){
  const ov = document.getElementById('mission-complete');
  if (ov) ov.classList.remove('open');
  _launchActiveMission();   // replay the currently-loaded mission
}
function exitToSim(){
  const ov = document.getElementById('mission-complete');
  if (ov) ov.classList.remove('open');
  if (game.enabled) toggleGameMode();
  // Restore play-game button
  const pgBtn = document.getElementById('btn-play-game');
  if (pgBtn) pgBtn.classList.remove('active');
}
window.retryMission = retryMission;
window.exitToSim    = exitToSim;

const _WORLD_HALF = 11;                        // world extent (±) for the minimap projection
const _GAME_FLOOR = WORLD_GROUND_Y + 0.35;     // absolute fallback floor (over ocean / no terrain)
const _GAME_CEIL  = WORLD_GROUND_Y + 20;       // absolute sky ceiling — generous so high missions never clip

// ═══════════════════════════════════════════════
// TERRAIN COLLISION — keep the drone ABOVE the ground everywhere.
// The forest has hills, so a flat floor isn't enough. Each frame we raycast
// straight down at the drone's X,Z and clamp its altitude to the real surface.
// ═══════════════════════════════════════════════
const _GROUND_CLEARANCE = 0.55;                // min metres the drone keeps above any surface
const _MAX_AGL          = 12.0;                // max metres Above-Ground-Level the player may climb (covers every mission's rings)
const _terrainRay       = new THREE.Raycaster();
_terrainRay.far         = 400;
const _DOWN             = new THREE.Vector3(0, -1, 0);
const _rayOrigin        = new THREE.Vector3();
let   _terrainMeshes    = [];                  // cached mesh list for fast raycasts

function _rebuildTerrainMeshes(){
  _terrainMeshes = [];
  if (forestModel) forestModel.traverse(c => { if (c.isMesh) _terrainMeshes.push(c); });
  // include the procedural fallback ground/trees if the GLB failed
  if (typeof forestWorld !== 'undefined' && forestWorld){
    forestWorld.traverse(c => { if (c.isMesh && _terrainMeshes.indexOf(c) === -1) _terrainMeshes.push(c); });
  }
  console.log('[Collision] terrain mesh cache: ' + _terrainMeshes.length + ' meshes');
}

// Highest surface directly below (x,z). Falls back to flat ground if nothing is hit.
function terrainHeightAt(x, z){
  if (!_terrainMeshes.length) return WORLD_GROUND_Y;
  _rayOrigin.set(x, 150, z);
  _terrainRay.set(_rayOrigin, _DOWN);
  const hits = _terrainRay.intersectObjects(_terrainMeshes, true);
  return hits.length ? hits[0].point.y : WORLD_GROUND_Y;
}

// Clamp the drone's Y between (surface + clearance) and (surface + max AGL).
// Cancels vertical velocity at the limits so it doesn't fight the clamp.
function _groundClampY(){
  const surfY = terrainHeightAt(drone.position.x, drone.position.z);
  const minY  = Math.max(surfY + _GROUND_CLEARANCE, _GAME_FLOOR);
  const maxY  = Math.min(surfY + _MAX_AGL, _GAME_CEIL);
  if (drone.position.y < minY){ drone.position.y = minY; if (game.vel.y < 0) game.vel.y = 0; }
  if (drone.position.y > maxY){ drone.position.y = maxY; if (game.vel.y > 0) game.vel.y = 0; }
}

addEventListener('keydown', e => {
  if (!game.enabled) return;
  if (e.key === 'Escape'){ toggleGameMode(); return; }
  // Avoid hijacking typing in modal inputs
  const tag = (e.target && e.target.tagName) || '';
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  game.keys[e.key.toLowerCase()] = true;
  if ([' ','arrowup','arrowdown','arrowleft','arrowright','w','a','s','d'].includes(e.key.toLowerCase())){
    e.preventDefault();
  }
});
addEventListener('keyup', e => {
  if (!game.enabled) return;
  game.keys[e.key.toLowerCase()] = false;
});
addEventListener('blur', () => { game.keys = Object.create(null); });

// ═══════════════════════════════════════════════
// MOUSE LOOK — move mouse to aim the view (TPP / FPP only)
//   • Click the 3D scene to capture the cursor (pointer lock)
//   • Mouse X → yaw the drone left/right
//   • Mouse Y → pitch the camera up/down
//   • Click again / ESC releases the cursor
// ═══════════════════════════════════════════════
let _camPitch = 0;                       // radians; + looks up, − looks down
const _MOUSE_SENS = 0.0024;              // look sensitivity
const _PITCH_MIN  = -0.95, _PITCH_MAX = 0.95;

function _gameCanvas(){ return renderer && renderer.domElement; }

// Click the scene → lock the pointer so the mouse can free-look (TPP/FPP only)
(function _bindPointerLock(){
  const cv = _gameCanvas();
  if (!cv){ setTimeout(_bindPointerLock, 200); return; }   // retry until renderer canvas exists
  cv.addEventListener('click', () => {
    if (game.enabled && cameraMode !== 'orbit' && cv.requestPointerLock){
      cv.requestPointerLock();
    }
  });
})();

// Mouse movement → yaw + pitch (only while pointer is locked to our canvas)
addEventListener('mousemove', e => {
  if (!game.enabled || cameraMode === 'orbit') return;
  const cv = _gameCanvas();
  if (document.pointerLockElement !== cv) return;
  // Mouse right (movementX>0) → turn right (decrease yaw); mouse up → look up
  _droneYaw -= e.movementX * _MOUSE_SENS;
  _camPitch -= e.movementY * _MOUSE_SENS;
  _camPitch  = Math.max(_PITCH_MIN, Math.min(_PITCH_MAX, _camPitch));
});

// ═══════════════════════════════════════════════
// TOUCH CONTROLS — make the game playable on phones/tablets (no keyboard).
//   • On-screen buttons drive the same game.keys[] the keyboard uses
//   • One-finger drag on the 3D scene = look around (yaw + pitch)
// ═══════════════════════════════════════════════
const _IS_TOUCH = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);
if (_IS_TOUCH) document.body.classList.add('is-touch');

(function _bindTouchButtons(){
  const tc = document.getElementById('touch-controls');
  if (!tc) return;
  tc.querySelectorAll('.tc-btn').forEach(btn => {
    const key = btn.getAttribute('data-key');
    const press   = e => { e.preventDefault(); if(key) game.keys[key] = true;  btn.classList.add('held'); };
    const release = e => { e.preventDefault(); if(key) game.keys[key] = false; btn.classList.remove('held'); };
    btn.addEventListener('touchstart', press,   { passive:false });
    btn.addEventListener('touchend',   release, { passive:false });
    btn.addEventListener('touchcancel',release, { passive:false });
  });
})();

// One-finger drag anywhere (except on a control button) → look (TPP/FPP).
// Listens on the document so it works regardless of what's stacked over the
// 3D canvas — no pointer-lock needed (mobile doesn't support it well anyway).
(function _bindTouchLook(){
  let lastX = 0, lastY = 0, lookId = null;
  const onButton = el => !!(el && el.closest && el.closest('.tc-btn,.tc-act,.gh-cam-btn,.gh-mm,button'));
  document.addEventListener('touchstart', e => {
    if (!game.enabled || cameraMode === 'orbit') return;
    const t = e.changedTouches[0];
    if (onButton(t.target)) return;               // let buttons handle their own touch
    lookId = t.identifier; lastX = t.clientX; lastY = t.clientY;
  }, { passive:true });
  document.addEventListener('touchmove', e => {
    if (lookId === null || !game.enabled || cameraMode === 'orbit') return;
    let t = null;
    for (const ct of e.changedTouches){ if (ct.identifier === lookId){ t = ct; break; } }
    if (!t) return;
    const dx = t.clientX - lastX, dy = t.clientY - lastY;
    lastX = t.clientX; lastY = t.clientY;
    _droneYaw -= dx * _MOUSE_SENS * 1.6;
    _camPitch -= dy * _MOUSE_SENS * 1.6;
    _camPitch  = Math.max(_PITCH_MIN, Math.min(_PITCH_MAX, _camPitch));
    e.preventDefault();
  }, { passive:false });
  const end = e => {
    for (const ct of e.changedTouches){ if (ct.identifier === lookId){ lookId = null; break; } }
  };
  document.addEventListener('touchend',    end);
  document.addEventListener('touchcancel', end);
})();

function _gameStep(){
  const k = game.keys;
  // Yaw input
  if (k['q'] || k['arrowleft'])  _droneYaw += game.yawSpeed;
  if (k['e'] || k['arrowright']) _droneYaw -= game.yawSpeed;

  // Forward/right vectors in world XZ — yaw 0 → looking down +Z.
  // Screen-right = forward × up = (-cos yaw, sin yaw) so D strafes right, A strafes left.
  const sy = Math.sin(_droneYaw), cy = Math.cos(_droneYaw);
  const fwdX = sy,  fwdZ = cy;
  const rgtX = -cy, rgtZ = sy;

  // Build desired acceleration
  let ax = 0, ay = 0, az = 0;
  if (k['w'] || k['arrowup'])   { ax += fwdX; az += fwdZ; }
  if (k['s'] || k['arrowdown']) { ax -= fwdX; az -= fwdZ; }
  if (k['a']) { ax -= rgtX; az -= rgtZ; }   // strafe left
  if (k['d']) { ax += rgtX; az += rgtZ; }   // strafe right
  if (k[' '] || k['space']) ay += 1;
  if (k['shift'])           ay -= 1;

  const mag = Math.hypot(ax, ay, az);
  if (mag > 0){
    ax = ax/mag * game.accel;
    ay = ay/mag * game.accel;
    az = az/mag * game.accel;
    game.vel.x += ax; game.vel.y += ay; game.vel.z += az;
  } else {
    // Idle → drift to rest
    game.vel.multiplyScalar(game.damp);
  }
  // Clamp to max speed
  const sp = game.vel.length();
  if (sp > game.maxSpeed) game.vel.multiplyScalar(game.maxSpeed / sp);

  drone.position.add(game.vel);

  // Clamp to world bounds (X/Z), then enforce the real terrain floor (Y)
  drone.position.x = Math.max(-_WORLD_HALF, Math.min(_WORLD_HALF, drone.position.x));
  drone.position.z = Math.max(-_WORLD_HALF, Math.min(_WORLD_HALF, drone.position.z));
  _groundClampY();                          // ← raycast terrain: never go underground

  drone.rotation.y = _droneYaw;
}

function _renderMinimap(){
  const cv = document.getElementById('gm-map');
  if (!cv) return;
  const ctx = cv.getContext('2d');
  const w = cv.width, h = cv.height;
  // BG
  ctx.fillStyle = 'rgba(2,8,20,0.92)';
  ctx.fillRect(0,0,w,h);
  // Grid
  ctx.strokeStyle = 'rgba(0,212,255,0.16)';
  ctx.lineWidth = 1;
  for (let i = 1; i < 10; i++){
    const v = (i/10);
    ctx.beginPath(); ctx.moveTo(v*w, 0); ctx.lineTo(v*w, h); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, v*h); ctx.lineTo(w, v*h); ctx.stroke();
  }
  // Cardinal compass marks
  ctx.fillStyle = 'rgba(0,212,255,0.65)';
  ctx.font = 'bold 9px Orbitron, monospace';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('N', w/2, 9); ctx.fillText('S', w/2, h-9);
  ctx.fillText('W', 9, h/2); ctx.fillText('E', w-9, h/2);
  // World → canvas
  const wx = x => ((x + _WORLD_HALF) / (2*_WORLD_HALF)) * w;
  const wz = z => ((z + _WORLD_HALF) / (2*_WORLD_HALF)) * h;
  // Road path — sample the road_patrol curve and draw it as the mission line
  try {
    const def = TrajectoryAPI.get('road_patrol');
    if (def && def.fn){
      const TMAX_R = (def.tMaxFn ? def.tMaxFn(1) : 2*Math.PI);
      ctx.strokeStyle = 'rgba(255,107,53,0.85)';
      ctx.lineWidth = 2.2;
      ctx.shadowColor = 'rgba(255,107,53,0.6)';
      ctx.shadowBlur = 6;
      ctx.beginPath();
      for (let i = 0; i <= 80; i++){
        const tt = (i/80) * TMAX_R;
        const p  = def.fn(tt, TMAX_R, {R:1, H:2, turns:1});
        const px = ((p.x + _WORLD_HALF) / (2*_WORLD_HALF)) * w;
        const py = ((p.z + _WORLD_HALF) / (2*_WORLD_HALF)) * h;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.shadowBlur = 0;
    }
  } catch(e){ /* ignore — minimap stays usable */ }
  // Checkpoint rings on minimap
  _checkpointMeshes.forEach((ring, idx) => {
    const cx2 = wx(ring.position.x), cy2 = wz(ring.position.z);
    if (_checkpointPassed[idx]){
      ctx.strokeStyle = 'rgba(0,255,136,0.6)';
      ctx.fillStyle   = 'rgba(0,255,136,0.18)';
    } else {
      ctx.strokeStyle = 'rgba(255,120,50,0.9)';
      ctx.fillStyle   = 'rgba(255,120,50,0.15)';
    }
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(cx2, cy2, 5.5, 0, Math.PI*2);
    ctx.fill(); ctx.stroke();
  });
  // Spawn marker
  if (game.spawn){
    const mx = wx(game.spawn.x), my = wz(game.spawn.z);
    ctx.strokeStyle = '#ff6b35';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(mx, my, 9, 0, Math.PI*2); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(mx-13, my); ctx.lineTo(mx+13, my);
    ctx.moveTo(mx, my-13); ctx.lineTo(mx, my+13);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,107,53,0.25)';
    ctx.beginPath(); ctx.arc(mx, my, 4, 0, Math.PI*2); ctx.fill();
  }
  // Drone
  const dx = wx(drone.position.x), dy = wz(drone.position.z);
  // Vision cone
  const fov = Math.PI / 3;
  const reach = 26;
  ctx.fillStyle = 'rgba(0,255,136,0.10)';
  ctx.beginPath();
  ctx.moveTo(dx, dy);
  ctx.arc(dx, dy, reach, Math.PI/2 - _droneYaw - fov/2, Math.PI/2 - _droneYaw + fov/2);
  ctx.closePath();
  ctx.fill();
  // Heading line
  const dirX = dx + Math.sin(_droneYaw) * 16;
  const dirY = dy + Math.cos(_droneYaw) * 16;
  ctx.strokeStyle = '#00ff88';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(dx, dy); ctx.lineTo(dirX, dirY); ctx.stroke();
  // Drone dot
  ctx.fillStyle = '#00ff88';
  ctx.beginPath(); ctx.arc(dx, dy, 4.5, 0, Math.PI*2); ctx.fill();
  ctx.strokeStyle = 'rgba(0,255,136,0.7)';
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(dx, dy, 9, 0, Math.PI*2); ctx.stroke();
}

function _bindMinimapClick(){
  const cv = document.getElementById('gm-map');
  if (!cv || cv._gmBound) return;
  cv._gmBound = true;
  cv.addEventListener('click', e => {
    if (!game.enabled) return;
    const r = cv.getBoundingClientRect();
    const cx = e.clientX - r.left;
    const cy = e.clientY - r.top;
    const wx = (cx / r.width)  * 2*_WORLD_HALF - _WORLD_HALF;
    const wz = (cy / r.height) * 2*_WORLD_HALF - _WORLD_HALF;
    // Spawn 2 m above the real terrain surface at the clicked point — never underground
    const surf = terrainHeightAt(wx, wz);
    game.spawn = new THREE.Vector3(wx, surf + 2.0, wz);
    // Teleport instantly so the click feels responsive
    drone.position.copy(game.spawn);
    game.vel.set(0,0,0);
  });
}

function spawnAtMarker(){
  if (!game.spawn){
    // Default spawn at world center, 2 m above terrain
    const surf = terrainHeightAt(0, 0);
    game.spawn = new THREE.Vector3(0, surf + 2.0, 0);
  } else {
    // Re-validate stored spawn against terrain in case it drifted underground
    const surf = terrainHeightAt(game.spawn.x, game.spawn.z);
    game.spawn.y = Math.max(game.spawn.y, surf + _GROUND_CLEARANCE + 0.2);
  }
  drone.position.copy(game.spawn);
  game.vel.set(0,0,0);
}
// ── Immersive landscape: when a phone enters the simulator, go fullscreen and
//    lock to landscape (like a native game). Where the browser refuses (e.g.
//    iOS Safari has no orientation lock), the #rotate-hint overlay asks the
//    player to turn the device — handled purely in CSS (portrait + coarse).
function _enterImmersiveLandscape(){
  if (!(QUALITY && QUALITY.mobile)) return;
  try {
    const el  = document.documentElement;
    const req = el.requestFullscreen || el.webkitRequestFullscreen || el.msRequestFullscreen;
    const lock = () => { try { if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(()=>{}); } catch(e){} };
    if (req){ const p = req.call(el); if (p && p.then) p.then(lock).catch(lock); else lock(); }
    else lock();
  } catch(e){ /* rotate-hint overlay covers any unsupported device */ }
}
function _exitImmersive(){
  if (!(QUALITY && QUALITY.mobile)) return;
  try { if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock(); } catch(e){}
  try { if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(()=>{}); } catch(e){}
}

function toggleGameMode(){
  game.enabled = !game.enabled;
  document.body.classList.toggle('game-mode', game.enabled);
  const hud = document.getElementById('game-hud');
  if (hud) hud.classList.toggle('open', game.enabled);
  const btn = document.getElementById('btn-game');
  if (btn){
    btn.classList.toggle('active', game.enabled);
    btn.textContent = game.enabled ? '🎮 EXIT GAME' : '🎮 GAME MODE';
  }
  if (game.enabled){
    playing = false;
    const pb = document.getElementById('btn-play');
    if (pb){ pb.textContent = '▶ PLAY'; pb.classList.remove('active'); }
    _bindMinimapClick();
    spawnAtMarker();
    setCameraMode('orbit');                  // default to orbit until user picks TPP/FPP or hits START
    if (typeof controls !== 'undefined') controls.target.copy(drone.position);
    _enterImmersiveLandscape();              // phones → fullscreen + landscape
  } else {
    // Exit cleanly: cancel countdown, stop auto-flight, restore orbit
    _exitImmersive();                        // release fullscreen + orientation lock
    cancelCountdown();
    game.keys = Object.create(null);
    game.vel.set(0,0,0);
    game.autoFlight = false;
    game.missionActive = false;
    _camPitch = 0;
    if (document.pointerLockElement) document.exitPointerLock();
    setCameraMode('orbit');
    if (tubeA) tubeA.visible = tubeB.visible = tubeC.visible = true;
  }
}
window.toggleGameMode = toggleGameMode;
window.spawnAtMarker  = spawnAtMarker;

function animate(){
  requestAnimationFrame(animate);
  // Skip all per-frame work while the loader / demo video is on top —
  // returns the GPU+CPU budget to the video decoder so it can play smoothly.
  // The RAF tick keeps scheduling so resuming is instant.
  if (!_renderActive) return;

  // ── GAME MODE branch: either auto-fly the road, or player drives manually ──
  if (game.enabled){
    let _pos;
    let _speedMps = 0;
    if (game.autoFlight){
      // Auto-fly the road trajectory (worldSpace true → no FLIGHT_ZONE scaling)
      if (playing){
        animT += BASE_SPD * traj.speed;
        if (animT >= T_MAX){
          animT = T_MAX;
          playing = false;
          if (game.missionActive){
            game.missionActive = false;
            _showMissionComplete();
            // Restore play-game button state after mission ends
            const pgBtn = document.getElementById('btn-play-game');
            if (pgBtn) pgBtn.classList.remove('active');
          }
        }
      }
      _pos = rV(animT);
      const _ahead = rV(Math.min(T_MAX, animT + 0.04));
      drone.position.copy(_pos);
      // Orient drone smoothly toward the next road point
      const _tgtY = Math.atan2(_ahead.x - _pos.x, _ahead.z - _pos.z);
      let _dy = _tgtY - _droneYaw;
      while (_dy >  Math.PI) _dy -= 2 * Math.PI;
      while (_dy < -Math.PI) _dy += 2 * Math.PI;
      _droneYaw += _dy * 0.10;
      drone.rotation.y = _droneYaw;
      // Ground speed for HUD + mission stats accumulator
      _speedMps = (BASE_SPD * traj.speed) * 60 * 0.6;
      if (game.missionActive){
        _missionSpeedSum   += _speedMps;
        _missionSpeedCount += 1;
      }
    } else {
      // Manual WASD pilot
      _gameStep();
      _pos = drone.position;
      _speedMps = game.vel.length() * 60;
      // Accumulate speed for the end-of-mission average stat
      if (game.missionActive){
        _missionSpeedSum   += _speedMps;
        _missionSpeedCount += 1;
      }
    }

    // Check checkpoint collisions every frame during the mission
    _checkCheckpoints();
    // Animate checkpoint rings (pulse + spin)
    _animateCheckpoints();
    // Update mission timer in the mission bar
    _updateMissionTimer();

    // Hover physics + visual effects
    const _ht = Date.now() * 0.001;
    // When auto-flying apply gentle banking for realism
    drone.rotation.x = game.autoFlight ? Math.sin(_ht * 0.9) * 0.04 : Math.sin(_ht * 1.25) * 0.024;
    drone.rotation.z = game.autoFlight ? Math.sin(_ht * 1.1) * 0.03 : Math.sin(_ht * 1.67) * 0.018;
    propGroups.forEach((pg, i) => { pg.rotation.y += (game.autoFlight ? 0.72 : 0.58) * (i % 2 === 0 ? 1 : -1); });
    const _bp = 0.06 + Math.sin(Date.now() * 0.007) * 0.03;
    _shimmerMats.forEach(m => { m.opacity = _bp; });
    const _beaconPulse = 0.82 + Math.sin(Date.now() * 0.005) * 0.1;
    droneBeacon.scale.setScalar(_beaconPulse);
    droneBeaconMat.opacity = 0.58 + Math.sin(Date.now() * 0.006) * 0.14;
    droneLight.position.copy(_pos);
    droneLight.color.setHex(0xfff4e0);
    droneLight.intensity = 1.8;
    droneLight.distance  = 2.2;
    // Hide trajectory tubes + arrows during game mode (checkpoint rings guide the route)
    if (tubeA) tubeA.visible = tubeB.visible = tubeC.visible = false;
    arrT.visible = arrN.visible = arrV.visible = false;
    trailLine.visible = false;

    // Camera: orbit / third-person / first-person
    if (cameraMode === 'orbit'){
      if (typeof controls !== 'undefined'){
        controls.target.lerp(drone.position, 0.12);
        controls.update();
      }
    } else {
      _applyCameraMode();
    }

    // HUD live readouts
    const elAlt = document.getElementById('gh-alt');  if (elAlt) elAlt.textContent = (_pos.y - WORLD_GROUND_Y).toFixed(2);
    const elSpd = document.getElementById('gh-spd');  if (elSpd) elSpd.textContent = _speedMps.toFixed(1);
    const elX   = document.getElementById('gh-x');    if (elX)   elX.textContent   = _pos.x.toFixed(2);
    const elZ   = document.getElementById('gh-z');    if (elZ)   elZ.textContent   = _pos.z.toFixed(2);
    const elYaw = document.getElementById('gh-yaw');  if (elYaw) elYaw.textContent = (((_droneYaw * 180/Math.PI) % 360 + 360) % 360).toFixed(0) + '°';
    _renderMinimap();
    renderer.render(scene, camera);
    return;
  }

  // Restore trajectory visuals when leaving game mode
  if (tubeA && !tubeA.visible){ tubeA.visible = tubeB.visible = tubeC.visible = true; }

  if(playing){
    animT+=BASE_SPD*traj.speed;
    if(animT>T_MAX){ animT=0; trailPts=[]; tgt.arc=0; disp.arc=0; missionStart=Date.now(); }
  }
  const pos=rV(animT);

  // ── DRONE position ──────────────────────────
  drone.position.copy(pos);

  // Orient drone to face direction of travel (smooth yaw lerp)
  const _vDir = rpV(animT);
  if (_vDir.length() > 0.001) {
    const _tgtY = Math.atan2(_vDir.x, _vDir.z);
    let _dy = _tgtY - _droneYaw;
    // Normalise to [-PI, PI]
    while (_dy >  Math.PI) _dy -= 2 * Math.PI;
    while (_dy < -Math.PI) _dy += 2 * Math.PI;
    _droneYaw += _dy * 0.07;
    drone.rotation.y = _droneYaw;
  }

  // Subtle hover physics: gentle pitch/roll oscillation
  const _ht = Date.now() * 0.001;
  drone.rotation.x =  Math.sin(_ht * 1.25) * 0.024;
  drone.rotation.z =  Math.sin(_ht * 1.67) * 0.018;

  // Spin real GLB propeller blades only (empty array = static drone, by design)
  // Alternate direction: quad-rotor standard (CW / CCW pairs)
  propGroups.forEach((pg, i) => {
    pg.rotation.y += 0.58 * (i % 2 === 0 ? 1 : -1);
  });

  // Pulse shimmer disc opacity → subtle RPM motion-hint effect
  const _bp = 0.06 + Math.sin(Date.now() * 0.007) * 0.03;
  _shimmerMats.forEach(m => { m.opacity = _bp; });
  const _beaconPulse = 0.82 + Math.sin(Date.now() * 0.005) * 0.1;
  droneBeacon.scale.setScalar(_beaconPulse);
  droneBeaconMat.opacity = 0.58 + Math.sin(Date.now() * 0.006) * 0.14;
  // Drone engine light — tight radius, warm white, subtle pulse
  droneLight.position.copy(pos);
  droneLight.color.setHex(0xfff4e0);
  droneLight.intensity = 1.8 + Math.sin(Date.now() * 0.006) * 0.35;
  droneLight.distance  = 2.2;   // proportional to 0.58-unit medium drone
  // Trail
  if(showTrail) updateTrailBuf(pos);
  trailLine.visible=showTrail;
  // Arrows
  const Tv=tangV(animT), Nv=normV(animT), Vv=rpV(animT).normalize();
  [arrT,arrN,arrV].forEach(a=>a.position.copy(pos));
  if(Tv.length()>0.001) arrT.setDirection(Tv);
  if(Nv.length()>0.001) arrN.setDirection(Nv);
  if(Vv.length()>0.001) arrV.setDirection(Vv);
  arrT.visible=arrN.visible=arrV.visible=showAxes;
  arrT.setLength(0.72,0.18,0.10);
  arrN.setLength(0.60,0.18,0.10);
  arrV.setLength(0.52,0.18,0.10);

  const _now = Date.now() * 0.001;
  animWater(_now);
  animBlueZone(_now);
  animBirds(_now);
  animClouds();
  if (_cinematicActive){
    // Cinematic flythrough: camera position + lookAt are driven by keyframes;
    // skip user tracking and skip OrbitControls.update so we don't fight it.
    _runCinematicCamera();
  } else {
    // Only follow drone when trackDrone is on AND user is not manually exploring
    if (trackDrone && !_manualCamera) controls.target.lerp(drone.position, 0.055);
    controls.update();
  }
  renderer.render(scene, camera);
  if (!_cinematicActive) updateUI();
}
animate();

// ═══════════════════════════════════════════════
// CONTROLS
// ═══════════════════════════════════════════════
function togglePlay(){
  playing=!playing;
  const b=document.getElementById('btn-play');
  b.textContent=playing?'⏸ PAUSE':'▶ PLAY';
  b.classList.toggle('active',playing);
  if(playing) missionStart=Date.now();
}
function resetAnim(){
  animT=0; trailPts=[]; tgt.arc=0; disp.arc=0; missionStart=Date.now();
  document.getElementById('prog-fill').style.width='0%';
}
function toggleAxes(){ showAxes=!showAxes; document.getElementById('btn-axes').classList.toggle('active',showAxes); }
function toggleTrail(){ showTrail=!showTrail; document.getElementById('btn-trail').classList.toggle('active',showTrail); }

// Camera follows drone smoothly + scroll wheel zooms toward drone position
function toggleTrack(){
  trackDrone = !trackDrone;
  document.getElementById('btn-track').classList.toggle('active', trackDrone);
}

// Hide / show entire dashboard
function toggleUI(){
  document.body.classList.toggle('ui-hidden');
}

let tjOpen=true;
function toggleTraj(){
  tjOpen=!tjOpen;
  document.getElementById('tj-body').style.display=tjOpen?'':'none';
  document.getElementById('tj-tog').textContent=tjOpen?'−':'+';
}

function sliderPct(el){
  const pct=((el.value-el.min)/(el.max-el.min)*100).toFixed(1)+'%';
  el.style.setProperty('--pct',pct);
}
function syncCtrls(){
  traj.type  =document.getElementById('pathType').value;
  traj.radius=parseFloat(document.getElementById('rCtrl').value);
  traj.altitude=parseFloat(document.getElementById('aCtrl').value);
  traj.turns =parseInt(document.getElementById('tCtrl').value,10);
  traj.speed =parseFloat(document.getElementById('sCtrl').value);
  document.getElementById('rval').textContent=traj.radius.toFixed(2);
  document.getElementById('aval').textContent=traj.altitude.toFixed(2);
  document.getElementById('tval').textContent=traj.turns;
  document.getElementById('sval').textContent=traj.speed.toFixed(2);
  ['rCtrl','aCtrl','tCtrl','sCtrl'].forEach(id=>sliderPct(document.getElementById(id)));
  updateTMax(); if(animT>T_MAX) animT=T_MAX;
  trailPts=[]; tgt.arc=0; disp.arc=0;
  buildTube(); resetAnim();
  updateEqDisplay();
}
function preset(n){
  const P={
    survey:{type:'wave',  radius:1.45,altitude:2.4,turns:3,speed:0.75},
    orbit: {type:'circle',radius:1.25,altitude:1.6,turns:2,speed:1.0},
    agile: {type:'helix', radius:1.1, altitude:2.0,turns:4,speed:1.65},
  };
  const p=P[n]; if(!p) return;
  document.getElementById('pathType').value=p.type;
  document.getElementById('rCtrl').value=p.radius;
  document.getElementById('aCtrl').value=p.altitude;
  document.getElementById('tCtrl').value=p.turns;
  document.getElementById('sCtrl').value=p.speed;
  syncCtrls();
}
['pathType','rCtrl','aCtrl','tCtrl','sCtrl'].forEach(id=>{
  document.getElementById(id).addEventListener('input',syncCtrls);
});

// ═══════════════════════════════════════════════
// TRAJECTORY DROPDOWN — populated from TrajectoryAPI registry,
// grouped by category so all 15+ built-ins (and any later customs) are visible.
// ═══════════════════════════════════════════════
function populateTrajectoryDropdown(){
  const sel = document.getElementById('pathType');
  if (!sel) return;
  const desired = sel.value || traj.type;
  const grouped = TrajectoryAPI.listByCategory();
  // Preferred display order for categories
  const order = ['Helix','Planar','Spiral','Lissajous','Knot','Cycloid','Classic','Custom','Other'];
  sel.innerHTML = '';
  order.forEach(cat => {
    const list = grouped[cat];
    if (!list || !list.length) return;
    const og = document.createElement('optgroup');
    og.label = cat;
    list.forEach(t => {
      const opt = document.createElement('option');
      opt.value = t.id;
      opt.textContent = t.name;
      og.appendChild(opt);
    });
    sel.appendChild(og);
  });
  // Restore prior selection if it still exists
  if (TrajectoryAPI.has(desired)) sel.value = desired;
  else sel.value = 'helix';
}
populateTrajectoryDropdown();
// Refresh equation panel with the API-driven equation string
updateEqDisplay();

// ═══════════════════════════════════════════════
// CUSTOM TRAJECTORY MODAL — safe expression input
// ═══════════════════════════════════════════════
const _CF_PRESETS = {
  trefoil: {
    name: 'My Trefoil',
    x: '(1 + 0.4*cos(3*t)) * cos(2*t)',
    y: 't / (4*pi)',
    z: '(1 + 0.4*cos(3*t)) * sin(2*t)'
  },
  helixwave: {
    name: 'Wavy Helix',
    x: 'cos(t) * (1 + 0.2*sin(5*t))',
    y: 't / (4*pi) * 2',
    z: 'sin(t) * (1 + 0.2*sin(5*t))'
  },
  butterfly: {
    name: 'Butterfly Curve',
    x: 'sin(t) * (exp(cos(t)) - 2*cos(4*t) - pow(sin(t/12), 5)) * 0.18',
    y: 't / (4*pi) * 2',
    z: 'cos(t) * (exp(cos(t)) - 2*cos(4*t) - pow(sin(t/12), 5)) * 0.18'
  },
  clear: { name:'', x:'', y:'', z:'' }
};
function loadCfPreset(key){
  const p = _CF_PRESETS[key];
  if (!p) return;
  document.getElementById('cf-name').value = p.name;
  document.getElementById('cf-x').value    = p.x;
  document.getElementById('cf-y').value    = p.y;
  document.getElementById('cf-z').value    = p.z;
  const err = document.getElementById('cf-err');
  if (err) err.textContent = '';
}
// _editingCustomId holds the ID being edited when the Custom modal is in
// edit-mode (opened from the Manage modal's Edit button). Null = create mode.
let _editingCustomId = null;

function openCustomTrajModal(){
  const m = document.getElementById('custom-traj-modal');
  if (!m) return;
  // Always reset to "create new" mode; startEditCustom overrides afterward.
  _editingCustomId = null;
  const title = document.getElementById('cf-title');
  if (title) title.textContent = 'Define Custom Trajectory r(t)';
  const submitBtn = document.querySelector('#custom-traj-modal .cf-submit-btn');
  if (submitBtn) submitBtn.innerHTML = 'Add &amp; Use →';
  ['cf-name','cf-x','cf-y','cf-z'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  const err = document.getElementById('cf-err');
  if (err) err.textContent = '';
  m.classList.add('open');
  setTimeout(() => {
    const f = document.getElementById('cf-name');
    if (f) f.focus();
  }, 60);
}
function closeCustomTrajModal(){
  const m = document.getElementById('custom-traj-modal');
  if (m) m.classList.remove('open');
  _editingCustomId = null;
}
function submitCustomTraj(){
  const errEl = document.getElementById('cf-err');
  if (errEl) errEl.textContent = '';
  const name = (document.getElementById('cf-name').value || '').trim() || 'Custom Trajectory';
  const x    = (document.getElementById('cf-x').value || '').trim();
  const y    = (document.getElementById('cf-y').value || '').trim();
  const z    = (document.getElementById('cf-z').value || '').trim();
  if (!x || !y || !z){
    if (errEl) errEl.textContent = 'All three components x(t), y(t), z(t) are required.';
    return;
  }
  try {
    let id;
    if (_editingCustomId){
      id = TrajectoryAPI.updateCustom(_editingCustomId, {name, x, y, z});
    } else {
      id = TrajectoryAPI.customFromFormulas({name, x, y, z});
    }
    populateTrajectoryDropdown();
    const sel = document.getElementById('pathType');
    if (sel){ sel.value = id; }
    syncCtrls();             // rebuild tube, reset anim, refresh equation panel
    closeCustomTrajModal();
  } catch(err){
    if (errEl) errEl.textContent = (err && err.message) ? err.message : String(err);
  }
}

// ═══════════════════════════════════════════════
// MANAGE CUSTOM TRAJECTORIES — list view with edit / delete + confirm
// ═══════════════════════════════════════════════
function openManageModal(){
  const m = document.getElementById('manage-traj-modal');
  if (!m) return;
  renderManageList();
  m.classList.add('open');
}
function closeManageModal(){
  const m = document.getElementById('manage-traj-modal');
  if (m) m.classList.remove('open');
}
function _escapeHtml(s){
  return String(s).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
}
function renderManageList(){
  const list = document.getElementById('mt-list');
  if (!list) return;
  const customs = TrajectoryAPI.list().filter(t => t.category === 'Custom');
  if (!customs.length){
    list.innerHTML =
      '<div class="mt-empty">No custom trajectories yet.<br><br>' +
      'Click <strong>+ New Custom</strong> below to define your first one.</div>';
    return;
  }
  list.innerHTML = '';
  customs.forEach(t => {
    const row = document.createElement('div');
    row.className = 'mt-row';
    if (traj.type === t.id) row.classList.add('mt-active');
    row.innerHTML =
      '<div class="mt-meta">' +
        '<div class="mt-name">' +
          '<span></span>' +
          (traj.type === t.id ? '<span class="mt-badge">Active</span>' : '') +
        '</div>' +
        '<div class="mt-eq"></div>' +
      '</div>' +
      '<button class="mt-btn" type="button">Edit</button>' +
      '<button class="mt-btn danger" type="button">Delete</button>';
    row.querySelector('.mt-name span').textContent = t.name;
    row.querySelector('.mt-eq').textContent = t.equation;
    const [editBtn, delBtn] = row.querySelectorAll('button');
    editBtn.addEventListener('click', () => startEditCustom(t.id));
    delBtn.addEventListener('click', () => confirmDeleteCustom(t.id, row));
    list.appendChild(row);
  });
}
function startEditCustom(id){
  const t = TrajectoryAPI.get(id);
  if (!t || !t._formulas) return;
  closeManageModal();
  openCustomTrajModal();     // resets state first
  _editingCustomId = id;     // flip to edit mode after reset
  document.getElementById('cf-name').value = t.name;
  document.getElementById('cf-x').value    = t._formulas.x;
  document.getElementById('cf-y').value    = t._formulas.y;
  document.getElementById('cf-z').value    = t._formulas.z;
  const title = document.getElementById('cf-title');
  if (title) title.textContent = 'Edit Custom Trajectory r(t)';
  const submitBtn = document.querySelector('#custom-traj-modal .cf-submit-btn');
  if (submitBtn) submitBtn.innerHTML = 'Save Changes →';
}
function confirmDeleteCustom(id, row){
  const t = TrajectoryAPI.get(id);
  if (!t) return;
  row.classList.add('mt-confirm');
  row.innerHTML =
    '<div class="mt-meta">' +
      '<div class="mt-name">Delete "' + _escapeHtml(t.name) + '"?</div>' +
      '<div class="mt-eq">This cannot be undone.</div>' +
    '</div>' +
    '<button class="mt-btn" type="button">Cancel</button>' +
    '<button class="mt-btn danger" type="button">Confirm</button>';
  const [cancelBtn, confirmBtn] = row.querySelectorAll('button');
  cancelBtn.addEventListener('click', renderManageList);
  confirmBtn.addEventListener('click', () => {
    const wasActive = (traj.type === id);
    TrajectoryAPI.deleteCustom(id);
    populateTrajectoryDropdown();
    if (wasActive){
      // Active trajectory just vanished — fall back to a safe default
      const sel = document.getElementById('pathType');
      if (sel){ sel.value = 'helix'; syncCtrls(); }
    }
    renderManageList();
  });
}
// Backdrop + Escape close the manage modal too
(function(){
  const overlay = document.getElementById('manage-traj-modal');
  if (!overlay) return;
  overlay.addEventListener('click', e => {
    if (e.target === overlay) closeManageModal();
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && overlay.classList.contains('open')) closeManageModal();
  });
})();
window.openManageModal    = openManageModal;
window.closeManageModal   = closeManageModal;
window.startEditCustom    = startEditCustom;
// Esc closes the modal; click on backdrop closes; Enter inside fields submits
(function(){
  const overlay = document.getElementById('custom-traj-modal');
  if (!overlay) return;
  overlay.addEventListener('click', e => {
    if (e.target === overlay) closeCustomTrajModal();
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && overlay.classList.contains('open')) closeCustomTrajModal();
  });
  overlay.querySelectorAll('input').forEach(inp => {
    inp.addEventListener('keydown', e => {
      if (e.key === 'Enter'){ e.preventDefault(); submitCustomTraj(); }
    });
  });
})();
window.openCustomTrajModal  = openCustomTrajModal;
window.closeCustomTrajModal = closeCustomTrajModal;
window.submitCustomTraj     = submitCustomTraj;
window.loadCfPreset         = loadCfPreset;

// ═══════════════════════════════════════════════
// EQUATION DISPLAY — pulls equation text from TrajectoryAPI metadata
// ═══════════════════════════════════════════════
function updateEqDisplay(){
  const el = document.getElementById('eq-curve');
  if (!el) return;
  const def = TrajectoryAPI.get(traj.type);
  el.textContent = (def && def.equation) ? def.equation : '—';
}

// ═══════════════════════════════════════════════
// EQUATION PANEL TOGGLE
// ═══════════════════════════════════════════════
let eqPanelOpen = true;
function toggleEqPanel(){
  eqPanelOpen = !eqPanelOpen;
  document.getElementById('eq-panel').classList.toggle('hidden', !eqPanelOpen);
  const eqBtn = document.getElementById('btn-eq');
  if (eqBtn) eqBtn.classList.toggle('active', eqPanelOpen);
  const inner = document.querySelector('#eq-panel .eq-toggle');
  if (inner) inner.textContent = eqPanelOpen ? 'HIDE' : 'SHOW';
}

// Leave the simulator and return to the marketing home page.
function exitToHome(){
  // Clean up any active game/pointer-lock state before navigating away.
  try { if (document.pointerLockElement) document.exitPointerLock(); } catch(e){}
  document.body.style.transition = 'opacity .45s ease';
  document.body.style.opacity = '0';
  setTimeout(() => { window.location.href = 'index.html'; }, 420);
}
window.exitToHome = exitToHome;

// ═══════════════════════════════════════════════
// TOOLTIP ENGINE
// ═══════════════════════════════════════════════
(function(){
  const tt = document.createElement('div');
  tt.id = '_tooltip';
  document.body.appendChild(tt);
  let tipEl = null;
  document.addEventListener('mouseover', e => {
    const el = e.target.closest('[data-tip]');
    if(el !== tipEl){
      tipEl = el;
      if(el){ tt.textContent = el.dataset.tip; tt.style.display = 'block'; }
      else   tt.style.display = 'none';
    }
  });
  document.addEventListener('mousemove', e => {
    if(tipEl){
      tt.style.left = Math.min(e.clientX+14, innerWidth-248)+'px';
      tt.style.top  = Math.max(e.clientY - tt.offsetHeight - 10, 4)+'px';
    }
  });
  document.addEventListener('mouseout', e => {
    if(!e.relatedTarget || !e.relatedTarget.closest('[data-tip]')){
      tipEl = null; tt.style.display = 'none';
    }
  });
})();

// Ripple on all buttons
document.querySelectorAll('.btn,.mini-btn').forEach(b=>{
  b.addEventListener('click',e=>{
    const r=document.createElement('span'), rc=b.getBoundingClientRect();
    r.style.left=(e.clientX-rc.left)+'px'; r.style.top=(e.clientY-rc.top)+'px';
    r.className='ripple'; b.appendChild(r); setTimeout(()=>r.remove(),700);
  });
});

// Init sliders + equation display
syncCtrls();
updateEqDisplay();

// ═══════════════════════════════════════════════
// INTRO VIDEO LOGIC
// ═══════════════════════════════════════════════
(function(){
  const overlay  = document.getElementById('intro-overlay');
  const video    = document.getElementById('intro-video');
  const progFill = document.getElementById('intro-progress-fill');
  const title    = document.getElementById('intro-title');
  const heading  = document.getElementById('intro-heading');
  const copy     = document.getElementById('intro-copy');
  const equation = document.getElementById('intro-equation');
  const stepEl   = document.getElementById('intro-step');
  const labelEl  = document.getElementById('intro-label');
  const dotsWrap = document.getElementById('intro-dots');
  const skipBtn  = document.getElementById('skip-btn');
  const chapters = [
    {
      src:'animated%20videos/1-web.mp4',
      label:'Space Curves',
      heading:'Drone Motion Starts With r(t)',
      copy:'A vector function describes the drone position in three-dimensional space while the simulator turns that curve into a visible flight path.',
      equation:'r(t) = <x(t), y(t), z(t)>'
    },
    {
      src:'animated%20videos/2-web.mp4',
      label:'Velocity Direction',
      heading:'The Derivative Becomes Motion',
      copy:'The derivative r prime(t) gives instantaneous velocity, so the aircraft knows the direction and rate of travel at every point on the route.',
      equation:"r'(t) = <x'(t), y'(t), z'(t)>"
    },
    {
      src:'animated%20videos/3-web.mp4',
      label:'Arc Length',
      heading:'Distance Drives Battery Planning',
      copy:'Arc length measures the total curved distance of the mission, helping estimate energy use before takeoff.',
      equation:"s(t) = integral |r'(u)| du"
    },
    {
      src:'animated%20videos/4-web.mp4',
      label:'Tangent And Normal',
      heading:'Smooth Turns Need T(t) And N(t)',
      copy:'The unit tangent controls heading, while the normal vector points into the turn so curvature stays safe and predictable.',
      equation:'T(t) = r prime(t) / |r prime(t)|'
    },
    {
      src:'animated%20videos/5-web.mp4',
      label:'Live Simulator',
      heading:'Telemetry Meets Vector Calculus',
      copy:'The dashboard combines trajectory controls, speed, altitude, GPS, curvature, arc length, and vector analysis in one real-time drone simulator.',
      equation:'Survey | Orbit | Agile'
    }
  ];
  let done = false;
  let active = 0;
  let switching = false;
  let wheelTotal = 0;
  let lastStepAt = 0;
  let touchStartY = 0;

  function doSkip(){
    if(done) return;
    done = true;
    document.body.classList.remove('intro-lock');
    video.pause();
    overlay.classList.add('fade-out');
    setTimeout(()=>{ overlay.style.display='none'; }, 1300);
  }

  // Skip intro instantly if arriving from the homepage (?skipIntro=1)
  if (new URLSearchParams(location.search).get('skipIntro') === '1'){
    overlay.style.display = 'none';
    done = true;
    // Fully release the intro clip so it never downloads behind the simulator
    try { video.pause(); video.removeAttribute('src'); video.load(); } catch(e){}
  } else {
    document.body.classList.add('intro-lock');
  }

  function setDots(){
    if(!dotsWrap) return;
    dotsWrap.innerHTML = chapters.map((_, i) => `<span class="${i === active ? 'active' : ''}"></span>`).join('');
  }

  function playVideo(){
    video.currentTime = 0;
    const p = video.play();
    if(p && typeof p.catch === 'function') p.catch(()=>{});
  }

  function renderChapter(next){
    active = Math.max(0, Math.min(chapters.length - 1, next));
    const c = chapters[active];
    switching = true;
    title.classList.add('is-changing');
    video.classList.add('is-switching');
    setTimeout(()=>{
      video.src = c.src;
      video.load();
      stepEl.textContent = `${String(active + 1).padStart(2,'0')} / 05`;
      labelEl.textContent = c.label;
      heading.textContent = c.heading;
      copy.textContent = c.copy;
      equation.textContent = c.equation;
      progFill.style.width = `${((active + 1) / chapters.length * 100).toFixed(1)}%`;
      setDots();
      playVideo();
      title.classList.remove('is-changing');
      video.classList.remove('is-switching');
      setTimeout(()=>{ switching = false; }, 260);
    }, 210);
  }

  function moveIntro(dir){
    if(done || switching) return;
    if(dir > 0 && active >= chapters.length - 1){ doSkip(); return; }
    if(dir < 0 && active <= 0) return;
    renderChapter(active + dir);
  }

  function stepFromWheel(e){
    if(done) return;
    e.preventDefault();
    wheelTotal += e.deltaY;
    const now = Date.now();
    if(Math.abs(wheelTotal) > 80 && now - lastStepAt > 520){
      moveIntro(wheelTotal > 0 ? 1 : -1);
      wheelTotal = 0;
      lastStepAt = now;
    }
  }

  overlay.addEventListener('wheel', stepFromWheel, {passive:false});
  overlay.addEventListener('touchstart', e => { touchStartY = e.touches[0].clientY; }, {passive:true});
  overlay.addEventListener('touchmove', e => e.preventDefault(), {passive:false});
  overlay.addEventListener('touchend', e => {
    const dy = touchStartY - e.changedTouches[0].clientY;
    if(Math.abs(dy) > 42) moveIntro(dy > 0 ? 1 : -1);
  });
  addEventListener('keydown', e => {
    if(done || overlay.style.display === 'none') return;
    if(['ArrowDown','PageDown',' '].includes(e.key)){ e.preventDefault(); moveIntro(1); }
    if(['ArrowUp','PageUp'].includes(e.key)){ e.preventDefault(); moveIntro(-1); }
    if(e.key === 'Escape') doSkip();
  });

  video.addEventListener('ended', ()=>{ video.pause(); });
  video.addEventListener('error', ()=>{ setTimeout(()=>moveIntro(1), 700); });
  if(skipBtn) skipBtn.textContent = 'Enter Site';
  setDots();
  progFill.style.width = `${(1 / chapters.length * 100).toFixed(1)}%`;
  if(!done) playVideo();

  // Expose for skip button
  window.skipIntro = doSkip;
})();
