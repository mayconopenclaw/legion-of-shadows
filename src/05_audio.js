/* ============================================================
   LS.SND — procedural WebAudio SFX + ambient bed
   ============================================================ */
(function(){
  const LS = window.LS = window.LS || {};
  const S = LS.SND = {ctx:null, master:null, vol:0.7, ambient:null, ready:false, muted:false};

  S.init = function(volume){
    if(S.ready) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if(!AC) return;
    S.ctx = new AC();
    S.master = S.ctx.createGain();
    S.master.gain.value = volume===undefined?0.7:volume;
    const comp = S.ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.knee.value = 18; comp.ratio.value = 6; comp.attack.value=0.004; comp.release.value=0.2;
    S.master.connect(comp); comp.connect(S.ctx.destination);
    // noise buffer
    const len = S.ctx.sampleRate*1.2;
    const nb = S.ctx.createBuffer(1, len, S.ctx.sampleRate);
    const d = nb.getChannelData(0);
    for(let i=0;i<len;i++) d[i] = Math.random()*2-1;
    S.noise = nb;
    S.ready = true;
  };
  S.resume = function(){ if(S.ctx && S.ctx.state==='suspended') S.ctx.resume(); };
  S.setVolume = function(v){ S.vol = v; if(S.master) S.master.gain.value = v; };

  function env(g, t0, a, d, peak){
    g.gain.cancelScheduledValues(t0);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002,peak), t0+a);
    g.gain.exponentialRampToValueAtTime(0.0001, t0+a+d);
  }
  function noiseBurst(dur, filterType, f0, f1, peak, delay){
    if(!S.ready) return;
    const c=S.ctx, t=c.currentTime+(delay||0);
    const src=c.createBufferSource(); src.buffer=S.noise; src.loop=true;
    const flt=c.createBiquadFilter(); flt.type=filterType||'lowpass';
    flt.frequency.setValueAtTime(f0,t); flt.frequency.exponentialRampToValueAtTime(Math.max(20,f1),t+dur);
    const g=c.createGain(); env(g,t,0.004,dur,peak);
    src.connect(flt); flt.connect(g); g.connect(S.master);
    src.start(t); src.stop(t+dur+0.05);
  }
  function tone(type, f0, f1, dur, peak, delay, detune){
    if(!S.ready) return;
    const c=S.ctx, t=c.currentTime+(delay||0);
    const o=c.createOscillator(); o.type=type||'sine';
    o.frequency.setValueAtTime(f0,t); o.frequency.exponentialRampToValueAtTime(Math.max(10,f1),t+dur);
    if(detune) o.detune.value=detune;
    const g=c.createGain(); env(g,t,0.006,dur,peak);
    o.connect(g); g.connect(S.master); o.start(t); o.stop(t+dur+0.06);
  }

  S.shoot = function(){
    if(!S.ready) return;
    noiseBurst(0.11,'bandpass',1800,400,0.9);
    noiseBurst(0.22,'lowpass',900,120,0.55);
    tone('square',180,50,0.14,0.36);
    tone('sine',90,38,0.22,0.4);
  };
  S.hit = function(crit){
    if(!S.ready) return;
    noiseBurst(0.05,'highpass',2200,1200,crit?0.5:0.28);
    if(crit) tone('triangle',1500,700,0.09,0.22);
  };
  S.death = function(kind){
    if(!S.ready) return;
    if(kind==='shadow'){ tone('sine',620,140,0.5,0.3); noiseBurst(0.4,'bandpass',900,200,0.3); }
    else if(kind==='heavy'||kind==='elite'||kind==='boss'){ tone('sawtooth',110,32,0.7,0.4); noiseBurst(0.5,'lowpass',700,100,0.5); }
    else { tone('sawtooth',220,70,0.32,0.3); noiseBurst(0.28,'bandpass',700,200,0.35); }
  };
  S.hurt = function(){ tone('sawtooth',160,80,0.22,0.3); noiseBurst(0.18,'lowpass',600,120,0.4); };
  S.reload = function(){
    if(!S.ready) return;
    tone('square',900,400,0.05,0.22,0.05);
    noiseBurst(0.06,'highpass',1800,900,0.3,0.08);
    tone('square',420,220,0.06,0.24,1.0);
    noiseBurst(0.07,'highpass',1400,700,0.3,1.05);
  };
  S.extractStart = function(){ tone('sine',260,520,0.5,0.22); noiseBurst(0.6,'bandpass',500,1500,0.14); };
  S.extractEnd = function(){
    if(!S.ready) return;
    tone('sine',200,900,0.5,0.32);
    tone('triangle',600,1400,0.45,0.18,0.05);
    noiseBurst(0.7,'highpass',1200,4200,0.3,0.0);
  };
  S.spawn = function(kind){
    if(!S.ready) return;
    noiseBurst(0.4,'bandpass',300,900,0.28);
    tone('sawtooth', kind==='boss'?60:120, kind==='boss'?110:60, 0.4, 0.3);
  };
  S.demonAttack = function(){ noiseBurst(0.16,'bandpass',900,300,0.32); tone('sawtooth',140,90,0.18,0.22); };
  S.impact = function(){ noiseBurst(0.14,'lowpass',700,140,0.45); tone('sine',120,45,0.2,0.3); };
  S.shadowShot = function(){ tone('triangle',900,1500,0.12,0.16); noiseBurst(0.08,'highpass',1800,900,0.2); };
  S.shadowHit = function(){ tone('triangle',520,760,0.1,0.18); noiseBurst(0.08,'bandpass',1200,600,0.2); };
  S.pickup = function(){ tone('sine',700,1200,0.18,0.22); };
  S.ui = function(){ tone('triangle',600,900,0.09,0.18); };
  S.bossWindup = function(){ tone('sawtooth',70,140,0.7,0.32); noiseBurst(0.7,'lowpass',300,900,0.3); };
  S.bossSlam = function(){
    if(!S.ready) return;
    noiseBurst(0.55,'lowpass',500,60,0.95);
    tone('sine',70,28,0.6,0.7);
  };
  S.bossRoar = function(){
    if(!S.ready) return;
    const c=S.ctx,t=c.currentTime;
    for(let i=0;i<3;i++){
      const o=c.createOscillator(); o.type='sawtooth'; o.frequency.setValueAtTime(80-i*12,t); o.frequency.exponentialRampToValueAtTime(34-i*6,t+1.5);
      const g=c.createGain(); env(g,t,0.08,1.4,0.3);
      const f=c.createBiquadFilter(); f.type='lowpass'; f.frequency.setValueAtTime(700,t); f.frequency.exponentialRampToValueAtTime(180,t+1.4);
      o.connect(f); f.connect(g); g.connect(S.master); o.start(t); o.stop(t+1.6);
    }
    noiseBurst(1.4,'lowpass',900,120,0.5);
  };
  S.bossCast = function(){ tone('sine',300,900,0.4,0.22); noiseBurst(0.35,'bandpass',1400,600,0.24); };
  S.victory = function(){
    if(!S.ready) return;
    [392,523,659,784].forEach((f,i)=>tone('triangle',f,f*1.5,0.5,0.22,i*0.12));
  };
  S.startAmbient = function(){
    if(!S.ready || S.ambient) return;
    const c=S.ctx, t=c.currentTime;
    const g=c.createGain(); g.gain.value=0.0; g.connect(S.master);
    g.gain.linearRampToValueAtTime(0.16, t+3);
    const o1=c.createOscillator(); o1.type='sine'; o1.frequency.value=41; 
    const o2=c.createOscillator(); o2.type='sine'; o2.frequency.value=61.5;
    const o3=c.createOscillator(); o3.type='triangle'; o3.frequency.value=82.2;
    const lfo=c.createOscillator(); lfo.frequency.value=0.07;
    const lg=c.createGain(); lg.gain.value=0.05; lfo.connect(lg); lg.connect(g.gain);
    const f=c.createBiquadFilter(); f.type='lowpass'; f.frequency.value=260;
    o1.connect(f); o2.connect(f); o3.connect(f); f.connect(g);
    // wind noise
    const ns=c.createBufferSource(); ns.buffer=S.noise; ns.loop=true;
    const nf=c.createBiquadFilter(); nf.type='bandpass'; nf.frequency.value=380; nf.Q.value=0.7;
    const ng=c.createGain(); ng.gain.value=0.05;
    const lfo2=c.createOscillator(); lfo2.frequency.value=0.11; const lg2=c.createGain(); lg2.gain.value=0.03;
    lfo2.connect(lg2); lg2.connect(ng.gain);
    ns.connect(nf); nf.connect(ng); ng.connect(S.master);
    o1.start(t); o2.start(t); o3.start(t); lfo.start(t); ns.start(t); lfo2.start(t);
    S.ambient = {g,o1,o2,o3,lfo,ns,lfo2};
  };
  S.stopAmbient = function(){
    if(!S.ambient || !S.ctx) return;
    const a=S.ambient, t=S.ctx.currentTime;
    try{ a.g.gain.cancelScheduledValues(t); a.g.gain.linearRampToValueAtTime(0.0001, t+0.6); a.o1.stop(t+0.7); a.o2.stop(t+0.7); a.o3.stop(t+0.7); a.ns.stop(t+0.7); a.lfo.stop(t+0.7); a.lfo2.stop(t+0.7);}catch(e){}
    S.ambient = null;
  };
})();
