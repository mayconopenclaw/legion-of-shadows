/* ============================================================
   LS.T — touch controls (joystick, drag-look, action buttons)
   ============================================================ */
(function(){
  const LS = window.LS = window.LS || {};
  const T = LS.T = {active:false};

  const DEAD = 0.16;

  T.init = function(){
    const G = LS.G, C = LS.C;
    if(!G || !G.isTouch) return;
    T.active = true;
    const input = G.input;

    const stickZone = document.getElementById('stick-zone');
    const stickBase = document.getElementById('stick-base');
    const knob = document.getElementById('stick-knob');
    const lookZone = document.getElementById('look-zone');
    const rotateHint = document.getElementById('rotate-hint');
    if(!stickZone || !lookZone) return;

    /* ---------- virtual joystick: dynamic origin inside left zone ---------- */
    let sid = null, sCx = 0, sCy = 0, sR = 52;
    const stickHome = ()=>{
      stickBase.style.left = ''; stickBase.style.bottom = '';
      stickBase.classList.remove('live');
      knob.style.transform = '';
      input.analogX = 0; input.analogY = 0;
    };
    stickZone.addEventListener('pointerdown', (e)=>{
      if(G.state!=='playing' || sid!==null) return;
      e.preventDefault();
      sid = e.pointerId;
      try{ stickZone.setPointerCapture(sid); }catch(err){}
      const rect = stickZone.getBoundingClientRect();
      const W = stickBase.offsetWidth || 124;
      sR = W * 0.42;
      sCx = Math.max(W/2, Math.min(rect.width - W/2, e.clientX - rect.left));
      sCy = Math.max(W/2, Math.min(rect.height - W/2, e.clientY - rect.top));
      stickBase.style.left = (sCx - W/2) + 'px';
      stickBase.style.bottom = (rect.height - sCy - W/2) + 'px';
      stickBase.classList.add('live');
      input.run = false;
      T._stickDown = true;
    }, {passive:false});

    stickZone.addEventListener('pointermove', (e)=>{
      if(e.pointerId !== sid) return;
      e.preventDefault();
      let dx = e.clientX - (stickZone.getBoundingClientRect().left + sCx);
      let dy = e.clientY - (stickZone.getBoundingClientRect().top + sCy);
      const d = Math.hypot(dx, dy);
      if(d > sR){ dx = dx/d*sR; dy = dy/d*sR; }
      knob.style.transform = 'translate(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px)';
      let ax = dx / sR, ay = -dy / sR;
      const mag = Math.hypot(ax, ay);
      if(mag < DEAD){ ax = 0; ay = 0; }
      else { const k = Math.min(1, (mag - DEAD) / (1 - DEAD)) / mag; ax *= k; ay *= k; }
      input.analogX = ax; input.analogY = ay;
      input.run = (ay > 0.9 || Math.abs(ax) > 0.94);
    }, {passive:false});

    const stickEnd = (e)=>{
      if(e.pointerId !== sid) return;
      sid = null; T._stickDown = false;
      stickHome();
    };
    stickZone.addEventListener('pointerup', stickEnd);
    stickZone.addEventListener('pointercancel', stickEnd);
    stickZone.addEventListener('lostpointercapture', (e)=>{ if(sid===null) stickHome(); });

    /* ---------- look: drag anywhere on the right zone ---------- */
    let lid = null, lx = 0, ly = 0;
    const LSENS = 0.0042;
    lookZone.addEventListener('pointerdown', (e)=>{
      if(G.state!=='playing' || lid!==null) return;
      e.preventDefault();
      lid = e.pointerId; lx = e.clientX; ly = e.clientY;
      try{ lookZone.setPointerCapture(lid); }catch(err){}
    }, {passive:false});
    lookZone.addEventListener('pointermove', (e)=>{
      if(e.pointerId !== lid) return;
      e.preventDefault();
      const dx = e.clientX - lx, dy = e.clientY - ly;
      lx = e.clientX; ly = e.clientY;
      const k = G.sens * LSENS * (1 - 0.35*(LS.C.player.ads||0));
      input.lookX += dx * k;
      input.lookY += dy * k * 0.85;
    }, {passive:false});
    const lookEnd = (e)=>{ if(e.pointerId === lid) lid = null; };
    lookZone.addEventListener('pointerup', lookEnd);
    lookZone.addEventListener('pointercancel', lookEnd);

    /* ---------- action buttons ---------- */
    const hold = (id, onDown, onUp)=>{
      const el = document.getElementById(id); if(!el) return;
      el.addEventListener('pointerdown', (e)=>{
        e.preventDefault(); e.stopPropagation();
        if(G.state!=='playing') return;
        el.classList.add('down');
        try{ el.setPointerCapture(e.pointerId); }catch(err){}
        onDown && onDown();
      }, {passive:false});
      const up = (e)=>{ el.classList.remove('down'); onUp && onUp(); };
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
      el.addEventListener('lostpointercapture', up);
    };

    hold('tb-fire', ()=>{ input.fireHeld = true; C.shoot(); }, ()=>{ input.fireHeld = false; });
    hold('tb-reload', ()=>{ C.startReload(); });
    hold('tb-extract', ()=>{ C.tryExtract(); });
    hold('tb-cmd', ()=>{ C.cycleCommand(); });
    hold('tb-ads', ()=>{ input.ads = !input.ads; document.getElementById('tb-ads').classList.toggle('down', !!input.ads); });

    const pauseBtn = document.getElementById('tb-pause');
    if(pauseBtn) pauseBtn.addEventListener('pointerdown', (e)=>{ e.preventDefault(); e.stopPropagation(); G.pause(); }, {passive:false});

    // iOS / Android gesture hygiene
    const kill = (e)=>e.preventDefault();
    document.addEventListener('gesturestart', kill, {passive:false});
    document.addEventListener('gesturechange', kill, {passive:false});
    document.addEventListener('dblclick', kill, {passive:false});

    // extraction button pulse when a body is eligible
    setInterval(()=>{
      const ex = document.getElementById('tb-extract'); if(!ex) return;
      const p = C.player;
      const ok = G.state==='playing' && p && C.nearestCorpse && C.nearestCorpse() && C.shadows.length < C.armyCap() && p.energy >= 20;
      ex.classList.toggle('ready', !!ok);
    }, 140);

    // rotate hint (portrait phones)
    const checkOrient = ()=>{
      if(!rotateHint) return;
      const portrait = window.innerHeight > window.innerWidth * 1.12;
      if(portrait && G.state==='playing' && !T._hinted){
        T._hinted = true;
        rotateHint.style.display = 'block';
        rotateHint.style.animation = 'none';
        void rotateHint.offsetWidth;
        rotateHint.style.animation = 'rotFade 6s forwards';
        setTimeout(()=>{ rotateHint.style.display = 'none'; }, 6200);
      }
    };
    T.onStart = ()=>{
      if(sid!==null){ sid=null; stickHome(); }
      lid = null;
      input.analogX = input.analogY = 0; input.fireHeld = false; input.ads = false;
      const a = document.getElementById('tb-ads'); if(a) a.classList.remove('down');
      T._hinted = false;
      checkOrient();
      // landscape lock when running standalone/fullscreen (Android); ignored elsewhere
      try{
        const de = document.documentElement;
        if((document.fullscreenElement || navigator.standalone || window.matchMedia('(display-mode: standalone)').matches) && screen.orientation && screen.orientation.lock){
          screen.orientation.lock('landscape').catch(()=>{});
        }
      }catch(err){}
    };
    T.hideHint = ()=>{ if(rotateHint) rotateHint.style.display='none'; };
  };
})();
