// ════════════════════════════
// INTRO VIDEO → HOMEPAGE FLOW  (5-pool, pre-loaded, lag-free)
// ════════════════════════════
(function(){
  const overlay  = document.getElementById('intro-overlay');
  const progFill = document.getElementById('intro-progress-fill');
  const title    = document.getElementById('intro-title');
  const heading  = document.getElementById('intro-heading');
  const stepEl   = document.getElementById('intro-step');
  const labelEl  = document.getElementById('intro-label');
  const dotsWrap = document.getElementById('intro-dots');
  const skipBtn  = document.getElementById('intro-skip');
  // Pool of all 5 pre-loaded video elements (already in DOM with src set)
  const pool = [
    document.getElementById('iv0'),
    document.getElementById('iv1'),
    document.getElementById('iv2'),
    document.getElementById('iv3'),
    document.getElementById('iv4'),
  ];
  const chapters = [
    { label:'Space Curves',      heading:'Drone Motion Starts With r(t)' },
    { label:'Velocity Direction', heading:'The Derivative Becomes Motion' },
    { label:'Arc Length',         heading:'Distance Drives Battery Planning' },
    { label:'Tangent And Normal', heading:'Smooth Turns Need T(t) And N(t)' },
    { label:'Live Simulator',     heading:'Telemetry Meets Vector Calculus' },
  ];

  let active    = 0;
  let done      = false;
  let switching = false;
  let wheelTotal = 0;
  let lastStepAt = 0;
  let touchStartY = 0;

  // ── Skip-intro query param ──
  if (new URLSearchParams(location.search).get('skipIntro') === '1'){
    overlay.style.display = 'none';
    done = true;
    return;
  }
  document.body.classList.add('intro-lock');

  // ── Staggered loading: fetch one clip at a time so the PLAYING video gets
  //    the full network pipe (these clips are ~30 MB each — loading all five at
  //    once is what made playback stutter on slower / mobile connections). ──
  function ensureLoaded(idx){
    if(idx < 0 || idx >= pool.length) return;
    const v = pool[idx];
    if(v.dataset.src){                  // not wired up yet → start fetching now
      v.src = v.dataset.src;
      delete v.dataset.src;
      v.preload = 'auto';
      v.load();
    }
  }
  pool.forEach((v, i) => {
    v.muted       = true;
    v.playsInline = true;
    v.addEventListener('ended', () => v.pause());
    v.addEventListener('error', () => {
      if(!done && i === active) setTimeout(()=> moveIntro(1), 700);
    });
  });
  ensureLoaded(0);                       // first clip (already has src) starts buffering
  ensureLoaded(1);                       // warm just the next clip in the background

  function setDots(){
    if(!dotsWrap) return;
    dotsWrap.innerHTML = chapters.map((_,i) =>
      `<span class="${i===active?'active':''}"></span>`).join('');
  }

  function updateUI(idx){
    const c = chapters[idx];
    stepEl.textContent  = `${String(idx+1).padStart(2,'0')} / 05`;
    labelEl.textContent = c.label;
    heading.textContent = c.heading;
    progFill.style.width = `${((idx+1)/chapters.length*100).toFixed(1)}%`;
    setDots();
  }

  function animateTitle(){
    if(!title) return;
    title.classList.remove('is-animating');
    void title.offsetWidth;            // force reflow to restart animation
    title.classList.add('is-animating');
  }

  function doSkip(){
    if(done) return;
    done = true;
    document.body.classList.remove('intro-lock');
    pool.forEach(v => v.pause());
    overlay.classList.add('fade-out');
    setTimeout(()=>{ overlay.style.display='none'; }, 1300);
  }

  // ── Show a chapter by index — instant switch, no re-loading ──
  function showChapter(next){
    if(done || switching) return;
    switching = true;

    ensureLoaded(next);                  // make sure the target clip is fetching
    ensureLoaded(next + 1);              // and warm the one after it

    const prevVid = pool[active];
    const nextVid = pool[next];

    // Start fade-out of current
    title.classList.add('is-changing');
    prevVid.classList.add('is-switching');

    setTimeout(()=>{
      if(done){ switching = false; return; }

      // Hide old, show new
      prevVid.classList.remove('is-active', 'is-switching');
      prevVid.pause();

      nextVid.currentTime = 0;
      nextVid.play().catch(()=>{});
      nextVid.classList.remove('is-switching');
      nextVid.classList.add('is-active');

      active = next;
      updateUI(next);
      title.classList.remove('is-changing');
      animateTitle();

      setTimeout(()=>{ switching = false; }, 140);
    }, 300);
  }

  function moveIntro(dir){
    if(done || switching) return;
    const next = active + dir;
    if(next >= chapters.length){ doSkip(); return; }
    if(next < 0) return;
    showChapter(next);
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

  overlay.addEventListener('wheel',      stepFromWheel, {passive:false});
  overlay.addEventListener('touchstart', e => { touchStartY = e.touches[0].clientY; }, {passive:true});
  overlay.addEventListener('touchmove',  e => e.preventDefault(), {passive:false});
  overlay.addEventListener('touchend',   e => {
    const dy = touchStartY - e.changedTouches[0].clientY;
    if(Math.abs(dy) > 42) moveIntro(dy > 0 ? 1 : -1);
  });
  addEventListener('keydown', e => {
    if(done || overlay.style.display==='none') return;
    if(['ArrowDown','PageDown',' '].includes(e.key)){ e.preventDefault(); moveIntro(1); }
    if(['ArrowUp','PageUp'].includes(e.key)){ e.preventDefault(); moveIntro(-1); }
    if(e.key==='Escape') doSkip();
  });

  if(skipBtn) skipBtn.textContent = 'Enter Site';

  // ── Init: render chapter 0 UI and start first video ──
  updateUI(0);
  setDots();

  // Wait for first video to be ready, then play
  function startFirst(){
    if(done) return;
    pool[0].currentTime = 0;
    pool[0].play().catch(()=>{});
    animateTitle();
  }
  if(pool[0].readyState >= 3){
    startFirst();
  } else {
    pool[0].addEventListener('canplay', startFirst, {once:true});
    pool[0].addEventListener('loadeddata', startFirst, {once:true});
    setTimeout(startFirst, 1200);      // fallback if events fire late
  }

  window.skipIntroVideo = doSkip;
})();

// ════════════════════════════
// LAUNCH SIMULATOR (CTAs)
// ════════════════════════════
window.enterSimulator = function(){
  // Fade page out, then jump into the drone-environment simulator
  document.body.style.transition = 'opacity .6s ease';
  document.body.style.opacity = '0';
  setTimeout(()=>{ location.href = 'home.html?skipIntro=1'; }, 580);
};

// ════════════════════════════
// STARFIELD + HERO STARS + SHOOTING STARS — cinematic depth
// ════════════════════════════
(function(){
  const c = document.getElementById('stars');
  const ctx = c.getContext('2d');
  let W, H, stars, hero, shoots;
  // Scale the starfield down on phones / low-core machines for smoothness.
  const _lowEnd = (navigator.hardwareConcurrency || 4) <= 4 || innerWidth < 820;
  const STAR_COUNT = _lowEnd ? 70 : 170;
  const HERO_COUNT = _lowEnd ? 5  : 10;
  function resize(){
    W = c.width = innerWidth;
    H = c.height = innerHeight;
    stars = Array.from({length:STAR_COUNT}, () => ({
      x:Math.random()*W, y:Math.random()*H,
      r:Math.random()*1.4 + 0.25,
      a:Math.random()*0.8 + 0.18,
      da:(Math.random()-0.5)*0.006,
    }));
    hero = Array.from({length:HERO_COUNT}, () => ({
      x:Math.random()*W, y:Math.random()*H*0.7,
      r:Math.random()*2 + 1.4,
      a:Math.random()*0.4 + 0.5,
      phase:Math.random()*Math.PI*2,
      hue:Math.random() < 0.5 ? '180,210,255' : '180,160,255',
    }));
    shoots = [];
  }
  resize();
  addEventListener('resize', resize);
  // Spawn a shooting star occasionally
  setInterval(() => {
    if(shoots.length < 2 && Math.random() < 0.6){
      shoots.push({
        x:Math.random()*W*0.5,
        y:Math.random()*H*0.3,
        vx:6 + Math.random()*3,
        vy:2.2 + Math.random()*1.5,
        life:1,
        len:80 + Math.random()*60,
      });
    }
  }, 3800);
  (function draw(){
    // While the full-screen intro video overlay is up, the starfield is hidden
    // behind it — skip drawing so the CPU/GPU is free to decode video smoothly.
    if(document.body.classList.contains('intro-lock')){
      requestAnimationFrame(draw);
      return;
    }
    ctx.clearRect(0,0,W,H);
    const now = performance.now()*0.001;
    // Regular stars (twinkle)
    stars.forEach(s => {
      s.a += s.da;
      if(s.a > 1 || s.a < 0.1) s.da *= -1;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI*2);
      ctx.fillStyle = `rgba(180,200,255,${s.a})`;
      ctx.fill();
    });
    // Hero stars (with lens flare crosses)
    hero.forEach(s => {
      const p = Math.sin(now*0.9 + s.phase)*0.25 + 0.75;
      const op = s.a * p;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI*2);
      ctx.fillStyle = `rgba(${s.hue},${op})`;
      ctx.fill();
      ctx.strokeStyle = `rgba(${s.hue},${op*0.35})`;
      ctx.lineWidth = 0.6;
      ctx.beginPath();
      ctx.moveTo(s.x-s.r*4, s.y); ctx.lineTo(s.x+s.r*4, s.y);
      ctx.moveTo(s.x, s.y-s.r*4); ctx.lineTo(s.x, s.y+s.r*4);
      ctx.stroke();
    });
    // Shooting stars
    for(let i = shoots.length-1; i >= 0; i--){
      const sh = shoots[i];
      const grad = ctx.createLinearGradient(sh.x, sh.y, sh.x - sh.vx*sh.len*0.4, sh.y - sh.vy*sh.len*0.4);
      grad.addColorStop(0, `rgba(255,255,255,${sh.life})`);
      grad.addColorStop(1, 'rgba(0,212,255,0)');
      ctx.strokeStyle = grad;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(sh.x, sh.y);
      ctx.lineTo(sh.x - sh.vx*sh.len*0.4, sh.y - sh.vy*sh.len*0.4);
      ctx.stroke();
      // Head dot
      ctx.beginPath();
      ctx.arc(sh.x, sh.y, 2, 0, Math.PI*2);
      ctx.fillStyle = `rgba(255,255,255,${sh.life})`;
      ctx.fill();
      sh.x += sh.vx; sh.y += sh.vy; sh.life -= 0.012;
      if(sh.life <= 0 || sh.x > W || sh.y > H) shoots.splice(i, 1);
    }
    requestAnimationFrame(draw);
  })();
})();

// ════════════════════════════
// NAV SCROLL EFFECT
// ════════════════════════════
const navEl = document.getElementById('nav');
addEventListener('scroll', () => {
  navEl.classList.toggle('scrolled', scrollY > 20);
});

// ════════════════════════════
// SCROLL REVEAL
// ════════════════════════════
const revealObs = new IntersectionObserver(entries => {
  entries.forEach(e => {
    if(e.isIntersecting){
      e.target.classList.add('visible');
      revealObs.unobserve(e.target);
    }
  });
}, { threshold: 0.12 });
document.querySelectorAll('.reveal, .feat-card').forEach(el => revealObs.observe(el));

// ════════════════════════════
// THREE.JS 3D VIEWER
// ════════════════════════════
const canvas    = document.getElementById('viewer-canvas');
const card      = document.getElementById('viewer-card');
const spinner   = document.getElementById('spinner');
const loadPct   = document.getElementById('loadPct');
const urlInput  = document.getElementById('modelUrl');
const loadBtn   = document.getElementById('loadBtn');

const scene = new THREE.Scene();

const camera = new THREE.PerspectiveCamera(
  35, card.clientWidth / card.clientHeight, 0.05, 100
);
camera.position.set(2.5, 1.5, 3.8);
camera.lookAt(0, 0.2, 0);

const renderer = new THREE.WebGLRenderer({
  canvas, antialias: true, alpha: true
});
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(card.clientWidth, card.clientHeight);
renderer.setClearColor(0x000000, 0);   // transparent so the gradient shows through
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputEncoding = THREE.sRGBEncoding;
renderer.physicallyCorrectLights = true;

// ── LIGHTING (NEUTRAL white — preserves model's true material colors) ──
const amb = new THREE.AmbientLight(0xffffff, 0.65);
scene.add(amb);

const hemi = new THREE.HemisphereLight(0xffffff, 0x404040, 0.55);
scene.add(hemi);

const key = new THREE.DirectionalLight(0xffffff, 1.6);
key.position.set(3, 7, 3);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);   // higher res = crisper shadow on the page
key.shadow.camera.near = 0.5;
key.shadow.camera.far  = 18;
key.shadow.camera.left = -3;
key.shadow.camera.right =  3;
key.shadow.camera.top   =  3;
key.shadow.camera.bottom = -3;
key.shadow.bias    = -0.0004;
key.shadow.radius  = 4;               // soft penumbra
scene.add(key);

// Neutral fill from opposite side for definition
const fillNeutral = new THREE.DirectionalLight(0xffffff, 0.55);
fillNeutral.position.set(-4, 3, -2);
scene.add(fillNeutral);

// Subtle rim light (neutral white) — still neutral, just adds edge highlight
const rimNeutral = new THREE.DirectionalLight(0xffffff, 0.35);
rimNeutral.position.set(0, 1.5, -4);
scene.add(rimNeutral);

// Soft contact shadow plane — large + dark so the model casts a real shadow
// directly onto the page (canvas is transparent, ShadowMaterial pixels = darkness)
const shadowPlane = new THREE.Mesh(
  new THREE.CircleGeometry(4.2, 64),
  new THREE.ShadowMaterial({ opacity: 0.5, transparent: true })
);
shadowPlane.rotation.x = -Math.PI / 2;
shadowPlane.position.y = -1.1;
shadowPlane.receiveShadow = true;
scene.add(shadowPlane);

// IBL environment map — neutral mid-gray so reflections stay color-accurate
const pmrem = new THREE.PMREMGenerator(renderer);
pmrem.compileEquirectangularShader();
const envScene = new THREE.Scene();
envScene.background = new THREE.Color(0x808890);
const envTex = pmrem.fromScene(envScene, 0.04).texture;
scene.environment = envTex;
pmrem.dispose();

// ── ORBIT CONTROLS ──
const controls = new THREE.OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.autoRotate = true;
controls.autoRotateSpeed = 1.2;
controls.minDistance = 1.5;
controls.maxDistance = 8;
controls.target.set(0, 0.2, 0);
controls.enablePan = false;
controls.maxPolarAngle = Math.PI * 0.58;
controls.minPolarAngle = Math.PI * 0.15;
controls.update();

// ── GLB LOADING ──
let currentModel = null;
let modelBobBase = 0.25;
const loader = new THREE.GLTFLoader();

function disposeModel(m){
  m.traverse(c => {
    if(c.isMesh){
      if(c.geometry) c.geometry.dispose();
      const mats = Array.isArray(c.material) ? c.material : [c.material];
      mats.forEach(mt => mt && mt.dispose && mt.dispose());
    }
  });
}

function loadModel(url){
  spinner.classList.remove('hidden');
  loadPct.textContent = ' 0%';

  loader.load(
    url,
    gltf => {
      if(currentModel){
        scene.remove(currentModel);
        disposeModel(currentModel);
      }
      const m = gltf.scene;

      // Auto-scale + center the model
      const box = new THREE.Box3().setFromObject(m);
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      const maxDim = Math.max(size.x, size.y, size.z);
      const scale  = 1.7 / maxDim;
      m.scale.setScalar(scale);
      m.position.x = -center.x * scale;
      m.position.y = -center.y * scale + 0.25;
      m.position.z = -center.z * scale;
      modelBobBase = m.position.y;

      // Keep the model's authored materials untouched — only enable shadows
      m.traverse(c => {
        if(!c.isMesh) return;
        c.castShadow = true;
        c.receiveShadow = true;
      });

      currentModel = m;
      scene.add(m);
      setTimeout(() => spinner.classList.add('hidden'), 180);
    },
    xhr => {
      if(xhr.total){
        const p = Math.round(xhr.loaded / xhr.total * 100);
        loadPct.textContent = ' ' + p + '%';
      }
    },
    err => {
      console.warn('GLB load failed:', err);
      loadPct.textContent = ' FAILED';
      if(currentModel){
        scene.remove(currentModel);
        disposeModel(currentModel);
      }
      // Pretty fallback — icosahedron in brand colors
      const fb = new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.8, 1),
        new THREE.MeshStandardMaterial({
          color: 0x7c5cff, metalness: 0.45, roughness: 0.22, envMapIntensity: 1.6
        })
      );
      fb.castShadow = true;
      modelBobBase = 0.25;
      fb.position.y = modelBobBase;
      currentModel = fb;
      scene.add(fb);
      setTimeout(() => spinner.classList.add('hidden'), 220);
    }
  );
}

loadBtn.addEventListener('click', () => {
  const u = urlInput.value.trim();
  if(u) loadModel(u);
});
urlInput.addEventListener('keydown', e => {
  if(e.key === 'Enter') loadBtn.click();
});

// Initial load
loadModel(urlInput.value);

// ── ANIMATION LOOP ──
const clock = new THREE.Clock();
function animate(){
  requestAnimationFrame(animate);
  const t = clock.getElapsedTime();

  // Subtle floating bob
  if(currentModel){
    currentModel.position.y = modelBobBase + Math.sin(t * 1.4) * 0.06;
  }

  controls.update();
  renderer.render(scene, camera);
}
animate();

// ── RESIZE ──
function onResize(){
  const w = card.clientWidth;
  const h = card.clientHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
}
addEventListener('resize', onResize);

// ════════════════════════════
// BUTTON RIPPLE EFFECT
// ════════════════════════════
document.querySelectorAll('.btn').forEach(b => {
  b.addEventListener('click', e => {
    const r = document.createElement('span');
    const rc = b.getBoundingClientRect();
    r.style.cssText = `
      position:absolute;
      left:${e.clientX - rc.left}px;
      top:${e.clientY - rc.top}px;
      width:8px;height:8px;border-radius:50%;
      background:rgba(255,255,255,0.45);
      transform:translate(-50%,-50%) scale(0);
      animation:rip .6s ease-out forwards;
      pointer-events:none;
    `;
    b.appendChild(r);
    setTimeout(() => r.remove(), 650);
  });
});
const rs = document.createElement('style');
rs.textContent = `@keyframes rip{to{transform:translate(-50%,-50%) scale(40);opacity:0;}}`;
document.head.appendChild(rs);

// ════════════════════════════
// CURSOR SPOTLIGHT — follows mouse with smooth lerp
// ════════════════════════════
(function(){
  const spot = document.getElementById('cursorSpot');
  let tx = innerWidth/2, ty = innerHeight/2, cx = tx, cy = ty;
  let active = false;
  addEventListener('mousemove', e => {
    tx = e.clientX; ty = e.clientY;
    if(!active){ active = true; spot.classList.add('active'); }
  }, { passive: true });
  addEventListener('mouseleave', () => { active = false; spot.classList.remove('active'); });
  (function loop(){
    cx += (tx - cx) * 0.12;
    cy += (ty - cy) * 0.12;
    spot.style.transform = `translate(${cx}px, ${cy}px) translate(-50%, -50%)`;
    requestAnimationFrame(loop);
  })();
})();

// ════════════════════════════
// MAGNETIC BUTTONS — pull toward cursor
// ════════════════════════════
document.querySelectorAll('.btn-cta, .nav-actions .btn-primary').forEach(btn => {
  btn.style.transition = 'transform .35s cubic-bezier(.22,.61,.36,1), box-shadow .25s';
  btn.addEventListener('mousemove', e => {
    const r = btn.getBoundingClientRect();
    const x = e.clientX - r.left - r.width/2;
    const y = e.clientY - r.top  - r.height/2;
    btn.style.transform = `translate(${x*0.22}px, ${y*0.32}px)`;
  });
  btn.addEventListener('mouseleave', () => { btn.style.transform = ''; });
});

// ════════════════════════════
// 3D TILT on feature cards (mouse parallax)
// ════════════════════════════
document.querySelectorAll('.feat-card').forEach(c => {
  c.addEventListener('mousemove', e => {
    const r = c.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width  - 0.5;
    const py = (e.clientY - r.top)  / r.height - 0.5;
    c.style.transform = `perspective(900px) rotateY(${px*9}deg) rotateX(${-py*9}deg) translateY(-6px)`;
  });
  c.addEventListener('mouseleave', () => { c.style.transform = ''; });
});

// ════════════════════════════
// HERO PARALLAX on mouse move (depth perception)
// ════════════════════════════
(function(){
  const heroLeft  = document.querySelector('.hero-left');
  const heroRight = document.querySelector('.hero-right');
  if(!heroLeft || !heroRight) return;
  let tx = 0, ty = 0, cx = 0, cy = 0;
  addEventListener('mousemove', e => {
    tx = (e.clientX / innerWidth  - 0.5);
    ty = (e.clientY / innerHeight - 0.5);
  }, { passive: true });
  (function loop(){
    cx += (tx - cx) * 0.04;
    cy += (ty - cy) * 0.04;
    heroLeft.style.transform  = `translate(${cx * 12}px, ${cy * 8}px)`;
    heroRight.style.transform = `translate(${cx * -18}px, ${cy * -12}px)`;
    requestAnimationFrame(loop);
  })();
})();

// ════════════════════════════
// SCROLL PARALLAX on aurora blobs
// ════════════════════════════
(function(){
  const blobs = document.querySelectorAll('.aurora');
  addEventListener('scroll', () => {
    const y = scrollY;
    blobs.forEach((b, i) => {
      const speed = [0.3, 0.18, 0.45, 0.25][i] || 0.3;
      b.style.translate = `0 ${y * -speed}px`;
    });
  }, { passive: true });
})();
