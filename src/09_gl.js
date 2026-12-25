/* ============================================================
   LS.GL — WebGL scene renderer (walls, floor, ceiling, lit
   billboards). Feeds the 2D display pass (bloom/FX/weapon).
   Falls back to the software raycaster if WebGL is missing.
   ============================================================ */
(function(){
  const LS = window.LS = window.LS || {};
  const R = LS.R = LS.R || {};

  const GL = {};
  let gl = null, canvas = null, vp = null;
  let progWall = null, progSprite = null;
  let vboWalls = {}, vboFloor = null, vboCeil = null, quadVBO = null;
  let texCache = new WeakMap();
  let builtGrid = null;
  let W=0, H=0;
  let projM = null, viewM = null;
  let NLmax = 16;

  const VS_WALL = `
    attribute vec3 aPos; attribute vec2 aUv; attribute float aShade;
    uniform mat4 uVP;
    varying vec3 vWorld; varying vec2 vUv; varying float vShade;
    void main(){ vWorld = aPos; vUv = aUv; vShade = aShade; gl_Position = uVP*vec4(aPos,1.0); }`;
  const FS_WALL = `
    precision mediump float;
    varying vec3 vWorld; varying vec2 vUv; varying float vShade;
    uniform sampler2D uTex;
    uniform vec3 uCam; uniform vec3 uFog; uniform float uAmb;
    uniform vec2 uLP[16]; uniform vec3 uLC[16]; uniform float uLR[16];
    uniform int uNL; uniform vec3 uTint;
    void main(){
      vec3 tex = texture2D(uTex, vUv * vec2(2.0, 2.0)).rgb;
      float dist = distance(vWorld.xyz, uCam);
      float fog = exp(-dist*0.085)*uAmb;
      vec3 lit = vec3(fog);
      for(int i=0;i<16;i++){
        if(i>=uNL) break;
        vec2 d = vWorld.xy - uLP[i];
        float d2 = dot(d,d);
        float r2 = uLR[i]*uLR[i];
        if(d2 < r2){ float a = 1.0 - d2/r2; a = a*a; lit += uLC[i]*a; }
      }
      // vertical falloff: darker base (AO) and soft ceiling fade
      float hgt = clamp(vWorld.z, 0.0, 1.0);
      float vg = 0.78 + 0.30*sin(hgt*3.1416*0.9) - 0.22*smoothstep(0.86,1.0,hgt) - 0.18*smoothstep(0.10,0.0,hgt);
      lit *= vShade * vg;
      vec3 col = tex * lit * uTint + uFog*(1.0-fog)*uTint;
      gl_FragColor = vec4(col, 1.0);
    }`;
  const VS_SPR = `
    attribute vec2 aQ;
    uniform vec3 uRight; uniform vec2 uBase; uniform float uZ0, uH, uW, uRot;
    uniform mat4 uVP;
    varying vec2 vUv;
    void main(){
      float lx = (aQ.x-0.5)*uW, ly = aQ.y*uH;
      float c = cos(uRot), s = sin(uRot);
      float rx = lx*c - ly*s, ry = lx*s + ly*c;
      vec3 pos = vec3(uBase.x + uRight.x*rx, uBase.y + uRight.y*rx, uZ0 + ry);
      vUv = vec2(aQ.x, 1.0 - aQ.y);
      gl_Position = uVP*vec4(pos,1.0);
    }`;
  const FS_SPR = `
    precision mediump float;
    varying vec2 vUv;
    uniform sampler2D uTex;
    uniform float uMirror, uLeg, uFlash, uAlpha;
    uniform vec3 uMul, uAdd;
    void main(){
      vec2 uv = vUv;
      if(uv.y > 0.56 && uLeg != 0.0){ uv.x += uLeg*((uv.y-0.56)/0.44); }
      if(uMirror > 0.5) uv.x = 1.0 - uv.x;
      vec4 t = texture2D(uTex, uv);
      if(t.a < 0.04) discard;
      vec3 rgb = t.rgb * uMul + uAdd;
      rgb = mix(rgb, vec3(1.0), uFlash);
      gl_FragColor = vec4(rgb, t.a * uAlpha);
    }`;

  function compile(type, src){
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if(!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('shader: '+gl.getShaderInfoLog(s));
    return s;
  }
  function program(vs, fs){
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if(!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('link: '+gl.getProgramInfoLog(p));
    return p;
  }

  function texUpload(tex){
    let t = texCache.get(tex);
    if(t) return t;
    t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    const pot = (tex.w & (tex.w-1))===0 && (tex.h & (tex.h-1))===0;
    const wrap = pot ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, pot ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    let data = tex.data || tex.d;
    let bytes = (data instanceof Uint8Array || data instanceof Uint8ClampedArray) ? data : new Uint8Array(data.buffer);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, tex.w, tex.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
    if(pot) gl.generateMipmap(gl.TEXTURE_2D);
    texCache.set(tex, t);
    return t;
  }

  /* ---------- static mesh from map ---------- */
  function buildMesh(map){
    const mw = map.w, mh = map.h, grid = map.grid;
    const groups = {};
    const push = (tile, arr, x,y,z, u,v, shade)=>{
      (groups[tile] = groups[tile] || []).push(x,y,z,u,v,shade);
    };
    const N4 = [[1,0],[-1,0],[0,1],[0,-1]];
    for(let y=0;y<mh;y++){
      for(let x=0;x<mw;x++){
        const tile = grid[y*mw+x];
        if(!tile) continue;
        for(const [dx,dy] of N4){
          const nx=x+dx, ny=y+dy;
          const nt = (nx<0||ny<0||nx>=mw||ny>=mh) ? 1 : grid[ny*mw+nx];
          if(nt>0) continue;
          // shared edge between wall cell and open cell
          let x1,y1,x2,y2,shade;
          if(dx===1){ x1=x+1; y1=y; x2=x+1; y2=y+1; shade=0.86; }
          else if(dx===-1){ x1=x; y1=y+1; x2=x; y2=y; shade=0.86; }
          else if(dy===1){ x1=x+1; y1=y+1; x2=x; y2=y+1; shade=0.7; }
          else { x1=x; y1=y; x2=x+1; y2=y; shade=0.7; }
          const u1 = 0, u2 = 1;
          push(tile, null, x1,y1,0, u1,1, shade);
          push(tile, null, x2,y2,0, u2,1, shade);
          push(tile, null, x2,y2,1, u2,0, shade);
          push(tile, null, x1,y1,0, u1,1, shade);
          push(tile, null, x2,y2,1, u2,0, shade);
          push(tile, null, x1,y1,1, u1,0, shade);
        }
      }
    }
    vboWalls = {};
    for(const k in groups){
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(groups[k]), gl.STATIC_DRAW);
      vboWalls[k] = {buf, count: groups[k].length/6};
    }
    // floor + ceiling quads
    const fs = [ 0,0,0, 0,0,  mw,0,0, mw,0,  mw,mh,0, mw,mh,  0,mh,0, 0,mh ];
    const cs = [ 0,0,1, 0,0,  mw,0,1, mw,0,  mw,mh,1, mw,mh,  0,mh,1, 0,mh ];
    vboFloor = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vboFloor); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(fs), gl.STATIC_DRAW);
    vboCeil = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vboCeil); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(cs), gl.STATIC_DRAW);
    builtGrid = grid;
  }

  function mat4Perspective(out, fovy, aspect, near, far){
    const f = 1/Math.tan(fovy/2), nf = 1/(near-far);
    out[0]=f/aspect; out[1]=0; out[2]=0; out[3]=0;
    out[4]=0; out[5]=f; out[6]=0; out[7]=0;
    out[8]=0; out[9]=0; out[10]=(far+near)*nf; out[11]=-1;
    out[12]=0; out[13]=0; out[14]=2*far*near*nf; out[15]=0;
    return out;
  }
  function mat4View(out, ex,ey,ez, fx,fy,fz, ux,uy,uz){
    // camera basis: f forward, r right, u up
    let rx = fy*uz - fz*uy, ry = fz*ux - fx*uz, rz = fx*uy - fy*ux;
    let rl = Math.hypot(rx,ry,rz)||1; rx/=rl; ry/=rl; rz/=rl;
    const ux2 = ry*fz - rz*fy, uy2 = rz*fx - rx*fz, uz2 = rx*fy - ry*fx;
    out[0]=rx; out[1]=ux2; out[2]=-fx; out[3]=0;
    out[4]=ry; out[5]=uy2; out[6]=-fy; out[7]=0;
    out[8]=rz; out[9]=uz2; out[10]=-fz; out[11]=0;
    out[12]=-(rx*ex+ry*ey+rz*ez);
    out[13]=-(ux2*ex+uy2*ey+uz2*ez);
    out[14]=(fx*ex+fy*ey+fz*ez);
    out[15]=1;
    return out;
  }
  function mat4Mul(out, a, b){
    for(let c=0;c<4;c++) for(let r=0;r<4;r++){
      out[c*4+r] = a[r]*b[c*4] + a[4+r]*b[c*4+1] + a[8+r]*b[c*4+2] + a[12+r]*b[c*4+3];
    }
    return out;
  }

  /* ---------- per-frame lights ---------- */
  const LP = new Float32Array(32), LC = new Float32Array(48), LR = new Float32Array(16);
  let NL = 0;
  function prepLights(state){
    const L = state.lights || [];
    const t = state.time || 0;
    NL = 0;
    for(let i=0;i<L.length && NL<NLmax;i++){
      const l = L[i];
      // skip lights that cannot influence visible range
      LP[NL*2] = l.x; LP[NL*2+1] = l.y;
      const fl = 1 + 0.09*Math.sin(t*9.3 + i*1.7) + 0.05*Math.sin(t*23.1 + i*2.3);
      const inten = (l.int===undefined?1:l.int)*fl;
      const c = l.col || [1,0.62,0.3];
      LC[NL*3] = c[0]*inten*0.9; LC[NL*3+1] = c[1]*inten*0.9; LC[NL*3+2] = c[2]*inten*0.9;
      LR[NL] = l.rad||3;
      NL++;
    }
    if(state.flash && state.flash.int>0.01 && NL<NLmax){
      const f = state.flash;
      LP[NL*2]=f.x; LP[NL*2+1]=f.y;
      LC[NL*3]=f.col[0]*f.int; LC[NL*3+1]=f.col[1]*f.int; LC[NL*3+2]=f.col[2]*f.int;
      LR[NL]=f.rad; NL++;
    }
  }

  function bindWallAttribs(buf){
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    const stride = 6*4;
    const aPos = gl.getAttribLocation(progWall, 'aPos');
    const aUv = gl.getAttribLocation(progWall, 'aUv');
    const aShade = gl.getAttribLocation(progWall, 'aShade');
    gl.enableVertexAttribArray(aPos); gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(aUv); gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, stride, 12);
    gl.enableVertexAttribArray(aShade); gl.vertexAttribPointer(aShade, 1, gl.FLOAT, false, stride, 20);
  }
  function bindSurfaceAttribs(buf){
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    const aPos = gl.getAttribLocation(progWall, 'aPos');
    const aUv = gl.getAttribLocation(progWall, 'aUv');
    const aShade = gl.getAttribLocation(progWall, 'aShade');
    gl.enableVertexAttribArray(aPos); gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 20, 0);
    gl.enableVertexAttribArray(aUv); gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 20, 12);
    gl.disableVertexAttribArray(aShade);
    gl.vertexAttrib1f(aShade, 1.0);
  }

  R.glInit = function(){
    try{
      const ls = document.createElement('canvas');
      const g = ls.getContext('webgl', {alpha:false, antialias:true, depth:true, powerPreference:'high-performance'}) ||
                ls.getContext('experimental-webgl');
      if(!g) return false;
      gl = g; canvas = ls;
      progWall = program(VS_WALL, FS_WALL);
      progSprite = program(VS_SPR, FS_SPR);
      quadVBO = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, quadVBO);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0,0, 1,0, 0,1, 1,1]), gl.STATIC_DRAW);
      projM = new Float32Array(16); viewM = new Float32Array(16); vp = new Float32Array(16);
      gl.enable(gl.DEPTH_TEST);
      gl.disable(gl.CULL_FACE);
      gl.clearColor(0.04,0.05,0.11,1);
      R.glCanvas = canvas;
      R.glRender = renderGL;
      R.glReady = true;
      return true;
    }catch(e){ console.warn('WebGL off:', e); R.glReady = false; return false; }
  };

  R.glResize = function(w,h){
    if(!gl) return;
    W=w; H=h;
    canvas.width=w; canvas.height=h;
  };

  function renderGL(state){
    if(!gl) return;
    // --- size
    const dw = R.dispW|0, dh = R.dispH|0;
    if(canvas.width!==dw || canvas.height!==dh) R.glResize(dw, dh);
    const map = state.map || (LS.C && {w:LS.C.w,h:LS.C.h,grid:LS.C.grid});
    if(builtGrid !== map.grid) buildMesh(map);

    const cam = state.cam;
    const eye = [cam.x, cam.y, 0.55];
    const pitchRad = Math.atan((cam.pitch||0) / ((R.W/2)/Math.tan(Math.PI/6)));
    const cp = Math.cos(pitchRad), sp = Math.sin(pitchRad);
    const dirx = Math.cos(cam.a)*cp, diry = Math.sin(cam.a)*cp, dirz = sp;
    const aspect = dw/Math.max(1,dh);
    const fovy = 2*Math.atan(Math.tan(Math.PI/6)/aspect);
    mat4Perspective(projM, fovy, aspect, 0.04, 60);
    mat4View(viewM, eye[0],eye[1],eye[2], dirx,diry,dirz, 0,0,1);
    mat4Mul(vp, projM, viewM);

    prepLights(state);

    gl.viewport(0,0,dw,dh);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.disable(gl.BLEND);

    // ---------- world surfaces ----------
    gl.useProgram(progWall);
    gl.uniformMatrix4fv(gl.getUniformLocation(progWall,'uVP'), false, vp);
    gl.uniform3f(gl.getUniformLocation(progWall,'uCam'), eye[0],eye[1],eye[2]);
    gl.uniform3f(gl.getUniformLocation(progWall,'uFog'), 0.055,0.066,0.149);
    gl.uniform1f(gl.getUniformLocation(progWall,'uAmb'), state.ambient||1);
    gl.uniform3f(gl.getUniformLocation(progWall,'uTint'), state.tintR||1, state.tintG||1, state.tintB||1);
    gl.uniform1i(gl.getUniformLocation(progWall,'uNL'), NL);
    gl.uniform2fv(gl.getUniformLocation(progWall,'uLP'), LP);
    gl.uniform3fv(gl.getUniformLocation(progWall,'uLC'), LC);
    gl.uniform1fv(gl.getUniformLocation(progWall,'uLR'), LR);
    const uTexW = gl.getUniformLocation(progWall,'uTex');

    // floor & ceiling
    bindSurfaceAttribs(vboFloor);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texUpload(LS.R._tex('floor')));
    gl.uniform1i(uTexW, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1,1);
    bindSurfaceAttribs(vboCeil);
    gl.bindTexture(gl.TEXTURE_2D, texUpload(LS.R._tex('ceil')));
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.disable(gl.POLYGON_OFFSET_FILL);

    // walls grouped by texture
    for(const k in vboWalls){
      const grp = vboWalls[k];
      bindWallAttribs(grp.buf);
      gl.bindTexture(gl.TEXTURE_2D, texUpload(LS.R._tex(k)));
      gl.drawArrays(gl.TRIANGLES, 0, grp.count);
    }

    // ---------- billboards ----------
    gl.useProgram(progSprite);
    gl.uniformMatrix4fv(gl.getUniformLocation(progSprite,'uVP'), false, vp);
    // camera right vector in world xy
    let rx = Math.sin(cam.a), ry = -Math.cos(cam.a);
    gl.uniform3f(gl.getUniformLocation(progSprite,'uRight'), rx, ry, 0);
    const aQ = gl.getAttribLocation(progSprite, 'aQ');
    gl.bindBuffer(gl.ARRAY_BUFFER, quadVBO);
    gl.enableVertexAttribArray(aQ); gl.vertexAttribPointer(aQ, 2, gl.FLOAT, false, 0, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.activeTexture(gl.TEXTURE0); gl.uniform1i(gl.getUniformLocation(progSprite,'uTex'), 0);

    const L = gl.getUniformLocation.bind(gl);
    const lBase = L(progSprite,'uBase'), lZ0 = L(progSprite,'uZ0'), lH = L(progSprite,'uH'), lW = L(progSprite,'uW'),
          lRot = L(progSprite,'uRot'), lMirror = L(progSprite,'uMirror'), lLeg = L(progSprite,'uLeg'),
          lFlash = L(progSprite,'uFlash'), lAlpha = L(progSprite,'uAlpha'), lMul = L(progSprite,'uMul'), lAdd = L(progSprite,'uAdd');

    const sprites = (state.sprites||[]).slice().sort((a,b)=>{
      const da=(a.x-cam.x)**2+(a.y-cam.y)**2, db=(b.x-cam.x)**2+(b.y-cam.y)**2;
      return db-da;
    });
    for(let i=0;i<sprites.length;i++){
      const s = sprites[i];
      const tex = s.tex; if(!tex) continue;
      const dist = Math.hypot(s.x-cam.x, s.y-cam.y);
      if(dist > 26 || dist < (s.minDist||0.2)) continue;
      const h = (s.z1 - s.z0);
      const w = h * (tex.w/tex.h) * (s.wscale||1);
      gl.bindTexture(gl.TEXTURE_2D, texUpload(tex));
      const fog = Math.exp(-dist*0.075) * (s.light!==undefined? s.light : (state.ambient||1));
      // point light contribution at sprite position
      let lr=0,lg=0,lb=0;
      for(let k=0;k<NL;k++){
        const dx=s.x-LP[k*2], dy=s.y-LP[k*2+1]; const d2=dx*dx+dy*dy, r2=LR[k]*LR[k];
        if(d2<r2){ const a=1-d2/r2; const aa=a*a; lr+=LC[k*3]*aa; lg+=LC[k*3+1]*aa; lb+=LC[k*3+2]*aa; }
      }
      // ambient fog colour must be added unlit
      const fr = 0.055*(1-fog), fg = 0.066*(1-fog), fb = 0.149*(1-fog);
      const mr = (s.rMul||1)*(fog+lr), mg = (s.gMul||1)*(fog+lg), mb = (s.bMul||1)*(fog+lb);
      gl.uniform2f(lBase, s.x, s.y);
      gl.uniform1f(lZ0, s.z0);
      gl.uniform1f(lH, h);
      gl.uniform1f(lW, w);
      gl.uniform1f(lRot, s.rot||0);
      gl.uniform1f(lMirror, s.mirror?1:0);
      gl.uniform1f(lLeg, s.mirror? -(s.legShift||0) : (s.legShift||0));
      gl.uniform1f(lFlash, s.flash||0);
      gl.uniform1f(lAlpha, s.alpha===undefined?1:s.alpha);
      gl.uniform3f(lMul, mr, mg, mb);
      gl.uniform3f(lAdd, fr, fg, fb);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }
})();
