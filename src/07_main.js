/* ============================================================
   LS.G — glue: state machine, input, loop, test hooks
   ============================================================ */
(function(){
  const LS = window.LS;
  const C = LS.C, R = LS.R, UI = LS.UI, SND = LS.SND;

  const G = LS.G = {
    state:'menu', time:0, last:0, sens:1, vol:0.7, quality:'mid', shakeOn:true,
    startedOnce:false, accum:0, frames:0, fps:0, _fpsT:0,
    isTouch:false, perfScale:1, autoPerf:true, _lowFps:0
  };
  const keys = {};
  const input = {fwd:false,back:false,left:false,right:false,run:false,ads:false,lookX:0,lookY:0,
                 analogX:0, analogY:0, fireHeld:false};
  G.input = input;
  let canvas;
  const SETTINGS_KEY = 'los_settings_v1', BEST_KEY = 'los_best_v1';

  function loadSettings(){
    let s = null;
    try{ s = JSON.parse(localStorage.getItem(SETTINGS_KEY)||'null'); }catch(e){}
    if(s){
      G.sens = s.sens||1; G.vol = s.vol===undefined?0.7:s.vol; G.quality = s.quality||'mid'; G.shakeOn = s.shake===undefined?true:!!s.shake;
    } else {
      // defaults per device: phones start light (adaptive perf climbs if the GPU can take it)
      G.sens = 1; G.vol = 0.7; G.shakeOn = true;
      G.quality = G.isTouch ? 'low' : 'mid';
    }
  }
  function baseQualityH(q){ return q==='low'?240:(q==='high'?400:320); }
  function applyPerf(){
    const h = Math.max(140, Math.round(baseQualityH(G.quality) * G.perfScale));
    R.setQuality(h);
  }
  function saveSettings(){
    try{ localStorage.setItem(SETTINGS_KEY, JSON.stringify({sens:G.sens, vol:G.vol, quality:G.quality, shake:G.shakeOn})); }catch(e){}
  }
  function applySettings(){
    if(SND.ready) SND.setVolume(G.vol);
    R.setQuality({low:240, mid:320, high:400}[G.quality]||320);
    UI.el['set-sens'].value = G.sens; UI.el['out-sens'].textContent = G.sens.toFixed(1);
    UI.el['set-vol'].value = Math.round(G.vol*100); UI.el['out-vol'].textContent = Math.round(G.vol*100)+'%';
    UI.el['set-qual'].value = G.quality; UI.el['set-shake'].checked = G.shakeOn;
  }

  function soundOn(){
    SND.init(G.vol); SND.resume();
  }

  /* ---------- pointer lock ---------- */
  function lockPointer(){
    if(G.isTouch) return;
    if(!canvas.requestPointerLock) return;
    try{ const p = canvas.requestPointerLock(); if(p && p.catch) p.catch(()=>{}); }catch(e){}
  }
  function unlockPointer(){
    try{ if(document.pointerLockElement) document.exitPointerLock(); }catch(e){}
  }

  /* ---------- state transitions ---------- */
  G.startGame = function(){
    soundOn();
    C.resetRun();
    G.state = 'playing';
    G.startedOnce = true;
    UI.setHud(true); UI.showScreen(null);
    UI.command('follow');
    C.director.setStage(0);
    SND.startAmbient();
    if(LS.T && LS.T.onStart) LS.T.onStart();
    lockPointer();
  };
  G.pause = function(){
    if(G.state!=='playing') return;
    G.state = 'paused';
    input.fireHeld = false;
    unlockPointer();
    clearKeys();
    UI.showScreen('scr-pause');
  };
  G.resume = function(){
    if(G.state!=='paused') return;
    G.state='playing';
    UI.showScreen(null);
    lockPointer();
  };
  G.toMenu = function(){
    G.state='menu'; unlockPointer(); clearKeys();
    UI.setHud(false); UI.showScreen('scr-title');
    C.resetRun();
    SND.stopAmbient();
    updateRecord();
  };
  G.onDefeat = function(){
    if(G.state!=='playing') return;
    G.state='dead'; unlockPointer(); clearKeys();
    UI.fillStats('defeat');
    setTimeout(()=>{ if(G.state==='dead'){ UI.setHud(false); UI.showScreen('scr-defeat'); SND.stopAmbient(); } }, 900);
  };
  G.onVictory = function(){
    if(G.state!=='playing') return;
    G.state='victory'; unlockPointer(); clearKeys();
    UI.fillStats('victory');
    try{
      const b = JSON.parse(localStorage.getItem(BEST_KEY)||'{}');
      const t = C.time;
      const rec = {time: (b.time? Math.min(b.time,t):t), kills: Math.max(b.kills||0, C.stats.kills), runs:(b.runs||0)+1};
      localStorage.setItem(BEST_KEY, JSON.stringify(rec));
    }catch(e){}
    setTimeout(()=>{ if(G.state==='victory'){ UI.setHud(false); UI.showScreen('scr-victory'); SND.stopAmbient(); } }, 1400);
  };
  function updateRecord(){
    try{
      const b = JSON.parse(localStorage.getItem(BEST_KEY)||'{}');
      UI.el['title-record'].textContent = b.time? ('MELHOR TEMPO  ' + UI.fmtTime(b.time) + '   ·   ABATES  ' + b.kills + '   ·   JOGOS  ' + b.runs) : '';
    }catch(e){}
  }

  /* ---------- input ---------- */
  function clearKeys(){
    for(const k in keys) keys[k]=false;
    input.fwd=input.back=input.left=input.right=input.run=input.ads=false;
    input.lookX=0; input.lookY=0;
    input.analogX=0; input.analogY=0; input.fireHeld=false;
  }
  function bindInput(){
    window.addEventListener('keydown', (e)=>{
      if(e.repeat) return;
      keys[e.code] = true;
      if(e.code==='Escape'){ e.preventDefault(); if(G.state==='playing') G.pause(); else if(G.state==='paused') G.resume(); return; }
      if(G.state!=='playing') return;
      if(e.code==='KeyR') C.startReload();
      if(e.code==='KeyE') C.tryExtract();
      if(e.code==='KeyF') C.cycleCommand();
      if(['KeyW','KeyA','KeyS','KeyD','ShiftLeft','ShiftRight','Space'].includes(e.code)) e.preventDefault();
    }, {passive:false});
    window.addEventListener('keyup', (e)=>{ keys[e.code]=false; });
    window.addEventListener('blur', ()=>{ clearKeys(); if(G.state==='playing') G.pause(); });
    document.addEventListener('visibilitychange', ()=>{ if(document.hidden && G.state==='playing') G.pause(); });

    document.addEventListener('mousemove', (e)=>{
      if(G.state!=='playing' || G.isTouch) return;
      if(document.pointerLockElement !== canvas && G.lockRequired!==false) return;
      const sens = G.sens*0.0019;
      input.lookX += (e.movementX||0)*sens;
      input.lookY += (e.movementY||0)*sens*0.85;
    });
    canvas.addEventListener('mousedown', (e)=>{
      if(G.state!=='playing' || G.isTouch) return;
      if(document.pointerLockElement!==canvas && G.lockRequired!==false){ lockPointer(); return; }
      if(e.button===0){ input.fire = true; C.shoot(); }
      if(e.button===2){ input.ads = true; }
    });
    window.addEventListener('mouseup', (e)=>{
      if(e.button===0) input.fire=false;
      if(e.button===2) input.ads=false;
    });
    canvas.addEventListener('contextmenu', e=>e.preventDefault());
    window.addEventListener('resize', ()=>{ R.resize(); });
    document.addEventListener('pointerlockchange', ()=>{
      if(document.pointerLockElement!==canvas && G.state==='playing' && G.lockRequired!==false) G.pause();
    });
  }

  function gatherInput(dt){
    input.fwd = !!keys['KeyW'] || !!keys['ArrowUp'];
    input.back = !!keys['KeyS'] || !!keys['ArrowDown'];
    input.left = !!keys['KeyA'] || !!keys['ArrowLeft'];
    input.right = !!keys['KeyD'] || !!keys['ArrowRight'];
    input.run = !!keys['ShiftLeft'] || !!keys['ShiftRight'];
    input.ads = input.ads || false;
    return input;
  }

  /* ---------- aimed enemy lookup (for HUD nameplate) ---------- */
  G.getAimedEnemy = function(){
    const p = C.player; if(!p) return null;
    const PH = R.H||320, P = (R.W||568)/2/Math.tan(Math.PI/6);
    let best=null, bd=1e9;
    for(const e of C.enemies){
      if(e.dead) continue;
      const dx=e.x-p.x, dy=e.y-p.y, d=Math.hypot(dx,dy);
      if(d>25) continue;
      let da = Math.atan2(dy,dx) - p.a; while(da>Math.PI) da-=6.2832; while(da<-Math.PI) da+=6.2832;
      const tol = Math.atan2(e.cfg.radius*1.05, Math.max(0.4,d));
      if(Math.abs(da) > tol*1.25) continue;
      if(!C.los(p.x,p.y,e.x,e.y)) continue;
      const z = 0.55 + (p.pitch*PH)*d/P;
      if(z<-0.05 || z>e.cfg.height*1.02) continue;
      if(d<bd){ bd=d; best=e; }
    }
    return best;
  };

  /* ---------- menu wiring ---------- */
  function bindMenus(){
    document.querySelectorAll('[data-act]').forEach(btn=>{
      btn.addEventListener('click', ()=>{
        const a = btn.getAttribute('data-act');
        if(SND.ready) SND.ui(); else soundOn();
        if(a==='start') G.startGame();
        else if(a==='howto'){ UI.showScreen('scr-howto'); }
        else if(a==='settings'){ G._settingsFrom = G.state; UI.showScreen('scr-settings'); }
        else if(a==='credits'){ UI.showScreen('scr-credits'); }
        else if(a==='back'){ if(G._settingsFrom==='paused' || G.state==='paused'){ UI.showScreen('scr-pause'); } else UI.showScreen('scr-title'); }
        else if(a==='resume') G.resume();
        else if(a==='restart') G.startGame();
        else if(a==='quit') G.toMenu();
      });
    });
    // settings controls
    UI.el['set-sens'].addEventListener('input', (e)=>{ G.sens = parseFloat(e.target.value); UI.el['out-sens'].textContent = G.sens.toFixed(1); saveSettings(); });
    UI.el['set-vol'].addEventListener('input', (e)=>{ G.vol = parseInt(e.target.value,10)/100; UI.el['out-vol'].textContent = e.target.value+'%'; if(SND.ready) SND.setVolume(G.vol); saveSettings(); });
    UI.el['set-qual'].addEventListener('change', (e)=>{ G.quality = e.target.value; R.setQuality({low:240,mid:320,high:400}[G.quality]||320); saveSettings(); });
    UI.el['set-shake'].addEventListener('change', (e)=>{ G.shakeOn = e.target.checked; saveSettings(); });
    // Esc / Enter shortcuts
    window.addEventListener('keydown', (e)=>{
      if(e.code==='Enter' && (G.state==='menu' || G.state==='dead' || G.state==='victory')){
        if(document.querySelector('.screen.active')?.id==='scr-title') G.startGame();
      }
    });
  }

  /* ---------- main loop ---------- */
  function loop(ts){
    requestAnimationFrame(loop);
    if(!G.last) G.last = ts;
    let dt = (ts - G.last)/1000;
    G.last = ts;
    if(dt>0.05) dt = 0.05;
    if(dt<=0) dt = 0.016;

    // fps meter (for tests/debug)
    G.frames++;
    if(ts - (G._fpsT||0) > 1000){
      G.fps = G.frames; G.frames=0; G._fpsT = ts;
      if(G.autoPerf && G.state==='playing' && ts > 4000){
        const low = G.isTouch ? 34 : 32, high = G.isTouch ? 52 : 55, floor = G.isTouch ? 0.60 : 0.78;
        if(G.fps < low){ G._lowFps++; if(G._lowFps>=1 && G.perfScale>floor){ G.perfScale = Math.max(floor, +(G.perfScale-0.1).toFixed(2)); applyPerf(); } }
        else if(G.fps > high && G.perfScale < 1){ G._lowFps = 0; G.perfScale = Math.min(1, +(G.perfScale+0.05).toFixed(2)); applyPerf(); }
        else G._lowFps = 0;
      }
    }

    if(G.state==='playing'){
      const inp = gatherInput(dt);
      if(input.fireHeld) C.shoot();
      C.update(dt, inp);
      input.lookX = 0; input.lookY = 0;
      if(C.player.dead) { G.onDefeat(); }
      UI.update(ts);
      renderFrame();
    } else if(G.state==='paused'){
      renderFrame();
    } else if(G.state==='menu'){
      // attract mode: slow drifting camera
      const t = ts/1000;
      if(C.player){
        const cam = {x:16.0+Math.sin(t*0.08)*1.2, y:18.0, a:-Math.PI/2 + Math.sin(t*0.13)*0.55, pitch:0.02+Math.sin(t*0.09)*0.02, shakeY:0};
        renderWithCam(cam, t);
      }
    } else if(G.state==='dead' || G.state==='victory'){
      renderFrame();
    }
  }

  function renderFrame(){
    if(!C.player) return;
    let fs = C.buildFrameState();
    if(!G.shakeOn) fs.cam.shakeY = 0;
    R.frame(fs);
    G._frame = fs;
  }
  function renderWithCam(cam, t){
    // build sprites once from current world
    const sprites = [];
    for(const e of C.enemies){ if(!e.dead) sprites.push({tex:LS.A.get(e.cfg.sprite), x:e.x, y:e.y, z0:0, z1:e.cfg.height, light:0.95, wscale:1, alpha:1}); }
    R.frame({cam, sprites, groundFx:[], glows:[], dust:C.dust.map(d=>({x:d.x,y:d.y,z:d.z,ph:t*d.sp+d.ph,a:d.a,color:d.color})), lights:C.lights, weapon:{recoil:0,reload:0,muzzle:0,sway:0,ads:0}, time:t, ambient:1});
  }

  /* ---------- boot ---------- */
  G.boot = async function(){
    canvas = document.getElementById('scene');
    G.isTouch = (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) ||
                (navigator.maxTouchPoints > 0 && Math.min(screen.width||9999, screen.height||9999) < 820);
    document.body.classList.toggle('touch', !!G.isTouch);
    UI.init();
    loadSettings();
    R.touch = !!G.isTouch;
    R.bloomMode = G.isTouch ? 'cheap' : 'full';
    R.init(canvas);
    if(R.glInit && !/nogl/.test(location.search)) R.glInit();
    applyPerf();
    try{ await LS.A.init(); }catch(e){ console.warn('asset load', e); }
    // apply key art background
    if(LS.A.keyart && UI.el['title-bg']){
      const c = document.createElement('canvas');
      const iw = LS.A.keyart.naturalWidth, ih = LS.A.keyart.naturalHeight;
      const tw = 1400; c.width = tw; c.height = Math.round(ih*tw/iw);
      c.getContext('2d').drawImage(LS.A.keyart, 0,0, c.width, c.height);
      UI.el['title-bg'].style.backgroundImage = 'url(' + c.toDataURL('image/jpeg', 0.78) + ')';
    }
    UI.el['set-sens'].value = G.sens; UI.el['out-sens'].textContent = G.sens.toFixed(1);
    UI.el['set-vol'].value = Math.round(G.vol*100); UI.el['out-vol'].textContent = Math.round(G.vol*100)+'%';
    UI.el['set-qual'].value = G.quality; UI.el['set-shake'].checked = G.shakeOn;
    G.perfScale = 1;

    C.resetRun();
    bindInput(); bindMenus();
    if(LS.T && LS.T.init) LS.T.init();
    UI.setHud(false);
    UI.showScreen('scr-title');
    updateRecord();
    G.state = 'menu';
    G.lockRequired = true;
    requestAnimationFrame(loop);
    G.ready = true;
  };

  /* ---------- test hooks ---------- */
  window.LS_TEST = {
    isReady: ()=>!!G.ready,
    state: ()=>G.state,
    start: ()=>{ G.lockRequired = false; G.startGame(); G.lockRequired = false; },
    snap: ()=>C.snapshot(),
    frameState: ()=>G._frame,
    fps: ()=>G.fps,
    teleport: (x,y,a)=>{ C.player.x=x; C.player.y=y; if(a!==undefined) C.player.a=a; },
    look: (da,dp)=>{ C.player.a += da||0; if(dp!==undefined) C.player.pitch = dp; },
    aimAt: (x,y)=>{ const p=C.player; p.a = Math.atan2(y-p.y, x-p.x); p.pitch = 0; },
    aimAtNearest: ()=>{ const p=C.player; let b=null,bd=1e9; for(const e of C.enemies){ if(e.dead) continue; const d=Math.hypot(e.x-p.x,e.y-p.y); if(d<bd){bd=d;b=e;} } if(b){ const p2=C.player; p2.a=Math.atan2(b.y-p2.y,b.x-p2.x); p2.pitch=0; } return b?{x:b.x,y:b.y,dist:bd,type:b.type}:null; },
    shoot: ()=>{ C.player.fireCd = 0; return C.shoot(); },
    reload: ()=>C.startReload(),
    pressE: ()=>C.tryExtract(),
    pressF: ()=>C.cycleCommand(),
    key: (code, down)=>{ keys[code]=down; },
    step: (dt, n)=>{ dt=dt||0.016; for(let i=0;i<(n||1);i++){ C.update(dt, gatherInput(dt)); } },
    spawn: (type, x, y)=>{ const e = C.spawnEnemy(type, x, y); return {id:e.id, x:e.x, y:e.y, hp:e.hp}; },
    damagePlayer: (n)=>C.damagePlayer(n||10, C.player.x, C.player.y),
    hurtNearest: (n)=>{ const p=C.player; let b=null,bd=1e9; for(const e of C.enemies){ if(e.dead) continue; const d=Math.hypot(e.x-p.x,e.y-p.y); if(d<bd){bd=d;b=e;} } if(b){ C.damageEnemy(b, n||50, false, b.x,b.y,0.6,'test'); return {hp:b.hp, dead:b.dead}; } return null; },
    killAll: ()=>{ for(const e of C.enemies.slice()){ if(!e.dead){ C.damageEnemy(e, 99999, false, e.x, e.y, 0.5, 'test'); } } },
    setGod: (on)=>{ G.god = !!on; },
    skipTo: (stage)=>{ C.enemies.length=0; C.corpses.length=0; C.boss=null; C.bossIntro=0; C.director.setStage(stage); },
    shadowCount: ()=>C.shadows.length,
    giveEnergy: (n)=>{ C.player.energy = Math.min(C.player.maxEnergy, C.player.energy + (n||50)); },
    spawnShadowAt: (type,x,y)=>{ const s=C.makeShadow(type,x,y); s.spawnT=0; s.slot=C.shadows.length; C.shadows.push(s); return s.id; },
    enemyAttack: ()=>{ for(const e of C.enemies){ e.state='chase'; e.cd=0; } },
    setBossPhase: (ph)=>{ if(C.boss){ C.boss.hp = C.boss.maxHp*(ph===1?1:ph===2?0.6:0.3); } },
    nearest: ()=>{ const p=C.player; let b=null,bd=1e9; for(const e of C.enemies){ if(e.dead) continue; const d=Math.hypot(e.x-p.x,e.y-p.y); if(d<bd){bd=d;b=e;} } return b?{x:b.x,y:b.y,type:b.type,hp:b.hp,state:b.state,dist:bd}:null; },
    forceBossAttack: ()=>{ if(C.boss){ C.boss.cd=0; } },
    info: ()=>({W:R.W,H:R.H,fps:G.fps,shots:C.stats.shots,hits:C.stats.hits,sprites:(G._frame?G._frame.sprites.length:0),touch:G.isTouch,perf:G.perfScale,bloom:R.bloomMode,quality:G.quality,gl:!!R.glReady}),
    autoPerf: (on)=>{ G.autoPerf = !!on; },
    isTouch: ()=>G.isTouch,
    input: ()=>({ax:input.analogX, ay:input.analogY, fireHeld:input.fireHeld, ads:input.ads, lookX:input.lookX, lookY:input.lookY}),
    pauseTouch: ()=>G.pause(),
    playerState: ()=>({x:C.player.x, y:C.player.y, a:C.player.a, pitch:C.player.pitch, ads:C.player.ads, mag:C.player.mag, hp:C.player.hp}),
    skipTimeout: ()=>{ /* noop */ }
  };

  // god mode guard
  const _dmg = C.damagePlayer;
  C.damagePlayer = function(dmg, fx, fy){
    if(G.god) return;
    if(G.state==='playing' && !G.shakeOn) C.shake = 0;
    return _dmg.apply(C, arguments);
  };

  document.addEventListener('DOMContentLoaded', ()=>{ G.boot(); });
  if(document.readyState!=='loading' && !G.ready){ G.boot(); }
})();
