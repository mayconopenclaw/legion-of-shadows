/* ============================================================
   LS.R — software raycasting renderer (walls, floor, billboards)
   + display pass (bloom, glows, weapon, muzzle)
   ============================================================ */
(function(){
  const LS = window.LS = window.LS || {};
  const R = LS.R = {};

  const FOV = Math.PI/3.0;
  let W=568,H=320;
  let buf, bctx, img, pix32, zbuf, disp, dctx, bloomC, bloomX, bloomD=0.25;
  let quality = 320;
  let camX=0,camY=1,camA=0,camPitch=0,camH=0.55;
  let dirX=1,dirY=0,planeX=0,planeY=0,projPlane=0,horizon=0;
  let dispW=0,dispH=0;
  const FOG = {r:14,g:17,b:38};

  /* ---------- procedural textures ---------- */
  function hash(x,y,s){
    let h = x*374761393 + y*668265263 + (s||0)*1442695041;
    h = (h ^ (h>>>13)) * 1274126177;
    return ((h ^ (h>>>16)) >>> 0) / 4294967295;
  }
  function makeTex(fn, size){
    const n = size||128, d = new Uint32Array(n*n);
    for(let y=0;y<n;y++)for(let x=0;x<n;x++){
      const c = fn(x,y,n);
      d[y*n+x] = 0xff000000 | (Math.max(0,Math.min(255,c[2]))<<16) | (Math.max(0,Math.min(255,c[1]))<<8) | Math.max(0,Math.min(255,c[0]));
    }
    return {w:n,h:n,d};
  }
  function brickTex(seed, base, moss, opt){
    opt = opt || {};
    const n=opt.n||128, bw = opt.bw||32, bh = opt.bh||16;
    return makeTex((x,y)=>{
      const row = (y/bh)|0;
      const off = (row%2)?bw/2:0;
      const bx = (((x+off)%bw)+bw)%bw, by = y%bh;
      const mortar = (by<2)||(bx<2);
      const id = hash(((x+off)/bw)|0, row, seed);
      let r=base[0],g=base[1],b=base[2];
      const v = 0.7 + id*0.52;
      r*=v; g*=v; b*=v;
      if(!mortar){
        // soft bevel: light from upper-left, shadow lower-right
        if(by<=3 || bx<=3){ const k=0.14; r*=1+k; g*=1+k; b*=1+k*0.8; }
        if(by>=bh-3 || bx>=bw-3){ const k=0.24; r*=1-k; g*=1-k; b*=1-k*0.9; }
        // rounded corners
        const cx = Math.min(bx, bw-1-bx), cy = Math.min(by, bh-1-by);
        if(cx+cy < 4){ r*=0.8; g*=0.8; b*=0.82; }
      }
      if(moss){
        const m = hash((x/2)|0,(y/2)|0,seed+77);
        const m2 = hash((x/4)|0,(y/4)|0,seed+11);
        const mm = Math.max(0, (m*0.7+m2*0.6)-0.58);
        g += mm*50; r += mm*12; b += mm*6;
        if(!mortar && by<5 && m>0.52){ g += 24; r += 5; }
      }
      // fine stone grain + occasional darker pitting
      const grain = (hash(x,y,seed+3)-0.5)*13 + (hash(x>>1,y>>1,seed+8)-0.5)*9;
      r+=grain; g+=grain; b+=grain;
      if(hash(x,y,seed+19) > 0.992){ r*=0.7; g*=0.7; b*=0.72; }
      if(mortar){ r*=0.34; g*=0.34; b*=0.4; }
      // chipped bricks
      if(!mortar && hash(((x+off)/bw)|0, row, seed+41) > 0.88){
        if(hash(x,y,seed+42) > 0.82){ r*=0.6; g*=0.6; b*=0.64; }
      }
      // subtle warm/cool color drift per brick
      const tint = (id-0.5)*0.1;
      r += tint*base[0]; g -= tint*base[1]*0.4; b += tint*base[2]*0.3;
      return [r,g,b];
    }, n);
  }
  function makePillarTex(){
    const n=128;
    return makeTex((x,y)=>{
      const fx = Math.abs(Math.sin(x/n*Math.PI*7));
      let v = 0.48 + fx*0.44;
      const band = (y%32<3)?0.42:1;
      const cap = (y<6)?1.32:1, baseBand = (y>n-8)?0.8:1;
      const grain = (hash(x,y,9)-0.5)*0.12;
      // edge darkening for cylindrical depth
      const edge = 1 - Math.abs(x/n*2-1)*0.35;
      const c = 165*v*band*cap*baseBand*edge*(1+grain);
      return [c*0.7, c*0.74, c*0.92];
    }, n);
  }
  function makeFloorTex(){
    const n=128, tile=64;
    return makeTex((x,y)=>{
      const tx=(x/tile)|0, ty=(y/tile)|0;
      const fx=x%tile, fy=y%tile;
      const id=hash(tx,ty,5);
      let v=0.56+id*0.44;
      const seam = (fx<2||fy<2)?0.4:1;
      const bev = (fx<=3||fy<=3)?1.16:((fx>=tile-3||fy>=tile-3)?0.76:1);
      const crack = (hash(x|0,y|0,7)>0.988)?0.5:1;
      const grain=(hash(x,y,2)-0.5)*0.14 + (hash(x>>1,y>>1,4)-0.5)*0.09;
      // worn patch in the tile center
      const wear = 1 + 0.06*Math.sin((fx/tile)*Math.PI)*Math.sin((fy/tile)*Math.PI)*(id-0.4);
      const c = 100*v*seam*bev*crack*(1+grain)*wear;
      return [c*0.84, c*0.89, c*1.06];
    }, n);
  }
  function makeCeilTex(){
    const n=128;
    return makeTex((x,y)=>{
      const v = 0.35 + hash(x>>1,y>>1,13)*0.4 + (hash(x>>3,y>>3,17)-0.5)*0.12;
      const stain = hash(x>>2,y>>2,21)>0.72?0.66:1;
      const beamX = (y%32<3)?1.32:1;
      const c = 70*v*stain*beamX;
      return [c*0.68, c*0.72, c*1.02];
    }, n);
  }
  function texFromCanvas(c){
    const g = c.getContext('2d');
    const d = g.getImageData(0,0,c.width,c.height);
    return {w:c.width, h:c.height, data:d.data};
  }
  // wall torch: iron bracket + layered flame (flicker animated by the sprite layer)
  function makeFlameTex(){
    const c = document.createElement('canvas'); c.width=48; c.height=96;
    const g = c.getContext('2d');
    // bracket
    g.fillStyle='#1a1a20';
    g.fillRect(20,62,8,30);
    g.beginPath(); g.moveTo(12,66); g.lineTo(36,66); g.lineTo(30,76); g.lineTo(18,76); g.closePath(); g.fill();
    g.fillStyle='rgba(120,100,80,.5)'; g.fillRect(20,62,2,26);
    // flame layers (teardrop)
    const flame = (cx, top, bot, w, colA, colB, colC)=>{
      const grd = g.createLinearGradient(0, top, 0, bot);
      grd.addColorStop(0, colA); grd.addColorStop(0.45, colB); grd.addColorStop(1, colC);
      g.fillStyle = grd;
      g.beginPath();
      g.moveTo(cx, top);
      g.bezierCurveTo(cx+w*0.9, top+(bot-top)*0.36, cx+w, top+(bot-top)*0.72, cx, bot);
      g.bezierCurveTo(cx-w, top+(bot-top)*0.72, cx-w*0.9, top+(bot-top)*0.36, cx, top);
      g.closePath(); g.fill();
    };
    flame(24, 2, 70, 17, 'rgba(255,170,60,.92)', 'rgba(255,120,30,.85)', 'rgba(180,50,10,.25)');
    flame(24, 18, 70, 11, 'rgba(255,226,150,.95)', 'rgba(255,180,70,.85)', 'rgba(220,90,20,.2)');
    flame(24, 34, 70, 6, 'rgba(255,250,230,.98)', 'rgba(255,230,170,.8)', 'rgba(255,190,90,.1)');
    // embers
    g.fillStyle='rgba(255,190,90,.9)';
    [[12,26],[37,18],[20,10],[33,34]].forEach(([x,y])=>{ g.beginPath(); g.arc(x,y,1.4,0,6.3); g.fill(); });
    return texFromCanvas(c);
  }
  // slash arc sprite (drawn additively in the display pass)
  function makeSlashCanvas(col){
    const c = document.createElement('canvas'); c.width=160; c.height=160;
    const g = c.getContext('2d');
    g.translate(80,80);
    const grd = g.createLinearGradient(-70,-70,70,70);
    grd.addColorStop(0,'rgba(255,255,255,0)');
    grd.addColorStop(0.35, col||'rgba(150,235,255,.9)');
    grd.addColorStop(0.7,'rgba(255,255,255,.98)');
    grd.addColorStop(1,'rgba(255,255,255,0)');
    g.strokeStyle = grd; g.lineCap='round';
    g.shadowColor = col||'#7fe6ff'; g.shadowBlur = 18;
    for(const [r,lw,a] of [[56,13,0.9],[62,6,0.8],[50,4,0.6]]){
      g.globalAlpha=a; g.lineWidth=lw;
      g.beginPath(); g.arc(0,0,r,-1.25,-0.1); g.stroke();
    }
    return c;
  }
  function makeBrazierTex(){
    const c = document.createElement('canvas'); c.width=96; c.height=150;
    const g = c.getContext('2d');
    // iron bowl
    const bg = g.createLinearGradient(10,90,86,120);
    bg.addColorStop(0,'#3a3f4c'); bg.addColorStop(0.4,'#191d26'); bg.addColorStop(1,'#07090e');
    g.fillStyle=bg; g.strokeStyle='#04060a'; g.lineWidth=3;
    g.beginPath(); g.moveTo(12,92); g.quadraticCurveTo(48,128,84,92); g.lineTo(74,116); g.quadraticCurveTo(48,132,22,116); g.closePath(); g.fill(); g.stroke();
    // legs
    g.strokeStyle='#12151d'; g.lineWidth=6; g.lineCap='round';
    g.beginPath(); g.moveTo(26,116); g.lineTo(20,146); g.moveTo(70,116); g.lineTo(76,146); g.moveTo(48,124); g.lineTo(48,146); g.stroke();
    // rim
    g.fillStyle='#2a2f3b'; g.beginPath(); g.ellipse(48,92,37,10,0,0,6.3); g.fill();
    g.strokeStyle='rgba(160,175,200,.4)'; g.lineWidth=2; g.beginPath(); g.ellipse(48,92,36,9,0,3.3,6.1); g.stroke();
    // coals
    g.fillStyle='rgba(255,120,40,.85)'; g.beginPath(); g.ellipse(48,91,30,7,0,0,6.3); g.fill();
    // flames (layered)
    const fl=(cx,top,bot,w,c1,c2,c3)=>{
      const grd=g.createLinearGradient(0,top,0,bot);
      grd.addColorStop(0,c1); grd.addColorStop(0.45,c2); grd.addColorStop(1,c3);
      g.fillStyle=grd; g.beginPath(); g.moveTo(cx,top);
      g.bezierCurveTo(cx+w*0.95,top+(bot-top)*0.35,cx+w,top+(bot-top)*0.72,cx,bot);
      g.bezierCurveTo(cx-w,top+(bot-top)*0.72,cx-w*0.95,top+(bot-top)*0.35,cx,top); g.closePath(); g.fill();
    };
    fl(48,6,92,26,'rgba(255,170,60,.94)','rgba(255,110,26,.86)','rgba(170,40,8,.2)');
    fl(40,24,92,15,'rgba(255,214,130,.95)','rgba(255,160,50,.85)','rgba(200,70,10,.15)');
    fl(56,30,92,12,'rgba(255,206,110,.9)','rgba(255,140,40,.8)','rgba(200,60,10,.12)');
    fl(48,46,92,8,'rgba(255,252,235,.98)','rgba(255,225,160,.85)','rgba(255,180,80,.1)');
    g.fillStyle='rgba(255,200,110,.9)';
    [[20,40],[76,30],[30,16],[70,54],[12,66]].forEach(([x,y])=>{ g.beginPath(); g.arc(x,y,1.6,0,6.3); g.fill(); });
    return texFromCanvas(c);
  }
  function makePuffTex(){
    const c = document.createElement('canvas'); c.width=160; c.height=90;
    const g = c.getContext('2d');
    // layered soft blobs for volumetric mist
    for(const [x,y,r,a] of [[80,52,52,0.16],[50,50,38,0.12],[112,48,36,0.12],[80,40,30,0.1],[60,44,20,0.1]]){
      const grd=g.createRadialGradient(x,y,0,x,y,r);
      grd.addColorStop(0,'rgba(150,180,225,'+a+')');
      grd.addColorStop(0.6,'rgba(120,150,210,'+(a*0.45)+')');
      grd.addColorStop(1,'rgba(90,110,180,0)');
      g.fillStyle=grd; g.beginPath(); g.arc(x,y,r,0,6.3); g.fill();
    }
    return texFromCanvas(c);
  }
  let TEX = null, FLAME = null, SLASH = {}, STONE = [], PROPS = {};
  function ensureTex(){
    if(TEX) return;
    TEX = {
      1: brickTex(1,[138,128,118],false),
      2: brickTex(2,[74,88,78],true),
      3: makePillarTex(),
      4: brickTex(4,[96,58,76],true),
      5: brickTex(5,[120,112,104],false,{bw:32,bh:32}),
      floor: makeFloorTex(),
      ceil: makeCeilTex()
    };
    FLAME = makeFlameTex();
    PROPS = { brazier: makeBrazierTex(), puff: makePuffTex() };
    SLASH = {
      cyan: makeSlashCanvas('rgba(120,230,255,.95)'),
      orange: makeSlashCanvas('rgba(255,150,70,.95)'),
      red: makeSlashCanvas('rgba(255,70,80,.95)'),
      violet: makeSlashCanvas('rgba(170,110,255,.95)')
    };
  }
  R.PROPS = ()=>PROPS;
  R.FLAME = ()=>FLAME;
  R._tex = function(k){ ensureTex(); return TEX[k]; };
  R.SLASH = (k)=>SLASH[k]||SLASH.cyan;

  /* ---------- init ---------- */
  R.init = function(displayCanvas){
    disp = displayCanvas;
    dctx = disp.getContext('2d', {alpha:false, desynchronized:true});
    ensureTex();
    R.resize();
  };
  R.setQuality = function(q){ quality = q; R.resize(); };
  R.resize = function(){
    const cw = window.innerWidth, ch = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio||1, R.touch ? 1.0 : 1.5);
    dispW = Math.round(cw*dpr); dispH = Math.round(ch*dpr);
    disp.width = dispW; disp.height = dispH;
    const aspect = dispW/Math.max(1,dispH);
    H = quality;
    W = Math.max(96, Math.round(H*aspect));
    if(!buf){ buf = document.createElement('canvas'); bctx = buf.getContext('2d', {alpha:false, desynchronized:true}); }
    buf.width=W; buf.height=H;
    img = bctx.createImageData(W,H);
    pix32 = new Uint32Array(img.data.buffer);
    zbuf = new Float32Array(W);
    bloomC = bloomC || document.createElement('canvas');
    bloomC.width = Math.max(80, Math.round(W*bloomD));
    bloomC.height = Math.max(45, Math.round(H*bloomD));
    bloomX = bloomC.getContext('2d');
    projPlane = (W/2)/Math.tan(FOV/2);
    R.W=W; R.H=H; R.dispW=dispW; R.dispH=dispH;
    R.lowRes = H<=262;
    if(LS.C && LS.C.qual){
      LS.C.qual.dust = R.lowRes ? 80 : 220;
      LS.C.qual.partK = R.lowRes ? 0.62 : 1;
    }
  };

  /* ---------- lighting helpers ---------- */
  const FLA = new Float32Array(2048), FLG = new Float32Array(2048), FLB = new Float32Array(2048);
  let LX = new Float32Array(24), LY = new Float32Array(24), LI = new Float32Array(24),
      LC = new Float32Array(72), LR2 = new Float32Array(24), NL = 0;
  function prepLights(state){
    const L = state.lights || [];
    NL = Math.min(L.length, 24);
    const t = state.time || 0;
    for(let i=0;i<NL;i++){
      const l = L[i];
      LX[i]=l.x; LY[i]=l.y;
      const fl = 1 + 0.09*Math.sin(t*9.3 + i*1.7) + 0.05*Math.sin(t*23.1 + i*2.3);
      LI[i] = (l.int===undefined?1:l.int) * fl;
      const c = l.col || [1,0.62,0.3];
      LC[i*3]=c[0]; LC[i*3+1]=c[1]; LC[i*3+2]=c[2];
      LR2[i] = (l.rad||2.6); LR2[i] = LR2[i]*LR2[i];
    }
    // muzzle flash transient light
    if(state.flash && state.flash.int>0.01 && NL<24){
      const f = state.flash;
      LX[NL]=f.x; LY[NL]=f.y; LI[NL]=f.int; LC[NL*3]=f.col[0]; LC[NL*3+1]=f.col[1]; LC[NL*3+2]=f.col[2];
      LR2[NL]=f.rad*f.rad; NL++;
    }
  }
  function lightSample(wx, wy, out){
    let r=0,g=0,b=0;
    for(let k=0;k<NL;k++){
      const dx=wx-LX[k], dy=wy-LY[k];
      const d2=dx*dx+dy*dy;
      const r2=LR2[k];
      if(d2<r2){
        let a = 1 - d2/r2; a = a*a; a *= LI[k];
        r += LC[k*3]*a; g += LC[k*3+1]*a; b += LC[k*3+2]*a;
      }
    }
    out[0]=r; out[1]=g; out[2]=b;
  }

  /* ---------- scene ---------- */
  R._swFrame = function(state){
    const map = state.map || (LS.C && {w:LS.C.w,h:LS.C.h,grid:LS.C.grid}); const mw = map.w, mh = map.h, grid = map.grid;
    camX = state.cam.x; camY = state.cam.y; camA = state.cam.a;
    camH = 0.55;
    camPitch = state.cam.pitch || 0;
    dirX = Math.cos(camA); dirY = Math.sin(camA);
    const planeLen = Math.tan(FOV/2);
    planeX = -dirY*planeLen; planeY = dirX*planeLen;
    projPlane = (W/2)/Math.tan(FOV/2);
    horizon = Math.round(H*0.5 + camPitch + (state.cam.shakeY||0));
    const amb = state.ambient || 1;
    const tintR = state.tintR||1, tintG = state.tintG||1, tintB = state.tintB||1;
    prepLights(state);
    const ls = [0,0,0];

    /* floor & ceiling casting */
    const fl = TEX.floor.d, cl = TEX.ceil.d, tsz = TEX.floor.w, tmask = tsz-1, tbits = tsz-1;
    const hf = camH, hc = 1.0 - camH;
    // ceiling rows (ambient only + soft horizon glow)
    for(let y=0;y<horizon;y++){
      const p = horizon - y;
      if(p<=0) continue;
      const rowDist = (hc*projPlane)/p;
      if(rowDist>26){
        const col = 0xff000000 | (Math.min(255,FOG.b*amb)<<16)|(Math.min(255,FOG.g*amb)<<8)|Math.min(255,FOG.r*amb);
        const off=y*W; for(let x=0;x<W;x++) pix32[off+x]=col; continue;
      }
      const fog = Math.exp(-rowDist*0.085)*amb;
      const inv = 1-fog;
      const rdx0 = dirX - planeX, rdy0 = dirY - planeY;
      const stepX = rowDist*(2*planeX)/W, stepY = rowDist*(2*planeY)/W;
      let fxw = camX + rowDist*rdx0, fyw = camY + rowDist*rdy0;
      const off=y*W;
      const fr=FOG.r*inv*tintR, fg=FOG.g*inv*tintG, fb=FOG.b*inv*tintB;
      for(let x=0;x<W;x++){
        const cx = ((fxw*tsz)|0)&tmask, cy=((fyw*tsz)|0)&tmask;
        const c = cl[cy*tsz+cx];
        const r=(c&255)*fog*tintR, g=((c>>8)&255)*fog*tintG, b=((c>>16)&255)*fog*tintB;
        pix32[off+x] = 0xff000000 | (((b+fb)&255)<<16) | (((g+fg)&255)<<8) | ((r+fr)&255);
        fxw+=stepX; fyw+=stepY;
      }
    }
    // floor rows (ambient + point lights sampled every 4 px, interpolated)
    const lrA = FLA, lgA = FLG, lbA = FLB;
    for(let y=horizon;y<H;y++){
      const p = y - horizon;
      if(p<=0.5){
        const col = 0xff000000 | (Math.min(255,FOG.b*amb)<<16)|(Math.min(255,FOG.g*amb)<<8)|Math.min(255,FOG.r*amb);
        const off=y*W; for(let x=0;x<W;x++) pix32[off+x]=col; continue;
      }
      const rowDist = (hf*projPlane)/p;
      if(rowDist>26){
        const col = 0xff000000 | (Math.min(255,FOG.b*amb)<<16)|(Math.min(255,FOG.g*amb)<<8)|Math.min(255,FOG.r*amb);
        const off=y*W; for(let x=0;x<W;x++) pix32[off+x]=col; continue;
      }
      const fog = Math.exp(-rowDist*0.085)*amb;
      const inv = 1-fog;
      const rdx0 = dirX - planeX, rdy0 = dirY - planeY;
      const stepX = rowDist*(2*planeX)/W, stepY = rowDist*(2*planeY)/W;
      let fxw = camX + rowDist*rdx0, fyw = camY + rowDist*rdy0;
      const off=y*W;
      const fr=FOG.r*inv*tintR, fg=FOG.g*inv*tintG, fb=FOG.b*inv*tintB;
      if(NL>0){
        // pre-sample lights on this row every 4 pixels
        let sxw=fxw, syw=fyw, si=0;
        for(let x=0;x<W-3;x+=4){
          lightSample(sxw, syw, ls);
          lrA[si]=ls[0]; lgA[si]=ls[1]; lbA[si]=ls[2]; si++;
          sxw+=stepX*4; syw+=stepY*4;
        }
        let cur=0, nxt=1, t4=0;
        for(let x=0;x<W;x++){
          const cx=((fxw*tsz)|0)&tmask, cy=((fyw*tsz)|0)&tmask;
          const c = fl[cy*tsz+cx];
          const lr = lrA[cur] + (lrA[nxt]-lrA[cur])*(t4*0.25);
          const lg = lgA[cur] + (lgA[nxt]-lgA[cur])*(t4*0.25);
          const lb = lbA[cur] + (lbA[nxt]-lbA[cur])*(t4*0.25);
          const r=((c&255)*(fog+lr))*tintR+fr, g=(((c>>8)&255)*(fog+lg))*tintG+fg, b=(((c>>16)&255)*(fog+lb))*tintB+fb;
          pix32[off+x]=0xff000000|((b&255)<<16)|((g&255)<<8)|(r&255);
          fxw+=stepX; fyw+=stepY;
          if(++t4===4){ t4=0; cur=nxt; nxt++; if(nxt>si){ nxt=si; } }
        }
      } else {
        for(let x=0;x<W;x++){
          const cx=((fxw*tsz)|0)&tmask, cy=((fyw*tsz)|0)&tmask;
          const c = fl[cy*tsz+cx];
          const r=(c&255)*fog*tintR+fr, g=((c>>8)&255)*fog*tintG+fg, b=((c>>16)&255)*fog*tintB+fb;
          pix32[off+x]=0xff000000|((b&255)<<16)|((g&255)<<8)|(r&255);
          fxw+=stepX; fyw+=stepY;
        }
      }
    }

    /* walls: DDA + per-column point lighting */
    const posX = camX, posY = camY;
    for(let x=0;x<W;x++){
      const camXp = 2*x/W - 1;
      const rdx = dirX + planeX*camXp, rdy = dirY + planeY*camXp;
      let mapX = posX|0, mapY = posY|0;
      const ddx = rdx===0?1e30:Math.abs(1/rdx), ddy = rdy===0?1e30:Math.abs(1/rdy);
      let stepX, stepY, sideDistX, sideDistY;
      if(rdx<0){stepX=-1; sideDistX=(posX-mapX)*ddx;} else {stepX=1; sideDistX=(mapX+1-posX)*ddx;}
      if(rdy<0){stepY=-1; sideDistY=(posY-mapY)*ddy;} else {stepY=1; sideDistY=(mapY+1-posY)*ddy;}
      let hit=0, side=0, guard=0, tile=0;
      while(!hit && guard++<128){
        if(sideDistX<sideDistY){ sideDistX+=ddx; mapX+=stepX; side=0; }
        else { sideDistY+=ddy; mapY+=stepY; side=1; }
        if(mapX<0||mapY<0||mapX>=mw||mapY>=mh){ hit=1; tile=1; break; }
        tile = grid[mapY*mw+mapX];
        if(tile>0) hit=1;
      }
      let perp = side===0 ? (sideDistX-ddx) : (sideDistY-ddy);
      if(perp<0.02) perp=0.02;
      zbuf[x]=perp;
      const th = TEX[tile] || TEX[1];
      const td = th.d, tsz2=th.w;
      let wallX = side===0 ? posY + perp*rdy : posX + perp*rdx;
      wallX -= Math.floor(wallX);
      let texX = (wallX*tsz2)|0;
      if(side===0 && rdx>0) texX = tsz2-texX-1;
      if(side===1 && rdy<0) texX = tsz2-texX-1;
      const lineH = projPlane/perp;
      let yTop = horizon - (1-camH)*lineH;
      let yBot = horizon + camH*lineH;
      const fog = Math.exp(-perp*0.085)*amb;
      const sideK = side===1?0.72:1;
      const inv = 1-fog;
      let y0 = Math.max(0, Math.ceil(yTop)), y1 = Math.min(H-1, Math.floor(yBot));
      const invSpan = 1/Math.max(0.0001,(yBot-yTop));
      const fr = FOG.r*inv*tintR, fg = FOG.g*inv*tintG, fb = FOG.b*inv*tintB;
      // point lights at the wall hit point
      let lr=0, lg=0, lb=0;
      if(NL>0){
        const hx = posX + rdx*perp, hy = posY + rdy*perp;
        lightSample(hx, hy, ls);
        const k = sideK*0.92;
        lr = ls[0]*k; lg = ls[1]*k; lb = ls[2]*k;
      }
      const shBase = fog*sideK;
      for(let y=y0;y<=y1;y++){
        const ty = (((y - yTop)*invSpan)*tsz2)|0;
        const c = td[((ty&(tsz2-1))*tsz2)+texX];
        const gv = (y-yTop)*invSpan;
        // vertical gradient: darker into the ceiling, soft bounce at floor level
        let vg = 0.72 + 0.4*(1-Math.abs(gv-camH)*1.15);
        if(gv>0.9) vg *= 1 - (gv-0.9)*2.6;
        if(gv<0.06) vg *= 0.62 + gv*6;
        if(vg<0.25) vg=0.25;
        const sh = shBase*vg;
        let r=((c&255)*(sh+lr*vg))*tintR+fr, g=(((c>>8)&255)*(sh+lg*vg))*tintG+fg, b=(((c>>16)&255)*(sh+lb*vg))*tintB+fb;
        pix32[y*W+x]=0xff000000|((b&255)<<16)|((g&255)<<8)|(r&255);
      }
    }

    /* sprites */
    const invDet = 1/(planeX*dirY - dirX*planeY);
    const list = state.sprites || [];
    for(let i=0;i<list.length;i++){ const s=list[i]; const dx=s.x-camX, dy=s.y-camY; s._d = dx*dx+dy*dy; }
    list.sort((a,b)=>b._d-a._d);
    for(let i=0;i<list.length;i++){
      const s = list[i];
      const dx = s.x-camX, dy = s.y-camY;
      const tX = invDet*(dirY*dx - dirX*dy);
      const tY = invDet*(-planeY*dx + planeX*dy);
      if(tY < (s.minDist||0.22) || tY>24) continue;
      const tex = s.tex; if(!tex) continue;
      const acr = Math.cos(camA), asr = Math.sin(camA);
      const scrX = (W/2)*(1 + tX/tY);
      const hPx0 = (s.z1-s.z0)*projPlane/tY;
      const wPx = hPx0*(tex.w/tex.h)*(s.wscale||1);
      const yBot = horizon + (camH - s.z0)*projPlane/tY;
      const yTop = yBot - hPx0;
      const rot = s.rot||0, cr=Math.cos(rot), sr=Math.sin(rot);
      const mirror = !!s.mirror;
      const legShift = s.legShift||0;
      const hasXf = rot!==0 || mirror || legShift!==0;
      let left = scrX - wPx/2;
      let x0, x1, y0, y1;
      if(rot!==0){
        // rotate about the feet pivot: expand the bounding box
        const cs=[-wPx/2,-wPx/2,wPx/2,wPx/2], sn=[-hPx0,0,-hPx0,0];
        let minX=1e9,maxX=-1e9,minY=1e9,maxY=-1e9;
        for(let k=0;k<4;k++){
          const rx = cs[k]*cr - sn[k]*sr, ry = cs[k]*sr + sn[k]*cr;
          if(rx<minX)minX=rx; if(rx>maxX)maxX=rx; if(ry<minY)minY=ry; if(ry>maxY)maxY=ry;
        }
        x0 = Math.max(0, Math.ceil(scrX + minX)); x1 = Math.min(W-1, Math.floor(scrX + maxX));
        y0 = Math.max(0, Math.ceil(yBot + minY)); y1 = Math.min(H-1, Math.floor(yBot + maxY));
      } else {
        x0 = Math.max(0, Math.ceil(left)); x1 = Math.min(W-1, Math.floor(left+wPx));
        y0 = Math.max(0, Math.ceil(yTop)); y1 = Math.min(H-1, Math.floor(yBot));
      }
      if(x1<x0||y1<y0) continue;
      const fog = Math.exp(-tY*0.075)*(s.light!==undefined?s.light:amb);
      const inv=1-fog;
      const fr=FOG.r*inv*tintR, fg=FOG.g*inv*tintG, fb=FOG.b*inv*tintB;
      // dynamic light on the sprite
      let slr=0, slg=0, slb=0;
      if(NL>0){ lightSample(s.x, s.y, ls); slr=ls[0]*0.85; slg=ls[1]*0.85; slb=ls[2]*0.85; }
      const flash = s.flash||0;
      const asp = wPx/Math.max(1,hPx0);
      const td = tex.data, tw=tex.w, th=tex.h;
      const alphaMul = s.alpha===undefined?1:s.alpha;
      const cr2 = s.rMul||1, cg2 = s.gMul||1, cb2 = s.bMul||1;
      const d = img.data;
      for(let x=x0;x<=x1;x++){
        if(tY >= zbuf[x]) continue;
        const u0 = (x+0.5-left)/wPx;
        for(let y=y0;y<=y1;y++){
          let u = u0, v = (y+0.5-yTop)/hPx0;
          if(hasXf){
            if(mirror) u = 1-u;
            if(legShift && v>0.56){ u += legShift*((v-0.56)/0.44); }
            if(rot!==0){
              const sx = (u-0.5)*wPx, sy = (v-1)*hPx0;
              const sx2 = sx*cr + sy*sr, sy2 = -sx*sr + sy*cr;
              u = 0.5 + sx2/wPx; v = 1 + sy2/hPx0;
            }
          }
          if(u<0||u>=1||v<0||v>=1) continue;
          const ti = (((v*th)|0)*tw + ((u*tw)|0))*4;
          const a = td[ti+3];
          if(a<6) continue;
          const af = (a/255)*alphaMul;
          let r = td[ti]*cr2, g = td[ti+1]*cg2, b = td[ti+2]*cb2;
          if(flash>0){ r += (255-r)*flash; g += (255-g)*flash; b += (255-b)*flash; }
          r = (r*(fog+slr))*tintR+fr; g=(g*(fog+slg))*tintG+fg; b=(b*(fog+slb))*tintB+fb;
          const o = (y*W+x)*4;
          const ia = 1-af;
          d[o]   = r*af + d[o]*ia;
          d[o+1] = g*af + d[o+1]*ia;
          d[o+2] = b*af + d[o+2]*ia;
          d[o+3] = 255;
        }
      }
    }

    bctx.putImageData(img,0,0);

    /* ---------- display pass ---------- */
    dctx.setTransform(1,0,0,1,0,0);
    dctx.globalCompositeOperation='source-over'; dctx.globalAlpha=1; dctx.filter='none';
    dctx.imageSmoothingEnabled = true; dctx.imageSmoothingQuality = R.touch ? 'low' : 'high';
    dctx.drawImage(buf,0,0,dispW,dispH);

    // bloom (full = blurred additive; cheap = upscaled 1/4 res additive, no filter cost)
    const bmode = R.bloomMode || 'full';
    if(bmode !== 'off'){
      bloomX.globalCompositeOperation='source-over';
      bloomX.drawImage(buf,0,0,bloomC.width,bloomC.height);
      dctx.save();
      dctx.globalCompositeOperation='lighter';
      if(bmode === 'cheap'){
        dctx.globalAlpha = 0.22;
        dctx.drawImage(bloomC,0,0,dispW,dispH);
      } else {
        dctx.globalAlpha = 0.16;
        dctx.filter = 'blur('+Math.max(3,dispH*0.018)+'px)';
        dctx.drawImage(bloomC,0,0,dispW,dispH);
      }
      dctx.restore();
    }

    R._drawShadows(state);
    R._drawGround(state);
    R._drawSlashes(state);
    R._drawGlows(state);
    R._drawWeapon(state);
    R._drawMuzzle(state);
  };

  /* ---------- shared 2D display pass ---------- */
  R._display = function(state, src){


    /* ---------- display pass ---------- */
    dctx.setTransform(1,0,0,1,0,0);
    dctx.globalCompositeOperation='source-over'; dctx.globalAlpha=1; dctx.filter='none';
    dctx.imageSmoothingEnabled = true; dctx.imageSmoothingQuality = R.touch ? 'low' : 'high';
    dctx.drawImage(src,0,0,dispW,dispH);

    // bloom (full = blurred additive; cheap = upscaled 1/4 res additive, no filter cost)
    const bmode = R.bloomMode || 'full';
    if(bmode !== 'off'){
      bloomX.globalCompositeOperation='source-over';
      bloomX.drawImage(src,0,0,bloomC.width,bloomC.height);
      dctx.save();
      dctx.globalCompositeOperation='lighter';
      if(bmode === 'cheap'){
        dctx.globalAlpha = 0.22;
        dctx.drawImage(bloomC,0,0,dispW,dispH);
      } else {
        dctx.globalAlpha = 0.16;
        dctx.filter = 'blur('+Math.max(3,dispH*0.018)+'px)';
        dctx.drawImage(bloomC,0,0,dispW,dispH);
      }
      dctx.restore();
    }

    R._drawShadows(state);
    R._drawGround(state);
    R._drawSlashes(state);
    R._drawGlows(state);
    R._drawWeapon(state);
    R._drawMuzzle(state);
  };

  /* ---------- entry: WebGL scene when available, software fallback ---------- */
  R.frame = function(state){
    if(R.glRender && R.glReady){
      // camera constants used by the 2D overlay pass (project/zbuf)
      camX = state.cam.x; camY = state.cam.y; camA = state.cam.a;
      camH = 0.55; camPitch = state.cam.pitch || 0;
      dirX = Math.cos(camA); dirY = Math.sin(camA);
      const pl = Math.tan(FOV/2);
      planeX = -dirY*pl; planeY = dirX*pl;
      projPlane = (W/2)/Math.tan(FOV/2);
      horizon = Math.round(H*0.5 + camPitch + (state.cam.shakeY||0));
      computeZbuf(state.map || (LS.C && {w:LS.C.w,h:LS.C.h,grid:LS.C.grid}));
      R.glRender(state);
      R._display(state, R.glCanvas);
    } else {
      R._swFrame(state);
    }
  };

  /* ---------- wall-only DDA zbuffer for overlay occlusion ---------- */
  function computeZbuf(map){
    const mw=map.w, mh=map.h, grid=map.grid, posX=camX, posY=camY;
    for(let x=0;x<W;x++){
      const camXp = 2*x/W - 1;
      const rdx = dirX + planeX*camXp, rdy = dirY + planeY*camXp;
      let mapX = posX|0, mapY = posY|0;
      const ddx = rdx===0?1e30:Math.abs(1/rdx), ddy = rdy===0?1e30:Math.abs(1/rdy);
      let stepX, stepY, sideDistX, sideDistY;
      if(rdx<0){stepX=-1; sideDistX=(posX-mapX)*ddx;} else {stepX=1; sideDistX=(mapX+1-posX)*ddx;}
      if(rdy<0){stepY=-1; sideDistY=(posY-mapY)*ddy;} else {stepY=1; sideDistY=(mapY+1-posY)*ddy;}
      let side=0, guard=0;
      while(guard++<128){
        if(sideDistX<sideDistY){ sideDistX+=ddx; mapX+=stepX; side=0; }
        else { sideDistY+=ddy; mapY+=stepY; side=1; }
        if(mapX<0||mapY<0||mapX>=mw||mapY>=mh) break;
        if(grid[mapY*mw+mapX]>0) break;
      }
      let perp = side===0 ? (sideDistX-ddx) : (sideDistY-ddy);
      zbuf[x] = Math.max(0.02, perp);
    }
  }

  /* ---------- projection for overlays ---------- */
  R.project = function(x,y,z){
    const dx=x-camX, dy=y-camY;
    const invDet = 1/(planeX*dirY - dirX*planeY);
    const tX = invDet*(dirY*dx - dirX*dy);
    const tY = invDet*(-planeY*dx + planeX*dy);
    if(tY<=0.05) return {vis:false, dist:tY, sx:0, sy:0, scale:0};
    const sx = (W/2)*(1+tX/tY);
    const sy = horizon + (camH - z)*projPlane/tY;
    const s = projPlane/tY;
    const k = dispW/W;
    let vis = sx>=0 && sx<W && tY < zbuf[Math.max(0,Math.min(W-1,Math.floor(sx)))]+0.35;
    return {vis, sx:sx*k, sy:sy*(dispH/H), dist:tY, scale:s*(dispH/H), k};
  };
  R.projectFloor = function(x,y){
    const dx=x-camX, dy=y-camY;
    const invDet = 1/(planeX*dirY - dirX*planeY);
    const tX = invDet*(dirY*dx - dirX*dy);
    const tY = invDet*(-planeY*dx + planeX*dy);
    if(tY<=0.05) return {vis:false};
    const sx=(W/2)*(1+tX/tY), sy=horizon + camH*projPlane/tY;
    const k=dispW/W, ky=dispH/H;
    return {vis: sy<H+2, sx:sx*k, sy:sy*ky, dist:tY, scale:projPlane/tY};
  };

  /* ---------- soft contact shadows under billboards ---------- */
  R._drawShadows = function(state){
    const list = state.sprites; if(!list) return;
    const c = dctx;
    c.save();
    c.globalCompositeOperation='multiply';
    for(let i=0;i<list.length;i++){
      const s = list[i];
      if(s.z0 > 0.12) continue;
      const p = R.projectFloor(s.x, s.y);
      if(!p.vis) continue;
      const rx = 0.42*p.scale*(dispW/W)*(s.shadowR||1);
      const ry = rx*0.34;
      if(rx<2) continue;
      const g = c.createRadialGradient(p.sx,p.sy,0,p.sx,p.sy,rx);
      g.addColorStop(0,'rgba(0,0,0,'+(s.shadowA===undefined?0.85:s.shadowA)+')');
      g.addColorStop(0.6,'rgba(0,0,0,0.45)');
      g.addColorStop(1,'rgba(0,0,0,0)');
      c.fillStyle=g; c.beginPath(); c.ellipse(p.sx,p.sy,rx,ry,0,0,6.2832); c.fill();
    }
    c.restore();
  };

  /* ---------- cached glow sprites (avoids building gradients every frame) ---------- */
  const glowCache = new Map();
  function rgbaOf(col, a){
    if(col && col[0]==='#'){
      const n = parseInt(col.slice(1), 16);
      return 'rgba('+((n>>16)&255)+','+((n>>8)&255)+','+(n&255)+','+a+')';
    }
    if(col && col.indexOf('rgba(')===0){
      return col.replace(/rgba\(([^)]*),[^,)]+\)$/, 'rgba($1,'+a+')');
    }
    return col;
  }
  function glowSprite(color, core){
    const key = color + '|' + (core>0.5?'h':'l');
    let sp = glowCache.get(key);
    if(sp) return sp;
    const n = 64;
    sp = document.createElement('canvas'); sp.width=n; sp.height=n;
    const x = sp.getContext('2d');
    const g2 = x.createRadialGradient(n/2,n/2,0,n/2,n/2,n/2);
    g2.addColorStop(0, rgbaOf('#ffffff', Math.min(1, core*0.95)));
    g2.addColorStop(0.22, rgbaOf(color, 0.88));
    g2.addColorStop(0.55, rgbaOf(color, 0.30));
    g2.addColorStop(1, rgbaOf(color, 0));
    x.fillStyle = g2; x.beginPath(); x.arc(n/2,n/2,n/2,0,6.2832); x.fill();
    glowCache.set(key, sp);
    return sp;
  }

  /* ---------- persistent floor decals (blood, scorch) ---------- */
  R._drawGround = function(state){
    const dec = state.decals; if(!dec || !dec.length) return;
    const c = dctx;
    for(let i=0;i<dec.length;i++){
      const d = dec[i];
      const p = R.projectFloor(d.x, d.y);
      if(!p.vis || p.dist>18) continue;
      const rx = d.r*p.scale*(dispW/W);
      if(rx<2) continue;
      const py = R.projectFloor(d.x, d.y+0.01);
      const ry = Math.max(2, Math.abs(py.sy - p.sy)*d.r*100*0.42 + rx*0.25);
      const fade = d.fade===undefined?1:Math.max(0, 1 - d.t/(d.fade||30));
      c.save();
      c.translate(p.sx, p.sy);
      const grd = c.createRadialGradient(0,0,rx*0.15,0,0,rx);
      grd.addColorStop(0, d.color || 'rgba(70,8,12,'+(0.72*fade)+')');
      grd.addColorStop(0.7, d.color2 || 'rgba(40,4,8,'+(0.42*fade)+')');
      grd.addColorStop(1,'rgba(0,0,0,0)');
      c.fillStyle = grd;
      c.beginPath(); c.ellipse(0,0,rx,ry,0,0,6.2832); c.fill();
      c.restore();
    }
  };

  /* ---------- melee slash arcs ---------- */
  R._drawSlashes = function(state){
    const sl = state.slashes; if(!sl || !sl.length) return;
    const c = dctx;
    c.save(); c.globalCompositeOperation='lighter';
    for(let i=0;i<sl.length;i++){
      const s = sl[i];
      const p = R.project(s.x, s.y, s.z);
      if(p.dist<=0.35 || (!p.vis && p.dist>0.7)) continue;
      const k = Math.min(1, s.t/s.dur);
      const img = R.SLASH(s.color||'cyan');
      let size = (s.size||1.1)*p.scale*(0.8 + k*0.5);
      const maxSize = Math.max(dispW, dispH)*0.85;
      if(size > maxSize) size = maxSize;
      c.save();
      c.translate(p.sx, p.sy);
      c.rotate(s.ang||0);
      c.globalAlpha = (1-k)*(1-k)*0.75;
      c.drawImage(img, -size, -size, size*2, size*2);
      c.restore();
    }
    c.restore();
  };

  /* ---------- glows & ground FX ---------- */
  R._drawGlows = function(state){
    const c = dctx;
    const S = Math.max(1, dispH/700);
    // torch lights
    if(state.lights){
      for(let i=0;i<state.lights.length;i++){
        const L = state.lights[i];
        const p = R.project(L.x,L.y,L.z||0.72);
        if(!p.vis) continue;
        const fl = 0.86 + 0.14*Math.sin(state.time*(3+i)*1.7 + i);
        const rad = (L.r||1.3)*p.scale*1.05*fl;
        if(rad<3) continue;
        let c0 = L.c0, c1 = L.c1;
        if(!c0 && L.col){
          const k = Math.min(1, (L.int||1)*0.82);
          c0 = 'rgba('+((L.col[0]*255*k)|0)+','+((L.col[1]*255*k)|0)+','+((L.col[2]*255*k)|0)+',0.62)';
          c1 = 'rgba('+((L.col[0]*170*k)|0)+','+((L.col[1]*120*k)|0)+','+((L.col[2]*90*k)|0)+',0.22)';
        }
        const g = c.createRadialGradient(p.sx,p.sy,0,p.sx,p.sy,rad);
        g.addColorStop(0, c0 || 'rgba(255,168,80,0.55)');
        g.addColorStop(0.35, c1 || 'rgba(255,110,40,0.22)');
        g.addColorStop(1,'rgba(0,0,0,0)');
        c.save(); c.globalCompositeOperation='lighter'; c.globalAlpha=fl;
        c.fillStyle=g; c.beginPath(); c.arc(p.sx,p.sy,rad,0,6.2832); c.fill(); c.restore();
      }
    }
    // ground telegraphs + rings
    if(state.groundFx){
      for(let i=0;i<state.groundFx.length;i++){
        const g = state.groundFx[i];
        const p = R.projectFloor(g.x,g.y);
        if(!p.vis) continue;
        const rx = g.r*p.scale*(dispW/W);
        const py = R.projectFloor(g.x,g.y+0.01);
        const ry = Math.max(2, Math.abs(py.sy - p.sy)*g.r*100*0.42 + rx*0.22);
        const k = g.t/g.dur;
        c.save();
        c.globalCompositeOperation='lighter';
        c.translate(p.sx,p.sy);
        if(g.kind==='ring'){
          c.strokeStyle = g.color; c.lineWidth = Math.max(1.5, 2.5*S);
          c.globalAlpha = 0.55 + 0.35*Math.sin(state.time*10);
          c.beginPath(); c.ellipse(0,0,rx,ry,0,0,6.2832); c.stroke();
        } else {
          // telegraph circle filling up
          c.globalAlpha = 0.22; c.fillStyle = g.color;
          c.beginPath(); c.ellipse(0,0,rx,ry,0,0,6.2832); c.fill();
          c.globalAlpha = 0.85; c.strokeStyle = g.color; c.lineWidth = Math.max(1.5,3*S);
          c.beginPath(); c.ellipse(0,0,rx,ry,0,0,6.2832); c.stroke();
          c.globalAlpha = 0.4; c.fillStyle = g.color;
          c.beginPath(); c.ellipse(0,0,rx*k,ry*k,0,0,6.2832); c.fill();
          // blast radius marker
          c.globalAlpha = 0.16; c.beginPath(); c.ellipse(0,0,rx*(1+k*0.15),ry*(1+k*0.15),0,0,6.2832); c.fill();
        }
        c.restore();
      }
    }
    // particles / projectiles (glow sprites)
    if(state.glows){
      c.save(); c.globalCompositeOperation='lighter';
      for(let i=0;i<state.glows.length;i++){
        const g = state.glows[i];
        const p = R.project(g.x,g.y,g.z);
        if(p.dist<=0.1) continue;
        if(!p.vis && p.dist>0.6) continue;
        let rad = Math.max(2, g.r*p.scale*1.6);
        if(rad > Math.max(dispW,dispH)*0.42) rad = Math.max(dispW,dispH)*0.42;
        if(g.trail){
          // streak along velocity
          const p2 = R.project(g.x-g.vx*0.09, g.y-g.vy*0.09, g.z);
          c.globalAlpha = g.a===undefined?1:g.a;
          const grd = c.createLinearGradient(p.sx,p.sy,p2.sx,p2.sy);
          grd.addColorStop(0,g.color); grd.addColorStop(1,'rgba(0,0,0,0)');
          c.strokeStyle=grd; c.lineWidth=Math.max(1.5, rad*0.5); c.lineCap='round';
          c.beginPath(); c.moveTo(p.sx,p.sy); c.lineTo(p2.sx,p2.sy); c.stroke();
        }
        const sp = glowSprite(g.color, g.core===undefined?0.85:g.core);
        c.globalAlpha = g.a===undefined?1:g.a;
        c.drawImage(sp, p.sx-rad, p.sy-rad, rad*2, rad*2);
        c.globalAlpha = 1;
      }
      c.restore();
    }
    // ambient dust motes
    if(state.dust){
      c.save(); c.globalCompositeOperation='lighter';
      for(let i=0;i<state.dust.length;i++){
        const d = state.dust[i];
        const p = R.project(d.x,d.y,d.z);
        if(!p.vis) continue;
        const a = (0.35+0.4*Math.sin(d.ph))*(d.a||1);
        const rad = Math.max(0.7, 0.013*p.scale*2);
        c.globalAlpha = Math.max(0,Math.min(1,a*0.42));
        c.fillStyle = d.color || '#9fd8ff';
        c.beginPath(); c.arc(p.sx,p.sy,rad,0,6.2832); c.fill();
      }
      c.restore();
    }
  };

  /* ---------- weapon ---------- */
  function rr(c,x,y,w,h,r){ c.beginPath(); c.moveTo(x+r,y); c.arcTo(x+w,y,x+w,y+h,r); c.arcTo(x+w,y+h,x,y+h,r); c.arcTo(x,y+h,x,y,r); c.arcTo(x,y,x+w,y,r); c.closePath(); }

  /* weapon viewmodel: armored gauntlet holding a rune revolver (procedural, crisp) */
  R._drawWeapon = function(state){
    const c = dctx, w = dispW, h = dispH;
    const wp = state.weapon;
    const portrait = h > w*1.15;
    const s = Math.min(h/720, w/560);
    const bobX = Math.sin((state.time*6.2))*5*s*(state.bob||0);
    const bobY = Math.abs(Math.cos((state.time*6.2)))*6*s*(state.bob||0);
    const rec = wp.recoil||0;
    const rel = wp.reload||0;
    const relDip = Math.sin(Math.min(1, rel)*Math.PI);
    const ads = wp.ads||0;
    const sway = wp.sway||0;
    const t = state.time;

    // gun socket: bottom-right, muzzle pointing up-left
    const baseX = w*(portrait?0.86:0.70) + bobX + sway*24*s - ads*w*0.10;
    const baseY = h*(portrait?0.70:0.775) + bobY + rec*38*s + relDip*150*s - ads*h*0.04;
    const rot = -0.42 + rec*0.10 + relDip*0.66 - ads*0.02;

    c.save();
    c.translate(baseX, baseY);
    c.rotate(rot);
    c.scale(s*0.92, s*0.92);

    // ===== forearm (enters from bottom-right) =====
    const armG = c.createLinearGradient(140, 120, 420, 520);
    armG.addColorStop(0, '#3d4658');
    armG.addColorStop(0.35, '#222a3b');
    armG.addColorStop(0.75, '#101624');
    armG.addColorStop(1, '#05070d');
    c.fillStyle = armG; c.strokeStyle = '#03050a'; c.lineWidth = 5; c.lineJoin = 'round';
    c.beginPath();
    c.moveTo(120, 120); c.lineTo(238, 70); c.lineTo(520, 300); c.lineTo(470, 560);
    c.lineTo(120, 470); c.closePath(); c.fill(); c.stroke();
    // bracer plates with rim light
    c.strokeStyle = 'rgba(142,170,214,.5)'; c.lineWidth = 4;
    for(let i=0;i<3;i++){
      const o = i*52;
      c.beginPath(); c.moveTo(172+o*0.55, 122+o*0.42); c.lineTo(360+o*0.5, 300+o*0.3); c.stroke();
    }
    c.strokeStyle = 'rgba(196,220,255,.35)'; c.lineWidth = 3;
    c.beginPath(); c.moveTo(124, 121); c.lineTo(238, 72); c.stroke();

    // ===== grip (behind hand) =====
    const gripG = c.createLinearGradient(-170,-30,-30,170);
    gripG.addColorStop(0,'#2c3444'); gripG.addColorStop(0.5,'#131a26'); gripG.addColorStop(1,'#070a11');
    c.fillStyle = gripG; c.strokeStyle = '#04060b'; c.lineWidth = 4;
    c.beginPath(); c.moveTo(-168,-24); c.lineTo(-78,-30); c.lineTo(-12,150); c.lineTo(-104,168); c.closePath(); c.fill(); c.stroke();

    // ===== gun body =====
    const steel = c.createLinearGradient(-380,-128,-60,-40);
    steel.addColorStop(0,'#6c7788'); steel.addColorStop(0.22,'#aab6c8'); steel.addColorStop(0.5,'#4a5464');
    steel.addColorStop(0.78,'#2a3242'); steel.addColorStop(1,'#151b27');
    // barrel
    c.fillStyle = steel; c.strokeStyle = '#04060b'; c.lineWidth = 4;
    c.beginPath(); c.moveTo(-392,-116); c.lineTo(-290,-120); c.lineTo(-290,-64); c.lineTo(-392,-70); c.closePath(); c.fill(); c.stroke();
    // muzzle crown
    c.fillStyle='#0a0e16'; c.beginPath(); c.ellipse(-390,-93, 9, 24, 0, 0, 6.2832); c.fill(); c.stroke();
    // slide
    c.fillStyle = steel;
    rr(c, -312, -134, 268, 74, 8); c.fill(); c.stroke();
    // slide serrations
    c.strokeStyle='rgba(8,12,20,.55)'; c.lineWidth=3;
    for(let i=0;i<5;i++){ c.beginPath(); c.moveTo(-78+i*14, -128); c.lineTo(-84+i*14, -68); c.stroke(); }
    // frame
    const frameG = c.createLinearGradient(-260,-60,-60,20);
    frameG.addColorStop(0,'#3d4758'); frameG.addColorStop(0.6,'#1a2230'); frameG.addColorStop(1,'#0c111a');
    c.fillStyle = frameG;
    rr(c, -268, -62, 210, 46, 6); c.fill(); c.stroke();
    // cylinder
    c.save(); c.translate(-212, -66); c.rotate((wp.recoil||0)*0.7);
    const cylG = c.createLinearGradient(-52,-52, 52, 52);
    cylG.addColorStop(0,'#9fb0c6'); cylG.addColorStop(0.4,'#4d586a'); cylG.addColorStop(0.75,'#1e2634'); cylG.addColorStop(1,'#101622');
    c.fillStyle = cylG; rr(c, -54, -52, 108, 104, 16); c.fill(); c.strokeStyle='#04060b'; c.lineWidth=4; c.stroke();
    c.fillStyle = '#070b12';
    for(let i=0;i<6;i++){ const a=i/6*6.2832+0.35; c.beginPath(); c.arc(Math.cos(a)*30, Math.sin(a)*28, 11, 0, 6.2832); c.fill();
      c.strokeStyle='rgba(160,190,230,.4)'; c.lineWidth=2; c.stroke(); }
    c.restore();
    // trigger guard + hammer
    c.strokeStyle='#05080e'; c.lineWidth=8; c.beginPath(); c.arc(-150, 6, 44, 0.2, 1.85); c.stroke();
    c.fillStyle='#1a2230'; rr(c, -120, -146, 30, 22, 4); c.fill(); c.stroke();
    // top rail highlight
    c.strokeStyle='rgba(210,230,255,.55)'; c.lineWidth=3;
    c.beginPath(); c.moveTo(-306,-132); c.lineTo(-48,-132); c.stroke();

    // ===== gauntlet hand (light steel, clearly a hand) =====
    const handG = c.createLinearGradient(-190,-40, 10, 190);
    handG.addColorStop(0, '#8fa4c0'); handG.addColorStop(0.3, '#5b6b84'); handG.addColorStop(0.68, '#2b3547'); handG.addColorStop(1, '#161d2b');
    c.fillStyle = handG; c.strokeStyle = '#04060b'; c.lineWidth = 5; c.lineJoin='round';
    // back of hand / palm wrapping grip
    c.beginPath();
    c.moveTo(-186, 6); c.lineTo(-122, -14); c.lineTo(-30, 26); c.lineTo(-14, 150);
    c.lineTo(-78, 196); c.lineTo(-166, 168); c.closePath(); c.fill(); c.stroke();

    // four fingers wrapping across the grip
    for(let i=0;i<4;i++){
      const fy = 34 + i*38, fx = -186 + i*6, len = 132 - i*7;
      const fg = c.createLinearGradient(fx, fy, fx, fy+34);
      fg.addColorStop(0,'#9db2cd'); fg.addColorStop(0.42,'#5d6e88'); fg.addColorStop(1,'#1e2634');
      c.fillStyle = fg; c.strokeStyle='#04060b'; c.lineWidth=4;
      rr(c, fx, fy, len, 33, 15); c.fill(); c.stroke();
      // knuckle ridge
      c.strokeStyle='rgba(226,238,255,.5)'; c.lineWidth=2.5;
      c.beginPath(); c.moveTo(fx+16, fy+7); c.lineTo(fx+len-22, fy+7); c.stroke();
      // joint line
      c.strokeStyle='rgba(6,10,18,.5)'; c.lineWidth=2.5;
      c.beginPath(); c.moveTo(fx+len*0.52, fy+7); c.lineTo(fx+len*0.52, fy+29); c.stroke();
    }
    // thumb over the top of the grip
    const thG = c.createLinearGradient(-190, -60, -60, 40);
    thG.addColorStop(0,'#a9bcd6'); thG.addColorStop(0.5,'#5b6c86'); thG.addColorStop(1,'#1c2432');
    c.fillStyle = thG; c.strokeStyle='#04060b'; c.lineWidth=5;
    c.beginPath();
    c.moveTo(-196,-24); c.quadraticCurveTo(-150,-72,-84,-58);
    c.quadraticCurveTo(-58,-48,-66,-20); c.quadraticCurveTo(-120,-2,-180, 12); c.closePath(); c.fill(); c.stroke();
    // knuckle plate studs
    c.fillStyle='rgba(190,214,246,.55)';
    for(let i=0;i<4;i++){ c.beginPath(); c.arc(-176 + i*6, 46 + i*38, 4.5, 0, 6.2832); c.fill(); }

    // ===== rune glow =====
    const pulse = 0.55 + 0.30*Math.sin(t*3.4) + 0.5*(wp.recoil||0);
    c.save(); c.globalCompositeOperation='lighter'; c.shadowColor='#59dfff'; c.shadowBlur=16*s;
    c.strokeStyle='rgba(120,232,255,'+Math.min(1,pulse)+')'; c.lineWidth=4.5; c.lineCap='round';
    // barrel runes
    c.beginPath(); c.moveTo(-356,-100); c.lineTo(-330,-108); c.lineTo(-312,-92); c.lineTo(-282,-104); c.stroke();
    c.beginPath(); c.moveTo(-232,-126); c.lineTo(-196,-126); c.lineTo(-176,-114); c.stroke();
    // frame rune
    c.beginPath(); c.moveTo(-146,-46); c.lineTo(-112,-52); c.lineTo(-92,-34); c.stroke();
    // glowing muzzle gem
    c.beginPath(); c.arc(-388,-93, 5, 0, 6.2832); c.fillStyle='rgba(180,244,255,.9)'; c.fill();
    // palm sigil
    c.beginPath(); c.moveTo(-70, 96); c.lineTo(-46, 118); c.lineTo(-74, 140); c.stroke();
    c.restore();

    c.restore();

    // muzzle world position for the flash
    const M = (lx,ly)=>{
      const cs=Math.cos(rot), sn=Math.sin(rot);
      return {x: baseX + (lx*cs - ly*sn)*s*0.92, y: baseY + (lx*sn + ly*cs)*s*0.92};
    };
    const mm = M(-392, -93);
    R._muzzle = {x: mm.x, y: mm.y, s: s*0.92};
  };


  R._drawMuzzle = function(state){
    const wp = state.weapon;
    const m = wp.muzzle||0;
    if(m<=0.01) return;
    const c = dctx, M = R._muzzle; if(!M) return;
    const s = M.s;
    c.save();
    c.globalCompositeOperation='lighter';
    // flash core
    const rad = (52 + 38*Math.random())*s*(0.55+m*0.6);
    const g = c.createRadialGradient(M.x,M.y,0,M.x,M.y,rad);
    g.addColorStop(0,'rgba(255,255,255,'+(0.8*m)+')');
    g.addColorStop(0.2,'rgba(150,235,255,'+(0.75*m)+')');
    g.addColorStop(0.55,'rgba(60,140,255,'+(0.28*m)+')');
    g.addColorStop(1,'rgba(0,0,0,0)');
    c.fillStyle=g; c.beginPath(); c.arc(M.x,M.y,rad,0,6.2832); c.fill();
    // star spikes
    c.strokeStyle='rgba(200,245,255,'+(0.7*m)+')'; c.lineWidth=2.4*s; c.lineCap='round';
    for(let i=0;i<5;i++){
      const a = -0.5 + (i-2)*0.26 + Math.random()*0.1;
      const len = (42+Math.random()*52)*s*m;
      c.beginPath(); c.moveTo(M.x,M.y); c.lineTo(M.x+Math.cos(a)*len, M.y+Math.sin(a)*len); c.stroke();
    }
    c.restore();
  };
})();
