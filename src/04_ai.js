/* ============================================================
   LS.AI — enemy AI, shadow army, boss, director, frame update
   ============================================================ */
(function(){
  const LS = window.LS = window.LS || {};
  const C = LS.C;

  const angDiff = (a,b)=>{ let d=a-b; while(d>Math.PI)d-=6.2832; while(d<-Math.PI)d+=6.2832; return d; };

  /* ---------- spawn helper ---------- */
  C.spawnPointNear = function(minD, maxD){
    const p = C.player;
    for(let i=0;i<80;i++){
      const a = Math.random()*6.2832, r = minD + Math.random()*(maxD-minD);
      const x = p.x + Math.cos(a)*r, y = p.y + Math.sin(a)*r;
      if(x<1.5||y<1.5||x>C.w-1.5||y>C.h-1.5) continue;
      if(C.solidCircle(x,y,0.7)) continue;
      return {x,y};
    }
    return {x:p.x, y:Math.max(1.5,p.y-6)};
  };

  /* ---------- player ---------- */
  C.updatePlayer = function(dt, inp){
    const p = C.player;
    if(p.dead) return;
    p.invuln = Math.max(0, p.invuln - dt);
    p.hurtT = Math.max(0, p.hurtT - dt);
    p.fireCd = Math.max(0, p.fireCd - dt);
    p.recoil = Math.max(0, p.recoil - dt*7.5);
    p.muzzle = Math.max(0, p.muzzle - dt*9);
    C.updateReload(dt);

    // channel extraction
    if(p.channel){
      const t = p.channel.target;
      const ok = t && C.corpses.indexOf(t)>=0 && !t.extracted && Math.hypot(t.x-p.x,t.y-p.y)<2.6;
      if(!ok){ p.channel=null; C.toast('Extração interrompida','warn'); }
      else {
        p.channel.t += dt;
        if(p.channel.t >= p.channel.dur){ const c=p.channel.target; p.channel=null; C.finishExtract(c); }
      }
    }

    // movement
    const chanSlow = p.channel ? 0.35 : 1;
    const adsSlow = p.ads > 0.5 ? 0.62 : 1;
    const runMul = (inp.run || Math.abs(inp.analogY||0)>0.92 || Math.abs(inp.analogX||0)>0.94) ? p.sprint : 1;
    const spd = p.speed * runMul * chanSlow * adsSlow;
    let mf = (inp.fwd?1:0) - (inp.back?1:0) + (inp.analogY||0);
    let ms = (inp.right?1:0) - (inp.left?1:0) + (inp.analogX||0);
    const len = Math.hypot(mf,ms);
    if(len>0.001){
      const k = Math.min(1, len);
      mf/=len; ms/=len;
      const cx = Math.cos(p.a), cy = Math.sin(p.a);
      const dx = (cx*mf - cy*ms) * spd*k*dt;
      const dy = (cy*mf + cx*ms) * spd*k*dt;
      const steps = Math.max(1, Math.ceil(Math.hypot(dx,dy)/0.12));
      for(let i=0;i<steps;i++) C.moveEntity(p, dx/steps, dy/steps, 0.3);
      p.bob = Math.min(1, p.bob + dt*7);
      p.walkT = (p.walkT||0) + dt*spd*1.9;
    } else {
      p.bob = Math.max(0, p.bob - dt*5);
    }
    // look
    p.a += inp.lookX; p.pitch -= inp.lookY;
    p.pitch = Math.max(-0.42, Math.min(0.42, p.pitch));
    p.ads += ((inp.ads?1:0) - p.ads) * Math.min(1, dt*10);

    // energy regen
    p.energy = Math.min(p.maxEnergy, p.energy + dt*3.6);

    // shake decay
    C.shake = Math.max(0, C.shake - dt*2.2);
    C.hitFlash = Math.max(0, C.hitFlash - dt*2.4);
  };

  /* ---------- enemy damage application ---------- */
  function hitTarget(e, t, dmg){
    if(t === C.player){ C.damagePlayer(dmg, e.x, e.y); }
    else if(t && !t.dead){ C.damageEnemy(t, dmg, false, t.x, t.y, 0.6, 'enemy'); }
  }

  /* ---------- enemies ---------- */
  C.updateEnemies = function(dt){
    const p = C.player;
    for(let i=C.enemies.length-1;i>=0;i--){
      const e = C.enemies[i];
      if(e.dead){ continue; }
      if(e.boss) continue; // boss handled separately
      e.flash = Math.max(0, e.flash - dt);
      e.cd = Math.max(0, e.cd - dt);
      e.anim += dt;
      e.lunge = Math.max(0, e.lunge - dt*3.5);
      if(e.spawnT>0){ e.spawnT=maxDec(e.spawnT,dt); }
      if(e.hurtT>0) e.hurtT = Math.max(0, e.hurtT - dt);
      if(e.windupK>0 && !e.pendingHit) e.windupK = Math.max(0, e.windupK - dt*5);
      if(e.knockX || e.knockY){
        C.moveEntity(e, e.knockX*dt*9, e.knockY*dt*9, e.cfg.radius);
        e.knockX *= Math.exp(-dt*14); e.knockY *= Math.exp(-dt*14);
        if(Math.abs(e.knockX)<0.008 && Math.abs(e.knockY)<0.008){ e.knockX=0; e.knockY=0; }
      }
      const prevX = e.x, prevY = e.y;

      const distP = Math.hypot(p.x-e.x, p.y-e.y);

      // target selection
      e.retarget -= dt;
      if(e.retarget<=0 || !e.target || e.target.dead){
        e.retarget = 0.5 + Math.random()*0.3;
        let best=null, bs=1e9;
        const cands = [{t:p, w:1.0}].concat(C.shadows.map(s=>({t:s, w:0.85})));
        for(const c of cands){
          const t=c.t; if(t===p && p.dead) continue; if(t.dead) continue;
          const d = Math.hypot(t.x-e.x, t.y-e.y);
          if(d>e.cfg.aggro*1.25) continue;
          if(!C.los(e.x,e.y,t.x,t.y)) continue;
          const s = d*c.w;
          if(s<bs){ bs=s; best=t; }
        }
        if(best) e.target = best;
      }

      const tgt = e.target;
      if(!tgt || (tgt===p && p.dead) || tgt.dead){ e.state='idle'; }
      else {
        const dx = tgt.x-e.x, dy = tgt.y-e.y;
        const d = Math.hypot(dx,dy);
        e.yaw = Math.atan2(dy,dx);
        const canSee = C.los(e.x,e.y,tgt.x,tgt.y);

        if(e.state==='idle' && d<e.cfg.aggro*1.2 && canSee){ e.state='chase'; e.alertT=0.25; }

        if(e.state==='chase' || e.state==='attack'){
          e.state='chase';
          let moveX=0, moveY=0, spd = e.cfg.speed;
          if(e.cfg.ranged){
            // keep distance band
            const want = e.cfg.keep;
            if(d > want+1.0){ moveX=dx/d; moveY=dy/d; }
            else if(d < want-1.2){ moveX=-dx/d; moveY=-dy/d; spd*=0.9; }
            else { // strafe
              moveX = -dy/d*e.strafe*0.8 + dx/d*0.15; moveY = dx/d*e.strafe*0.8 + dy/d*0.15;
              if(Math.random()<0.01) e.strafe*=-1;
            }
            if(d<11 && e.cd<=0 && canSee){
              e.cd = e.cfg.cd*(0.85+Math.random()*0.3); e.lunge=1;
              C.fireProjectile(e,tgt,{speed:8.5, dmg:e.cfg.dmg, color:'#ff4a6a', z:0.62});
              if(C.audio) C.audio.demonAttack();
            }
          } else {
            const reach = e.cfg.range + (tgt===p?0.25:0.15);
            if(d > reach){ 
              moveX=dx/d; moveY=dy/d;
              // heavy slam windup handled via cd
            } else {
              if(e.cd<=0 && canSee){
                e.cd = e.cfg.cd; e.lunge=1;
                if(e.cfg.slam){ // heavy slam: small telegraph
                  C.ring(e.x + dx/d*1.0, e.y + dy/d*1.0, 1.5, 0.45, 'rgba(255,120,60,.9)');
                  e.pendingHit = {t:0.45, tgt:tgt, dmg:e.cfg.dmg, r:1.6, cx:e.x+dx/d*1.0, cy:e.y+dy/d*1.0};
                } else {
                  e.pendingHit = {t:0.22, tgt:tgt, dmg:e.cfg.dmg, r:1.35, cx:e.x, cy:e.y};
                }
                e.windupK = 1;
                if(C.audio) C.audio.demonAttack();
              }
            }
          }
          // separation
          for(const o of C.enemies){
            if(o===e||o.dead||o.boss) continue;
            const ox=e.x-o.x, oy=e.y-o.y, od=Math.hypot(ox,oy);
            if(od>0.001 && od < (e.cfg.radius+o.cfg.radius)*1.15){ moveX += ox/od*0.8; moveY += oy/od*0.8; }
          }
          const ml = Math.hypot(moveX,moveY);
          if(ml>0.01){
            C.moveEntity(e, moveX/ml*spd*dt, moveY/ml*spd*dt, e.cfg.radius);
          }
        }
        // pending hit resolution
        if(e.pendingHit){
          const ph = e.pendingHit; ph.t -= dt;
          if(ph.t<=0){
            const targets = ph.tgt===C.player ? [C.player].concat(C.shadows) : [ph.tgt].concat(C.shadows.filter(s=>s!==ph.tgt));
            for(const t of targets){
              if(!t || t.dead) continue;
              const dd = Math.hypot(t.x-ph.cx, t.y-ph.cy);
              if(dd < ph.r){ hitTarget(e, t, ph.dmg*(t===C.player?1:0.8)); }
            }
            C.burst(ph.cx, ph.cy, 0.15, 8, '#ff9a5a', 1.1);
            C.slash(e.x + Math.cos(e.yaw)*0.55, e.y + Math.sin(e.yaw)*0.55, 0.66, (Math.random()-0.5)*0.5,
                    e.cfg.slam?'orange':'red', e.cfg.slam?1.5:0.95);
            if(e.cfg.slam) C.ring(ph.cx, ph.cy, ph.r*1.15, 0.35, 'rgba(255,140,80,.75)', 'tele');
            e.windupK = 0; e.lunge = 0.4;
            if(C.audio) C.audio.impact();
            e.pendingHit = null;
          }
        }
      }
      // stride animation from real displacement (only when not dead)
      const moved = Math.hypot(e.x-prevX, e.y-prevY);
      if(moved>0.0005){
        e.movePhase += moved*12.5;
        const want = Math.min(1, (moved/Math.max(dt,0.001)) / Math.max(0.3, e.cfg.speed*0.82));
        e.moveAmt += (want - e.moveAmt) * Math.min(1, dt*10);
      } else {
        e.moveAmt += (0 - e.moveAmt) * Math.min(1, dt*8);
      }
    }
    // cleanup timeline for corpses handled in C.updateCorpses
  };
  function maxDec(v,dt){ return Math.max(0, v-dt); }

  /* ---------- shadow army ---------- */
  C.updateShadows = function(dt){
    const p = C.player;
    const mode = p.armyMode;
    for(let i=C.shadows.length-1;i>=0;i--){
      const s = C.shadows[i];
      if(s.dead) continue;
      s.flash = Math.max(0, s.flash - dt);
      s.cd = Math.max(0, s.cd - dt);
      s.anim += dt;
      s.lunge = Math.max(0, s.lunge - dt*3.5);
      s.spawnT = Math.max(0, s.spawnT - dt);
      const sprevX = s.x, sprevY = s.y;

      const distP = Math.hypot(s.x-p.x, s.y-p.y);
      const aggroR = mode==='attack'?18:(mode==='regroup'?2.6:8.0);

      s.retarget -= dt;
      if(s.retarget<=0){
        s.retarget = 0.45;
        let best=null, bs=1e9;
        for(const e of C.enemies){
          if(e.dead) continue;
          const dP = Math.hypot(e.x-p.x, e.y-p.y);
          if(dP>aggroR+ (e.boss?6:0)) continue;
          if(!C.los(s.x,s.y,e.x,e.y)) continue;
          // prefer target near player's aim in attack mode
          let score = Math.hypot(e.x-s.x, e.y-s.y);
          if(mode==='attack'){
            const ea = Math.atan2(e.y-p.y, e.x-p.x);
            score += Math.abs(angDiff(ea, p.a))*8;
          }
          if(e.boss) score *= 0.8;
          if(score<bs){ bs=score; best=e; }
        }
        s.target = best;
      }
      if(s.target && s.target.dead) s.target = null;

      // if the player is hurt, shadows in defend range retarget attacker
      if(p.hurtT>0 && p.lastAttacker && !p.lastAttacker.dead && !s.target){
        s.target = p.lastAttacker; s.retarget = 0.8;
      }

      let moveX=0, moveY=0, spd = s.cfg.shadowSpeed;
      if(s.spawnT>0){ continue; }

      if(s.target){
        const e = s.target;
        const dx=e.x-s.x, dy=e.y-s.y, d=Math.hypot(dx,dy);
        s.yaw = Math.atan2(dy,dx);
        const isRanged = !!s.cfg.shadowRanged;
        const want = isRanged ? Math.min(7.5, e.cfg.radius+6) : (e.cfg.radius + s.cfg.radius + (s.cfg.shadowRange||1.2)*0.75);
        if(isRanged){
          if(d > want+0.8){ moveX=dx/d; moveY=dy/d; }
          else if(d < want-1.2){ moveX=-dx/d; moveY=-dy/d; }
          if(d < s.cfg.shadowRange+1 && s.cd<=0 && C.los(s.x,s.y,e.x,e.y)){
            s.cd = s.cfg.shadowCd; s.lunge=1;
            C.fireProjectile(s, e, {speed:11, dmg:s.cfg.shadowDmg, color:'#7fe9ff', z:0.62, team:'ally'});
            if(C.audio) C.audio.shadowShot();
          }
        } else {
          if(d > want){ moveX=dx/d; moveY=dy/d; }
          if(d <= want + 0.25 && s.cd<=0 && C.los(s.x,s.y,e.x,e.y)){
            s.cd = s.cfg.shadowCd; s.lunge=1;
            C.damageEnemy(e, s.cfg.shadowDmg, false, e.x + (Math.random()-0.5)*0.4, e.y+(Math.random()-0.5)*0.4, 0.65, 'shadow');
            C.burst((s.x+e.x)/2, (s.y+e.y)/2, 0.6, 6, '#8ff0ff', 1.3);
            C.slash(s.x + Math.cos(s.yaw)*0.5, s.y + Math.sin(s.yaw)*0.5, 0.62, (Math.random()-0.5)*0.6, 'cyan', 0.9);
            if(C.audio) C.audio.shadowHit();
          }
        }
      } else {
        // formation
        const back = [-0.25,-0.25,-1.55][s.slot%3], side=[-1.25,1.25,0.0][s.slot%3];
        const ca=Math.cos(p.a), sa=Math.sin(p.a);
        const tx = p.x + ca*back - sa*side, ty = p.y + sa*back + ca*side;
        const dx = tx-s.x, dy = ty-s.y, d = Math.hypot(dx,dy);
        s.yaw = Math.atan2(dy,dx);
        if(d > 0.45){ const k = d>3?1.5:1; moveX=dx/d*k; moveY=dy/d*k; }
        else if(d>0.05){ s.yaw = p.a; }
      }
      // separation from other shadows & enemies (light)
      for(const o of C.shadows){
        if(o===s) continue;
        const ox=s.x-o.x, oy=s.y-o.y, od=Math.hypot(ox,oy);
        if(od>0.001 && od<0.9){ moveX += ox/od*1.2; moveY += oy/od*1.2; }
      }
      const ml=Math.hypot(moveX,moveY);
      if(ml>0.01){
        C.moveEntity(s, moveX/ml*spd*dt, moveY/ml*spd*dt, s.cfg.radius*0.85);
      }
      // stride animation
      const smoved = Math.hypot(s.x-sprevX, s.y-sprevY);
      if(smoved>0.0005){
        s.movePhase += smoved*12.0;
        const want = Math.min(1, (smoved/Math.max(dt,0.001)) / Math.max(0.3, s.cfg.shadowSpeed*0.8));
        s.moveAmt += (want - s.moveAmt) * Math.min(1, dt*10);
      } else s.moveAmt += (0 - s.moveAmt) * Math.min(1, dt*8);
      // shadow takes damage from hazards handled elsewhere
      // avoid shadows getting stuck inside walls
      if(C.solidCircle(s.x,s.y,s.cfg.radius*0.6)){
        // nudge toward player
        const dx=p.x-s.x, dy=p.y-s.y, d=Math.hypot(dx,dy)||1;
        C.moveEntity(s, dx/d*0.08, dy/d*0.08, s.cfg.radius*0.6);
      }
    }
  };

  /* ---------- projectiles ---------- */
  C.fireProjectile = function(from, to, o){
    const dx = to.x-from.x, dy = to.y-from.y, d = Math.hypot(dx,dy)||1;
    const spd = o.speed||8;
    C.projectiles.push({
      x:from.x + dx/d*0.5, y:from.y + dy/d*0.5, z:o.z||0.6,
      vx:dx/d*spd, vy:dy/d*spd, dmg:o.dmg||10, life:o.life||4.0,
      team:o.team||'enemy', color:o.color||'#ff5a5a', r:o.r||0.12, homing:o.homing||0,
      src:from, target:to, kind:o.kind||'proj', ownerType: from.isShadow?'shadow':'enemy'
    });
  };

  C.updateProjectiles = function(dt){
    const p = C.player;
    for(let i=C.projectiles.length-1;i>=0;i--){
      const b = C.projectiles[i];
      b.life -= dt;
      if(b.homing && b.target && !b.target.dead){
        const dx=b.target.x-b.x, dy=b.target.y-b.y, d=Math.hypot(dx,dy)||1;
        const sp = Math.hypot(b.vx,b.vy);
        b.vx += (dx/d*sp - b.vx)*Math.min(1,dt*b.homing);
        b.vy += (dy/d*sp - b.vy)*Math.min(1,dt*b.homing);
      }
      const nx = b.x + b.vx*dt, ny = b.y + b.vy*dt;
      if(b.life<=0 || C.solidAt(nx,ny)){
        C.burst(b.x,b.y,b.z,5,b.color,0.8); C.projectiles.splice(i,1); continue;
      }
      b.x=nx; b.y=ny;
      let hit=false;
      if(b.team==='enemy'){
        if(!p.dead && Math.hypot(p.x-b.x,p.y-b.y) < 0.46){
          C.damagePlayer(b.dmg, b.x, b.y); hit=true;
        } else {
          for(const s of C.shadows){
            if(Math.hypot(s.x-b.x,s.y-b.y) < 0.5){ C.damageEnemy(s, b.dmg, false, b.x,b.y,b.z,'proj'); hit=true; break; }
          }
        }
      } else {
        for(const e of C.enemies){
          if(e.dead) continue;
          if(Math.hypot(e.x-b.x,e.y-b.y) < e.cfg.radius+0.3){
            C.damageEnemy(e, b.dmg, false, b.x,b.y,b.z,'ally');
            hit=true; break;
          }
        }
      }
      if(hit){ C.burst(b.x,b.y,b.z,6,b.color,0.9); C.projectiles.splice(i,1); }
    }
  };

  /* ---------- boss ---------- */
  C.updateBoss = function(dt){
    const e = C.boss; if(!e) return;
    const p = C.player;
    e.anim += dt;
    if(e.dead) return;
    e.flash = Math.max(0, e.flash - dt);
    if(C.bossIntro>0){
      C.bossIntro -= dt;
      {
        const ang = Math.atan2(e.y - p.y, e.x - p.x);
        let da = ang - p.a; while(da>Math.PI) da-=6.2832; while(da<-Math.PI) da+=6.2832;
        p.a += da * Math.min(1, dt*3.2);
        const RH = (LS.R && LS.R.H) || 320, RW = (LS.R && LS.R.W) || 568;
        const P = (RW/2)/Math.tan(Math.PI/6);
        const dist = Math.max(3, Math.hypot(e.x-p.x, e.y-p.y));
        const wantPitch = ((1.45-0.55)*P/dist)/RH;
        p.pitch += (Math.max(-0.12, Math.min(0.36, wantPitch)) - p.pitch) * Math.min(1, dt*2.5);
      }
      // rise from ground effect
      e.z0 = Math.max(0, -0.4 + (1-Math.max(0,C.bossIntro)/2.0)*0.4);
      if(Math.random()<0.4) C.burst(e.x+(Math.random()-0.5)*2.2, e.y+0.6, 0.1+Math.random(), 3, '#ff5a3c', 1.4);
      if(C.bossIntro<=0){ e.z0=0; }
      return;
    }
    e.z0 = 0;
    // phase transitions
    const frac = e.hp/e.maxHp;
    const wantPhase = frac>0.66?1:(frac>0.33?2:3);
    if(wantPhase > e.phase){
      e.phase = wantPhase;
      e.cd = 1.5; e.atk = null; e.windup = 0;
      C.shake = 1; e.roarT = 1.1; e.windupK = 1;
      C.burst(e.x,e.y,1.0,40, wantPhase===3?'#ff3a6a':'#ff7a3c', 2.2);
      C.ring(e.x,e.y, 7.2, 1.0, 'rgba(255,90,60,.9)');
      C.showBanner(wantPhase===2?'FÚRIA':'DESESPERO', 'COLOSSO DO ABISMO');
      C.toast('O Colosso está furioso!', 'warn');
      if(C.audio) C.audio.bossRoar();
      // summons
      for(let k=0;k<2;k++){
        const sp = C.spawnPointNear(3,7);
        C.spawnEnemy(wantPhase===3?'archer':'soldier', sp.x, sp.y);
      }
    }
    const dx0 = p.x-e.x, dy0 = p.y-e.y, d0 = Math.hypot(dx0,dy0) || 1;
    const bprevX = e.x, bprevY = e.y;
    e.yaw = Math.atan2(dy0,dx0);
    e.cd = Math.max(0, e.cd - dt);
    e.lunge = Math.max(0, e.lunge - dt*2);
    if(e.roarT>0) e.roarT = Math.max(0, e.roarT - dt);
    if(e.flash>0) e.flash = Math.max(0, e.flash - dt);
    if(e.atk && e.atk.kind!=='charge'){
      const a = e.atk;
      e.windupK = a.t < a.hitT ? Math.min(1, 0.35 + 0.65*(a.t/a.hitT)) : Math.max(0, 1 - (a.t-a.hitT)*6);
    } else if(!e.atk && e.roarT<=0) e.windupK = Math.max(0, e.windupK - dt*4);
    // stride
    const bmoved = Math.hypot(e.x-bprevX, e.y-bprevY);
    if(bmoved>0.0005){ e.movePhase += bmoved*6.5; e.moveAmt += (Math.min(1, bmoved/Math.max(dt,0.001)/(e.cfg.speed*0.85))-e.moveAmt)*Math.min(1,dt*8); }
    else e.moveAmt += (0-e.moveAmt)*Math.min(1,dt*6);

    // ongoing attack (telegraph then effect)
    if(e.atk){
      const a = e.atk;
      a.t += dt;
      if(!a.done && a.t >= a.hitT){
        a.done = true;
        if(a.kind==='swipe'){
          const targets = [p].concat(C.shadows);
          for(const t of targets){
            if(t.dead) continue;
            const dd=Math.hypot(t.x-e.x,t.y-e.y);
            if(dd < a.r){ C.damagePlayerOrShadow(t, a.dmg, e); }
          }
          C.burst(e.x+dx0*1.6, e.y+dy0*1.6, 1.0, 26, '#ff8a4a', 2.0);
          C.slash(e.x+dx0*1.9, e.y+dy0*1.9, 1.2, -0.7, 'orange', 2.1);
          C.slash(e.x+dx0*1.4, e.y+dy0*1.4, 0.9, 0.5, 'red', 1.6);
          C.shake = Math.min(1, C.shake+0.5);
          if(C.audio) C.audio.bossSlam();
        } else if(a.kind==='slam'){
          const targets = [p].concat(C.shadows);
          for(const t of targets){
            if(t.dead) continue;
            if(Math.hypot(t.x-a.cx,t.y-a.cy) < a.r) C.damagePlayerOrShadow(t, a.dmg, e);
          }
          C.burst(a.cx,a.cy,0.4,40,'#ff6a3a',2.4);
          C.ring(a.cx, a.cy, a.r, 0.4, 'rgba(255,160,90,.85)', 'tele');
          C.shake = 1; if(C.audio) C.audio.bossSlam();
        } else if(a.kind==='eruption'){
          const targets = [p].concat(C.shadows);
          for(const t of targets){
            if(t.dead) continue;
            if(Math.hypot(t.x-a.cx,t.y-a.cy) < a.r) C.damagePlayerOrShadow(t, a.dmg, e);
          }
          C.burst(a.cx,a.cy,0.2,30,'#ff4a6a',2.4);
          if(C.audio) C.audio.bossSlam();
        } else if(a.kind==='charge'){
          a.t2 = (a.t2||0);
        }
      }
      if(a.kind==='charge' && !a.done){
        // dash forward during charge
        const spd = a.speed;
        C.moveEntity(e, Math.cos(a.ang)*spd*dt, Math.sin(a.ang)*spd*dt, e.cfg.radius*0.9);
        const targets=[p].concat(C.shadows);
        for(const t of targets){
          if(t.dead || a.hitSet && a.hitSet.has(t)) continue;
          if(Math.hypot(t.x-e.x,t.y-e.y) < e.cfg.radius+0.55){
            C.damagePlayerOrShadow(t, a.dmg, e);
            if(!a.hitSet) a.hitSet = new Set(); a.hitSet.add(t);
          }
        }
        if(Math.random()<0.6) C.burst(e.x,e.y,0.2,4,'#ff7a4a',1.2);
      }
      if(a.t >= a.endT){ e.atk=null; e.cd = (a.nextCd||e.cfg.cd) * (e.phase===3?0.62:(e.phase===2?0.8:1)); }
      return;
    }

    // movement: approach to mid range
    const speedK = e.phase===2?1.18:(e.phase===3?1.35:1);
    if(d0 > 4.0){
      C.moveEntity(e, dx0/d0*e.cfg.speed*speedK*dt, dy0/d0*e.cfg.speed*speedK*dt, e.cfg.radius*0.85);
    } else if(d0 < 2.6){
      C.moveEntity(e, -dx0/d0*e.cfg.speed*0.7*dt, -dy0/d0*e.cfg.speed*0.7*dt, e.cfg.radius*0.85);
    }
    if(e.cd>0) return;

    // choose attack
    const options = [];
    if(d0 < 4.6) options.push('swipe');
    options.push('slam');
    if(d0 > 3.5 && d0 < 14) options.push('charge');
    if(e.phase>=2) options.push('orbs');
    if(e.phase>=3) options.push('eruption');
    const pick = options[(Math.random()*options.length)|0];
    e.lunge = 1;

    if(pick==='swipe'){
      C.ring(e.x,e.y, 4.6, 0.75, 'rgba(255,140,60,.95)');
      e.atk = {kind:'swipe', t:0, hitT:0.7, endT:0.95, r:4.8, dmg:e.cfg.dmg, nextCd:e.cfg.cd};
      if(C.audio) C.audio.bossWindup();
    } else if(pick==='slam'){
      C.ring(e.x,e.y, 5.2, 1.05, 'rgba(255,80,60,.95)');
      e.atk = {kind:'slam', t:0, hitT:1.0, endT:1.2, r:5.4, cx:e.x, cy:e.y, dmg:e.cfg.dmg*1.15, nextCd:e.cfg.cd*1.2};
      if(C.audio) C.audio.bossWindup();
    } else if(pick==='charge'){
      const ang = Math.atan2(dy0,dx0);
      // telegraph line of circles
      for(let i=1;i<=5;i++) C.ring(e.x+Math.cos(ang)*i*1.5, e.y+Math.sin(ang)*i*1.5, 1.7, 0.85+i*0.06, 'rgba(255,90,60,.9)');
      e.atk = {kind:'charge', t:0, hitT:0.001, endT:0.95, ang, speed:9.5, dmg:e.cfg.dmg*1.25, nextCd:e.cfg.cd*1.1, r:1.9};
      if(C.audio) C.audio.bossWindup();
    } else if(pick==='orbs'){
      const n = 3 + (e.phase===3?2:0);
      for(let i=0;i<n;i++){
        const a = Math.atan2(dy0,dx0) + (i-(n-1)/2)*0.16;
        const tx = e.x + Math.cos(a)*6, ty = e.y + Math.sin(a)*6;
        C.fireProjectile(e, {x:tx,y:ty}, {speed:5.2+ (e.phase===3?1.2:0), dmg:22, color:'#c04bff', z:1.25, r:0.22, homing:1.2, life:5.0});
      }
      C.ring(e.x,e.y,2.2,0.5,'rgba(180,90,255,.9)');
      if(C.audio) C.audio.bossCast();
      e.atk = {kind:'cast', t:0, hitT:0.5, endT:0.6, r:0, dmg:0, nextCd:e.cfg.cd*0.9};
    } else {
      // eruption: circles at player and shadows
      const pts = [{x:p.x,y:p.y}].concat(C.shadows.map(s=>({x:s.x,y:s.y})));
      for(let i=0;i<Math.max(3,pts.length);i++){
        const src = pts[i%pts.length];
        const ox = (Math.random()-0.5)*2.2, oy=(Math.random()-0.5)*2.0;
        C.ring(src.x+ox, src.y+oy, 2.1, 1.15, 'rgba(255,70,110,.95)');
      }
      e.atk = {kind:'cast2', t:0, hitT:0.4, endT:0.5, r:0, dmg:0, nextCd:e.cfg.cd*0.85};
      // schedule delayed eruption blasts
      for(let i=0;i<Math.max(3,pts.length);i++){
        const src = pts[i%pts.length];
        const ox = (Math.random()-0.5)*2.2, oy=(Math.random()-0.5)*2.0;
        const bx=src.x+ox, by=src.y+oy;
        C.delayed = C.delayed||[];
        C.delayed.push({t:1.15, fn:()=>{ 
          C.burst(bx,by,0.2,34,'#ff3a6a',2.3);
          for(const t of [p].concat(C.shadows)){
            if(t.dead) continue;
            if(Math.hypot(t.x-bx,t.y-by)<2.1) C.damagePlayerOrShadow(t, 29, e);
          }
          C.shake=Math.min(1,C.shake+0.4);
          if(C.audio) C.audio.bossSlam();
        }});
      }
      if(C.audio) C.audio.bossCast();
    }
  };

  C.damagePlayerOrShadow = function(t, dmg, src){
    if(t===C.player){ C.player.lastAttacker = src; C.damagePlayer(dmg, src.x, src.y); }
    else if(t && !t.dead){ C.damageEnemy(t, dmg, false, t.x,t.y,0.6, 'boss'); }
  };

  /* ---------- corpse timeline & pickups ---------- */
  C.updateCorpses = function(dt){
    for(let i=C.corpses.length-1;i>=0;i--){
      const c=C.corpses[i];
      c.deadT += dt;
      if(c.deadT>26){ C.corpses.splice(i,1); }
    }
  };

  /* ---------- extraction prompt state ---------- */
  C.nearestCorpse = function(){
    const p=C.player; let best=null, bd=2.0;
    for(const c of C.corpses){
      if(c.extracted || c.deadT>26) continue;
      const d=Math.hypot(c.x-p.x,c.y-p.y);
      if(d<bd && C.los(p.x,p.y,c.x,c.y)){ bd=d; best=c; }
    }
    return best;
  };

  /* ---------- director ---------- */
  const D = C.director;
  D.objective = '';
  D.setStage = function(n){
    D.stage = n; D.timer = 0;
    const p = C.player;
    if(n===0){
      D.objective = 'Elimine os soldados sombrios';
      const pts = [[16,14],[12.5,15.5],[19.5,15.5]];
      pts.forEach(([x,y])=>C.spawnEnemy('soldier',x,y));
      C.showBanner('CRIPTA DO ABISMO','ATO I');
      C.toast('Clique para atirar · WASD para mover');
    } else if(n===1){
      D.objective = 'Pressione E ao lado de um corpo para extrair a sombra';
      C.toast('Corpos caídos brilham — aproxime-se e pressione E');
    } else if(n===2){
      D.objective = 'Reúna 3 sombras em sua legião';
      const pts = [[16,11.5],[10.5,13.5],[21.5,13.5],[13,9.5],[19,9.5]];
      const types = ['soldier','soldier','archer','soldier','archer'];
      pts.forEach(([x,y],i)=>{ if(i<types.length && !C.solidCircle(x,y,0.6)) C.spawnEnemy(types[i], x, y); });
      C.toast('Novos inimigos se aproximam', 'warn');
    } else if(n===3){
      D.objective = 'Derrote a Criatura Pesada';
      C.spawnEnemy('heavy', 16, 9.5);
      C.spawnEnemy('soldier', 13, 10.5);
      C.spawnEnemy('soldier', 19, 10.5);
      C.toast('Uma criatura colossal se aproxima...', 'warn');
    } else if(n===4){
      D.objective = 'Derrote o Cavaleiro Elite';
      C.spawnEnemy('elite', 16, 8.5);
      C.spawnEnemy('archer', 11.5, 9.5);
      C.spawnEnemy('archer', 20.5, 9.5);
      C.spawnEnemy('soldier', 14, 11.5);
      C.showBanner('O CAVALEIRO ELITE','GUARDIÃO DA CRIPTA');
    } else if(n===5){
      D.objective = 'Derrote o Colosso do Abismo';
      D.bossStart = D.timer;
      const e = C.spawnEnemy('boss', 16, 3.6);
      C.bossIntro = 2.2; e.cd = 2.6; e.z0 = -0.4;
      C.shake = 1;
      C.showBanner('COLOSSO DO ABISMO','SENHOR DA CRIPTA');
      C.toast('O chão treme... algo imenso desperta', 'warn');
      if(C.audio) C.audio.bossRoar();
    }
  };

  D.onKill = function(e){
    if(D.stage===0 && !C.enemies.some(x=>!x.dead) ) D.setStage(1);
  };
  D.onExtract = function(){
    if(D.stage===2){
      // progress handled in update (shadows>=3)
    }
    if(D.stage===1 && C.shadows.length>=1) D.setStage(2);
  };
  D.onBossDown = function(e){
    C.shake = 1.2;
    C.burst(e.x,e.y,1.5,80,'#ffd08a',3.0);
    C.ring(e.x,e.y,8,1.4,'rgba(255,220,150,.95)');
    C.showBanner('O ABISMO SILENCIOU','');
    if(C.audio) C.audio.victory();
    if(LS.G) LS.G.onVictory();
  };
  D.onPlayerDown = function(){
    if(LS.G) LS.G.onDefeat();
  };

  D.update = function(dt){
    D.timer += dt;
    const p = C.player;
    const alive = C.enemies.filter(e=>!e.dead);
    if(D.stage===0){
      if(alive.length===0 && D.timer>1.0) D.setStage(1);
    } else if(D.stage===1){
      if(C.shadows.length>=1) D.setStage(2);
      else if(C.corpses.length===0 && D.timer>4){
        // no corpses (expired or none) → spawn reinforcements
        const sp=C.spawnPointNear(7,12); C.spawnEnemy('soldier',sp.x,sp.y);
        D.timer = 0;
      }
    } else if(D.stage===2){
      if(C.shadows.length>=3) D.setStage(3);
    } else if(D.stage===3){
      if(!C.enemies.some(e=>e.cfg.key==='heavy' && !e.dead)) D.setStage(4);
    } else if(D.stage===4){
      if(!C.enemies.some(e=>e.cfg.key==='elite' && !e.dead)) D.setStage(5);
    } else if(D.stage===5){
      // boss phase managed in updateBoss
    }
  };

  /* ---------- master update ---------- */
  C.update = function(dt, inp){
    if(C.player.dead) { C.updateParticles(dt); return; }
    C.time += dt;
    C.updatePlayer(dt, inp||{});
    C.updateEnemies(dt);
    C.updateBoss(dt);
    C.updateShadows(dt);
    C.updateProjectiles(dt);
    C.updateCorpses(dt);
    C.updatePickups(dt);
    C.updateParticles(dt);
    // delayed effects
    if(C.delayed){
      for(let i=C.delayed.length-1;i>=0;i--){
        const d=C.delayed[i]; d.t-=dt; if(d.t<=0){ d.fn(); C.delayed.splice(i,1); }
      }
    }
    // ground fx timeline
    for(let i=C.groundFx.length-1;i>=0;i--){
      const g=C.groundFx[i]; g.t+=dt; if(g.t>=g.dur) C.groundFx.splice(i,1);
    }
    D.update(dt);
    // boss bar state etc
  };

  /* ---------- frame state for renderer ---------- */
  C.buildFrameState = function(){
    const p = C.player, T = C.time;
    const cam = {
      x:p.x, y:p.y, a:p.a, pitch:(p.pitch||0)*((LS.R.H)||320),
      shakeY: (Math.random()-0.5)*C.shake*22*((LS.R.H)/320)
    };
    const sprites = [];

    // ---- corpses: fall over, then lie in place (still extractable)
    for(const c of C.corpses){
      const h = c.cfg.height, dir = c.fallDir||1;
      const tex = LS.A.get(c.cfg.sprite);
      if(c.deadT < 0.5){
        const k = Math.min(1, c.deadT/0.5);
        sprites.push({tex, x:c.x, y:c.y, z0:0, z1:h, rot: dir*(k*k)*1.5, flash:0,
          light:0.85, rMul:0.86, gMul:0.82, bMul:0.86, alpha:1, wscale:1, shadowA:0.95});
      } else {
        sprites.push({tex, x:c.x, y:c.y, z0:0, z1:h*0.98, rot: dir*1.5, flash:0,
          light:0.5 + (c.extracted?0:0.05*Math.sin(T*4+c.id)), rMul:0.82, gMul:0.76, bMul:0.84,
          alpha:1, wscale:1, shadowA:1});
      }
    }

    // ---- wall torches (animated flame billboards)
    const FL = (LS.R && LS.R.FLAME) ? LS.R.FLAME() : null;
    if(FL && C.lights){
      for(let i=0;i<C.lights.length;i++){
        const L = C.lights[i];
        if(!L.torch) continue;
        const fl = 1 + 0.08*Math.sin(T*11 + i*2.1) + 0.05*Math.sin(T*17.3 + i*1.3);
        sprites.push({tex:FL, x:L.x, y:L.y, z0:(L.z||0.86)-0.2, z1:(L.z||0.86)+0.42*fl, light:2.1, alpha:0.97, wscale:1.0});
      }
    }

    // ---- set dressing: braziers + drifting mist
    const PR = (LS.R && LS.R.PROPS) ? LS.R.PROPS() : null;
    if(PR && C.props){
      const puffMax = (C.qual && C.qual.partK<1) ? 0.5 : 1;
      let puffs=0;
      for(const pr of C.props){
        if(pr.kind==='brazier'){
          const fl = 1 + 0.07*Math.sin(T*12 + pr.x*3) + 0.05*Math.sin(T*21 + pr.y*2);
          sprites.push({tex:PR.brazier, x:pr.x, y:pr.y, z0:0, z1:0.98*fl, light:1.9, alpha:0.97, wscale:1.0, shadowR:0.6, shadowA:0.8});
        } else if(pr.kind==='puff'){
          if(((puffs++)*puffMax|0) % 1 !== 0) continue;
          sprites.push({tex:PR.puff, x:pr.x + Math.sin(T*pr.sp + pr.ph)*0.6, y:pr.y + Math.cos(T*pr.sp*0.7 + pr.ph)*0.4,
                        z0:0.02, z1:0.6, light:1.0, alpha:0.8, wscale:2.0, minDist:2.2});
        }
      }
    }

    // ---- hostiles
    for(const e of C.enemies){
      if(e.dead) continue;
      const h = e.cfg.height;
      const walk = e.moveAmt||0, ph = e.movePhase||0;
      const wind = e.windupK||0, lunge = e.lunge||0;
      const rel = Math.atan2(p.y-e.y, p.x-e.x) - (e.yaw||0);
      const mirror = Math.sin(rel) > 0.12;
      let rot = 0.055*walk*Math.sin(ph) - 0.16*wind + 0.27*lunge;
      if(e.hurtT>0) rot -= (e.hurtT/0.17)*0.14;
      let legShift = 0.085*walk*Math.sin(ph);
      let bob = Math.abs(Math.sin(ph))*0.045*walk;
      let z0 = bob*0.35, z1 = h, alpha = 1;
      if(e.spawnT>0){
        const k = Math.min(1, 1 - e.spawnT/0.5);
        z0 = 0; z1 = h*(0.5 + 0.5*k); alpha = Math.max(0.12, k); rot += -0.25*(1-k);
      }
      if(e.boss){
        const sway = 0.02*Math.sin(T*1.15) + 0.012*Math.sin(T*2.7);
        rot = sway + 0.055*walk*Math.sin(ph) - 0.07*wind + 0.24*lunge;
        if(e.roarT>0) rot += 0.045*Math.sin(T*46);
        z0 = 0; z1 = h + 0.03*Math.sin(T*1.5) + (e.roarT>0? 0.1*Math.sin(Math.min(1,e.roarT/1.1)*3.1416):0);
        alpha = 1;
      }
      sprites.push({
        tex: LS.A.get(e.cfg.sprite), x:e.x, y:e.y, z0:z0+(e.z0||0), z1:z1+(e.z0||0),
        rot, mirror, legShift, wscale: e.boss? 1.2 : 1.0,
        flash: e.flash>0? Math.min(0.45, e.flash*2.6):0,
        light: e.boss? 1.06 : 0.78, rMul:0.9, gMul:0.93, bMul:1.0,
        alpha, shadowR: e.boss?1.6:1, shadowA:0.92
      });
    }

    // ---- legion (shadow allies)
    for(const s of C.shadows){
      const h = s.cfg.height;
      const walk = s.moveAmt||0, ph = s.movePhase||0;
      const bob = Math.abs(Math.sin(ph))*0.045*walk + 0.015*Math.sin(s.anim*3.2);
      const rel = Math.atan2(p.y-s.y, p.x-s.x) - (s.yaw||0);
      const mirror = Math.sin(rel) > 0.12;
      const rot = 0.06*walk*Math.sin(ph) - 0.14*(s.windupK||0) + 0.25*(s.lunge||0);
      sprites.push({
        tex: LS.A.getShadow(s.cfg.sprite), x:s.x, y:s.y, z0:0.02+bob*0.3, z1:h+bob,
        rot, mirror, legShift:0.08*walk*Math.sin(ph),
        flash: s.flash>0? Math.min(0.55, s.flash*2.8):0,
        light: 1.08, wscale: 1.0, alpha: s.spawnT>0? Math.max(0.15, 1-s.spawnT/0.6): 0.95,
        shadowR:0.85, shadowA:0.8
      });
    }

    // ---- ground rings
    const groundFx = C.groundFx.slice();
    for(const c of C.corpses){
      if(c.extracted) continue;
      groundFx.push({x:c.x, y:c.y, r:0.85, t:0.5, dur:1, color: c.deadT<0.5? 'rgba(110,215,255,.25)':'rgba(110,215,255,.75)', kind:'ring'});
    }
    for(const s of C.shadows){
      groundFx.push({x:s.x, y:s.y, r:0.6, t:0.5, dur:1, color:'rgba(90,210,255,.5)', kind:'ring'});
    }
    for(const k of C.pickups){
      groundFx.push({x:k.x, y:k.y, r:0.38, t:0.5, dur:1, color: k.kind==='health'?'rgba(255,90,100,.8)':'rgba(255,200,120,.8)', kind:'ring'});
    }

    // ---- additive glows
    const glows = [];
    for(const b of C.projectiles){
      glows.push({x:b.x, y:b.y, z:b.z, r:b.r, color:b.color, vx:b.vx, vy:b.vy, trail:true});
    }
    for(let i=0;i<C.particles.length;i++){
      const pt = C.particles[i];
      const k = 1 - pt.t/pt.life;
      glows.push({x:pt.x, y:pt.y, z:pt.z, r:pt.r*1.05, color:pt.color, a:k*k*0.7, core:0.14});
    }
    for(const k of C.pickups){
      glows.push({x:k.x, y:k.y, z:0.28+0.1*Math.sin(T*4+k.x), r:0.13, color: k.kind==='health'?'#ff4a5a':'#ffb060', a:0.9});
    }
    if(p.channel && p.channel.target){
      const t = p.channel.target;
      glows.push({x:t.x, y:t.y, z:0.25+0.5*p.channel.t, r:0.3, color:'#8ff0ff', a:1});
    }
    // torch ember glow
    for(let i=0;i<C.lights.length;i++){
      const L = C.lights[i];
      if(!L.torch) continue;
      const fl = 0.75 + 0.25*Math.sin(T*9 + i*2.1);
      glows.push({x:L.x, y:L.y, z:(L.z||0.86)+0.12, r:0.16, color:'#ffb45a', a:0.55*fl, core:0.9});
    }
    if(C.boss && !C.boss.dead && C.bossIntro<=0){
      const bc = C.boss.phase===3?'#ff4a7a':(C.boss.phase===2?'#ff7a3c':'#8f5cff');
      glows.push({x:C.boss.x, y:C.boss.y, z:1.15, r:2.0, color:bc, a:0.22});
      glows.push({x:C.boss.x, y:C.boss.y, z:1.35, r:0.55, color:bc, a:0.42});
    }

    // ---- dust motes
    const dcap = (C.qual && C.qual.dust) ? Math.min(C.qual.dust, C.dust.length) : C.dust.length;
    const dust = [];
    for(let i=0;i<dcap;i++){
      const d = C.dust[i];
      dust.push({x:d.x + Math.sin(T*d.sp + d.ph)*0.35, y:d.y+Math.cos(T*d.sp*0.7+d.ph)*0.35,
                 z:d.z + Math.sin(T*0.5+d.ph)*0.12, ph:T*1.7*d.sp + d.ph, a:d.a, color:d.color});
    }

    const weapon = {recoil:p.recoil, reload: p.reloading? Math.min(1,p.reloadT/1.5):0, muzzle:p.muzzle,
                    sway:Math.sin((p.walkT||0)*2)*0.35*p.bob, ads:p.ads};
    // muzzle flash lights the scene
    let flash = null;
    if(p.muzzle>0.02){
      flash = {x:p.x + Math.cos(p.a)*0.62, y:p.y + Math.sin(p.a)*0.62, col:[0.55,0.85,1.0], int:1.7*p.muzzle, rad:5.2};
    }
    // phase tint
    let tr=1,tg=1,tb=1, amb=1;
    if(C.boss && !C.boss.dead && C.bossIntro<=0){
      if(C.boss.phase===2){ tr=1.12; tg=0.94; tb=0.9; }
      else if(C.boss.phase===3){ tr=1.18; tg=0.82; tb=0.9; }
    }
    return {cam, sprites, groundFx, glows, dust, lights:C.lights, flash, slashes:C.slashes, decals:C.decals,
            weapon, time:T, ambient:amb, tintR:tr,tintG:tg,tintB:tb, bob:p.bob};
  };
})();
