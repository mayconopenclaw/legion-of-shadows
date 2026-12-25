/* ============================================================
   LS.W / LS.C — world, entities, combat
   ============================================================ */
(function(){
  const LS = window.LS = window.LS || {};

  const MAP_ROWS = [
    "################################",
    "#..............................#",
    "#..P........####........P......#",
    "#...........####...............#",
    "#..............................#",
    "#....P..............P..........#",
    "#..............................#",
    "#####...####......####...#######",
    "#.......#..............#.......#",
    "#.......#....P...P.....#.......#",
    "#.......#..............#.......#",
    "#.......###...####...###.......#",
    "#..............................#",
    "#..P.....#............#....P...#",
    "#........#....P...P...#........#",
    "#........#............#........#",
    "#........###...##...###........#",
    "#..............................#",
    "#....P..........P.........P....#",
    "#..............................#",
    "####...#######....#######...####",
    "#..............................#",
    "#..............................#",
    "################################"
  ];
  // refine rows to exact width (safety: pad/trim)
  const MW = 32;

  const TYPES = {
    soldier:{key:'soldier', name:'Soldado Sombrio', cls:'SOLDADO', sprite:'soldier', hp:62, speed:2.0, dmg:9,
      range:1.55, cd:1.05, radius:0.34, height:0.88, aggro:15, cost:20, shadowHp:110, shadowDmg:13,
      shadowSpeed:3.1, shadowCd:0.95, shadowRange:1.25, score:10},
    archer:{key:'archer', name:'Arqueiro das Trevas', cls:'ARQUEIRO', sprite:'archer', hp:46, speed:2.15, dmg:12,
      range:10, cd:1.9, radius:0.32, height:0.95, aggro:17, ranged:true, keep:6.5, cost:25,
      shadowHp:80, shadowDmg:15, shadowSpeed:2.7, shadowCd:1.35, shadowRange:9, shadowRanged:true, score:15},
    heavy:{key:'heavy', name:'Criatura Pesada', cls:'GUERREIRO', sprite:'heavy', hp:200, speed:1.3, dmg:22,
      range:1.8, cd:1.85, radius:0.5, height:1.18, aggro:14, cost:35, slam:1.0,
      shadowHp:260, shadowDmg:22, shadowSpeed:2.35, shadowCd:1.5, shadowRange:1.6, score:30},
    elite:{key:'elite', name:'Cavaleiro Elite', cls:'ELITE', sprite:'elite', hp:260, speed:2.05, dmg:24,
      range:1.7, cd:1.3, radius:0.44, height:1.12, aggro:18, cost:45,
      shadowHp:320, shadowDmg:27, shadowSpeed:3.2, shadowCd:1.15, shadowRange:1.5, score:40},
    boss:{key:'boss', name:'Colosso do Abismo', cls:'COLOSSO', sprite:'boss', hp:3000, speed:1.55, dmg:34,
      range:3.7, cd:2.2, radius:1.2, height:3.35, aggro:40, boss:true, score:500}
  };

  const C = LS.C = {
    TYPES,
    MAP_ROWS, MW,
    grid:null, w:0, h:0, player:null,
    enemies:[], shadows:[], corpses:[], projectiles:[], particles:[], groundFx:[], pickups:[],
    lights:[], dust:[], toast:[], banner:null, decals:[], slashes:[],
    stats:null, time:0, nextId:1, shake:0, hitFlash:0, ambient:1, tintR:1,tintG:1,tintB:1,
    boss:null, bossIntro:0, director:{ stage:0, timer:0, waveDone:false },
    qual:{dust:220, partK:1},
    audio:null,
  };

  /* ---------- map ---------- */
  C.buildMap = function(){
    const rows = MAP_ROWS.map(r=> r.length<MW ? r + ' '.repeat(MW-r.length) : r.slice(0,MW));
    C.w = MW; C.h = rows.length;
    C.grid = new Uint8Array(C.w*C.h);
    for(let y=0;y<C.h;y++){
      for(let x=0;x<C.w;x++){
        const ch = rows[y][x];
        let v=0;
        if(ch==='#') v=1;
        else if(ch==='M') v=2;
        else if(ch==='P') v=3;
        else if(ch==='A') v=4;
        C.grid[y*C.w+x]=v;
      }
    }
    C.rows = rows;
    // lights (torches on walls + boss crystals)
    // ---- torches mounted on wall faces that open onto walkable floor
    const torchSpots = [];
    for(let y=1;y<C.h-1;y++){
      for(let x=1;x<C.w-1;x++){
        if(!C.grid[y*C.w+x]) continue;
        for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){
          const nx=x+dx, ny=y+dy;
          if(C.grid[ny*C.w+nx]) continue;
          const nx2=x+dx*2, ny2=y+dy*2;
          if(nx2<0||ny2<0||nx2>=C.w||ny2>=C.h||C.grid[ny2*C.w+nx2]) continue;
          torchSpots.push({x:x+0.5+dx*0.60, y:y+0.5+dy*0.60, wx:x+dx, wy:y+dy});
          break;
        }
      }
    }
    torchSpots.sort((a,b)=> (a.x*7+a.y*13)%11 - (b.x*7+b.y*13)%11);
    const chosen = [];
    for(const t of torchSpots){
      if(chosen.length>=16) break;
      if(chosen.some(c=>Math.hypot(c.x-t.x, c.y-t.y) < 3.6)) continue;
      chosen.push(t);
    }
    const TORCH_COL = [1.0,0.60,0.28];
    C.lights = chosen.map(t=>({x:t.x, y:t.y, z:0.88, r:1.3, col:TORCH_COL.slice(), int:1.55, rad:3.9, torch:true}));

    // ---- braziers (floor) with stronger fire light
    C.props = [];
    const braziers = [[10.7,13.3],[21.3,13.3],[12.2,8.6],[19.8,8.6],[16.0,10.2],[12.6,17.3],[19.4,17.3],[6.5,5.5],[25.5,5.5]];
    for(const [bx,by] of braziers){
      if(C.solidCircle(bx,by,0.35)) continue;
      C.props.push({kind:'brazier', x:bx, y:by});
      C.lights.push({x:bx, y:by, z:1.0, r:1.9, col:[1.0,0.52,0.20], int:1.9, rad:4.6, torch:false});
    }
    // ---- arena crystals (cool light)
    C.lights.push(
      {x:16.0,y:1.4,z:2.0,r:3.4,col:[0.42,0.66,1.0],int:1.5,rad:5.0,c0:'rgba(110,170,255,.42)',c1:'rgba(60,80,230,.16)'},
      {x:9.5,y:1.4,z:2.0,r:3.0,col:[0.62,0.42,1.0],int:1.3,rad:4.6,c0:'rgba(140,100,255,.38)',c1:'rgba(90,40,220,.14)'},
      {x:22.0,y:1.4,z:2.0,r:3.0,col:[1.0,0.32,0.32],int:1.2,rad:4.4,c0:'rgba(255,90,90,.30)',c1:'rgba(200,40,60,.12)'}
    );
    // ---- drifting mist puffs (soft volumetric layer near the floor)
    for(let i=0;i<16;i++){
      const px=1.5+Math.random()*(C.w-3), py=1.5+Math.random()*(C.h-3);
      if(C.solidCircle(px,py,0.4)){ i--; continue; }
      C.props.push({kind:'puff', x:px, y:py, ph:Math.random()*6.28, sp:0.25+Math.random()*0.35});
    }
    // dust motes
    C.dust = [];
    for(let i=0;i<220;i++){
      const x = 1+Math.random()*(C.w-2), y=1+Math.random()*(C.h-2);
      if(C.solidAt(x,y)) { i--; continue; }
      C.dust.push({x,y,z:0.1+Math.random()*1.6, ph:Math.random()*6.28, sp:0.3+Math.random()*0.8, a:0.4+Math.random()*0.6, color: Math.random()<0.2?'#c9a45c':'#9fd8ff'});
    }
  };
  C.idx = function(x,y){ return (y|0)*C.w + (x|0); };
  C.tileAt = function(x,y){ const ix=x|0, iy=y|0; if(ix<0||iy<0||ix>=C.w||iy>=C.h) return 1; return C.grid[iy*C.w+ix]; };
  C.solidAt = function(x,y){ return C.tileAt(x,y)>0; };
  C.solidCircle = function(x,y,r){
    // check circle against grid (sample 8 points)
    for(let i=0;i<8;i++){
      const a=i/8*6.2832;
      if(C.solidAt(x+Math.cos(a)*r, y+Math.sin(a)*r)) return true;
    }
    return C.solidAt(x,y);
  };

  /* ---------- movement with sliding collision ---------- */
  C.moveEntity = function(e, dx, dy, r){
    let nx = e.x + dx, ny = e.y + dy;
    if(!C.solidCircle(nx, e.y, r)) e.x = nx;
    else {
      // try slide with reduced step
      if(!C.solidCircle(e.x + dx*0.5, e.y, r)) e.x += dx*0.5;
    }
    if(!C.solidCircle(e.x, ny, r)) e.y = ny;
    else if(!C.solidCircle(e.x, e.y + dy*0.5, r)) e.y += dy*0.5;
    e.x = Math.max(0.35, Math.min(C.w-0.35, e.x));
    e.y = Math.max(0.35, Math.min(C.h-0.35, e.y));
  };

  C.los = function(x1,y1,x2,y2){
    const dx=x2-x1, dy=y2-y1, d=Math.hypot(dx,dy);
    if(d<0.001) return true;
    const steps = Math.ceil(d/0.22);
    for(let i=1;i<steps;i++){
      const t=i/steps;
      if(C.solidAt(x1+dx*t, y1+dy*t)) return false;
    }
    return true;
  };

  /* ---------- entity factories ---------- */
  C.newPlayer = function(){
    return {
      x:16.0, y:21.0, a:-Math.PI/2, pitch:0,
      hp:100, maxHp:100, energy:100, maxEnergy:100,
      mag:12, magSize:12, reserve:60, maxReserve:96,
      reloading:false, reloadT:0, fireCd:0, recoil:0, muzzle:0, ads:0,
      bob:0, sway:0, channel:null, speed:3.1, sprint:1.34,
      armyMode:'follow', hurtT:0, dead:false, invuln:0
    };
  };
  C.player = C.newPlayer();

  C.makeEnemy = function(type, x, y, opts){
    const cfg = TYPES[type];
    const e = {
      id:C.nextId++, kind:'enemy', type, cfg, x, y, hp:cfg.hp, maxHp:cfg.hp,
      state:'idle', cd:0.4+Math.random()*0.8, windup:0, target:null, retarget:0,
      flash:0, dead:false, deadT:0, extracted:false, rot:0, anim:Math.random()*6,
      lunge:0, aggroT:0, strafe:Math.random()<0.5?1:-1, alertT:0, spawnT:0.5,
      phase:1, atk:null, boss:!!cfg.boss, isShadow:false, yaw:0, summoned:false,
      movePhase:Math.random()*6.28, moveAmt:0, windupK:0, hurtT:0, knockX:0, knockY:0, fallDir:1
    };
    if(opts) Object.assign(e, opts);
    return e;
  };
  C.makeShadow = function(type, x, y){
    const cfg = TYPES[type];
    const e = {
      id:C.nextId++, kind:'shadow', type, cfg, x, y, hp:cfg.shadowHp, maxHp:cfg.shadowHp,
      state:'follow', cd:0.2, target:null, retarget:0, flash:0, dead:false,
      rot:0, anim:Math.random()*6, slot:0, radius:cfg.radius*0.92,
      spawnT:0.6, mode:'follow', yaw:0, isShadow:true, lunge:0, atk:null, windup:0,
      movePhase:Math.random()*6.28, moveAmt:0, hurtT:0, knockX:0, knockY:0
    };
    return e;
  };

  C.spawnEnemy = function(type, x, y, opts){
    const e = C.makeEnemy(type, x, y, opts);
    C.enemies.push(e);
    C.burst(x, y, 0.5, 18, type==='boss'?'#ff5a3c':'#8f6bff', 1.4);
    if(type==='boss'){ C.boss = e; }
    if(C.audio) C.audio.spawn(type);
    return e;
  };

  /* ---------- particles / effects ---------- */
  C.burst = function(x,y,z,n,color,spd){
    n = Math.max(2, Math.round(n * (C.qual.partK||1)));
    if(C.particles.length > 260) n = Math.min(n, 4);
    for(let i=0;i<n;i++){
      const a=Math.random()*6.2832, s=(0.3+Math.random())*(spd||1);
      C.particles.push({x,y,z,vx:Math.cos(a)*s*0.6, vy:Math.sin(a)*s*0.6, vz:0.5+Math.random()*1.6*s, life:0.5+Math.random()*0.6, t:0, color, r:0.035+Math.random()*0.03, g:1.2});
    }
  };
  C.slash = function(x,y,z,ang,color,size){
    C.slashes.push({x,y,z:z||0.62,ang:ang||0,t:0,dur:0.26,color:color||'cyan',size:size||1.05});
  };
  C.decal = function(x,y,r,color,color2,fade){
    C.decals.push({x,y,r:r||0.55,color:color,color2:color2,t:0,fade:fade||30});
    if(C.decals.length>26) C.decals.shift();
  };
  C.ring = function(x,y,r,dur,color,kind){
    C.groundFx.push({x,y,r,t:0,dur:dur||0.9,color:color||'rgba(255,90,70,.9)',kind:kind||'tele'});
  };
  C.toast = function(msg, cls){
    C.toastQueue = C.toastQueue||[];
    C.toastQueue.push({msg, cls:cls||''});
    if(C.ui && C.ui.toast) C.ui.toast(msg, cls);
  };
  C.showBanner = function(t, sub){
    if(C.ui && C.ui.banner) C.ui.banner(t, sub);
  };

  /* ---------- combat ---------- */
  C.resetRun = function(){
    C.player = C.newPlayer();
    C.enemies = []; C.shadows = []; C.corpses = []; C.projectiles = []; C.particles = [];
    C.groundFx = []; C.pickups = []; C.time = 0; C.shake = 0; C.hitFlash = 0; C.decals = []; C.slashes = [];
    C.boss = null; C.bossIntro = 0; C.ambient = 1; C.tintR=1; C.tintG=1; C.tintB=1;
    if(C.director){ C.director.stage = 0; C.director.timer = 0; C.director.objective = ''; }
    else C.director = {stage:0, timer:0, objective:''};
    C.stats = {kills:0, extracted:0, shots:0, hits:0, damageTaken:0, start:0, shadowDeaths:0};
    C.buildMap();
  };

  C.addParticlesToGlows = function(out){
    for(let i=0;i<C.particles.length;i++){
      const p=C.particles[i];
      out.push({x:p.x,y:p.y,z:p.z,r:p.r*1.6,color:p.color,a:Math.max(0,1-p.t/p.life)});
    }
  };

  C.updateParticles = function(dt){
    for(let i=C.particles.length-1;i>=0;i--){
      const p=C.particles[i];
      p.t+=dt; if(p.t>=p.life){ C.particles.splice(i,1); continue; }
      p.x+=p.vx*dt; p.y+=p.vy*dt; p.z+=p.vz*dt; p.vz-=(p.g||1)*dt*1.4;
      if(p.z<0.02){ p.z=0.02; p.vz*=-0.3; p.vx*=0.6; p.vy*=0.6; }
    }
  };

  C.damageEnemy = function(e, dmg, crit, hx, hy, hz, src){
    if(e.dead) return;
    e.hp -= dmg; e.flash = 0.14;
    if(e.isShadow) e.flash=0.2;
    if(hx!==undefined) C.burst(hx,hy,hz||0.6, crit?6:3, e.isShadow?'#7fe6ff':(crit?'#ffd24a':'#ff5a5a'), crit?1.4:0.9);
    if(C.audio) C.audio.hit(crit);
    // reaction: knockback away from the hit + flinch
    if(src==='player' && C.player){
      const kx = e.x - C.player.x, ky = e.y - C.player.y, kd = Math.hypot(kx,ky)||1;
      const kn = e.boss?0.03:(e.cfg.key==='heavy'?0.14:0.3);
      e.knockX += kx/kd*kn; e.knockY += ky/kd*kn;
    }
    e.hurtT = e.boss?0.06:0.17;
    if(e.hp<=0){
      if(e.isShadow){ C.killShadow(e); return; }
      e.dead = true; e.deadT = 0; e.hp = 0; e.rot = Math.random()*6.28;
      e.fallDir = Math.random()<0.5?-1:1;
      // gore decal + dark smoke/ember burst
      const br = 0.42 + (e.cfg.radius||0.3)*0.9 + (e.boss?1.6:0);
      C.decal(e.x, e.y, br, 'rgba(74,8,14,.78)', 'rgba(36,4,8,.5)', 40);
      C.burst(e.x, e.y, 0.55, e.boss?46:14, '#3a1a2a', 1.3);
      C.burst(e.x, e.y, 0.5, e.boss?30:8, e.boss?'#ff7a3a':'#ff5a4a', 1.9);
      C.stats.kills++;
      C.player.energy = Math.min(C.player.maxEnergy, C.player.energy + (e.cfg.key==='boss'?0:8));
      if(e.cfg.key!=='boss'){
        C.corpses.push(e);
        C.onKill(e);
      } else {
        C.director.onBossDown && C.director.onBossDown(e);
      }
      if(C.audio) C.audio.death(e.cfg.key);
    }
  };

  C.onKill = function(e){
    // occasional drops
    const r = Math.random();
    if(r<0.22) C.pickups.push({x:e.x+(Math.random()-0.5)*0.4, y:e.y+(Math.random()-0.5)*0.4, kind:'health', t:0, amount:14});
    else if(r<0.5) C.pickups.push({x:e.x+(Math.random()-0.5)*0.4, y:e.y+(Math.random()-0.5)*0.4, kind:'ammo', t:0, amount:6});
    C.director.onKill && C.director.onKill(e);
  };

  C.killShadow = function(s){
    s.dead = true; s.hp = 0;
    C.burst(s.x, s.y, 0.7, 22, '#6fe0ff', 1.3);
    C.stats.shadowDeaths++;
    C.toast(s.cfg.name + ' da sua legião caiu', 'warn');
    const i=C.shadows.indexOf(s); if(i>=0) C.shadows.splice(i,1);
    if(C.audio) C.audio.death('shadow');
  };

  C.damagePlayer = function(dmg, fromX, fromY){
    const p = C.player;
    if(p.dead || p.invuln>0) return;
    p.hp -= dmg; C.stats.damageTaken += dmg;
    p.hitDir = fromX===undefined? null : Math.atan2((fromY||p.y)-p.y, (fromX||p.x)-p.x);
    C.hitFlash = 1; C.shake = Math.min(1, C.shake + 0.35);
    p.hurtT = 0.5; p.invuln = 0.15;
    if(C.ui) C.ui.damageFlash(dmg);
    if(C.audio) C.audio.hurt();
    if(p.channel){ p.channel = null; C.toast('Extração interrompida', 'warn'); }
    if(p.hp<=0){ p.hp=0; p.dead=true; C.onPlayerDown(); }
  };

  C.onPlayerDown = function(){
    if(C.director.onPlayerDown) C.director.onPlayerDown();
  };

  C.tryExtract = function(){
    const p = C.player;
    if(p.channel) return;
    let best=null, bd=1e9;
    for(const c of C.corpses){
      if(c.extracted||c.deadT>26) continue;
      const d = Math.hypot(c.x-p.x, c.y-p.y);
      if(d<2.0 && d<bd && C.los(p.x,p.y,c.x,c.y)){ bd=d; best=c; }
    }
    if(!best){ C.toast('Nenhum corpo próximo', 'warn'); return; }
    if(C.shadows.length >= C.armyCap()){ C.toast('Legião cheia ('+C.shadows.length+'/'+C.armyCap()+')', 'warn'); return; }
    if(p.energy < best.cfg.cost){ C.toast('Energia sombria insuficiente', 'warn'); return; }
    p.channel = {t:0, dur:0.8, target:best};
    if(C.audio) C.audio.extractStart();
  };

  C.armyCap = function(){ return 3; };

  C.finishExtract = function(c){
    const p = C.player;
    if(p.energy < c.cfg.cost){ p.channel=null; return; }
    p.energy -= c.cfg.cost;
    c.extracted = true;
    const i = C.corpses.indexOf(c); if(i>=0) C.corpses.splice(i,1);
    const s = C.makeShadow(c.cfg.key, c.x, c.y);
    s.slot = C.shadows.length;
    C.shadows.push(s);
    C.stats.extracted++;
    C.burst(c.x, c.y, 0.8, 26, '#8fe8ff', 1.5);
    C.ring(c.x, c.y, 1.1, 0.8, 'rgba(120,220,255,.9)', 'ring');
    C.toast('SOMBRA RECRUTADA · ' + c.cfg.cls, 'gold');
    if(C.audio) C.audio.extractEnd();
    if(C.director.onExtract) C.director.onExtract(s);
  };

  /* ---------- shooting ---------- */
  C.shoot = function(){
    const p = C.player;
    if(p.dead || p.reloading || p.channel) return false;
    if(p.fireCd>0) return false;
    if(p.mag<=0){ C.startReload(); return false; }
    p.mag--; p.fireCd = 0.27; p.recoil = 1; p.muzzle = 1; C.stats.shots++;
    C.shake = Math.min(0.5, C.shake + 0.12);
    if(C.audio) C.audio.shoot();
    // sports
    for(let i=0;i<6;i++){
      const a = p.a + (Math.random()-0.5)*0.35;
      C.particles.push({x:p.x+Math.cos(a)*0.5, y:p.y+Math.sin(a)*0.5, z:0.5, vx:Math.cos(a)*(1.5+Math.random()*2), vy:Math.sin(a)*(1.5+Math.random()*2), vz:0.3+Math.random()*0.5, life:0.35, t:0, color:'#bfefff', r:0.03, g:0.5});
    }

    // hitscan against hostiles
    const PH = (LS.R && LS.R.H) || 320;
    const P = ((LS.R && LS.R.W)||568)/2/Math.tan(Math.PI/6);
    const aimZof = (d)=> 0.55 + (p.pitch*PH)*d/P;

    let best=null, bd=1e9, bestZ=0, crit=false;
    const targets = C.enemies;
    for(let i=0;i<targets.length;i++){
      const e = targets[i]; if(e.dead) continue;
      const dx=e.x-p.x, dy=e.y-p.y, d=Math.hypot(dx,dy);
      if(d>26) continue;
      const ang = Math.atan2(dy,dx);
      let da = ang - p.a; while(da>Math.PI) da-=6.2832; while(da<-Math.PI) da+=6.2832;
      const tol = Math.atan2(e.cfg.radius*(e.boss?1.0:1.15), Math.max(0.4,d)) + 0.015;
      if(Math.abs(da) > tol) continue;
      if(!C.los(p.x,p.y,e.x,e.y)) continue;
      const z = aimZof(d);
      if(z < -0.05 || z > e.cfg.height*1.02) continue;
      if(d < bd){ bd=d; best=e; bestZ=z; }
    }
    if(best){
      const headZ = best.cfg.height * (best.boss?0.86:0.72);
      crit = bestZ > headZ;
      let dmg = 26 * (crit?2:1);
      if(best.boss) dmg *= 1.0;
      C.hitCounted = true;
      C.stats.hits++;
      C.damageEnemy(best, dmg, crit, p.x+Math.cos(p.a)*Math.min(bd,1.4), p.y+Math.sin(p.a)*Math.min(bd,1.4), bestZ, 'player');
      if(C.ui) C.ui.hitmarker(crit);
      if(best.dead) C.stats.hits = C.stats.hits; // keep
      // kill bonus: shadows nearby?
    } else {
      // wall impact
      for(let s=0.5;s<14;s+=0.25){
        const x=p.x+Math.cos(p.a)*s, y=p.y+Math.sin(p.a)*s;
        if(C.solidAt(x,y)){
          for(let k=0;k<4;k++) C.particles.push({x:x-Math.cos(p.a)*0.1, y:y-Math.sin(p.a)*0.1, z:aimZof(s), vx:-Math.cos(p.a)*(0.8+Math.random()), vy:-Math.sin(p.a)*(0.8+Math.random()), vz:0.6+Math.random(), life:0.35, t:0, color:'#ffc27a', r:0.025, g:1.6});
          break;
        }
      }
    }
    // alert nearby
    for(const e of C.enemies){ if(!e.dead && e.state==='idle' && Math.hypot(e.x-p.x,e.y-p.y)<18) { e.state='chase'; e.alertT=0.3; } }
    if(p.mag<=0) C.startReload();
    return true;
  };

  C.startReload = function(){
    const p = C.player;
    if(p.reloading || p.reserve<=0 || p.mag>=p.magSize) return;
    p.reloading = true; p.reloadT = 0;
    if(C.audio) C.audio.reload();
  };
  C.updateReload = function(dt){
    const p=C.player;
    if(!p.reloading) return;
    p.reloadT += dt;
    if(p.reloadT>=1.5){
      const need = p.magSize-p.mag, take = Math.min(need, p.reserve);
      p.mag += take; p.reserve -= take; p.reloading=false; p.reloadT=0;
    }
  };

  /* ---------- pickups ---------- */
  C.updatePickups = function(dt){
    const p=C.player;
    for(let i=C.pickups.length-1;i>=0;i--){
      const k=C.pickups[i]; k.t+=dt;
      const d = Math.hypot(k.x-p.x, k.y-p.y);
      if(d<0.95){
        if(k.kind==='health'){ p.hp = Math.min(p.maxHp, p.hp + k.amount); C.toast('+'+k.amount+' vitalidade'); }
        else { p.reserve = Math.min(p.maxReserve, p.reserve + k.amount); C.toast('+'+k.amount+' munição'); }
        if(C.audio) C.audio.pickup();
        C.pickups.splice(i,1); continue;
      }
      if(k.t>45) C.pickups.splice(i,1);
    }
  };

  /* ---------- direction command ---------- */
  C.cycleCommand = function(){
    const p=C.player;
    const order = ['follow','attack','regroup'];
    const next = order[(order.indexOf(p.armyMode)+1)%3];
    p.armyMode = next;
    const names = {follow:'SEGUIR', attack:'ATACAR', regroup:'REAGRUPAR'};
    C.toast('COMANDO DA LEGIÃO: ' + names[next], next==='attack'?'warn':'');
    if(C.audio) C.audio.ui();
    if(C.ui && C.ui.command) C.ui.command(next);
  };

  C.snapshot = function(){
    return {
      state: LS.G ? LS.G.state : 'menu',
      time: C.time,
      player: {x:C.player.x, y:C.player.y, a:C.player.a, hp:C.player.hp, energy:C.player.energy, mag:C.player.mag, reserve:C.player.reserve, dead:C.player.dead},
      enemies: C.enemies.filter(e=>!e.dead).length,
      enemiesDead: C.enemies.filter(e=>e.dead).length,
      shadows: C.shadows.map(s=>({type:s.type, hp:s.hp, x:s.x, y:s.y})),
      corpses: C.corpses.length,
      boss: C.boss ? {hp:C.boss.hp, maxHp:C.boss.maxHp, phase:C.boss.phase, dead:C.boss.dead} : null,
      stage: C.director.stage,
      objective: C.director.objective || '',
      stats: C.stats
    };
  };
})();
