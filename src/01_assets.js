/* ============================================================
   LS.A — assets: sprite textures, tinted variants, key art
   ============================================================ */
(function(){
  const LS = window.LS = window.LS || {};
  const A = LS.A = {
    imgs:{}, tex:{}, shadow:{}, ready:false, keyart:null
  };

  function imgFromSrc(src){
    return new Promise((res,rej)=>{
      const im = new Image();
      im.onload = ()=>res(im);
      im.onerror = ()=>rej(new Error('img load fail'));
      im.src = src;
    });
  }

  function toTex(im){
    const c = document.createElement('canvas');
    c.width = im.naturalWidth; c.height = im.naturalHeight;
    const x = c.getContext('2d', {willReadFrequently:true});
    x.drawImage(im,0,0);
    const d = x.getImageData(0,0,c.width,c.height);
    return {w:c.width, h:c.height, data:d.data};
  }

  // Spectral shadow version of a sprite: dark violet base, cyan energy rim, keeps silhouette
  function makeShadow(t){
    const w=t.w,h=t.h, src=t.data, out=new Uint8ClampedArray(src.length);
    // edge detection via alpha gradient
    const A_ = (x,y)=> (x<0||y<0||x>=w||y>=h) ? 0 : src[(y*w+x)*4+3];
    for(let y=0;y<h;y++){
      for(let x=0;x<w;x++){
        const i=(y*w+x)*4, a=src[i+3];
        if(a<8){ out[i+3]=0; continue; }
        const r=src[i],g=src[i+1],b=src[i+2];
        const lum = (0.3*r+0.55*g+0.15*b)/255;
        // rim: near transparent edge
        const e = Math.max(Math.abs(A_(x+2,y)-A_(x-2,y)), Math.abs(A_(x,y+2)-A_(x,y-2)))/255;
        const edge = Math.min(1, e*1.9);
        const k = Math.pow(lum,0.85);
        // deep indigo shadow body, cool highlights
        let R = 14 + k*46 + edge*90;
        let G = 10 + k*34 + edge*210;
        let B = 34 + k*110 + edge*255;
        out[i]   = Math.min(255,R);
        out[i+1] = Math.min(255,G);
        out[i+2] = Math.min(255,B);
        out[i+3] = a*0.93;
      }
    }
    return {w,h,data:out};
  }

  // Slice out empty margins of a sprite texture (keeps aspect/anchors by trimming only fully transparent border)
  function trim(t, pad){
    pad = pad||0;
    const w=t.w,h=t.h,d=t.data;
    let x0=w,y0=h,x1=0,y1=0;
    for(let y=0;y<h;y+=1){
      for(let x=0;x<w;x+=1){
        if(d[(y*w+x)*4+3]>10){
          if(x<x0)x0=x; if(x>x1)x1=x; if(y<y0)y0=y; if(y>y1)y1=y;
        }
      }
    }
    if(x1<x0) return t;
    x0=Math.max(0,x0-pad); y0=Math.max(0,y0-pad); x1=Math.min(w-1,x1+pad); y1=Math.min(h-1,y1+pad);
    const nw=x1-x0+1, nh=y1-y0+1, out=new Uint8ClampedArray(nw*nh*4);
    for(let y=0;y<nh;y++){
      for(let x=0;x<nw;x++){
        const si=((y+y0)*w+(x+x0))*4, di=(y*nw+x)*4;
        out[di]=d[si]; out[di+1]=d[si+1]; out[di+2]=d[si+2]; out[di+3]=d[si+3];
      }
    }
    return {w:nw,h:nh,data:out};
  }

  A.init = async function(){
    const pack = window.__LS_ASSETS__ || {};
    const sprites = pack.sprites || {};
    const jobs = Object.keys(sprites).map(async (k)=>{
      const im = await imgFromSrc(sprites[k].src);
      A.imgs[k]=im;
      const t = trim(toTex(im), 2);
      A.tex[k]=t;
      A.shadow[k]=makeShadow(t);
    });
    if(pack.keyart){
      try{ A.keyart = await imgFromSrc(pack.keyart); }catch(e){ A.keyart=null; }
    }
    await Promise.all(jobs);
    A.ready = true;
  };

  // Simple procedural fallback sprite (so game still runs if a sprite is missing)
  A.fallback = function(kind){
    const w=96,h=192,d=new Uint8ClampedArray(w*h*4);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const i=(y*w+x)*4;
      const dx=(x-w/2)/(w*0.28), dy=(y-h*0.5)/(h*0.36);
      if(dx*dx+dy*dy<1){ d[i]=40;d[i+1]=40;d[i+2]=70;d[i+3]=230; }
    }
    return {w,h,data:d};
  };
  A.get = function(k){ return A.tex[k] || A.fallback(k); };
  A.getShadow = function(k){ return A.shadow[k] || makeShadow(A.get(k)); };
})();
