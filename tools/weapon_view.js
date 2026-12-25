  /* weapon viewmodel: armored gauntlet holding a rune revolver (procedural, crisp) */
  R._drawWeapon = function(state){
    const c = dctx, w = dispW, h = dispH;
    const wp = state.weapon;
    const s = (h/720);
    const bobX = Math.sin((state.time*6.2))*5*s*(state.bob||0);
    const bobY = Math.abs(Math.cos((state.time*6.2)))*6*s*(state.bob||0);
    const rec = wp.recoil||0;
    const rel = wp.reload||0;
    const relDip = Math.sin(Math.min(1, rel)*Math.PI);
    const ads = wp.ads||0;
    const sway = wp.sway||0;
    const t = state.time;

    // gun socket: bottom-right, muzzle pointing up-left
    const baseX = w*0.735 + bobX + sway*24*s - ads*w*0.085;
    const baseY = h*0.735 + bobY + rec*38*s + relDip*150*s - ads*h*0.03;
    const rot = -0.30 + rec*0.09 + relDip*0.62 - ads*0.03;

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
