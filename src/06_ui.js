/* ============================================================
   LS.UI — HUD, menus, toasts, banners
   ============================================================ */
(function(){
  const LS = window.LS = window.LS || {};
  const U = LS.UI = {};
  const $ = (id)=>document.getElementById(id);
  const el = {};
  const cache = {};

  U.init = function(){
    ['hud','hp-fill','hp-text','en-fill','en-text','ammo-mag','ammo-res','weapon-name','reload-hint','reload-fill',
     'objective','army-count','army-chips','command-mode','cmd-label','boss-wrap','boss-fill','boss-sub',
     'target-box','target-name','target-class','target-fill','crosshair','hitmarker','prompt','prompt-target',
     'prompt-cost','prompt-fill','toasts','banner','banner-title','banner-sub','screens','damage','flash',
     'cinema-bars','title-bg','title-record','defeat-stats','victory-stats','set-sens','set-vol','set-qual',
     'set-shake','out-sens','out-vol','prompt'].forEach(id=>{ el[id]=$(id); });
    U.el = el;
    el['crosshair'].style.setProperty('--gap','6px');
  };

  U.showScreen = function(id){
    const sc = el.screens;
    const list = sc.querySelectorAll('.screen');
    list.forEach(s=>s.classList.remove('active'));
    if(id){ sc.classList.add('show'); const t=$(id); if(t) t.classList.add('active'); }
    else { sc.classList.remove('show'); }
  };
  U.setHud = function(on){ el.hud.classList.toggle('hidden', !on); };

  U.toast = function(msg, cls){
    if(!el.toasts) return;
    const d = document.createElement('div');
    d.className = 'toast ' + (cls||'');
    d.textContent = msg;
    el.toasts.appendChild(d);
    while(el.toasts.children.length>4) el.toasts.removeChild(el.toasts.firstChild);
    setTimeout(()=>{ if(d.parentNode) d.parentNode.removeChild(d); }, 2700);
  };

  U.banner = function(title, sub){
    const b = el.banner;
    el['banner-title'].textContent = title||'';
    el['banner-sub'].textContent = sub||'';
    b.classList.remove('hidden'); b.classList.remove('show');
    void b.offsetWidth;
    b.classList.add('show');
    clearTimeout(U._bt);
    U._bt = setTimeout(()=>{ b.classList.add('hidden'); b.classList.remove('show'); }, 3400);
  };

  U.hitmarker = function(crit){
    const h = el.hitmarker;
    h.classList.remove('show','crit'); void h.getBoundingClientRect();
    if(crit) h.classList.add('crit');
    h.classList.add('show');
  };

  U.damageFlash = function(){
    el.damage.style.opacity = '0.85';
    clearTimeout(U._dt);
    U._dt = setTimeout(()=>{ el.damage.style.opacity='0'; }, 110);
  };

  U.command = function(mode){
    const names = {follow:'SEGUIR', attack:'ATACAR', regroup:'REAGRUPAR'};
    el['cmd-label'].textContent = names[mode]||'SEGUIR';
    el['command-mode'].classList.toggle('atk', mode==='attack');
  };

  const fmtTime = (s)=>{ s=Math.max(0,Math.floor(s)); const m=Math.floor(s/60); return (m<10?'0':'')+m+':'+((s%60)<10?'0':'')+(s%60); };

  U.update = function(now){
    const C = LS.C, p = C.player, G = LS.G;
    if(!p) return;
    el['hp-fill'].style.width = Math.max(0, Math.min(100, (p.hp/p.maxHp*100))) + '%';
    el['hp-text'].textContent = Math.ceil(Math.max(0,p.hp));
    el['en-fill'].style.width = Math.max(0, Math.min(100, (p.energy/p.maxEnergy*100))) + '%';
    el['en-text'].textContent = Math.floor(p.energy);
    el['ammo-mag'].textContent = p.mag;
    el['ammo-res'].textContent = p.reserve;
    el['ammo-mag'].classList.toggle('low', p.mag<=3);
    if(p.reloading){ el['reload-hint'].classList.remove('hidden'); el['reload-fill'].style.width = Math.min(100, p.reloadT/1.5*100)+'%'; }
    else el['reload-hint'].classList.add('hidden');

    const obj = C.director.objective || '';
    if(cache.obj !== obj){ cache.obj = obj; el.objective.textContent = obj; }

    // army
    const sig = C.shadows.map(s=>s.id+':'+Math.ceil(s.hp)).join('|');
    if(cache.armySig !== sig){
      cache.armySig = sig;
      el['army-count'].textContent = C.shadows.length + '/' + C.armyCap();
      let html = '';
      const ico = {soldier:'⚔', archer:'➶', heavy:'⛨', elite:'✦'};
      const names = {soldier:'SOLDADO', archer:'ARQUEIRO', heavy:'GUERREIRO', elite:'ELITE'};
      for(const s of C.shadows){
        const pct = Math.max(0, Math.min(100, s.hp/s.maxHp*100));
        html += '<div class="chip"><span class="cico">'+(ico[s.type]||'✦')+'</span><span class="cname">'+names[s.type]+'</span><span class="cbar"><i style="width:'+pct.toFixed(0)+'%"></i></span></div>';
      }
      el['army-chips'].innerHTML = html;
    }

    // boss bar
    const b = C.boss;
    if(b && !b.dead && C.bossIntro<=0){
      el['boss-wrap'].classList.remove('hidden');
      el['boss-fill'].style.width = Math.max(0, (b.hp/b.maxHp*100)).toFixed(1)+'%';
      el['boss-sub'].textContent = 'FASE ' + (b.phase===1?'I':b.phase===2?'II':'III') + (b.phase===2?' · FÚRIA':b.phase===3?' · DESESPERO':'');
    } else el['boss-wrap'].classList.add('hidden');

    // target info
    const t = G.getAimedEnemy ? G.getAimedEnemy() : null;
    if(t && t.boss){ el['target-box'].classList.add('hidden'); }
    else if(t){
      el['target-box'].classList.remove('hidden');
      el['target-name'].textContent = t.cfg.name;
      el['target-class'].textContent = t.cfg.cls;
      el['target-fill'].style.width = Math.max(0, t.hp/t.maxHp*100)+'%';
    } else el['target-box'].classList.add('hidden');

    // crosshair
    const gap = 6 + p.bob*4 + p.recoil*10 - p.ads*5;
    el['crosshair'].style.setProperty('--gap', gap.toFixed(1)+'px');

    // extraction prompt
    const corp = C.nearestCorpse ? C.nearestCorpse() : null;
    if(corp && !p.dead){
      el.prompt.classList.remove('hidden');
      const full = C.shadows.length >= C.armyCap();
      const poor = p.energy < corp.cfg.cost;
      el['prompt-target'].textContent = corp.cfg.name;
      el['prompt-cost'].textContent = corp.cfg.cost;
      const titleEl = el.prompt.querySelector('.prompt-title');
      const subEl = el.prompt.querySelector('.prompt-sub');
      if(full){ titleEl.textContent = 'LEGIÃO CHEIA'; subEl.innerHTML = 'Limite de '+C.armyCap()+' sombras atingido'; el['prompt-fill'].style.width='0%'; }
      else if(poor){ titleEl.textContent = 'ENERGIA INSUFICIENTE'; subEl.innerHTML = 'Custo <b>'+corp.cfg.cost+'</b> · disponível '+Math.floor(p.energy); el['prompt-fill'].style.width='0%'; }
      else {
        titleEl.textContent = 'EXTRAIR SOMBRA';
        subEl.innerHTML = '<span id="prompt-target">'+corp.cfg.name+'</span> · custo <b id="prompt-cost">'+corp.cfg.cost+'</b> energia';
        el['prompt-fill'].style.width = (p.channel? Math.min(100, p.channel.t/p.channel.dur*100):0) + '%';
      }
    } else el.prompt.classList.add('hidden');

    // hurt vignette
    el.damage.style.opacity = C.hitFlash>0.05 ? (C.hitFlash*0.8).toFixed(2) : '0';
  };

  U.fillStats = function(which){
    const st = LS.C.stats;
    const acc = st.shots? Math.round(st.hits/st.shots*100) : 0;
    const rows = [
      ['Inimigos destruídos', st.kills],
      ['Sombras recrutadas', st.extracted],
      ['Precisão', acc+'%'],
      ['Dano sofrido', Math.round(st.damageTaken)],
      ['Tempo', fmtTime(LS.C.time)],
      ['Sombras perdidas', st.shadowDeaths]
    ];
    const html = rows.map(r=>'<div class="stat"><span>'+r[0]+'</span><b>'+r[1]+'</b></div>').join('');
    (which==='defeat'? el['defeat-stats'] : el['victory-stats']).innerHTML = html;
  };

  U.fmtTime = fmtTime;
})();
