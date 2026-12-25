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
    const n = size||64, d = new Uint32Array(n*n);
    for(let y=0;y<n;y++)for(let x=0;x<n;x++){
      const c = fn(x,y,n);
      d[y*n+x] = 0xff000000 | (Math.max(0,Math.min(255,c[2]))<<16) | (Math.max(0,Math.min(255,c[1]))<<8) | Math.max(0,Math.min(255,c[0]));
    }
    return {w:n,h:n,d};
  }
  function brickTex(seed, base, moss){
    return makeTex((x,y,n)=>{
      const bh=8, bw=16;
      const row = (y/bh)|0;
      const off = (row%2)?bw/2:0;
      const bx = ((x+off)%bw), by = y%bh;
      const mortar = (by<1)||(bx<1);
      const id = hash((x+off)/bw|0, row, seed);
      let r=base[0],g=base[1],b=base[2];
      const v = 0.75 + id*0.5;
      r*=v; g*=v; b*=v;
      if(moss){
        const m = hash(x>>1,y>>1,seed+77);
        const m2 = hash(x>>2,y>>2,seed+11);
        const mm = Math.max(0, (m*0.7+m2*0.6)-0.62);
        g += mm*40; r += mm*8; b += mm*4;
      }
      const grain = (hash(x,y,seed+3)-0.5)*16;
      r+=grain; g+=grain; b+=grain;
      if(mortar){ r*=0.42; g*=0.42; b*=0.46; }
      // bevel highlight top-left of each brick
      if(by===1 && bx>1) { r*=1.25; g*=1.25; b*=1.25; }
      if(by===bh-1) { r*=0.7; g*=0.7; b*=0.75; }
      return [r,g,b];
    });
  }
  function makePillarTex(){
    return makeTex((x,y,n)=>{
      const fx = Math.abs(Math.sin(x/n*Math.PI*6));
      let v = 0.55 + fx*0.35;
      const band = (y%16<2)?0.55:1;
      const grain = (hash(x,y,9)-0.5)*0.14;
      const c = 150*v*band*(1+grain);
      return [c*0.72, c*0.76, c*0.9];
    });
  }
  function makeFloorTex(){
    return makeTex((x,y,n)=>{
      const tile = 32;
      const tx=(x/tile)|0, ty=(y/tile)|0;
      const fx=x%tile, fy=y%tile;
      const id=hash(tx,ty,5);
      let v=0.55+id*0.45;
      const seam = (fx<1||fy<1)?0.45:1;
      const crack = (hash(x|0,y|0,7)>0.985)?0.6:1;
      const grain=(hash(x,y,2)-0.5)*0.18;
      const c = 92*v*seam*crack*(1+grain);
      return [c*0.86, c*0.9, c*1.08];
    });
  }
  function makeCeilTex(){
    return makeTex((x,y,n)=>{
      const v = 0.35 + hash(x>>1,y>>1,13)*0.4;
      const stain = hash(x>>2,y>>2,21)>0.7?0.7:1;
      const c = 70*v*stain;
      return [c*0.7, c*0.74, c*1.05];
    });
  }
  let TEX = null;
  function ensureTex(){
    if(TEX) return;
    TEX = {
      1: brickTex(1,[132,124,116],false),
      2: brickTex(2,[72,86,74],true),
      3: makePillarTex(),
      4: brickTex(4,[92,58,72],true),
      floor: makeFloorTex(),
      ceil: makeCeilTex()
    };
  }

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
    R.W=W; R.H=H;
    R.lowRes = H<=262;
    if(LS.C && LS.C.qual){
      LS.C.qual.dust = R.lowRes ? 80 : 220;
      LS.C.qual.partK = R.lowRes ? 0.62 : 1;
    }
  };

  /* ---------- scene ---------- */
  R.frame = function(state){
    const map = state.map || (LS.C && {w:LS.C.w,h:LS.C.h,grid:LS.C.grid}); const mw = map.w, mh = map.h, grid = map.grid;
    camX = state.cam.x; camY = state.cam.y; camA = state.cam.a;
    camH = 0.55;
    camPitch = state.cam.pitch || 0;
    dirX = Math.cos(camA); dirY = Math.sin(camA);
    // plane perpendicular, length = tan(fov/2)
    const pl = Math.tan(FOV/2) * (W/H) * (H/W) ; // plane in raycast space uses camX in [-1,1] over width
    const planeLen = Math.tan(FOV/2) * (W/H) * (H/W)      ; // = tan(fov/2)
    planeX = -dirY*planeLen; planeY = dirX*planeLen;
    projPlane = (W/2)/Math.tan(FOV/2);
    horizon = Math.round(H*0.5 + camPitch + (state.cam.shakeY||0));
    const amb = state.ambient || 1;
    const tintR = state.tintR||1, tintG = state.tintG||1, tintB = state.tintB||1;

    /* floor & ceiling casting */
    const fl = TEX.floor.d, cl = TEX.ceil.d, tsz = TEX.floor.w, tmask = tsz-1;
    const hf = camH, hc = 1.0 - camH;
    // ceiling rows
    for(let y=0;y<horizon;y++){
      const p = horizon - y;
      if(p<=0) continue;
      const rowDist = (hc*projPlane)/p;
      if(rowDist>26){ // full fog
        const fx=(FOG.r*amb), fg=(FOG.g*amb), fb=(FOG.b*amb);
        const col = 0xff000000 | (Math.min(255,fb)<<16)|(Math.min(255,fg)<<8)|Math.min(255,fx);
        const off=y*W; for(let x=0;x<W;x++) pix32[off+x]=col; continue;
      }
      const fog = Math.exp(-rowDist*0.085)*amb;
      const inv = 1-fog;
      const rdx0 = dirX - planeX, rdy0 = dirY - planeY;
      const stepX = rowDist*(2*planeX)/W, stepY = rowDist*(2*planeY)/W;
      let fxw = camX + rowDist*rdx0, fyw = camY + rowDist*rdy0;
      const off=y*W;
      for(let x=0;x<W;x++){
        const cx = ((fxw*tsz)|0)&tmask, cy=((fyw*tsz)|0)&tmask;
        const c = cl[cy*tsz+cx];
        const r=(c&255)*fog, g=((c>>8)&255)*fog, b=((c>>16)&255)*fog;
        pix32[off+x] = 0xff000000 | ((b+ (FOG.b*amb)*inv)<<16 & 0xff0000) | ((g+(FOG.g*amb)*inv)<<8 & 0xff00) | ((r+(FOG.r*amb)*inv)&0xff);
        fxw+=stepX; fyw+=stepY;
      }
    }
    // floor rows
    for(let y=horizon;y<H;y++){
      const p = y - horizon;
      if(p<=0.5){
        const col = 0xff000000 | (Math.min(255,(FOG.b*amb))<<16)|(Math.min(255,FOG.g*amb)<<8)|Math.min(255,FOG.r*amb);
        const off=y*W; for(let x=0;x<W;x++) pix32[off+x]=col; continue;
      }
      const rowDist = (hf*projPlane)/p;
      if(rowDist>26){
        const col = 0xff000000 | (Math.min(255,(FOG.b*amb))<<16)|(Math.min(255,FOG.g*amb)<<8)|Math.min(255,FOG.r*amb);
        const off=y*W; for(let x=0;x<W;x++) pix32[off+x]=col; continue;
      }
      const fog = Math.exp(-rowDist*0.085)*amb;
      const inv = 1-fog;
      const rdx0 = dirX - planeX, rdy0 = dirY - planeY;
      const stepX = rowDist*(2*planeX)/W, stepY = rowDist*(2*planeY)/W;
      let fxw = camX + rowDist*rdx0, fyw = camY + rowDist*rdy0;
      const off=y*W;
      const fr=FOG.r*amb*inv, fg=FOG.g*amb*inv, fb=FOG.b*amb*inv;
      for(let x=0;x<W;x++){
        const cx=((fxw*tsz)|0)&tmask, cy=((fyw*tsz)|0)&tmask;
        const c = fl[cy*tsz+cx];
        const r=(c&255)*fog+fr, g=((c>>8)&255)*fog+fg, b=((c>>16)&255)*fog+fb;
        pix32[off+x]=0xff000000|((b&255)<<16)|((g&255)<<8)|(r&255);
        fxw+=stepX; fyw+=stepY;
      }
    }

    /* walls: DDA */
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
      const fr = FOG.r*inv, fg=FOG.g*inv, fb=FOG.b*inv;
      // vertical light gradient: brighter at eye line, darker at top
      for(let y=y0;y<=y1;y++){
        const ty = (((y - yTop)*invSpan)*tsz2)|0;
        const c = td[((ty&63)*tsz2)+texX];
        let sh = fog*sideK;
        const vg = 1 - Math.abs((y-yTop)*invSpan - camH)*0.35;
        sh*=vg;
        let r=(c&255)*sh+fr, g=((c>>8)&255)*sh+fg, b=((c>>16)&255)*sh+fb;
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
      if(tY<0.28 || tY>24) continue;
      const tex = s.tex; if(!tex) continue;
      const scrX = (W/2)*(1 + tX/tY);
      const hPx = (s.z1-s.z0)*projPlane/tY;
      const wPx = hPx*(tex.w/tex.h)*(s.wscale||1);
      const yBot = horizon + (camH - s.z0)*projPlane/tY;
      const yTop = yBot - hPx;
      const left = scrX - wPx/2;
      let x0 = Math.max(0, Math.ceil(left)), x1 = Math.min(W-1, Math.floor(left+wPx));
      let y0 = Math.max(0, Math.ceil(yTop)), y1 = Math.min(H-1, Math.floor(yBot));
      if(x1<x0||y1<y0) continue;
      const fog = Math.exp(-tY*0.075)*(s.light!==undefined?s.light:amb);
      const inv=1-fog;
      const fr=FOG.r*inv, fg=FOG.g*inv, fb=FOG.b*inv;
      const flash = s.flash||0;
      const rot = s.rot||0, cr=Math.cos(rot), sr=Math.sin(rot);
      const asp = wPx/Math.max(1,hPx);
      const td = tex.data, tw=tex.w, th=tex.h;
      const alphaMul = s.alpha===undefined?1:s.alpha;
      const cr2 = s.rMul||1, cg2 = s.gMul||1, cb2 = s.bMul||1;
      for(let x=x0;x<=x1;x++){
        if(tY >= zbuf[x]) continue;
        let u0 = (x+0.5-left)/wPx;
        for(let y=y0;y<=y1;y++){
          let u=u0, v=(y+0.5-yTop)/hPx;
          if(rot){ const du=(u-0.5)/Math.max(0.05,asp), dv=v-0.5; u=0.5 + (du*cr + dv*sr)*Math.max(0.05,asp); v=0.5 + (-du*sr + dv*cr); }
          if(u<0||u>=1||v<0||v>=1) continue;
          const ti = (((v*th)|0)*tw + ((u*tw)|0))*4;
          const a = td[ti+3];
          if(a<6) continue;
          const af = (a/255)*alphaMul;
          let r = td[ti]*cr2, g = td[ti+1]*cg2, b = td[ti+2]*cb2;
          if(flash>0){ r += (255-r)*flash; g += (255-g)*flash; b += (255-b)*flash; }
          r = r*fog+fr; g=g*fog+fg; b=b*fog+fb;
          const o = (y*W+x)*4;
          const d = img.data;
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
    R._drawGlows(state);
    R._drawWeapon(state);
    R._drawMuzzle(state);
  };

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
        const rad = L.r*p.scale*1.05*fl;
        if(rad<3) continue;
        const g = c.createRadialGradient(p.sx,p.sy,0,p.sx,p.sy,rad);
        g.addColorStop(0, L.c0 || 'rgba(255,168,80,0.55)');
        g.addColorStop(0.35, L.c1 || 'rgba(255,110,40,0.22)');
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
        const rad = Math.max(2, g.r*p.scale*1.6);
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
