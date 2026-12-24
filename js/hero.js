/* Мокрое стекло, вторая версия.
   Капли — частицы с массой: сливаются с сохранением объёма, срываются, когда вес пересиливает сцепление со стеклом,
   ползут рывками, оставляют дорожку из мелких капель. Форму даёт общее поле высоты воды (соседние капли срастаются сами),
   оптика — линза: в каждой капле перевёрнутая картинка того, что за стеклом. Палец сгоняет воду к краям мазка. */
(function () {
  'use strict';
  var hero = document.getElementById('hero'),
    cv = document.getElementById('glass'),
    h1 = document.getElementById('h1');
  // пикап Encore: точка фокуса и рамка логотипа на двери
  var BG = {
    src: 'img/truck.jpg',
    src2: 'img/truck-2x.webp',
    src3: 'img/truck-3x.webp',
    focus: [0.5, 0.66],
    logo: [0.505, 0.565, 0.8, 0.71],
  };
  // заголовок: буквы тёмно-синие, город — синим; цвет не меняется, туман вокруг букв не стирается
  var calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var gl = cv.getContext('webgl2', {
    antialias: false,
    alpha: false,
    failIfMajorPerformanceCaveat: true,
  });
  var root = document.documentElement,
    failT = setTimeout(fail, 4000);
  function fail() {
    root.classList.remove('gl-try');
  } // стекло не завелось: показываем обычный заголовок поверх фото
  if (!gl) return fail();
  var HALF = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));

  var NOISE =
    'float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}\n' +
    'float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1.,0.)),f.x),mix(h21(i+vec2(0.,1.)),h21(i+vec2(1.,1.)),f.x),f.y);}\n';
  // полоса стекла под заголовком: строки — скруглённые прямоугольники, слитые друг с другом; отрицательное расстояние — внутри
  var TXT =
    'uniform vec4 uTxt[4]; uniform int uTxtN; uniform float uTxtR;\n' +
    'float tsd(vec2 p){ float d=1e4; for(int i=0;i<4;i++){ if(i>=uTxtN) break; vec2 q=abs(p-uTxt[i].xy)-uTxt[i].zw+uTxtR; float b=length(max(q,0.))+min(max(q.x,q.y),0.)-uTxtR, h=max(uTxtR*1.2-abs(d-b),0.)/(uTxtR*1.2); d=min(d,b)-h*h*uTxtR*.3; } return d; }\n';
  var VS =
    '#version 300 es\nlayout(location=0) in vec2 p; out vec2 v;\nvoid main(){ v=vec2(p.x*.5+.5,.5-p.y*.5); gl_Position=vec4(p,0.,1.); }';
  // капля в поле высоты: мягкий холм, у крупных — неровный край
  var VS_DROP =
    '#version 300 es\nlayout(location=0) in vec2 p; layout(location=1) in vec4 d; uniform vec2 uRes; out vec2 q; out vec2 sd;\n' +
    'void main(){ q=p*1.16; sd=d.zw; vec2 c=d.xy+q*d.z; gl_Position=vec4((c/uRes*2.-1.)*vec2(1.,-1.),0.,1.); }';
  var FS_DROP =
    '#version 300 es\nprecision highp float; in vec2 q; in vec2 sd; out vec4 o;\n' +
    'void main(){ float d2=dot(q,q), S=sd.x, s=sd.y, irr=smoothstep(3.5,10.,S);\n' +
    ' if(irr>0.){ float a=atan(q.y,q.x); d2*=1.+irr*(.1*cos(2.*a+s*6.283)+.065*cos(3.*a+s*23.)+.035*cos(5.*a+s*51.)); }\n' +
    ' float f=max(0.,1.-d2); f*=f; o=vec4(f,f*S,0.,1.); }';
  // туман (r) и водяная плёнка после пальца (g): живут в своей текстуре и меняются от кадра к кадру
  var FS_FOG =
    '#version 300 es\nprecision highp float; in vec2 v; out vec4 o;\n' +
    'uniform sampler2D uPrev,uField; uniform vec2 uRes; uniform float uDt,uSeed,uThr,uFogT,uFilmT; uniform vec4 uSeg[8]; uniform vec4 uSegR[8]; uniform int uSegN;\n' +
    NOISE +
    TXT +
    'void main(){ vec2 p=v*uRes, vf=vec2(v.x,1.-v.y), px=1./uRes; vec4 pr=texture(uPrev,vf); float fog=pr.r, film=pr.g, hold=pr.b, open=pr.a;\n' +
    // кромка у заголовка рвётся тем же шумом, что и кромка под пальцем
    ' float ts=tsd(p); if(ts<90.) ts+=(vn(p*.018+23.)-.5)*uTxtR*.7+(vn(p*.05+41.)-.5)*uTxtR*.5+(vn(p*.17+7.)-.5)*uTxtR*.2;\n' +
    ' float nb=(texture(uPrev,vf+vec2(5.,0.)*px).r+texture(uPrev,vf-vec2(5.,0.)*px).r+texture(uPrev,vf+vec2(0.,5.)*px).r+texture(uPrev,vf-vec2(0.,5.)*px).r)*.25;\n' +
    ' nb=max(nb,(texture(uPrev,vf+vec2(10.,0.)*px).r+texture(uPrev,vf-vec2(10.,0.)*px).r)*.5);\n' +
    // запотевает заново не ровной заливкой: зёрнами, пятнами и от краёв к середине; пока стекло мокрое — не запотевает
    ' float pg=uDt/uFogT*255.*(.4+1.2*vn(p*.02+3.))*(.22+.78*nb)*(1.-smoothstep(.03,.22,film))*(1.-smoothstep(.25,.5,hold));\n' +
    ' if(h21(p*1.3+uSeed*vec2(3.7,9.1)+2.)<uDt/14.*255.) hold-=1./255.;\n' +
    // место с логотипом остаётся чистым: туман возвращается ровно до следа ладони, который записан в open
    ' if(h21(p+uSeed*vec2(37.1,91.7))<pg && fog<1.-open) fog+=1./255.;\n' +
    ' if(h21(p.yx+uSeed*vec2(11.3,5.9)+7.)<uDt/uFilmT*255.) film-=1./255.;\n' +
    ' float F=texture(uField,vf).r; float wet=smoothstep(uThr*1.5,uThr*2.3,F+(vn(p*.13)-.5)*.3*step(.05,F))*smoothstep(-8.,16.,ts); fog=min(fog,1.-wet*.8); film=max(film,wet*.35);\n' +
    ' for(int i=0;i<8;i++){ if(i>=uSegN) break; vec4 s=uSeg[i], qq=uSegR[i]; vec2 a=s.xy, ba=s.zw-s.xy, pa=p-a; float L2=dot(ba,ba);\n' +
    '  float h=L2>1e-3?clamp(dot(pa,ba)/L2,0.,1.):0.; float dist=length(pa-ba*h); float rr=mix(qq.x,qq.y,h);\n' +
    '  float c=L2>1e-3?(pa.x*ba.y-pa.y*ba.x)*inversesqrt(L2):pa.x;\n' +
    '  float en=(vn(p*.04+qq.z)-.5)*rr*.36+(vn(p*.17+qq.z*1.7)-.5)*rr*.12; float sdf=max(dist-rr-en,-ts);\n' + // след пальца за вычетом полосы заголовка: у обеих границ одна и та же кромка
    '  float s1=1.-smoothstep(-rr*.18,1.5,sdf);\n' +
    '  float streak=vn(vec2(c*.5+qq.z*13.,qq.z*3.))*.6+vn(vec2(c*1.6+qq.z*29.,1.3))*.4;\n' + // полосы вдоль движения пальца
    '  float band=smoothstep(-rr*.42,-rr*.02,sdf); float cl=s1*mix(1.,smoothstep(.2,.5,streak),band*.85);\n' +
    '  fog=min(fog,1.-cl); open=max(open,cl*qq.w); film=max(film,s1*(.55+.45*streak)); hold=max(hold,s1); }\n' +
    ' o=vec4(clamp(fog,0.,1.),clamp(film,0.,1.),clamp(hold,0.,1.),clamp(open,0.,1.)); }';
  var FS_COMP =
    '#version 300 es\nprecision highp float; in vec2 v; out vec4 o;\n' +
    'uniform sampler2D uPhoto,uFog,uField; uniform vec2 uRes,uPx,uFpx; uniform float uDpr,uThr,uK,uLens,uLodK,uPb;\n' +
    NOISE +
    TXT +
    // что видно сквозь каплю: кадр, а за его краями — светлое небо сверху и тёмная земля снизу
    'vec3 scene(vec2 p,float lod){ vec3 c=textureLod(uPhoto,p,lod).rgb; c*=1.-.4*smoothstep(0.,.7,max(-p.x,p.x-1.));\n' +
    ' c=mix(c,vec3(.87,.91,.95),(1.-smoothstep(-.5,0.,p.y))*.92); c=mix(c,vec3(.25,.265,.285),smoothstep(1.,1.5,p.y)*.9); return c; }\n' +
    // сам туман — это мельчайшие капли: даём ему зерно из бусин
    'float beadTex(vec2 p){ vec2 g=p/2.7, id=floor(g), f=fract(g); float md=1.; for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ vec2 o=vec2(float(i),float(j)); md=min(md,length(o+vec2(h21(id+o),h21(id+o+31.7))-f)); } return md; }\n' +
    'float fld(vec2 p){ return texture(uField,vec2(p.x,1.-p.y)).r; }\n' +
    'vec2 fogAt(vec2 p){ return texture(uFog,vec2(p.x,1.-p.y)).rg; }\n' +
    'void main(){ float ar=uRes.x/uRes.y; vec2 px=v*uRes; vec2 fm=fogAt(v); float fog=fm.r, film=fm.g;\n' +
    ' float fg=smoothstep(.03,.9,fog)*(.84+.16*vn(px*.0045+1.7));\n' +
    ' vec2 fgr=vec2(fogAt(v+vec2(uFpx.x,0.)).g-fogAt(v-vec2(uFpx.x,0.)).g,fogAt(v+vec2(0.,uFpx.y)).g-fogAt(v-vec2(0.,uFpx.y)).g);\n' +
    ' vec2 f3=uFpx*3.; vec2 fgs=vec2(fogAt(v+vec2(f3.x,0.)).g-fogAt(v-vec2(f3.x,0.)).g,fogAt(v+vec2(0.,f3.y)).g-fogAt(v-vec2(0.,f3.y)).g);\n' +
    ' vec2 uv2=v+fgs*vec2(1./ar,1.)*.0011*(1.-fg);\n' + // плёнка воды чуть ломает картинку: плавно, без дрожи на кромках букв
    ' float lodB=5.3*fg+film*.16*(1.-fg), rad=.021*fg; lodB+=uPb*min(1.,lodB/1.5); vec3 bg=textureLod(uPhoto,uv2,lodB).rgb;\n' +
    ' for(int i=0;i<8;i++){ float a=float(i)*2.39996+1.1, r=sqrt((float(i)+.5)/8.)*rad; bg+=textureLod(uPhoto,uv2+vec2(cos(a)/ar,sin(a))*r,lodB).rgb; } bg/=9.;\n' +
    ' vec3 soft=mix(bg,vec3(dot(bg,vec3(.3,.59,.11))),.45);\n' +
    ' float grain=(h21(px*uDpr+3.1)-.5)*.03+(vn(px*.8)-.5)*.035;\n' +
    ' float bead=smoothstep(.6,.12,beadTex(px))-.4;\n' +
    ' vec3 nt=mix(soft*vec3(.17,.42,.63),vec3(.03,.245,.39),.5)*(1.+grain*1.6+bead*.16); vec3 col=mix(bg*.97,nt,fg);\n' + // запотевшее стекло тёмное, протёртое светлое
    ' col=mix(col,vec3(.018,.175,.29),(1.-smoothstep(-uTxtR,uRes.y*.2,tsd(px)))*fg*.5);\n' + // к заголовку стекло плавно темнеет, без ореола вокруг букв
    ' col+=(h21(px*uDpr+11.3)-.5)*.014*(1.-fg);\n' +
    ' col+=max(0.,dot(fgr,vec2(-.55,-.83)))*.11*(1.-fg);\n' +
    ' vec4 fc=texture(uField,vec2(v.x,1.-v.y)); float F=fc.r; float aa=max(fwidth(F)*.8,.003); float mask=smoothstep(uThr-aa,uThr+aa,F);\n' +
    ' if(F>uThr*.35){ float size=fc.g/max(F,1e-3);\n' +
    '  float sx=sqrt(max(fld(v+vec2(uPx.x,0.)),0.))-sqrt(max(fld(v-vec2(uPx.x,0.)),0.)), sy=sqrt(max(fld(v+vec2(0.,uPx.y)),0.))-sqrt(max(fld(v-vec2(0.,uPx.y)),0.));\n' +
    '  vec2 m=-uK*size*vec2(sx,sy)*.5*uDpr; float ml=length(m); vec3 n=normalize(vec3(m,1.));\n' + // наклон поверхности капли
    '  float lod=clamp(log2(uLodK/size)-.6,0.,8.5); vec2 shf=m*vec2(1./ar,1.)*uLens;\n' +
    '  vec3 dc=vec3(scene(v-shf*1.03,lod).r,scene(v-shf,lod).g,scene(v-shf*.97,lod).b);\n' + // линза переворачивает; у края чуть расходятся цвета
    '  float edge=clamp(ml/(1.28*uK),0.,1.4); dc*=1.-.24*pow(edge,4.);\n' +
    '  dc+=vec3(.9,.95,1.)*pow(max(0.,m.y)/(1.28*uK),2.6)*.3;\n' +
    '  float sp=pow(max(dot(n,normalize(vec3(-.42,-.56,1.7))),0.),260.);\n' + // блик от света в комнате
    '  vec2 bq=(m-vec2(-.16,-.36))/vec2(.2,.075); float box=(1.-smoothstep(.6,1.,abs(bq.x)))*(1.-smoothstep(.5,1.,abs(bq.y)));\n' +
    '  dc*=mix(1.,.72,fg); dc=mix(dc,col,.12); dc+=sp*1.1+box*.16;\n' + // капля поверх буквы тёмная, блик остаётся
    '  col*=1.-.16*smoothstep(uThr*.4,uThr,F)*(1.-mask); col=mix(col,dc,mask); }\n' +
    ' col*=1.-.14*smoothstep(.55,1.05,length(v-.5)); o=vec4(col,1.); }';

  function sh(type, src) {
    var o = gl.createShader(type);
    gl.shaderSource(o, src);
    gl.compileShader(o);
    if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) {
      console.error(gl.getShaderInfoLog(o));
      return null;
    }
    return o;
  }
  function program(vs, fs) {
    var a = sh(gl.VERTEX_SHADER, vs),
      b = sh(gl.FRAGMENT_SHADER, fs);
    if (!a || !b) return null;
    var p = gl.createProgram();
    gl.attachShader(p, a);
    gl.attachShader(p, b);
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      console.error(gl.getProgramInfoLog(p));
      return null;
    }
    var c = {};
    return {
      p: p,
      u: function (n) {
        return n in c ? c[n] : (c[n] = gl.getUniformLocation(p, n));
      },
    };
  }
  var pDrop = program(VS_DROP, FS_DROP),
    pFog = program(VS, FS_FOG),
    pComp = program(VS, FS_COMP);
  if (!pDrop || !pFog || !pComp) return fail();

  var quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  var vaoQ = gl.createVertexArray();
  gl.bindVertexArray(vaoQ);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  var MAXD = 3200,
    MAXI = MAXD * 4 + 32,
    inst = new Float32Array(MAXI * 4),
    nInst = 0,
    instB = gl.createBuffer();
  var vaoD = gl.createVertexArray();
  gl.bindVertexArray(vaoD);
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, instB);
  gl.bufferData(gl.ARRAY_BUFFER, inst.byteLength, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0);
  gl.vertexAttribDivisor(1, 1);
  gl.bindVertexArray(null);

  function mkTex(minF, wrap) {
    var t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, minF);
    return t;
  }
  var tPhoto = mkTex(gl.LINEAR_MIPMAP_LINEAR, gl.MIRRORED_REPEAT),
    tField = mkTex(gl.LINEAR, gl.CLAMP_TO_EDGE),
    tFog = [mkTex(gl.LINEAR, gl.CLAMP_TO_EDGE), mkTex(gl.LINEAR, gl.CLAMP_TO_EDGE)];
  var fField = gl.createFramebuffer(),
    fFog = [gl.createFramebuffer(), gl.createFramebuffer()],
    fi = 0;
  var W = 0,
    H = 0,
    cw = 0,
    ch = 0,
    fw = 0,
    fh = 0,
    dpr = 1,
    U = 1,
    R0 = 36;
  var THR = 0.35,
    KS = 0.55,
    LENS = 1.0;

  function alloc(fieldOnly) {
    gl.bindTexture(gl.TEXTURE_2D, tField);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      HALF ? gl.RGBA16F : gl.RGBA8,
      cw,
      ch,
      0,
      gl.RGBA,
      HALF ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE,
      null,
    );
    gl.bindFramebuffer(gl.FRAMEBUFFER, fField);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tField, 0);
    if (HALF && gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      HALF = false;
      return alloc(fieldOnly);
    }
    if (!fieldOnly)
      for (var i = 0; i < 2; i++) {
        gl.bindTexture(gl.TEXTURE_2D, tFog[i]);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, fw, fh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, fFog[i]);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tFog[i], 0);
        gl.viewport(0, 0, fw, fh);
        gl.clearColor(1, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
      }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  // ---------- фотография и заголовок ----------
  var img = new Image(),
    FOCUS = BG.focus,
    photoC = document.createElement('canvas'),
    textC = document.createElement('canvas'),
    crop = [0, 0, 1, 1],
    words = [],
    txtB = new Float32Array(16),
    txtN = 0,
    txtR = 20,
    MAXTEX = Math.min(4096, gl.getParameter(gl.MAX_TEXTURE_SIZE)),
    hiLv = 0;
  photoC.width = 2048;
  photoC.height = 1024;
  function photo() {
    // кадрируем как background-size: cover
    if (!img.naturalWidth || !W) return;
    var iw = img.naturalWidth,
      ih = img.naturalHeight,
      ra = W / H,
      ri = iw / ih,
      sw,
      shh,
      L = BG.logo,
      i;
    if (ra > ri) {
      sw = iw;
      shh = sw / ra;
    } else {
      shh = ih;
      sw = shh * ra;
    }
    if (ra < 1) {
      shh = Math.min(ih, ((L[2] - L[0]) * iw) / 0.76 / ra);
      sw = shh * ra;
    } // телефон: приближаем, чтобы логотип был почти во всю ширину
    var fx = ra < 1 ? (L[0] + L[2]) / 2 : FOCUS[0];
    var sx = Math.max(0, Math.min(iw - sw, iw * fx - sw / 2)),
      sy = Math.max(0, Math.min(ih - shh, ih * FOCUS[1] - shh / 2));
    if (L) {
      // логотип на машине — между заголовком и полосой с табло, ближе к полосе
      var x0 = ((L[0] * iw - sx) / sw) * W - W * 0.02,
        x1 = ((L[2] * iw - sx) / sw) * W + W * 0.02,
        lh = (((L[3] - L[1]) * ih) / shh) * H,
        bar = document.querySelector('.arrive'),
        floor = bar ? bar.getBoundingClientRect().top - hero.getBoundingClientRect().top : H,
        want = 0;
      for (i = 0; i < words.length; i++)
        if (words[i][1] > x0 && words[i][0] < x1) want = Math.max(want, words[i][2]);
      want = Math.max(
        want + Math.max(24, H * 0.035),
        ra < 1 ? (want + floor - lh) / 2 : floor - lh - Math.max(30, H * 0.062),
      );
      sy = Math.max(0, Math.min(ih - shh * Math.min(1, (floor + 8) / H), L[1] * ih - (want / H) * shh)); // низ снимка можно спрятать под полосу
    }
    var pw = Math.max(1024, Math.min(cw, MAXTEX)),
      ph = Math.max(2, Math.round((pw * ch) / cw));
    if (photoC.width !== pw || photoC.height !== ph) {
      photoC.width = pw;
      photoC.height = ph;
    } // текстура точка в точку с холстом
    crop = [sx, sy, sw, shh];
    var pc = photoC.getContext('2d');
    pc.setTransform(1, 0, 0, 1, 0, 0);
    pc.imageSmoothingEnabled = true;
    pc.imageSmoothingQuality = 'high';
    if (sy + shh > ih) pc.drawImage(img, sx, ih - 6, sw, 6, 0, 0, pw, ph);
    pc.drawImage(img, sx, sy, sw, shh, 0, 0, pw, ph);
    hero.style.backgroundSize = (iw / sw) * W + 'px auto';
    hero.style.backgroundPosition = (-sx / sw) * W + 'px ' + (-sy / shh) * H + 'px';
    gl.bindTexture(gl.TEXTURE_2D, tPhoto);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, photoC);
    gl.generateMipmap(gl.TEXTURE_2D);
  }
  function hires() {
    // на больших экранах догружаем снимок вдвое или втрое крупнее; первый показ от этого не ждёт
    var lv = Math.max(cw, ch) < 1500 ? 0 : (cw > 2400 || ch > 3200) && BG.src3 ? 3 : 2,
      src = lv === 3 ? BG.src3 : BG.src2;
    if (lv <= hiLv || !src) return;
    hiLv = lv;
    var hi = new Image();
    hi.onload = function () {
      if (hiLv !== lv) return;
      img = hi;
      photo();
      if (calm) frame(0.016);
    };
    hi.src = src;
  }
  function spot(ix, iy) {
    return [
      ((ix * img.naturalWidth - crop[0]) / crop[2]) * W,
      ((iy * img.naturalHeight - crop[1]) / crop[3]) * H,
    ];
  } // точка фотографии → точка экрана
  var tw = 0,
    th = 0,
    txtG = null,
    edgePts = [];
  function text() {
    // буквы заголовка — слово за словом, точно поверх настоящего текста
    var k = Math.min(2, window.devicePixelRatio || 1),
      r0 = hero.getBoundingClientRect(),
      cs = getComputedStyle(h1),
      c = textC.getContext('2d');
    words = [];
    textC.width = Math.round(W * k);
    textC.height = Math.round(H * k);
    c.setTransform(k, 0, 0, k, 0, 0);
    c.clearRect(0, 0, W, H);
    c.font = cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
    c.fontKerning = 'normal';
    if ('letterSpacing' in c) c.letterSpacing = cs.letterSpacing;
    c.textBaseline = 'alphabetic';
    c.shadowBlur = parseFloat(cs.fontSize) * 0.014;
    var wk = document.createTreeWalker(h1, NodeFilter.SHOW_TEXT),
      node,
      re = /\S+/g,
      m,
      rg = document.createRange(),
      mt = c.measureText('H'),
      asc = mt.fontBoundingBoxAscent,
      dsc = mt.fontBoundingBoxDescent;
    while ((node = wk.nextNode())) {
      var s = node.textContent,
        city = !!node.parentNode.closest('.city');
      re.lastIndex = 0;
      while ((m = re.exec(s))) {
        rg.setStart(node, m.index);
        rg.setEnd(node, m.index + m[0].length);
        var b = rg.getBoundingClientRect(),
          bx = b.left - r0.left,
          by = b.top - r0.top + asc + (b.height - (asc + dsc)) / 2;
        c.fillStyle = c.shadowColor = city ? '#f0f' : '#fff';
        c.fillText(m[0], bx, by);
        words.push([bx, b.right - r0.left, by]);
      }
    }
    // полоса под каждой строкой: от верха заглавных до хвостов «g» и запятой, с полями
    var em = parseFloat(cs.fontSize),
      rows = [],
      pad = em * 0.25,
      w,
      z;
    txtN = 0;
    txtR = em * 0.3;
    for (w = 0; w < words.length; w++) {
      z =
        rows.length && Math.abs(rows[rows.length - 1][2] - words[w][2]) < em * 0.3
          ? rows[rows.length - 1]
          : null;
      if (z) {
        z[0] = Math.min(z[0], words[w][0]);
        z[1] = Math.max(z[1], words[w][1]);
      } else if (rows.length < 4) rows.push(words[w].slice());
    }
    rows.forEach(function (q) {
      var t = q[2] - em * 0.72 - pad,
        b = q[2] + em * 0.2 + pad * 0.7;
      txtB.set([(q[0] + q[1]) / 2, (t + b) / 2, (q[1] - q[0]) / 2 + pad * 1.15, (b - t) / 2], txtN * 4);
      txtN++;
    });
    // грубая копия букв для расчётов: где не ставить капли и откуда им стекать
    tw = Math.ceil(W / 8);
    th = Math.ceil(H / 8);
    var sc = document.createElement('canvas');
    sc.width = tw;
    sc.height = th;
    var s2 = sc.getContext('2d', { willReadFrequently: true });
    s2.drawImage(textC, 0, 0, tw, th);
    var im = s2.getImageData(0, 0, tw, th).data,
      i,
      j;
    txtG = new Uint8Array(tw * th);
    for (i = 0; i < tw * th; i++) txtG[i] = im[i * 4 + 3];
    edgePts = [];
    for (j = 0; j < th - 1; j++)
      for (i = 0; i < tw; i++)
        if (txtG[j * tw + i] > 150 && txtG[(j + 1) * tw + i] < 40) edgePts.push([i * 8 + 4, j * 8 + 8]);
  }
  function txtSd(x, y) {
    // то же расстояние, что в шейдере, без шума
    var d = 1e4,
      i,
      qx,
      qy,
      b,
      h;
    for (i = 0; i < txtN; i++) {
      qx = Math.abs(x - txtB[i * 4]) - txtB[i * 4 + 2] + txtR;
      qy = Math.abs(y - txtB[i * 4 + 1]) - txtB[i * 4 + 3] + txtR;
      b = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - txtR;
      h = Math.max(txtR * 1.2 - Math.abs(d - b), 0) / (txtR * 1.2);
      d = Math.min(d, b) - h * h * txtR * 0.3;
    }
    return d;
  }
  function txtAt(x, y) {
    if (!txtG) return false;
    var i = x >> 3,
      j = y >> 3;
    if (i < 0 || j < 0 || i >= tw || j >= th) return false;
    return txtG[j * tw + i] > 90;
  }

  // ---------- капли ----------
  var drops = [],
    seedN = 0,
    seedMid = 0,
    GW = 0,
    GH = 0,
    fogG = null,
    filmG = null,
    capG = null,
    carried = 0,
    MAXRUN = 8;
  function logoR() {
    var L = BG.logo,
      a = spot(L[0], L[1]),
      b = spot(L[2], L[3]);
    return { a: a, b: b, r: Math.max(R0, Math.min(R0 * 1.8, (b[1] - a[1] + 20) / 3.5)) };
  } // логотип на экране и ширина ладони под него
  function keepCalc() {
    capG = new Float32Array(GW * GH).fill(1);
  } // грубая копия того же для капель: где туман не возвращается
  function hsh(i, j) {
    var n = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
    return n - Math.floor(n);
  }
  function vnoise(x, y) {
    var i = Math.floor(x),
      j = Math.floor(y),
      fx = x - i,
      fy = y - j;
    fx = fx * fx * (3 - 2 * fx);
    fy = fy * fy * (3 - 2 * fy);
    var a = hsh(i, j),
      b = hsh(i + 1, j),
      c = hsh(i, j + 1),
      d = hsh(i + 1, j + 1);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  }
  function ss(a, b, x) {
    var t = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  }
  function add(x, y, r) {
    if (drops.length >= MAXD) return null;
    var d = {
      x: x,
      y: y,
      r: r,
      rd: r,
      rv: 0,
      vx: 0,
      vy: 0,
      rc: (10.5 + Math.random() * 5) * U,
      seed: Math.random(),
      mv: false,
      next: 8,
      dead: false,
      ridge: false,
      trail: false,
      life: -1,
      tr: 0,
      cont: false,
      slip: 0,
      wait: 0,
      vs: 0,
      el: 0,
      push: 0,
      tx: 0,
      ty: 0,
      imm: 0,
      sm: false,
      acc: 0,
      cx: 0,
      cy: 0,
    };
    drops.push(d);
    return d;
  }
  function gi(x, y) {
    var i = x >> 4,
      j = y >> 4;
    if (i < 0) i = 0;
    else if (i >= GW) i = GW - 1;
    if (j < 0) j = 0;
    else if (j >= GH) j = GH - 1;
    return j * GW + i;
  }

  var CELL = 40,
    gcols = 0,
    grows = 0,
    head = null,
    nextI = null;
  function merge(big, small) {
    // слияние: объёмы складываются, большая капля втягивает маленькую и вздрагивает
    var V = big.r * big.r * big.r + small.r * small.r * small.r,
      w = ((small.r * small.r * small.r) / V) * (big.mv ? 0.5 : 1),
      nr = Math.min(Math.cbrt(V), 26 * U);
    big.x += (small.x - big.x) * w;
    big.y += (small.y - big.y) * w;
    big.rv += (nr - big.r) * 16;
    big.r = nr;
    big.trail = false;
    big.sm = false;
    if (small.ridge) big.ridge = true;
    if (small.life < 0) big.life = -1;
    if (small.mv && !big.mv) {
      big.mv = true;
      big.vy = small.vy * 0.6;
      big.cont = small.cont;
      big.slip = small.slip;
      big.wait = small.wait;
      big.vs = small.vs;
    } else if (big.mv && !big.cont && big.wait > 0.2) big.wait = 0.2;
    small.dead = true;
  }
  function mergePass() {
    gcols = Math.ceil(W / CELL) + 3;
    grows = Math.ceil((H + 120) / CELL) + 3;
    var n = drops.length,
      i,
      j,
      a,
      b,
      c,
      ox,
      oy,
      dx,
      dy,
      rr;
    if (!head || head.length < gcols * grows) head = new Int32Array(gcols * grows);
    head.fill(-1);
    if (!nextI || nextI.length < n) nextI = new Int32Array(Math.max(4096, n * 2));
    for (i = 0; i < n; i++) {
      a = drops[i];
      if (a.dead) continue;
      a.cx = Math.max(0, Math.min(gcols - 1, ((a.x / CELL) | 0) + 1));
      a.cy = Math.max(0, Math.min(grows - 1, (((a.y + 40) / CELL) | 0) + 1));
      c = a.cy * gcols + a.cx;
      nextI[i] = head[c];
      head[c] = i;
    }
    for (i = 0; i < n; i++) {
      a = drops[i];
      if (a.dead) continue;
      scan: for (oy = -1; oy <= 1; oy++)
        for (ox = -1; ox <= 1; ox++) {
          var gx = a.cx + ox,
            gy = a.cy + oy;
          if (gx < 0 || gy < 0 || gx >= gcols || gy >= grows) continue;
          for (j = head[gy * gcols + gx]; j >= 0; j = nextI[j]) {
            if (j <= i) continue;
            b = drops[j];
            if (b.dead) continue;
            dx = a.x - b.x;
            dy = a.y - b.y;
            rr = a.r + b.r + 0.3 * Math.min(a.r, b.r);
            if (dx * dx + dy * dy < rr * rr) {
              if (a.r >= b.r) merge(a, b);
              else {
                merge(b, a);
                break scan;
              }
            }
          }
        }
    }
  }
  function compact() {
    var k = 0;
    for (var i = 0; i < drops.length; i++) if (!drops[i].dead) drops[k++] = drops[i];
    drops.length = k;
  }
  function initDrops() {
    drops.length = 0;
    carried = 0;
    GW = Math.ceil(W / 16) + 1;
    GH = Math.ceil(H / 16) + 1;
    fogG = new Float32Array(GW * GH).fill(1);
    filmG = new Float32Array(GW * GH);
    var n = Math.round((W * H) / 640 / (U * U)),
      i,
      x,
      y;
    for (i = 0; i < n; i++) {
      x = Math.random() * W;
      y = Math.random() * H;
      if (txtAt(x, y)) continue;
      add(x, y, (0.8 + 6.2 * Math.pow(Math.random(), 4)) * U);
    }
    n = Math.round((W * H) / 38000);
    for (i = 0; i < n; i++) {
      x = Math.random() * W;
      y = Math.random() * H;
      if (txtAt(x, y)) continue;
      add(x, y, (6.5 + 7 * Math.pow(Math.random(), 1.6)) * U);
    }
    for (i = 0; i < 3; i++) mergePass();
    compact();
    for (i = 0; i < drops.length; i++) {
      var d0 = drops[i],
        hold = 0.74 + 0.52 * vnoise(d0.x * 0.021 + d0.seed * 40, d0.y * 0.03);
      d0.rd = d0.r;
      d0.rv = 0;
      if (d0.r * (1.03 + Math.random() * 0.3) > d0.rc * hold)
        d0.rc = (d0.r * (1.03 + Math.random() * 0.3)) / hold;
    }
    seedN = drops.length;
    seedMid = drops.filter(function (d) {
      return d.r >= 2 * U;
    }).length;
    edgePts.forEach(function (p) {
      if (Math.random() < 0.28) {
        var d = add(
          p[0] + (Math.random() - 0.5) * 6,
          p[1] + Math.random() * 2,
          (1.1 + Math.random() * 2.1) * U,
        );
        if (d) d.ridge = true;
      }
    });
  }

  function hold(d) {
    return 0.74 + 0.52 * vnoise(d.x * 0.021 + d.seed * 40, d.y * 0.03);
  } // сцепление со стеклом неровное
  function release(d) {
    d.rc = Math.min(d.rc, (d.r * (0.7 + Math.random() * 0.16)) / hold(d));
  } // капля набрала воды и срывается
  var kickT = 0.4,
    topT = 0.9,
    rainAcc = 0;
  function step(dt) {
    var i,
      d,
      n,
      moving = 0,
      RUNMIN = 3 * U,
      GROW = 0.045 * U,
      k,
      pace = Math.max(0.7, Math.min(2.6, 1150 / W));
    var mid = 0,
      contN = 0,
      MAXCONT = Math.max(1, Math.round(MAXRUN * 0.3));
    for (i = 0; i < drops.length; i++) {
      if (drops[i].mv) {
        moving++;
        if (drops[i].cont) contN++;
      }
      if (drops[i].r >= 2 * U) mid++;
    }
    for (i = 0; i < fogG.length; i++) {
      if (filmG[i] > 0) filmG[i] -= dt / 7;
      else if (fogG[i] < capG[i]) fogG[i] = Math.min(capG[i], fogG[i] + dt / 6);
    }
    // конденсат: на запотевшее стекло садятся новые капли, часть из них постепенно набирает воду
    var tries = drops.length < seedN * 1.12 ? Math.min(6, Math.floor(26 * dt + Math.random())) : 0;
    for (k = 0; k < tries; k++) {
      var x = Math.random() * W,
        y = Math.random() * H;
      if (fogG[gi(x, y)] > 0.8 && !txtAt(x, y)) {
        d = add(x, y, (0.8 + Math.random() * 0.7) * U);
        if (d) {
          d.rd = d.r * 0.2;
          if (Math.random() < 0.45) d.tr = (2.5 + 6 * Math.pow(Math.random(), 1.8)) * U;
        }
      }
    }
    // дождь: новая капля ложится на стекло сразу в свой размер и вздрагивает от удара — так стоячие капли не кончаются
    rainAcc += (dt * W * H) / 42000; // дождя ровно столько, чтобы заметных капель на стекле оставалось как в начале
    while (rainAcc >= 1) {
      rainAcc -= 1;
      if (mid >= seedMid) continue;
      var rx = Math.random() * W,
        ry = Math.random() * H;
      if (txtAt(rx, ry)) continue;
      d = add(rx, ry, (1.6 + 6.6 * Math.pow(Math.random(), 2.2)) * U);
      if (d) {
        d.rd = d.r * 0.35;
        mid++;
      }
    }
    // вода всё время прибывает: то одна, то другая капля тяжелеет и срывается, а сверху из-за края стекла приходят новые
    kickT -= dt;
    if (kickT <= 0) {
      kickT = (0.1 + Math.random() * 0.34) * pace;
      if (moving < MAXRUN) {
        var best = null,
          found = 0;
        for (k = 0; k < 60 && found < 4; k++) {
          d = drops[(Math.random() * drops.length) | 0];
          if (d && !d.mv && !d.dead && d.r > 4 * U) {
            found++;
            if (!best || d.r > best.r) best = d;
          }
        }
        if (best) release(best);
      }
    }
    topT -= dt;
    if (topT <= 0) {
      topT = (1.1 + Math.random() * 2.4) * pace;
      if (moving < MAXRUN) {
        d = add(Math.random() * W, -12 * U, (6.5 + Math.random() * 6) * U);
        if (d) {
          d.mv = true;
          d.cont = contN < MAXCONT && (d.r > 10 * U || Math.random() < 0.3);
          if (d.cont) contN++;
          d.vy = 30 * U;
          d.rc = d.r * 0.75;
          moving++;
        }
      }
    }
    n = drops.length;
    for (i = 0; i < n; i++) {
      d = drops[i];
      if (d.dead) continue;
      d.rv += ((d.r - d.rd) * 240 - d.rv * 13) * dt;
      d.rd += d.rv * dt;
      if (d.rd < 0.3) d.rd = 0.3;
      if (d.imm > 0) d.imm -= dt;
      if (d.push > 0) d.push = Math.max(0, d.push - dt * 3);
      d.el +=
        ((d.mv && d.vy > 3 ? 0.45 + 0.85 * Math.min(1, d.vy / (160 * U)) : 0) - d.el) * Math.min(1, dt * 7); // на ходу вытягивается, встала — снова круглая
      var fgc = fogG[gi(d.x, d.y)];
      if (d.life >= 0 && !d.mv) {
        d.life -= dt;
        if (d.life < 0) {
          d.life = 0;
          d.r -= 0.55 * U * dt;
          if (d.r < 0.7 * U) {
            d.dead = true;
            continue;
          }
        }
      }
      if (d.trail) {
        d.r -= (d.sm ? 0.36 : fgc < 0.3 ? 0.16 : 0.09) * U * dt;
        if (d.r < 0.7 * U) {
          d.dead = true;
          continue;
        }
      } // капельки из дорожки понемногу высыхают, иначе их копится без конца
      else if (d.r < 2.6 * U && fgc < 0.3) {
        d.r -= 0.1 * U * dt;
        if (d.r < 0.7 * U) {
          d.dead = true;
          continue;
        }
      } // на чистом стекле мелочь высыхает
      else if (!d.trail && !d.mv && fgc > 0.3) {
        if (d.tr > d.r) d.r = Math.min(d.tr, d.r + 0.55 * U * dt);
        else if (d.r > 2 * U) d.r += GROW * dt;
      }
      if (d.r < RUNMIN) {
        if (d.mv) {
          d.mv = false;
          d.vy = d.vx = 0;
        }
        continue;
      }
      var hd = hold(d);
      if (!d.mv) {
        // держится, пока вес не пересилит сцепление
        if (d.r > 10 * U) release(d); // слишком тяжёлая, чтобы висеть
        if (d.r > d.rc * hd * (d.ridge ? 0.6 : 1) && moving < MAXRUN) {
          d.mv = true;
          d.life = -1;
          moving++;
          d.next = 4;
          d.cont = contN < MAXCONT && (d.r > 10 * U || Math.random() < 0.08);
          if (d.cont) contN++;
          d.slip = 0;
          d.wait = 0;
        } else continue;
      }
      if (!d.cont && d.r > 11 * U && contN < MAXCONT) {
        d.cont = true;
        contN++;
      } else if (d.cont && d.r < 6.5 * U) {
        d.cont = false;
        contN--;
      } // тяжёлая течёт без остановки, лёгкая — рывками
      var vt = 0;
      if (d.cont) {
        vt = Math.max(34, Math.min(170, 34 + 10 * (d.r / U - 5))) * U * (0.5 + (0.8 * (1.26 - hd)) / 0.52);
        d.vy += (vt - d.vy) * Math.min(1, dt * 2.2);
      } else {
        if (d.wait > 0) {
          // стоит
          d.wait -= dt;
          if (d.wait <= 0 && Math.random() < 0.1 * Math.max(0, Math.min(1, (8 * U - d.r) / (3 * U)))) {
            d.mv = false;
            d.vy = d.vx = 0;
            d.rc = (d.r * 1.25) / hd;
            continue;
          } // встала насовсем — до следующей прибавки воды
        } else if (d.slip <= 0) {
          d.slip = d.r * (0.8 + 5 * Math.random() * Math.random());
          d.vs = (18 + Math.random() * 30 + (3 * d.r) / U) * U;
        } // следующий рывок: от одного до нескольких своих размеров
        if (d.wait <= 0 && d.slip > 0) vt = Math.min(d.vs, Math.sqrt(2 * 200 * U * d.slip) + 4);
        d.vy += (vt - d.vy) * Math.min(1, dt * (vt > d.vy ? 6 : 10));
      }
      d.vx +=
        ((vnoise(d.y * 0.02 + d.seed * 90, d.x * 0.003 + 5) - 0.5) * 0.5 * d.vy - d.vx) * Math.min(1, dt * 5);
      var sy = d.vy * dt,
        sx = d.vx * dt,
        st = Math.abs(sy) + Math.abs(sx) * 0.5;
      d.y += sy;
      d.x += sx;
      if (!d.cont && d.wait <= 0 && d.slip > 0) {
        d.slip -= st;
        if (d.slip <= 0)
          d.wait =
            (0.5 + 3.5 * Math.pow(Math.random(), 1.4)) * Math.max(0.5, Math.min(1, 1.3 - d.r / (12 * U)));
      }
      if (st < 0.001) continue;
      var v3 = d.r * d.r * d.r - 0.14 * d.r * st * U;
      d.next -= st; // дорожка забирает воду
      if (d.next <= 0 && drops.length < MAXD) {
        // хвост рвётся на мелкие капли
        var rt = Math.max(0.9 * U, Math.min(3 * U, d.r * (0.09 + Math.random() * 0.15))),
          b = add(d.x + (Math.random() - 0.5) * d.r * 0.55, d.y - d.r * 1.08 - rt * 1.3, rt);
        if (b) {
          b.trail = true;
          v3 -= rt * rt * rt;
        }
        d.next = (4 + Math.random() * Math.random() * 26) * U;
      }
      d.r = Math.cbrt(Math.max(v3, 1));
      k = gi(d.x, d.y);
      fogG[k] = 0;
      filmG[k] = 0.3;
      if (d.y - d.r > H + 30) d.dead = true;
    }
    mergePass();
    compact();
  }
  function fill() {
    var k = 0,
      i,
      d,
      S,
      w;
    var bd = bead();
    if (bd) {
      // валик воды на переднем крае пальца: сплошной, неровной толщины, под весом смещён вниз
      var u, a, rr2, q2;
      for (i = 0; i < bd.n; i++) {
        u = bd.n > 1 ? i / (bd.n - 1) - 0.5 : 0;
        a = bd.c + u * bd.span;
        rr2 = bd.r * (1 - 1.9 * u * u) * (0.76 + 0.48 * vnoise(i * 0.5 + arcT * 1.5, strokeSeed));
        q2 = br.r + rr2 * 0.5;
        inst[k * 4] = br.x + Math.cos(a) * q2;
        inst[k * 4 + 1] = br.y + Math.sin(a) * q2;
        inst[k * 4 + 2] = rr2 / 0.64;
        inst[k * 4 + 3] = 0.31 + (i % 7) * 0.09;
        k++;
      }
    }
    for (i = 0; i < drops.length && k < MAXI - 4; i++) {
      d = drops[i];
      if (d.dead) continue;
      S = d.rd / 0.64;
      w = Math.min(1, d.el / 0.3);
      if (d.push > 0.03) {
        // сгребаемая капля распластана вдоль кромки пальца
        var pw = d.push,
          ax2 = d.tx * d.rd * 0.85 * pw,
          ay2 = d.ty * d.rd * 0.85 * pw;
        inst[k * 4] = d.x;
        inst[k * 4 + 1] = d.y;
        inst[k * 4 + 2] = S * (1 - 0.13 * pw);
        inst[k * 4 + 3] = d.seed;
        k++;
        inst[k * 4] = d.x + ax2;
        inst[k * 4 + 1] = d.y + ay2;
        inst[k * 4 + 2] = S * 0.76;
        inst[k * 4 + 3] = d.seed;
        k++;
        inst[k * 4] = d.x - ax2;
        inst[k * 4 + 1] = d.y - ay2;
        inst[k * 4 + 2] = S * 0.76;
        inst[k * 4 + 3] = d.seed;
        k++;
        continue;
      }
      inst[k * 4] = d.x;
      inst[k * 4 + 1] = d.y;
      inst[k * 4 + 2] = S;
      inst[k * 4 + 3] = d.seed;
      k++;
      if (w > 0.02) {
        // на ходу капля вытягивается
        var ux = d.vy > 1 ? d.vx / d.vy : 0,
          st = d.el;
        inst[k * 4] = d.x - ux * d.rd * 0.8 * st;
        inst[k * 4 + 1] = d.y - d.rd * 0.8 * st;
        inst[k * 4 + 2] = S * 0.74 * w;
        inst[k * 4 + 3] = d.seed;
        k++;
        inst[k * 4] = d.x - ux * d.rd * 1.55 * st;
        inst[k * 4 + 1] = d.y - d.rd * 1.55 * st;
        inst[k * 4 + 2] = S * 0.5 * w;
        inst[k * 4 + 3] = d.seed;
        k++;
      }
      if (d.rd > 5 * U && w < 0.98) {
        inst[k * 4] = d.x;
        inst[k * 4 + 1] = d.y + d.rd * 0.2;
        inst[k * 4 + 2] = S * 0.72 * (1 - w);
        inst[k * 4 + 3] = d.seed + 0.37;
        k++;
      } // крупная висит грушей: низ толще
    }
    nInst = k;
  }

  // ---------- палец ----------
  var ptr = { x: 0, y: 0, on: false },
    br = { x: 0, y: 0, r: 0, dx: 1, dy: 0, has: false, wiping: false, idle: 0 },
    strokeSeed = Math.random() * 50,
    auto = null;
  var segA = new Float32Array(32),
    segB = new Float32Array(32),
    segN = 0;
  function wipeSeg(ax, ay, bx, by, ra, rb) {
    if (segN < 8) {
      segA.set([ax, ay, bx, by], segN * 4);
      segB.set([ra, rb, strokeSeed, auto && auto.D ? 1 : 0], segN * 4);
      segN++;
    }
    var dx = bx - ax,
      dy = by - ay,
      L2 = dx * dx + dy * dy,
      len = Math.sqrt(L2),
      i,
      j,
      d,
      px,
      py,
      h,
      ex,
      ey,
      rr;
    var tx = len > 1e-3 ? dx / len : br.dx,
      ty = len > 1e-3 ? dy / len : br.dy,
      rm = Math.max(ra, rb),
      ns = Math.max(1, Math.ceil(len / (Math.min(ra, rb) * 0.3))),
      n0 = drops.length,
      s2,
      b;
    for (i = 0; i < n0; i++) {
      // палец не стирает капли, а сгребает: вода собирается валиком на кромке и сползает по ней вбок
      d = drops[i];
      if (d.dead || d.imm > 0) continue;
      px = d.x - ax;
      py = d.y - ay;
      h = L2 > 1e-3 ? Math.max(0, Math.min(1, (px * dx + py * dy) / L2)) : 0;
      ex = px - dx * h;
      ey = py - dy * h;
      rr = rm + d.r * 0.35;
      if (ex * ex + ey * ey >= rr * rr || txtSd(d.x, d.y) < 0) continue;
      if (calm) {
        carried += d.r * d.r * d.r;
        d.dead = true;
        continue;
      }
      if (d.r < 2.2 * U) {
        smear(d, tx, ty);
        continue;
      } // мелочь размазывается сразу
      for (s2 = 1; s2 <= ns; s2++) {
        var t = s2 / ns,
          cx = ax + dx * t,
          cy = ay + dy * t,
          R = ra + (rb - ra) * t,
          lim = R + d.r * 0.35,
          ox = d.x - cx,
          oy = d.y - cy,
          q = Math.sqrt(ox * ox + oy * oy);
        if (q >= lim) continue;
        var pen = lim - q;
        if (pen > len / ns + 12 * U) {
          smear(d, tx, ty);
          break;
        } // оказалась прямо под пальцем
        if (q < 1e-3) {
          ox = tx;
          oy = ty;
          q = 1;
        }
        var nx = ox / q,
          ny = oy / q,
          fwd = nx * tx + ny * ty,
          cr = tx * ny - ty * nx,
          sd = cr > 0.04 ? 1 : cr < -0.04 ? -1 : d.seed > 0.5 ? 1 : -1,
          kx = -ny * sd,
          ky = nx * sd,
          sl = pen * (0.1 + 0.42 * Math.max(0, fwd));
        ox = nx * lim + kx * sl;
        oy = ny * lim + ky * sl;
        q = Math.sqrt(ox * ox + oy * oy);
        ox /= q;
        oy /= q;
        if (d.push < 0.05) d.rv += d.r * 3.2; // вздрагивает от касания
        d.acc += pen;
        if (d.acc > 11 * U) {
          // за каплей тянется цепочка мельчайших бусин
          d.acc = 0;
          r = (0.8 + Math.random() * 0.9) * U;
          b = add(
            d.x - nx * (d.r * 1.5 + r + 4 * U) + (Math.random() - 0.5) * d.r,
            d.y - ny * (d.r * 1.5 + r + 4 * U) + (Math.random() - 0.5) * d.r,
            r,
          );
          if (b) {
            b.trail = b.sm = true;
            b.imm = 0.8;
            b.rd = r * 0.4;
          }
        }
        var lose = (d.r * d.r * pen * (0.05 + 0.22 * Math.max(0, fwd))) / U,
          v3 = d.r * d.r * d.r - lose;
        carried += Math.min(lose, d.r * d.r * d.r); // вливается в валик на кромке пальца
        if (v3 < 2.2 * U * U * U) {
          d.dead = true;
          break;
        }
        d.r = Math.cbrt(v3);
        d.x = cx + ox * lim;
        d.y = cy + oy * lim;
        d.push = 1;
        d.tx = -oy;
        d.ty = ox;
        d.life = -1;
        d.trail = false;
        d.ridge = oy > 0.2;
      }
    }
    var m = Math.max(ra, rb),
      x0 = Math.max(0, (Math.min(ax, bx) - m) >> 4),
      x1 = Math.min(GW - 1, (Math.max(ax, bx) + m) >> 4),
      y0 = Math.max(0, (Math.min(ay, by) - m) >> 4),
      y1 = Math.min(GH - 1, (Math.max(ay, by) + m) >> 4),
      cleared = 0;
    for (j = y0; j <= y1; j++)
      for (i = x0; i <= x1; i++) {
        px = i * 16 + 8 - ax;
        py = j * 16 + 8 - ay;
        h = L2 > 1e-3 ? Math.max(0, Math.min(1, (px * dx + py * dy) / L2)) : 0;
        ex = px - dx * h;
        ey = py - dy * h;
        if (ex * ex + ey * ey < m * m && txtSd(i * 16 + 8, j * 16 + 8) > 4) {
          if (auto && auto.D) capG[j * GW + i] = 0;
          cleared += fogG[j * GW + i];
          fogG[j * GW + i] = 0;
          filmG[j * GW + i] = 1;
        }
      }
    carried = Math.min(9000 * U * U * U, carried + cleared * 10 * U);
    if (len > 0.5) {
      // вода собирается валиком по краям мазка, снизу её больше
      var nxp = -dy / len,
        nyp = dx / len,
        budget = carried * Math.min(0.05, 0.004 + len / 1500),
        cnt = 0;
      while (budget > 2 && cnt < 6) {
        var side = Math.random() < 0.5 + 0.38 * nyp ? 1 : -1,
          r =
            (Math.random() < 0.07 ? 3.6 + Math.random() * 3.2 : 1.2 + Math.random() * Math.random() * 3.4) *
            U;
        h = Math.random();
        rr = (ra + (rb - ra) * h) * (0.96 + Math.random() * Math.random() * 0.34);
        cnt++;
        var qx = ax + dx * h + side * nxp * rr,
          qy = ay + dy * h + side * nyp * rr,
          sk = txtSd(qx, qy);
        if (sk < 2) {
          // край следа попал на заголовок: вода остаётся на границе его полосы
          var gx = txtSd(qx + 2, qy) - txtSd(qx - 2, qy),
            gy = txtSd(qx, qy + 2) - txtSd(qx, qy - 2),
            gl0 = Math.hypot(gx, gy) || 1;
          qx += (gx / gl0) * (3 - sk);
          qy += (gy / gl0) * (3 - sk);
          if (sk < -rr) continue;
        } else if (fogG[gi(ax + dx * h + side * nxp * rr * 1.6, ay + dy * h + side * nyp * rr * 1.6)] < 0.5)
          continue;
        d = add(qx, qy, r);
        if (!d) break;
        d.rd = r * 0.3;
        d.ridge = side * nyp > 0.15;
        d.life = 9 + Math.random() * 16;
        budget -= r * r * r;
        carried -= r * r * r;
      }
    }
  }
  function smear(d, tx, ty) {
    // размазана пальцем: остаётся цепочка мельчайших бусин вдоль движения, они быстро высыхают
    var V = d.r * d.r * d.r,
      n = d.r < 2.2 * U ? (Math.random() < 0.45 ? 1 : 0) : 2 + ((Math.random() * 3) | 0),
      i,
      b,
      r,
      o;
    for (i = 0; i < n; i++) {
      r = (0.75 + Math.random() * 0.85) * U;
      o = (i * 6 + Math.random() * 7) * U;
      b = add(
        d.x - tx * o + (Math.random() - 0.5) * d.r * 1.2,
        d.y - ty * o + (Math.random() - 0.5) * d.r * 1.2,
        r,
      );
      if (!b) break;
      b.trail = b.sm = true;
      b.imm = 0.8;
      b.rd = r * 0.4;
      V -= r * r * r;
    }
    carried += Math.max(0, V);
    d.dead = true;
  }
  var arcA = 0,
    arcK = 0,
    arcT = 0;
  function bead() {
    // сколько воды перед пальцем и как она лежит: сначала короткая капля у носа, потом валик длиннее и толще
    var V = carried * arcK;
    if (V < 30 * U * U * U || !br.has || txtSd(br.x, br.y) < br.r * 0.5) return null;
    var r = Math.max(3.3 * U, Math.min(8 * U, Math.cbrt(V / 14))),
      L = Math.min(2.7 * br.r, V / (2.2 * r * r));
    return {
      r: r,
      span: L / br.r,
      n: Math.max(2, Math.min(30, Math.ceil(L / (r * 0.8)))),
      c: arcA + 0.3 * Math.cos(arcA) * Math.min(1, L / br.r),
    };
  }
  function flush() {
    // палец остановился: валик рвётся на капли, тяжёлые стекают
    var bd = bead(),
      V = carried,
      n,
      i,
      d,
      r,
      a,
      q,
      ws = [],
      sum = 0;
    if (bd) {
      n = Math.max(1, Math.min(7, Math.round((bd.span * br.r) / (bd.r * 3.4))));
      for (i = 0; i < n; i++) {
        ws[i] = 0.35 + Math.random();
        sum += ws[i];
      }
      for (i = 0; i < n; i++) {
        r = Math.min(9.5 * U, Math.cbrt((V * ws[i]) / sum));
        if (r < 1.2 * U) continue;
        a = bd.c + ((i + 0.5) / n - 0.5 + ((Math.random() - 0.5) * 0.25) / n) * bd.span;
        q = br.r + r * 0.3;
        d = add(br.x + Math.cos(a) * q, br.y + Math.sin(a) * q, r);
        if (!d) break;
        d.rd = r * 0.7;
        d.rv = r * 2;
        d.ridge = Math.sin(a) > 0.1;
        if (r < 3.2 * U) d.life = 9 + Math.random() * 16;
      }
    }
    carried = 0;
    arcK = 0;
  }
  function demoNew() {
    // ладонь подбирается под размер логотипа; слева не открываем обрывок соседней надписи на борту
    var g = logoR(),
      r = g.r,
      lf = g.a[0] - r * 0.4,
      rt = (g.a[0] + g.b[0]) / 2 + (g.b[0] - g.a[0]) / 2 + r * 1.1;
    return {
      t: 0,
      dur: 1.5,
      r: r,
      cx: (lf + rt) / 2,
      cy: (g.a[1] + g.b[1]) / 2,
      A: (rt - lf) / 2 - r,
      D: r * 1.25,
    };
  }
  function demoPos(q) {
    // вправо, обратно ниже и ещё раз вправо: на поворотах рука замедляется сама
    var p = q * 3,
      x = auto.cx - auto.A * Math.cos(Math.PI * p);
    return {
      x: x,
      y: auto.cy - auto.D + auto.D * (ss(0.7, 1.3, p) + ss(1.7, 2.3, p)) + 0.06 * (x - auto.cx),
    };
  }
  hero.addEventListener('pointermove', function (e) {
    var r = hero.getBoundingClientRect();
    ptr.x = e.clientX - r.left;
    ptr.y = e.clientY - r.top;
    ptr.on = true;
    go(2500);
  });
  hero.addEventListener('pointerleave', function () {
    ptr.on = false;
    go(400);
  });
  hero.addEventListener('pointercancel', function () {
    ptr.on = false;
  });

  // ---------- кадр ----------
  function txtU(p) {
    gl.uniform4fv(p.u('uTxt[0]'), txtB);
    gl.uniform1i(p.u('uTxtN'), txtN);
    gl.uniform1f(p.u('uTxtR'), txtR);
  }
  function render(dt) {
    gl.bindVertexArray(vaoD);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fField);
    gl.viewport(0, 0, cw, ch);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(pDrop.p);
    gl.uniform2f(pDrop.u('uRes'), W, H);
    gl.bindBuffer(gl.ARRAY_BUFFER, instB);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, inst.subarray(0, nInst * 4));
    if (nInst) gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, nInst);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(vaoQ);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fFog[1 - fi]);
    gl.viewport(0, 0, fw, fh);
    gl.useProgram(pFog.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tFog[fi]);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, tField);
    gl.uniform1i(pFog.u('uPrev'), 0);
    gl.uniform1i(pFog.u('uField'), 1);
    gl.uniform2f(pFog.u('uRes'), W, H);
    gl.uniform1f(pFog.u('uDt'), dt);
    gl.uniform1f(pFog.u('uSeed'), (frames % 997) * 0.618);
    gl.uniform1f(pFog.u('uThr'), THR);
    gl.uniform1f(pFog.u('uFogT'), calm ? 1e6 : 5.5);
    gl.uniform1f(pFog.u('uFilmT'), 7);
    txtU(pFog);
    gl.uniform4fv(pFog.u('uSeg[0]'), segA);
    gl.uniform4fv(pFog.u('uSegR[0]'), segB);
    gl.uniform1i(pFog.u('uSegN'), segN);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    fi = 1 - fi;
    if (quiet) return;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, cw, ch);
    gl.useProgram(pComp.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tPhoto);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, tFog[fi]);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, tField);
    txtU(pComp);
    gl.uniform1i(pComp.u('uPhoto'), 0);
    gl.uniform1i(pComp.u('uFog'), 2);
    gl.uniform1i(pComp.u('uField'), 3);
    gl.uniform2f(pComp.u('uRes'), W, H);
    gl.uniform2f(pComp.u('uPx'), 1 / cw, 1 / ch);
    gl.uniform2f(pComp.u('uFpx'), 1 / fw, 1 / fh);
    gl.uniform1f(pComp.u('uDpr'), dpr);
    gl.uniform1f(pComp.u('uThr'), THR);
    gl.uniform1f(pComp.u('uK'), KS);
    gl.uniform1f(pComp.u('uLens'), LENS);
    gl.uniform1f(pComp.u('uLodK'), (LENS * 2 * KS * photoC.height) / dpr);
    gl.uniform1f(pComp.u('uPb'), Math.log2(photoC.width / 2048));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.activeTexture(gl.TEXTURE0);
  }
  var quiet = false,
    frames = 0,
    write = calm ? 1 : 0,
    nextDrip = 3,
    nextDemo = 0.3,
    demoN = 0;
  if (calm) h1.classList.add('is-written');
  function frame(dt) {
    frames++;
    segN = 0;
    var tg = null,
      q;
    if (auto) {
      auto.t += dt;
      q = auto.t / auto.dur;
      if (q >= 1) auto = null;
      else tg = demoPos(q);
    } else if (ptr.on) tg = ptr;
    if (tg && br.has && Math.hypot(tg.x - br.x, tg.y - br.y) > 420) {
      if (br.wiping) flush();
      br.has = false;
    }
    if (tg) {
      if (!br.has) {
        br.x = tg.x;
        br.y = tg.y;
        br.has = true;
        br.wiping = false;
        br.idle = 0;
      } else {
        var k = 1 - Math.exp(-dt * 24),
          nx = br.x + (tg.x - br.x) * k,
          ny = br.y + (tg.y - br.y) * k,
          dd = Math.hypot(nx - br.x, ny - br.y);
        if (dd > 0.4) {
          // чем быстрее движение, тем уже след
          var rad = (auto ? auto.r : R0) * (1.07 - 0.3 * ss(250, 1900, dd / dt));
          if (!br.wiping) {
            br.r = rad;
            strokeSeed = Math.random() * 50;
          }
          rad = br.r + (rad - br.r) * 0.25;
          wipeSeg(br.x, br.y, nx, ny, br.r, rad);
          br.dx = (nx - br.x) / dd;
          br.dy = (ny - br.y) / dd;
          br.x = nx;
          br.y = ny;
          br.r = rad;
          br.wiping = true;
          br.idle = 0;
        } else {
          br.idle += dt;
          if (br.wiping && br.idle > 0.1) {
            flush();
            br.wiping = false;
          }
        }
      }
    } else if (br.has) {
      if (br.wiping) flush();
      br.has = false;
      br.wiping = false;
    }
    arcT += dt;
    if (br.has && br.wiping) {
      var da = Math.atan2(br.dy, br.dx) - arcA;
      da -= Math.round(da / 6.2832) * 6.2832;
      arcA += da * (1 - Math.exp(-dt * 13));
      arcK = Math.min(1, arcK + dt * 7);
    } // вода перетекает по кромке вслед за движением
    else arcK = Math.max(0, arcK - dt * 6);
    if (!calm) step(dt);
    else compact();
    fill();
    render(dt);
  }
  function advance(dt) {
    if (write < 1) {
      write = Math.min(1, write + dt / 1.3);
      h1.style.setProperty('--w', (1 - Math.pow(1 - write, 2)).toFixed(3));
      if (write === 1) h1.classList.add('is-written');
    }
    if (!calm) {
      // логотип открывается сразу, не дожидаясь, пока допишется заголовок
      nextDemo -= dt;
      if (nextDemo <= 0 && !auto && demoN === 0) {
        auto = demoNew();
        br.has = false;
        demoN++;
      }
    }
    if (!calm && write >= 1) {
      nextDrip -= dt;
      if (nextDrip <= 0 && edgePts.length) {
        var p = edgePts[(Math.random() * edgePts.length) | 0],
          d = add(p[0] + (Math.random() - 0.5) * 5, p[1] + 2, (3.4 + Math.random() * 3.2) * U);
        if (d) {
          d.ridge = true;
          d.life = 8 + Math.random() * 10;
          d.rd = d.r * 0.3;
        }
        nextDrip = 1.4 + Math.random() * 2.4;
      } // с букв течёт
    }
    frame(dt);
  }
  var QBUD = 8.3e6; // потолок точек холста (4K целиком)
  function res() {
    dpr = Math.max(0.75, Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(QBUD / (W * H))));
    cw = Math.round(W * dpr);
    ch = Math.round(H * dpr);
    cv.width = cw;
    cv.height = ch;
  }
  function size() {
    var r = hero.getBoundingClientRect();
    W = r.width;
    H = r.height;
    res();
    fw = Math.round(W);
    fh = Math.round(H);
    U = Math.max(0.72, Math.min(1.25, W / 1440));
    R0 = Math.max(30, Math.min(56, W * 0.036));
    MAXRUN = Math.max(3, Math.min(14, Math.round(W / 110)));
    alloc();
    text();
    photo();
    initDrops();
    keepCalc();
    br.has = false;
    hires();
    demoN = 0;
    nextDemo = 0.3; // после сброса тумана логотип открывается заново
    if (calm) {
      quiet = true;
      auto = demoNew();
      while (auto) frame(1 / 50);
      quiet = false;
      br.has = false;
      drops.forEach(function (d) {
        d.rd = d.r;
      });
    } // без движения показываем уже протёртое
  }
  function rescale() {
    res();
    alloc(true);
    photo();
  } // меняем только число точек: капли и туман остаются на месте
  var gov = true,
    probe = null,
    ema = 0,
    warm = 0,
    slow = 0;
  function govern(raw) {
    // слабой видеокарте — меньше точек; если от этого кадры не ускорились, дело не в точках: возвращаем как было
    if (!gov || window.Pace.low) return;
    if (raw > 200) {
      warm = slow = 0;
      return;
    }
    ema = ema ? ema * 0.92 + raw * 0.08 : raw;
    if (++warm <= 50) return;
    if (probe) {
      if (warm > 110) {
        if (ema > probe.b * 0.85) {
          QBUD = probe.q;
          rescale();
          gov = false;
        }
        probe = null;
        warm = slow = 0;
      }
      return;
    }
    slow = raw > 23 ? slow + 1 : Math.max(0, slow - 3);
    if (slow > 45 && cw * ch > 1.35e6) {
      probe = { b: ema, q: QBUD };
      QBUD = Math.max(1.3e6, cw * ch * 0.6);
      rescale();
      warm = slow = 0;
    }
  }
  var prev = 0,
    seen = true,
    ready = false,
    shown = false;
  function show() {
    shown = true;
    clearTimeout(failT);
    root.classList.add('gl-try');
    hero.classList.add('is-gl');
    setTimeout(function () {
      hero.classList.add('is-ready');
    }, 2300);
  }
  // цикл живёт, только пока первый экран виден; без анимаций - только пока человек водит по стеклу
  var going = false,
    awake = 0;
  function go(ms) {
    awake = Math.max(awake, performance.now() + (ms || 0));
    if (going || !ready || !seen || document.hidden || (calm && !ms)) return;
    going = true;
    prev = performance.now();
    warm = slow = 0;
    window.Pace.frame(tick, 20000);
  }
  function tick(now) {
    going = false;
    if (!ready || !seen || document.hidden || (calm && now > awake)) return;
    going = true;
    window.Pace.frame(tick, 20000);
    var raw = now - prev,
      dt = Math.min(0.034, raw / 1000 || 0.016);
    prev = now;
    if (!calm) govern(raw);
    advance(dt);
    if (!shown) show(); // заголовок становится прозрачным только когда стекло уже нарисовано
  }
  img.onload = function () {
    (document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve()).then(function () {
      size();
      ready = true;
      if (calm) {
        frame(0.016);
        show();
      }
      go();
    });
  };
  img.onerror = fail;
  img.src = BG.src;
  var rz;
  window.addEventListener('resize', function () {
    clearTimeout(rz);
    rz = setTimeout(function () {
      if (ready) {
        size();
        if (calm) frame(0.016);
      }
    }, 150);
  });
  if ('IntersectionObserver' in window)
    new IntersectionObserver(
      function (e) {
        seen = e[e.length - 1].isIntersecting;
        go();
      },
      { rootMargin: '-1px 0px' },
    ).observe(hero);
  document.addEventListener('visibilitychange', function () {
    go();
  });

  go();
})();
