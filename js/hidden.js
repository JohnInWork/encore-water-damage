/* Блок «The water you see is only part of the problem».
   Угол кухни в настоящем 3D: сначала видна только лужа, при прокрутке расходятся слои пола, стена и вещи.
   На пол можно пролить воду: она растекается, уходит в швы и расплывается в нижних слоях.
   WebGL2 без библиотек. Нет WebGL2 — видна простая схема на CSS. Единицы сцены — сантиметры, y вверх, пол y = 0. */
(function () {
  'use strict';
  var sec = document.getElementById('hidden');
  if (!sec) return;
  var sheet = sec.querySelector('.hidden__sheet'),
    list = sec.querySelector('.hidden__items'),
    items = [].slice.call(sec.querySelectorAll('.hitem'));
  if (!sheet || !list || items.length < 3) return;
  var calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var box = document.createElement('div'),
    cv = document.createElement('canvas'),
    hint = document.createElement('p');
  box.className = 'under';
  cv.className = 'under__cv';
  hint.className = 'under__hint';
  var gl = cv.getContext('webgl2', { antialias: true, alpha: false, failIfMajorPerformanceCaveat: true });
  if (!gl) return;
  gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float');
  var aniso = gl.getExtension('EXT_texture_filter_anisotropic');

  var PI = Math.PI,
    sin = Math.sin,
    cos = Math.cos,
    sqrt = Math.sqrt,
    min = Math.min,
    max = Math.max,
    abs = Math.abs,
    floor = Math.floor,
    exp = Math.exp;
  function hyp(a, b, c) {
    return sqrt(a * a + b * b + (c || 0) * (c || 0));
  }
  function clamp(x, a, b) {
    return x < a ? a : x > b ? b : x;
  }
  function ss(a, b, x) {
    var t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  }
  function lerp(a, b, t) {
    return a + (b - a) * t;
  }
  function hash(i, j) {
    var s = sin(i * 127.1 + j * 311.7) * 43758.5453;
    return s - floor(s);
  }
  function noise(x, y) {
    var i = floor(x),
      j = floor(y),
      u = x - i,
      v = y - j;
    u = u * u * (3 - 2 * u);
    v = v * v * (3 - 2 * v);
    return lerp(lerp(hash(i, j), hash(i + 1, j), u), lerp(hash(i, j + 1), hash(i + 1, j + 1), u), v);
  }
  var seedN = 7;
  function rnd() {
    seedN = (seedN * 16807) % 2147483647;
    return seedN / 2147483647;
  }

  // ───────── размеры комнаты ─────────
  var X0 = -130,
    X1 = 130,
    Z0 = -112,
    Z1 = 108,
    ZB = -122.4,
    HW = 150,
    TF = 1.7,
    TP = 0.7,
    TS = 2,
    JH = 19,
    YP = -TF,
    YS = -TF - TP,
    YJ = -TF - TP - TS;
  var CAB = { x: -46, w: 104, z0: -111.6, z1: -51, h: 86 },
    STOOL = { x: 64, z: -50 },
    RUG = { x: 56, z: 52, w: 116, d: 70, a: -0.09 };

  // ───────── шейдеры: общие куски ─────────
  var HEAD = '#version 300 es\nprecision highp float; precision highp int; precision highp sampler2DArray;\n';
  var NOISE =
    'float h21(vec2 p){ vec3 q=fract(p.xyx*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }\n' +
    'float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }\n' +
    'float fbm(vec2 p){ float s=0.,a=.5; for(int i=0;i<5;i++){ s+=a*vn(p); p=p*2.03+17.1; a*=.5; } return s/.97; }\n';
  // свет студии: большой тёплый софтбокс слева спереди, холодная полоса справа сзади, тёмно-синее окружение страницы
  var ENV =
    'const vec3 LK=vec3(-.505,.640,.579), LR=vec3(.80,.34,-.49);\n' +
    'vec3 env(vec3 d,float r){ vec3 c=mix(vec3(.010,.028,.045),vec3(.10,.15,.20),smoothstep(-.4,1.,d.y)); vec3 X=normalize(cross(vec3(0,1,0),LK)),Y=cross(LK,X); float k=dot(d,LK),e=.05+r*1.1; vec2 q=vec2(dot(d,X),dot(d,Y))/max(k,.06);\n' +
    ' c+=vec3(1.,.965,.91)*smoothstep(.70+e,.70-e,abs(q.x))*smoothstep(.42+e,.42-e,abs(q.y))*step(0.,k)*mix(4.2,1.3,min(1.,r*1.5));\n' +
    ' X=normalize(cross(vec3(0,1,0),LR)); Y=cross(LR,X); k=dot(d,LR); q=vec2(dot(d,X),dot(d,Y))/max(k,.06); c+=vec3(.48,.74,1.)*smoothstep(.16+e,.16-e*.6,abs(q.x))*smoothstep(1.1+e,1.1-e,abs(q.y))*step(0.,k)*mix(2.6,.8,min(1.,r*1.5)); return c; }\n' +
    'vec3 tone(vec3 x){ x=(x*(2.51*x+.03))/(x*(2.43*x+.59)+.14); return pow(clamp(x,0.,1.),vec3(1./2.2)); }\n';
  var SHADOW =
    'uniform highp sampler2D uSh; uniform mat4 uL;\nfloat ign(){ return fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))); }\n' +
    'float shadow(vec3 p,vec3 n){ vec3 c=(uL*vec4(p+n*.35,1.)).xyz*.5+.5; if(any(lessThan(c.xy,vec2(.001)))||any(greaterThan(c.xy,vec2(.999)))) return 1.; float rot=ign()*6.2832,bl=0.,k=0.,bias=.0007;\n' +
    ' for(int i=0;i<NB;i++){ float r=sqrt((float(i)+.5)/float(NB)),a=rot+float(i)*2.39996; float z=texture(uSh,c.xy+vec2(cos(a),sin(a))*r*.017).r; if(z<c.z-bias){ bl+=z; k+=1.; } } if(k<.5) return 1.; float pen=clamp((c.z-bl/k)*.17,.0009,.017),s=0.;\n' +
    ' for(int i=0;i<NP;i++){ float r=sqrt((float(i)+.5)/float(NP)),a=rot+float(i)*2.39996; s+=step(c.z-bias,texture(uSh,c.xy+vec2(cos(a),sin(a))*r*pen).r); } return s/float(NP); }\n';
  // где вода: r — лужа (выше .5), во второй карте r — коврик, g — подложка, b — черновой пол
  var WATER =
    'uniform sampler2D uP,uW; uniform float uWall; const vec4 RC=vec4(-130.,-122.4,260.,230.4);\n' +
    'vec4 bic(sampler2D t,vec2 q){ vec2 s=vec2(textureSize(t,0)),p=(q-RC.xy)/RC.zw*s-.5,i=floor(p),f=p-i; vec2 w0=(1.-f)*(1.-f)*(1.-f)/6.,w1=(4.-6.*f*f+3.*f*f*f)/6.,w3=f*f*f/6.,w2=1.-w0-w1-w3,g0=w0+w1,g1=w2+w3; vec2 a=(i-.5+w1/g0)/s+0./s,b=(i+1.5+w3/g1)/s; a=(i+w1/g0-.5)/s; b=(i+w3/g1+1.5)/s;\n' +
    ' return g0.y*(g0.x*texture(t,a)+g1.x*texture(t,vec2(b.x,a.y)))+g1.y*(g0.x*texture(t,vec2(a.x,b.y))+g1.x*texture(t,b)); }\n' +
    'float pot(vec2 q){ return bic(uP,q).r+(vn(q*.10+3.)-.5)*.17+(vn(q*.24+9.)-.5)*.035; }\n' +
    'float front(float w,vec2 q){ return w+((vn(q*.16)-.5)*.30+(vn(q*.6+5.)-.5)*.14+(vn(q*2.1+2.)-.5)*.07)*smoothstep(.0,.14,w); }\n' +
    'float climb(float x,float h,float s){ return h*(.62+.55*vn(vec2(x*.031+s,s))+.22*(vn(vec2(x*.16,s+4.))-.5)+.10*(vn(vec2(x*.7,s+9.))-.5))*smoothstep(190.,70.,abs(x+22.))*(1.+uWall*.35); }\n';

  var VS =
    HEAD +
    'layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in vec4 aT; uniform mat4 uVP,uM; uniform float uMir,uCurl; out vec3 vP,vN,vO; out vec4 vT;\n' +
    'void main(){ vO=aP; vec3 p=aP,n=aN; if(uCurl>0.){ float d=max(0.,dot(p.xz,vec2(-.707,.707))-122.); p.y+=uCurl*d*d*.0085; p.xz-=vec2(-.707,.707)*uCurl*d*d*.0025; n=normalize(n+vec3(.707,0.,-.707)*uCurl*d*.017*sign(n.y+.001)); } vP=(uM*vec4(p,1.)).xyz; vN=mat3(uM)*n; vT=aT; vec3 w=vP; if(uMir>.5) w.y=-w.y; gl_Position=uVP*vec4(w,1.); }';
  var FS0 = '#version 300 es\nprecision mediump float; void main(){}';

  // материалы: 0 дуб, 1 сосна, 2 OSB, 3 коврик, 4 утеплитель, 5 гипсокартон, 6 краска, 7 камень, 8 сталь, 9 подложка
  function FS(m, low) {
    return (
      HEAD +
      '#define M ' +
      m +
      '\n' +
      (low ? '#define LOW\nconst int NB=4,NP=8;\n' : 'const int NB=6,NP=10;\n') +
      NOISE +
      ENV +
      SHADOW +
      WATER +
      'in vec3 vP,vN,vO; in vec4 vT; out vec4 o; uniform sampler2DArray uT; uniform sampler2D uAO,uR; uniform vec3 uEye,uC; uniform vec2 uRes; uniform float uRo,uMir,uGlow; uniform vec4 uHit[6];\n' +
      'float ao(){ vec2 g=gl_FragCoord.xy*.5-.5,i=floor(g),f=g-i; float s=0.,w=0.; for(int k=0;k<4;k++){ ivec2 c=ivec2(k&1,k>>1); vec4 t=texelFetch(uAO,ivec2(i)+c,0); vec2 b=mix(1.-f,f,vec2(c)); float ww=b.x*b.y*exp(-abs(t.g-1./gl_FragCoord.w)*.5)+1e-5; s+=t.r*ww; w+=ww; } return s/w; }\n' +
      'vec4 tx(vec2 uv,float l){ return texture(uT,vec3(uv,l)); }\n' +
      'vec3 bump(vec3 N,vec2 uv,float l,float k){ float h=tx(uv,l).a; vec3 dx=dFdx(vP),dy=dFdy(vP); float hx=tx(uv+dFdx(uv),l).a-h,hy=tx(uv+dFdy(uv),l).a-h; vec3 r1=cross(dy,N),r2=cross(N,dx); float d=dot(dx,r1); return normalize(abs(d)*N-sign(d)*(hx*r1+hy*r2)*k); }\n' +
      'void main(){ if(uMir>.5&&vP.y<.02) discard; vec3 eye=uEye; if(uMir>.5) eye.y=-eye.y; vec3 V=normalize(eye-vP),N=normalize(vN); if(!gl_FrontFacing==(uMir<.5)&&dot(N,V)<0.) N=-N; vec3 alb=uC; float ro=uRo,met=0.,cav=1.,sd=vT.z,wetK=0.; vec2 uv;\n' +
      '#if M==0\n uv=vec2(vT.x/120.+sd*7.31,vT.y/120.+sd*3.77); vec4 t=tx(uv,0.); alb=pow(t.rgb,vec3(2.2))*uC*(.80+.42*fract(sd*13.7)); alb=mix(alb,alb*vec3(1.05,.95,.86),fract(sd*5.3)); ro=.40+.25*(1.-t.a);\n' +
      ' if(vT.w>.5){ float r=.5+.5*sin(length(vT.xy-vec2(3.,-9.))*5.); alb=mix(vec3(.34,.21,.11),vec3(.22,.13,.065),r)*uC; ro=.8; }\n' +
      '#endif\n' +
      '#if M==1\n uv=vec2(vT.x/160.+sd*5.13,vT.y/44.+sd*2.71); vec4 t=tx(uv,1.); alb=pow(t.rgb,vec3(2.2))*(.86+.26*fract(sd*9.1)); ro=.70; if(vT.w>.5){ float r=length(vT.xy-vec2(5.*fract(sd*3.)-2.,-7.)); alb=mix(vec3(.60,.39,.20),vec3(.36,.19,.08),smoothstep(.2,.9,.5+.5*sin(r*5.5+vn(vT.xy)*2.)))*.9; }\n' +
      '#endif\n' +
      '#if M==2\n uv=vec2(vT.x/122.+sd*1.37,vT.y/122.+sd*2.11); vec4 t=tx(uv,2.); alb=pow(t.rgb,vec3(2.2)); ro=.72; if(vT.w>.5||abs(vN.y)<.5){ float l=vn(vec2(vT.x*.5,vO.y*7.)),f=vn(vec2(vT.x*2.4,vO.y*16.)); alb=mix(vec3(.30,.18,.08),vec3(.62,.43,.23),l*.6+f*.4); }\n' +
      '#endif\n' +
      '#if M==3\n uv=vec2(vT.x,vT.y); vec4 t=tx(uv,3.); alb=pow(t.rgb,vec3(2.2)); if(vT.w>.5) alb=vec3(.70,.64,.52); ro=.95; cav=.55+.45*t.a;\n#endif\n' +
      '#if M==4\n uv=vec2(vT.x/60.+sd*3.1,vT.y/60.+sd*1.7); vec4 t=tx(uv,4.); alb=pow(t.rgb,vec3(2.2)); ro=1.; cav=.5+.5*t.a;\n#endif\n' +
      '#if M==5\n uv=vT.xy/40.; if(vT.w>.5||abs(vN.z)<.6){ alb=vec3(.80,.79,.76)*(.86+.2*vn(vO.xy*6.)); } ro=.82;\n#endif\n' +
      '#if M==6\n uv=vT.xy/40.; ro=uRo+.10*(vn(vT.xy*.4)-.5);\n#endif\n' +
      '#if M==7\n uv=vT.xy/40.; { float a=vn(vO.xz*2.6),b=vn(vO.xz*.11+vn(vO.xz*.23)*2.); alb*=.93+.10*step(.72,a)-.06*step(a,.16); alb*=1.-.10*smoothstep(.035,.0,abs(b-.5)); } ro=.24;\n#endif\n' +
      '#if M==8\n met=1.; cav=1.; ro=clamp(uRo+(vn(vT.xy*vec2(.7,18.))-.5)*.16,.10,.7);\n#endif\n' +
      '#if M==9\n uv=vT.xy/40.; { float a=vn(vO.xz*3.1),b=vn(vO.xz*1.1+7.); alb*=.88+.16*a+.08*b; } ro=.86;\n#endif\n' +
      '#ifndef LOW\n' +
      '#if M==0\n if(vT.w<.5) N=bump(N,uv,0.,.10);\n#elif M==1\n if(vT.w<.5) N=bump(N,uv,1.,.10);\n#elif M==2\n if(abs(vN.y)>.5) N=bump(N,uv,2.,.22);\n#elif M==3\n if(vT.w<.5) N=bump(N,uv,3.,.55);\n#elif M==4\n N=bump(N,uv,4.,1.1);\n#elif M==5||M==6\n N=bump(N,uv,5.,M==5?.07:.03);\n#elif M==9\n N=bump(N,uv*2.,5.,.25);\n#endif\n#endif\n' +
      // сырость по слоям
      ' vec3 wN=N; float wm=0.; vec3 refl=vec3(0.); float shK=1.; vec2 q=vO.xz;\n' +
      '#if M==2\n { float w=front(bic(uW,q).b,q),k=smoothstep(.16,.30,w),rim=smoothstep(.10,.17,w)*smoothstep(.34,.20,w); alb*=mix(vec3(1.),vec3(.36,.31,.29),k*(.72+.28*smoothstep(.2,.8,w))); alb*=1.-.34*rim; ro=mix(ro,.30,k); wetK=k; }\n#endif\n' +
      '#if M==9\n { float w=front(bic(uW,q).g,q),k=smoothstep(.16,.28,w),rim=smoothstep(.10,.17,w)*smoothstep(.32,.20,w); alb*=mix(vec3(1.),vec3(.30,.40,.46),k*(.7+.3*smoothstep(.2,.8,w))); alb*=1.-.22*rim; ro=mix(ro,.26,k); wetK=k; }\n#endif\n' +
      '#if M==1\n { float k; if(vT.w>1.5||uGlow>.5){ float h=climb(vO.x,30.,2.); k=smoothstep(h+1.5,h-2.5,vO.y+2.4+3.*(vn(vec2(vT.y*2.,vT.x*.12))-.5)); } else { float w=front(bic(uW,q).b,q); k=smoothstep(.0,.22,w-.16-(' +
      YJ.toFixed(2) +
      '-vO.y)*.030-.10*(vn(vec2(vT.x*.25,vT.y*1.6))-.5)); } alb*=mix(vec3(1.),vec3(.42,.34,.29),k); ro=mix(ro,.38,k); wetK=k; }\n#endif\n' +
      '#if M==4\n { float h=climb(vO.x,50.,5.),k=smoothstep(h+5.,h-7.,vO.y+6.*(vn(vO.xy*.4)-.5)); alb*=mix(vec3(1.),vec3(.52,.36,.36),k); ro=mix(ro,.55,k); wetK=k*.6; }\n#endif\n' +
      '#if M==5\n if(vN.z>.5){ float h=climb(vO.x,13.,8.),y=vO.y,k=smoothstep(h+2.5,h-3.,y),rim=smoothstep(h+2.2,h+.4,y)*smoothstep(h-2.2,h-.2,y); alb*=mix(vec3(1.),vec3(.80,.755,.66),k); alb*=1.-.13*rim; }\n#endif\n' +
      '#if M==6\n if(uGlow>.5){ float h=9.5+climb(vO.x+30.,7.,3.),k=smoothstep(h+1.8,h-1.6,vO.y); alb*=mix(vec3(1.),vec3(.60,.545,.47),k*.85); ro=mix(ro,.35,k); }\n#endif\n' +
      '#if M==3\n { float w=front(bic(uW,q).r,q),k=smoothstep(.12,.34,w); alb*=mix(vec3(1.),vec3(.40,.41,.45),k); ro=mix(ro,.5,k); wetK=k*.5; }\n#endif\n' +
      '#if M==0\n if(uGlow>.5){ float k=smoothstep(7.5,4.,vO.y+2.*vn(vO.xz*.5)); alb*=mix(vec3(1.),vec3(.46,.42,.40),k); ro=mix(ro,.3,k); } else if(vN.y>.5){ float p0=bic(uP,q).r; if(p0>.18){ float p=pot(q),e=.22; vec2 g=vec2(pot(q+vec2(e,0.))-p,pot(q+vec2(0.,e))-p)/e; float gm=max(length(g),1e-3),d=(p-.5)/gm; float damp=smoothstep(-3.4,-.1,d);\n' +
      '  alb*=mix(vec3(1.),vec3(.60,.555,.52),damp); ro=mix(ro,.24,damp); float px=max(fwidth(d),.02); wm=smoothstep(-px*.6,px*.6,d);\n' +
      '  float u=clamp(d/1.6,0.,1.),sl=(1.-u)/sqrt(max(1.-(1.-u)*(1.-u),.03))*.46*step(d,1.6); vec2 rg=vec2(0.); for(int i=0;i<6;i++){ float a=uHit[i].z; if(uHit[i].w>.001&&a<2.4){ vec2 r=q-uHit[i].xy; float l=length(r)+.01,c=a*34.; rg+=r/l*cos((l-c)*.62)*exp(-abs(l-c+4.)*.13)*exp(-a*2.4)*uHit[i].w*.55*smoothstep(0.,.05,a)*smoothstep(2.4,1.8,a); } }\n' +
      '  vec2 sw=(vec2(vn(q*.09+2.),vn(q*.09+31.))-.5)*.012; wN=normalize(vec3(-g/gm*sl+rg+sw,1.).xzy); vec4 t2=tx(uv+wN.xz*.0035,0.); vec3 a2=pow(t2.rgb,vec3(2.2))*uC*(.80+.42*fract(sd*13.7)); alb=mix(alb,a2*vec3(.49,.425,.36)*(1.-.10*smoothstep(0.,1.3,d)),wm);\n' +
      '  float lit=max(0.,dot(normalize(-g/gm),normalize(LK.xz))),in_=smoothstep(.1,.5,d)*smoothstep(1.7,.7,d); cav=1.-.30*smoothstep(-.7,0.,d)*(1.-wm); alb*=1.+wm*in_*(1.-lit)*.9; wetK=damp*(1.-wm); } }\n#endif\n' +
      ' float a0=1.;\n#ifndef LOW\n a0=uMir>.5?1.:ao();\n#endif\n' +
      ' a0*=cav; if(wm>.5) N=vec3(0.,1.,0.); float nv=clamp(dot(N,V),.04,1.),nl=dot(N,LK),sh=nl>0.?shadow(vP,N):0.; vec3 ld=vP-vec3(-18.,6.,-12.); ld-=LK*dot(ld,LK); sh*=mix(.34,1.,exp(-dot(ld,ld)/21000.));\n' +
      ' vec3 F0=mix(vec3(.042),alb,met),R=reflect(-V,N),H=normalize(V+LK); float a=ro*ro,a2=a*a,nh=max(dot(N,H),0.),dd=nh*nh*(a2-1.)+1.,Dg=a2/(3.14159*dd*dd),kk=(ro+1.)*(ro+1.)/8.,n0=max(nl,0.),G=(nv/(nv*(1.-kk)+kk))*(n0/(n0*(1.-kk)+kk)); vec3 Fh=F0+(1.-F0)*pow(1.-max(dot(H,V),0.),5.); vec3 spec=Dg*G*Fh/(4.*nv*max(n0,.03))*n0*sh*2.6;\n' +
      ' vec4 rr=ro*vec4(-1.,-.0275,-.572,.022)+vec4(1.,.0425,1.04,-.04); float a4=min(rr.x*rr.x,exp2(-9.28*nv))*rr.x+rr.y; vec2 AB=vec2(-1.04,1.04)*a4+rr.zw; vec3 ibl=env(R,ro)*(F0*AB.x+AB.y)*mix(a0,1.,.15)*mix(.45,1.,sh);\n' +
      '#if M==8\n ibl=ibl*1.5+F0*mix(vec3(.05,.07,.09),vec3(.40,.43,.46),smoothstep(-.5,.9,R.y*.6+R.z*.5))*mix(a0,1.,.3);\n#endif\n' +
      '#if M==4||M==3||M==5\n spec*=.35; ibl*=.35;\n#endif\n' +
      ' float up=N.y*.5+.5; vec3 amb=mix(vec3(.045,.070,.100),vec3(.190,.235,.290),up)+vec3(.115,.115,.115)*max(0.,dot(N,normalize(vec3(.35,.25,.9)))); float wrap=max(0.,dot(N,LR)); vec3 rim=vec3(.34,.47,.62)*wrap*.30*a0;\n' +
      ' vec3 c=alb*(1.-met)*(amb*a0*1.15+vec3(1.,.945,.87)*1.62*n0*sh*mix(1.,a0,.35)+rim+vec3(.92,.96,1.)*.17*max(0.,dot(N,normalize(vec3(.42,.20,.88))))*a0)+ibl+spec;\n' +
      '#if M==4\n c+=alb*vec3(1.,.72,.74)*.16*(1.-nv)*(1.-wetK);\n#endif\n' +
      '#if M==0\n if(wm>0.){ vec3 W=wN; float wv=max(dot(W,V),.03),F=.022+.978*pow(1.-wv,5.); vec3 WR=reflect(-V,W),r3; vec2 su=gl_FragCoord.xy/uRes+(W.xz-vec2(0.))*vec2(.10,-.16); vec4 rt=texture(uR,su); float wt=(-190.-vP.z)/min(WR.z,-.05); vec2 wh=vP.xy+WR.xy*wt-vec2(-262.,118.), wa=abs(wh), pn=abs(fract(wh/vec2(40.,52.)+.5)-.5)*vec2(40.,52.); float win=smoothstep(172.,140.,wa.x)*smoothstep(168.,132.,wa.y)*mix(1.,smoothstep(.6,3.4,pn.x)*smoothstep(.6,3.4,pn.y),.22); vec3 sky=env(WR,.03)+mix(vec3(.10,.15,.21),vec3(1.7,1.98,2.26),smoothstep(-120.,150.,wh.y+wh.x*.6))*win*.72; r3=mix(sky,rt.rgb,rt.a); float hs=pow(max(dot(W,normalize(V+LK)),0.),900.); c=mix(c,mix(c,r3,clamp(F*2.7,0.,.94))+vec3(1.,.97,.92)*hs*9.*sh,wm); }\n#endif\n' +
      '#ifdef LOW\n o=vec4(c,1.);\n#else\n o=vec4(tone(c*.86)+(ign()-.5)/255.,1.);\n#endif\n}'
    );
  }

  // ───────── запекание материалов: цвет в rgb, рельеф в a ─────────
  var FS_BAKE =
    HEAD +
    NOISE +
    'in vec2 v; out vec4 o; uniform int uK; vec3 g(vec3 c){ return pow(c,vec3(1./2.2)); }\n' +
    'mat2 rot(float a){ float c=cos(a),s=sin(a); return mat2(c,-s,s,c); }\n' +
    'void main(){ vec3 c=vec3(.5); float h=.5;\n' +
    // дуб: годичные слои вытянуты вдоль доски, в ранней древесине — тёмные поры
    ' if(uK==0){ vec2 p=v*120.; float w=fbm(vec2(p.x*.011,p.y*.075))*13.+fbm(vec2(p.x*.05,p.y*.3)+40.)*1.1; float r=p.y*.55+w,f=fract(r),yr=h21(vec2(floor(r),3.)); float early=smoothstep(.0,.10,f)*smoothstep(.52,.12,f); float fib=vn(vec2(p.x*.35,p.y*11.))*.5+vn(vec2(p.x*1.1,p.y*26.)+9.)*.5; float po=smoothstep(.62,.80,vn(vec2(p.x*.62,p.y*15.)+70.))*(.25+.9*early); float ray=smoothstep(.80,.95,vn(vec2(p.x*.9,p.y*4.)+120.))*.35;\n' +
    '  c=mix(vec3(.520,.345,.190),vec3(.385,.230,.112),early*.62+yr*.30); c*=.86+.26*fib; c*=1.-.46*po; c=mix(c,vec3(.60,.42,.25),ray*.4); c*=.90+.20*fbm(p*.03+5.); h=.62+.20*fib-.55*po-.12*early; }\n' +
    // сосна: рыжие тонкие линии поздней древесины и редкие сучки
    ' if(uK==1){ vec2 p=v*vec2(160.,44.); float kn=1e3; vec2 kd=vec2(0.); for(int i=0;i<7;i++){ vec2 k=vec2(h21(vec2(i,1.))*160.,h21(vec2(i,2.))*44.),d=(p-k)*vec2(.62,1.); float l=length(d)-(.35+.75*h21(vec2(i,3.))); if(l<kn){ kn=l; kd=d; } } float bend=6.5*exp(-max(kn,0.)*.42); float w=fbm(vec2(p.x*.010,p.y*.055))*9.+sign(kd.y)*bend*.34; float f=fract(p.y*.62+w+vn(vec2(p.x*.05,p.y*.5))*.25); float late=smoothstep(.35,.86,f)*smoothstep(1.,.90,f); float fib=vn(vec2(p.x*.5,p.y*14.));\n' +
    '  c=mix(vec3(.700,.495,.285),vec3(.505,.285,.120),late*.78); c*=.90+.18*fib; c*=.92+.16*fbm(p*.05); float k=smoothstep(.12,-.10,kn); c=mix(c,vec3(.245,.115,.045)*(.75+.5*(.5+.5*sin(length(kd)*13.))),k); c*=1.-.32*smoothstep(1.3,.0,kn)*(1.-k); h=.55+.2*fib+.12*late; }\n' +
    // OSB: длинная щепа в несколько слоёв, у каждой свой поворот и тон
    ' if(uK==2){ vec2 p=v*122.; c=vec3(.23,.135,.06); h=.1; for(int L=0;L<9;L++){ float fl=float(L); vec2 cs=vec2(8.2,4.1),pp=p*rot(fl*.9+.3)+fl*31.7,id=floor(pp/cs); for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ vec2 k=id+vec2(i,j); float a=h21(k+fl*7.),b=h21(k*1.7+fl*3.+11.),e=h21(k*2.3+fl+23.); if(e<.18) continue; vec2 q=pp-(k+.5+vec2(a-.5,b-.5)*.8)*cs; q=q*rot(-(fl*.9+.3)+(a-.5)*1.5+(fract(fl*.5)>.2?.0:.35)); vec2 hs=vec2(3.6+3.6*b,.75+1.1*a); float ed=(vn(vec2(q.x*1.3,k.x*9.+k.y))-.5)*.36+(vn(vec2(q.y*3.,k.y*5.))-.5)*1.1*step(hs.x-1.2,abs(q.x)); vec2 d=hs-abs(q)+ed; float m=min(d.x,d.y); if(m>0.){ float fib=vn(vec2(q.x*.45+k.x*3.,q.y*8.+k.y*7.))*.6+vn(vec2(q.x*1.4,q.y*19.)+k)*.4; vec3 t=mix(vec3(.470,.290,.140),vec3(.715,.510,.300),h21(k*3.1+fl*5.)); t=mix(t,vec3(.56,.33,.15),step(.86,e)); t*=.78+.40*fib; t*=mix(.60,1.,smoothstep(0.,.20,m)); c=t; h=.25+.07*fl+.18*fib*smoothstep(0.,.25,m)-.12*(1.-smoothstep(0.,.2,m)); } } } c*=.90+.18*fbm(p*.06); }\n' +
    // коврик: плоское плетение, полосы в цветах страницы
    ' if(uK==3){ vec2 p=v*vec2(116.,70.); vec2 w=p/vec2(.86,.62); float row=floor(w.y),ph=w.x+.5*mod(row,2.),cx=fract(ph)-.5,cy=fract(w.y)-.5; float yarn=sqrt(max(0.,1.-cx*cx*3.6))*sqrt(max(0.,1.-cy*cy*3.4)); float id=h21(vec2(floor(ph),row)); float x=min(p.x,116.-p.x); vec3 oat=vec3(.690,.625,.500),navy=vec3(.016,.048,.098),sky=vec3(.120,.235,.340); c=oat; float s=x+(id-.5)*.35; if(s>7.&&s<13.) c=navy; if(s>14.6&&s<15.9) c=navy; if(s>17.6&&s<18.6) c=sky; if(s>24.&&s<25.) c=navy; float tw=.5+.5*sin((cx+cy*.7)*24.); c*=(.72+.34*yarn)*(.86+.24*id)*(.92+.10*tw); c*=.92+.16*fbm(p*.12); h=yarn*.9+.1*tw; }\n' +
    // стекловата: спутанные волокна разной толщины
    ' if(uK==4){ vec2 p=v*60.; vec2 wv=vec2(fbm(p*.22),fbm(p*.22+50.))*5.; float s=0.,a=.5; for(int i=0;i<5;i++){ float f=pow(1.9,float(i)); vec2 q=(p+wv/f*2.)*rot(float(i)*1.3)*vec2(.55,1.7)*f*.55; s+=a*(1.-abs(vn(q+float(i)*19.)*2.-1.)); a*=.62; } s/=1.18; float cl=fbm(p*.16+3.); c=mix(vec3(.720,.355,.420),vec3(.925,.615,.655),smoothstep(.22,.80,s*.75+cl*.35)); c*=.88+.22*cl; h=s*.7+cl*.5; }\n' +
    // мелкая шагрень от валика
    ' if(uK==5){ vec2 p=v*40.; float n=fbm(p*2.2)*.6+vn(p*6.)*.4; c=vec3(.8); h=n; }\n' +
    ' o=vec4(g(clamp(c,0.,1.)),clamp(h,0.,1.)); }';
  var VQ =
    '#version 300 es\nout vec2 v; void main(){ vec2 p=vec2(gl_VertexID&1,gl_VertexID>>1); v=p; gl_Position=vec4(p*2.-1.,.99999,1.); }';
  // затенение в щелях: по глубине в половинном размере
  var FS_AO =
    HEAD +
    'in vec2 v; out vec4 o; uniform highp sampler2D uD; uniform vec4 uPj; uniform vec2 uNF; float lz(float d){ return uNF.x*uNF.y/(uNF.y-d*(uNF.y-uNF.x)); }\n' +
    'vec3 vp(vec2 u){ float z=lz(texture(uD,u).r); return vec3((u*2.-1.+uPj.zw)/uPj.xy*z,-z); }\n' +
    'void main(){ vec2 px=1./vec2(textureSize(uD,0)); float d0=texture(uD,v).r; if(d0>.99999){ o=vec4(1.,1e4,0.,1.); return; } vec3 P=vp(v),r=vp(v+vec2(px.x,0.))-P,l=P-vp(v-vec2(px.x,0.)),t=vp(v+vec2(0.,px.y))-P,b=P-vp(v-vec2(0.,px.y)); vec3 dx=abs(r.z)<abs(l.z)?r:l,dy=abs(t.z)<abs(b.z)?t:b,N=normalize(cross(dx,dy));\n' +
    ' float rot=fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))))*6.2832,s=0.,R=17.,sr=R*uPj.y*.5/-P.z; for(int i=0;i<12;i++){ float q=(float(i)+.5)/12.,a=rot+float(i)*2.39996; vec2 u=v+vec2(cos(a)*uPj.x/uPj.y,sin(a))*q*sr; vec3 D=vp(u)-P; float dd=dot(D,D); s+=max(0.,dot(D,N)-.10-.0006*-P.z)/(dd+1.2)*max(0.,1.-dd/(R*R))*sqrt(dd+1.); } o=vec4(pow(clamp(1.-s*2.3/12.*2.,0.,1.),1.25),-P.z,0.,1.); }';
  var FS_BL =
    HEAD +
    'in vec2 v; out vec4 o; uniform sampler2D uA; void main(){ ivec2 c=ivec2(gl_FragCoord.xy); vec4 m=texelFetch(uA,c,0); float s=0.,w=0.; for(int j=-2;j<2;j++) for(int i=-2;i<2;i++){ vec4 t=texelFetch(uA,c+ivec2(i,j),0); float k=exp(-abs(t.g-m.g)*.8)+1e-5; s+=t.r*k; w+=k; } o=vec4(s/w,m.g,0.,1.); }';
  // фон: тёмный воздух страницы, пятно света и мягкая тень под моделью
  var FS_BG =
    HEAD +
    'const int NB=8,NP=16;\n' +
    ENV +
    SHADOW +
    'in vec2 v; out vec4 o; uniform vec3 uEye; uniform mat4 uIV; uniform vec3 uDeep; uniform vec4 uPl; uniform vec2 uRes; uniform float uTop; void main(){ vec4 a=uIV*vec4(v*2.-1.,1.,1.); vec3 d=normalize(a.xyz/a.w-uEye); vec3 c=uDeep; vec2 g=(v-uPl.xy)*vec2(uRes.x/uRes.y,1.); float gw=exp(-dot(g,g)*2.6); c+=vec3(.014,.046,.072)*gw*uPl.w;\n' +
    ' if(d.y<-.01){ float t=(uPl.z-uEye.y)/d.y; vec3 p=uEye+d*t; float r=length(p.xz-vec2(10.,0.)),k=exp(-r*r/52000.)*smoothstep(-.01,-.12,d.y); float s=shadow(p,vec3(0.,1.,0.)); c+=vec3(.030,.056,.074)*k*s; c*=1.-.35*k*(1.-s); } c=mix(uDeep,c,1.-uTop*smoothstep(.72,1.,v.y)); o=vec4(c+(ign()-.5)*1.6/255.,1.); }';
  var FS_DROP =
    HEAD +
    ENV +
    'in vec3 vP,vN; out vec4 o; uniform vec3 uEye; uniform float uA; void main(){ vec3 V=normalize(uEye-vP),N=normalize(vN); float nv=max(dot(N,V),0.),F=.03+.97*pow(1.-nv,5.); vec3 T=refract(-V,N,.75); T=normalize(vec3(T.x,T.y,T.z)-N*.9*(1.-nv)); vec3 c=env(T,.10)*.55+env(reflect(-V,N),.02)*F*1.3; c+=vec3(1.,.97,.92)*pow(max(dot(N,normalize(V+LK)),0.),260.)*5.; o=vec4(tone(c),clamp(.30+F+dot(c,vec3(.4)),0.,1.)*uA); }';

  function prog(vs, fs) {
    var p = gl.createProgram();
    [
      [gl.VERTEX_SHADER, vs],
      [gl.FRAGMENT_SHADER, fs],
    ].forEach(function (s) {
      var x = gl.createShader(s[0]);
      gl.shaderSource(x, s[1]);
      gl.compileShader(x);
      gl.attachShader(p, x);
    });
    gl.linkProgram(p);
    var u = {};
    return {
      p: p,
      ok: function () {
        var k = gl.getProgramParameter(p, gl.LINK_STATUS);
        if (!k) console.error('hidden.js', gl.getProgramInfoLog(p));
        return k;
      },
      u: function (n) {
        return n in u ? u[n] : (u[n] = gl.getUniformLocation(p, n));
      },
    };
  }
  // ───────── сетки ─────────
  function Geo() {
    this.v = [];
    this.i = [];
    this.n = 0;
  }
  Geo.prototype.vert = function (p, n, t) {
    this.v.push(p[0], p[1], p[2], n[0], n[1], n[2], t[0], t[1], t[2], t[3]);
    return this.n++;
  };
  // брусок со скруглёнными рёбрами: c — центр, s — размер, b — радиус, o.ax — направление волокон, o.sd — номер доски, o.m — поворот точки, o.seg — доп. деление, o.disp — смещение поверхности
  Geo.prototype.box = function (c, s, b, o) {
    o = o || {};
    var g = this,
      ax = o.ax || 0,
      sd = o.sd == null ? rnd() : o.sd,
      h = [s[0] / 2, s[1] / 2, s[2] / 2],
      bs = min(b, h[0] * 0.98, h[1] * 0.98, h[2] * 0.98),
      seg = o.seg || [1, 1, 1];
    function cs(a) {
      var r = [-h[a], -h[a] + bs * 0.32, -h[a] + bs],
        i,
        n = seg[a];
      for (i = 1; i < n; i++) r.push(-h[a] + bs + ((2 * h[a] - 2 * bs) * i) / n);
      r.push(h[a] - bs, h[a] - bs * 0.32, h[a]);
      return r;
    }
    for (var f = 0; f < 3; f++)
      for (var sg = -1; sg <= 1; sg += 2) {
        if (o.skip && o.skip.indexOf((sg < 0 ? '-' : '+') + 'xyz'[f]) >= 0) continue;
        var a1 = (f + 1) % 3,
          a2 = (f + 2) % 3,
          U = cs(a1),
          V = cs(a2),
          st = g.n,
          i,
          j;
        for (i = 0; i < U.length; i++)
          for (j = 0; j < V.length; j++) {
            var p = [0, 0, 0];
            p[f] = sg * h[f];
            p[a1] = U[i];
            p[a2] = V[j];
            var q = [0, 0, 0],
              n = [0, 0, 0],
              k,
              l = 0;
            for (k = 0; k < 3; k++) {
              q[k] = clamp(p[k], -h[k] + bs, h[k] - bs);
              n[k] = p[k] - q[k];
              l += n[k] * n[k];
            }
            l = sqrt(l) || 1;
            for (k = 0; k < 3; k++) {
              n[k] /= l;
              p[k] = q[k] + n[k] * bs;
            }
            var end = f === ax,
              oth = end ? a1 : 3 - ax - f,
              T = end
                ? [p[a1], p[a2], sd, 1 + (o.tag || 0)]
                : [p[ax], p[oth] + p[f] * 0.7, sd, o.tag ? 0.5 : 0];
            if (o.uv) T = o.uv(p, n, T);
            if (o.disp) {
              var e = 0.6,
                d0 = o.disp(p, n),
                gx = [];
              for (k = 0; k < 3; k++) {
                var pp = p.slice();
                pp[k] += e;
                gx[k] = (o.disp(pp, n) - d0) / e;
              }
              var dn = gx[0] * n[0] + gx[1] * n[1] + gx[2] * n[2],
                ll = 0;
              for (k = 0; k < 3; k++) {
                p[k] += n[k] * d0;
              }
              for (k = 0; k < 3; k++) {
                n[k] -= gx[k] - dn * n[k];
                ll += n[k] * n[k];
              }
              ll = sqrt(ll);
              for (k = 0; k < 3; k++) n[k] /= ll;
            }
            if (o.m) {
              var pm = o.m(p),
                rm = o.mn || o.m,
                n0 = rm([0, 0, 0]),
                n1 = rm(n);
              p = pm;
              n = [n1[0] - n0[0], n1[1] - n0[1], n1[2] - n0[2]];
            }
            g.vert([p[0] + c[0], p[1] + c[1], p[2] + c[2]], n, T);
          }
        for (i = 0; i < U.length - 1; i++)
          for (j = 0; j < V.length - 1; j++) {
            var A = st + i * V.length + j,
              B = A + V.length;
            if (sg > 0) g.i.push(A, B, A + 1, A + 1, B, B + 1);
            else g.i.push(A, A + 1, B, A + 1, B + 1, B);
          }
      }
    return g;
  };
  // трубка вдоль точек; rad — число или функция от доли длины
  Geo.prototype.tube = function (P, rad, sides, sd, cap) {
    var g = this,
      st = g.n,
      n = P.length,
      up = [0.31, 0.2, 0.93],
      i,
      j,
      len = 0;
    for (i = 0; i < n; i++) {
      var a = P[max(0, i - 1)],
        b = P[min(n - 1, i + 1)],
        T = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
        l = hyp(T[0], T[1], T[2]) || 1;
      T = [T[0] / l, T[1] / l, T[2] / l];
      if (i) len += hyp(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1], P[i][2] - P[i - 1][2]);
      var d = up[0] * T[0] + up[1] * T[1] + up[2] * T[2];
      up = [up[0] - T[0] * d, up[1] - T[1] * d, up[2] - T[2] * d];
      l = hyp(up[0], up[1], up[2]) || 1;
      up = [up[0] / l, up[1] / l, up[2] / l];
      var bn = [T[1] * up[2] - T[2] * up[1], T[2] * up[0] - T[0] * up[2], T[0] * up[1] - T[1] * up[0]],
        r = typeof rad === 'function' ? rad(i / (n - 1)) : rad;
      for (j = 0; j <= sides; j++) {
        var th = (j / sides) * 2 * PI,
          x = cos(th),
          y = sin(th),
          nn = [up[0] * x + bn[0] * y, up[1] * x + bn[1] * y, up[2] * x + bn[2] * y];
        g.vert([P[i][0] + nn[0] * r, P[i][1] + nn[1] * r, P[i][2] + nn[2] * r], nn, [
          len,
          th * r,
          sd || 0.4,
          0.5,
        ]);
      }
    }
    for (i = 0; i < n - 1; i++)
      for (j = 0; j < sides; j++) {
        var A = st + i * (sides + 1) + j,
          B = A + sides + 1;
        g.i.push(A, A + 1, B, A + 1, B + 1, B);
      }
    if (cap !== false)
      [0, n - 1].forEach(function (e) {
        var a = P[e],
          b = P[e ? n - 2 : 1],
          T = [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
          l = hyp(T[0], T[1], T[2]);
        T = [T[0] / l, T[1] / l, T[2] / l];
        var c = g.vert(a, T, [0, 0, sd || 0.4, 1]),
          s0 = g.n,
          j;
        for (j = 0; j <= sides; j++) {
          var o = (st + e * (sides + 1) + j) * 10;
          g.vert([g.v[o], g.v[o + 1], g.v[o + 2]], T, [g.v[o] - a[0], g.v[o + 2] - a[2], sd || 0.4, 1]);
        }
        for (j = 0; j < sides; j++)
          if (e) g.i.push(c, s0 + j, s0 + j + 1);
          else g.i.push(c, s0 + j + 1, s0 + j);
      });
    return g;
  };
  // тело вращения вокруг вертикальной оси: профиль [r, y]
  Geo.prototype.lathe = function (c, pr, sides, sd) {
    var g = this,
      st = g.n,
      n = pr.length,
      i,
      j;
    for (i = 0; i < n; i++) {
      var a = pr[max(0, i - 1)],
        b = pr[min(n - 1, i + 1)],
        dr = b[0] - a[0],
        dy = b[1] - a[1],
        l = hyp(dr, dy) || 1;
      for (j = 0; j <= sides; j++) {
        var t = (j / sides) * 2 * PI,
          x = cos(t),
          z = sin(t);
        g.vert(
          [c[0] + pr[i][0] * x, c[1] + pr[i][1], c[2] + pr[i][0] * z],
          [(dy / l) * x, -dr / l, (dy / l) * z],
          [pr[i][0] * x + pr[i][1] * 0.6, pr[i][0] * z, sd || 0.6, 0.5],
        );
      }
    }
    for (i = 0; i < n - 1; i++)
      for (j = 0; j < sides; j++) {
        var A = st + i * (sides + 1) + j,
          B = A + sides + 1;
        g.i.push(A, B, A + 1, A + 1, B, B + 1);
      }
    return g;
  };
  function rrect(w, d, r, y, cx, cz) {
    var a = [],
      q,
      i,
      M = 7;
    for (q = 0; q < 4; q++)
      for (i = 0; i <= M; i++) {
        var t = ((q + i / M) * PI) / 2,
          sx = q === 0 || q === 3 ? 1 : -1,
          sz = q < 2 ? 1 : -1;
        a.push([cx + sx * (w / 2 - r) + cos(t) * r, y, cz + sz * (d / 2 - r) + sin(t) * r]);
      }
    return a;
  }
  // поверхность через ряд замкнутых контуров; острые переходы — дублированием контура
  Geo.prototype.loft = function (L, sd) {
    var g = this,
      m = L[0].length,
      k,
      j;
    for (k = 0; k < L.length - 1; k++) {
      var A = L[k],
        B = L[k + 1],
        st = g.n;
      for (j = 0; j <= m; j++) {
        var q = j % m,
          qn = (j + 1) % m,
          qp = (j + m - 1) % m,
          e = [A[qn][0] - A[qp][0], A[qn][1] - A[qp][1], A[qn][2] - A[qp][2]],
          d = [B[q][0] - A[q][0], B[q][1] - A[q][1], B[q][2] - A[q][2]],
          n = [e[1] * d[2] - e[2] * d[1], e[2] * d[0] - e[0] * d[2], e[0] * d[1] - e[1] * d[0]],
          l = hyp(n[0], n[1], n[2]) || 1;
        n = [-n[0] / l, -n[1] / l, -n[2] / l];
        g.vert(A[q], n, [A[q][0] + A[q][1], A[q][2], sd || 0.2, 0]);
        g.vert(B[q], n, [B[q][0] + B[q][1], B[q][2], sd || 0.2, 0]);
      }
      for (j = 0; j < m; j++) {
        var a = st + j * 2;
        g.i.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
      }
    }
    return g;
  };
  Geo.prototype.fan = function (L, n, sd) {
    var g = this,
      x = 0,
      y = 0,
      z = 0,
      m = L.length,
      st;
    L.forEach(function (p) {
      x += p[0] / m;
      y += p[1] / m;
      z += p[2] / m;
    });
    st = g.vert([x, y, z], n, [x, z, sd || 0.2, 0]);
    L.forEach(function (p) {
      g.vert(p, n, [p[0], p[2], sd || 0.2, 0]);
    });
    for (var j = 0; j < m; j++) {
      if (n[1] > 0) g.i.push(st, st + 1 + ((j + 1) % m), st + 1 + j);
      else g.i.push(st, st + 1 + j, st + 1 + ((j + 1) % m));
    }
    return g;
  };
  Geo.prototype.mesh = function () {
    var vb = gl.createBuffer(),
      ib = gl.createBuffer(),
      v = gl.createVertexArray(),
      o = 0;
    gl.bindVertexArray(v);
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(this.v), gl.STATIC_DRAW);
    [3, 3, 4].forEach(function (z, i) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, z, gl.FLOAT, false, 40, o);
      o += z * 4;
    });
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(this.i), gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { v: v, n: this.i.length };
  };

  // ───────── вещи и слои ─────────
  function build() {
    // P: { g группа, m материал, mesh, c цвет, ro, glow }
    var P = [],
      g,
      x,
      i,
      k;
    function add(gr, m, geo, c, ro, glow) {
      P.push({
        g: gr,
        m: m,
        tri: geo.i.length / 3,
        mesh: geo.mesh(),
        c: c || [1, 1, 1],
        ro: ro == null ? 0.5 : ro,
        glow: glow || 0,
      });
    }
    // дубовый пол: доски вразбежку, вдоль стены
    g = new Geo();
    var pw = 13.75,
      rows = 16;
    for (k = 0; k < rows; k++) {
      x = X0;
      var first = true;
      while (x < X1 - 0.1) {
        var len = first ? 36 + hash(k, 3) * 88 : 86 + hash(k, x) * 62;
        first = false;
        if (X1 - x - len < 26) len = X1 - x;
        g.box([x + len / 2, -TF / 2, Z0 + pw * (k + 0.5)], [len - 0.1, TF, pw - 0.1], 0.14, {
          ax: 0,
          skip: ['-y'],
        });
        x += len;
      }
    }
    g.box([0, -TF + 0.06, (Z0 + Z1) / 2], [X1 - X0 - 0.6, 0.1, Z1 - Z0 - 0.6], 0.02, { ax: 0 });
    add('floor', 0, g);
    // подложка
    g = new Geo();
    g.box([0, YP - TP / 2, (ZB + Z1) / 2 + 4.6], [X1 - X0 - 2.4, TP, Z1 - ZB - 12.4], 0.3, {
      ax: 0,
      seg: [40, 1, 36],
    });
    add('pad', 9, g, [0.335, 0.455, 0.49]);
    // черновой пол: два листа OSB
    g = new Geo();
    g.box([X0 + 61, YS - TS / 2, (ZB + Z1) / 2], [121.7, TS, Z1 - ZB], 0.16, { ax: 0, sd: 0.23 });
    g.box([X0 + 122 + 69, YS - TS / 2, (ZB + Z1) / 2], [137.7, TS, Z1 - ZB], 0.16, { ax: 0, sd: 0.71 });
    add('sub', 2, g);
    // балки
    g = new Geo();
    for (i = 0; i < 7; i++)
      g.box([X0 + 5 + i * 41.6, YJ - JH / 2, (ZB + Z1) / 2 + 2], [4.2, JH, Z1 - ZB - 4.2], 0.3, {
        ax: 2,
        sd: 0.13 + i * 0.137,
      });
    g.box([0, YJ - JH / 2, ZB + 2], [X1 - X0, JH, 3.9], 0.3, { ax: 0, sd: 0.5 });
    add('joist', 1, g);
    // стена: гипсокартон с плинтусом и розеткой
    g = new Geo();
    g.box([0, HW / 2 - 1.2, Z0 - 0.65], [X1 - X0, HW, 1.3], 0.12, { ax: 0 });
    add('dry', 5, g, [0.56, 0.545, 0.505]);
    g = new Geo();
    (function () {
      var pr = [
          [0, 0],
          [1.5, 0],
          [1.5, 8.6],
          [1.35, 9.4],
          [0.95, 9.8],
          [0.8, 10.4],
          [0.75, 11.3],
          [0.45, 11.9],
          [0, 12],
        ],
        a,
        st;
      [[6.2, X1]].forEach(function (r) {
        for (a = 0; a < pr.length - 1; a++) {
          var p = pr[a],
            q = pr[a + 1],
            dz = q[0] - p[0],
            dy = q[1] - p[1],
            l = hyp(dz, dy),
            n = [0, -dz / l, dy / l];
          st = g.n;
          [
            [r[0], p],
            [r[1], p],
            [r[1], q],
            [r[0], q],
          ].forEach(function (v) {
            g.vert([v[0], v[1][1] + 0.02, Z0 + v[1][0]], n, [v[0], v[1][1], 0.3, 0]);
          });
          g.i.push(st, st + 1, st + 2, st, st + 2, st + 3);
        }
        st = g.n;
        pr.forEach(function (p) {
          g.vert([r[1], p[1] + 0.02, Z0 + p[0]], [1, 0, 0], [p[0], p[1], 0.3, 0]);
        });
        for (a = 1; a < pr.length - 1; a++) g.i.push(st, st + a + 1, st + a);
      });
    })();
    g.box([92, 34, Z0 + 0.35], [7.4, 11.6, 0.7], 0.3, { ax: 0 });
    g.box([92, 36.7, Z0 + 0.75], [3.4, 3.0, 0.5], 0.4, { ax: 0 });
    g.box([92, 31.3, Z0 + 0.75], [3.4, 3.0, 0.5], 0.4, { ax: 0 });
    add('dry', 6, g, [0.64, 0.63, 0.605], 0.36);
    g = new Geo();
    [36.7, 31.3].forEach(function (y) {
      g.box([91.35, y + 0.2, Z0 + 1.0], [0.22, 0.95, 0.08], 0.03);
      g.box([92.65, y + 0.2, Z0 + 1.0], [0.22, 0.8, 0.08], 0.03);
      g.box([92, y - 0.85, Z0 + 1.0], [0.5, 0.45, 0.08], 0.2);
    });
    add('dry', 6, g, [0.03, 0.03, 0.03], 0.6);
    // каркас: стойки, нижняя и верхняя обвязка
    var sp = (X1 - X0 - 3.8) / 6,
      zs = Z0 - 1.3 - 4.45;
    g = new Geo();
    for (i = 0; i < 7; i++)
      g.box([X0 + 1.9 + i * sp, HW / 2 - 1.2, zs], [3.8, HW - 7.6, 8.9], 0.3, {
        ax: 1,
        sd: 0.21 + i * 0.113,
        tag: 1,
      });
    [-1.2 + 1.9, HW - 1.2 - 1.9].forEach(function (y, j) {
      g.box([0, y, zs], [X1 - X0, 3.8, 8.9], 0.3, { ax: 0, sd: 0.35 + j * 0.3, tag: 1 });
    });
    add('frame', 1, g, null, null, 1);
    // утеплитель
    g = new Geo();
    for (i = 0; i < 6; i++)
      (function (i) {
        var w = sp - 3.8 + 0.6,
          h = HW - 7.8;
        g.box([X0 + 3.8 + i * sp + (sp - 3.8) / 2, HW / 2 - 1.2, zs - 0.9], [w, h, 6.6], 2.9, {
          ax: 1,
          sd: 0.1 + i * 0.157,
          seg: [9, 34, 2],
          disp: function (p, n) {
            return (
              (noise(p[0] * 0.12 + i * 9, p[1] * 0.085) - 0.5) * 2.2 +
              (noise(p[0] * 0.4 + i * 5, p[1] * 0.33 + p[2] * 0.2) - 0.5) * 1.1
            );
          },
        });
      })(i);
    add('ins', 4, g);

    // тумба под раковину
    var cx = CAB.x,
      cw = CAB.w,
      zf = CAB.z1,
      zb = CAB.z0;
    g = new Geo();
    g.box([cx, 48, (zb + zf - 2.2) / 2], [cw, 76, zf - 2.2 - zb], 0.12);
    g.box([cx, 5.05, zf - 7.5], [cw - 1.2, 10.1, 1.8], 0.1);
    g.box([cx - cw / 2 + 1, 5.05, (zb + zf - 8) / 2], [1.8, 10.1, zf - 8 - zb], 0.1);
    g.box([cx + cw / 2 - 1, 5.05, (zb + zf - 8) / 2], [1.8, 10.1, zf - 8 - zb], 0.1);
    [-1, 1].forEach(function (s) {
      var dw = cw / 2 - 0.55,
        dx = cx + s * (cw / 4),
        y0 = 10.4,
        dh = 57.4,
        f = 6.6,
        z = zf - 1.05;
      g.box([dx, y0 + dh / 2, z - 0.45], [dw - f * 2 + 1, dh - f * 2 + 1, 1.0], 0.08);
      [-1, 1].forEach(function (q) {
        g.box([dx + q * (dw / 2 - f / 2), y0 + dh / 2, z], [f, dh, 2.1], 0.16);
        g.box([dx, y0 + dh / 2 + q * (dh / 2 - f / 2), z], [dw - f * 2 + 0.02, f, 2.08], 0.14);
      });
      g.box([dx, y0 + dh + 0.55 + 8.6, z], [dw, 17.2, 2.1], 0.18);
    });
    add('cab', 6, g, [0.6, 0.59, 0.555], 0.42, 1);
    // столешница с вырезом, мойка, смеситель, ручки
    g = new Geo();
    (function () {
      var W = cw + 5,
        Dp = zf + 3.2 - zb,
        cz = (zf + 3.2 + zb) / 2,
        sx = cx,
        sz = cz + 2,
        y0 = CAB.h + 0.02,
        y1 = y0 + 3.8,
        o = function (e, y) {
          return rrect(W - e, Dp - e, 0.9, y, cx, cz);
        },
        n = function (e, y) {
          return rrect(60 - e, 38 - e, 5, y, sx, sz);
        };
      g.loft([
        o(0.0, y0),
        o(0, y1 - 0.45),
        o(0.27, y1 - 0.13),
        o(0.9, y1),
        n(-0.7, y1),
        n(-0.2, y1 - 0.12),
        n(0, y1 - 0.45),
        n(0, y0),
      ]);
      add('cab', 7, g, [0.56, 0.555, 0.54], 0.24);
      g = new Geo();
      g.loft([
        n(-0.6, y0),
        n(-0.4, y0 - 0.1),
        n(1.2, y0 - 15),
        n(2.4, y0 - 17.4),
        n(5, y0 - 18.8),
        n(9, y0 - 19.2),
      ]);
      g.fan(n(9, y0 - 19.2), [0, 1, 0]);
      add('cab', 8, g, [0.62, 0.63, 0.64], 0.34);
      g = new Geo();
      var fz = zb + 7.5,
        pts = [
          [sx, y1, fz],
          [sx, y1 + 12, fz],
          [sx, y1 + 22, fz],
        ],
        t;
      for (t = 0; t <= 14; t++) {
        var a = PI - (PI * 1.04 * t) / 14;
        pts.push([sx, y1 + 27 + sin(a) * 9.2, fz + 9.2 + cos(a) * 9.2]);
      }
      pts.push([sx, y1 + 23.2, fz + 18.35]);
      g.tube(pts, 1.15, 20);
      g.lathe(
        [sx, y1, fz],
        [
          [2.7, 0],
          [2.7, 0.5],
          [2.5, 0.9],
          [1.7, 1.1],
          [1.6, 4.4],
          [1.2, 5],
        ],
        28,
      );
      g.tube(
        [
          [sx, y1 + 23.4, fz + 18.35],
          [sx, y1 + 20.2, fz + 18.2],
        ],
        1.42,
        20,
      );
      g.tube(
        [
          [sx + 1.2, y1 + 3.1, fz],
          [sx + 4.2, y1 + 3.3, fz],
          [sx + 9.6, y1 + 4.6, fz + 0.4],
        ],
        function (t) {
          return 0.85 - t * 0.35;
        },
        14,
      );
      [-1, 1].forEach(function (s) {
        var hx = cx + s * 4.1,
          hz = zf + 2.7;
        g.tube(
          [
            [hx, 45, hz],
            [hx, 52, hz],
            [hx, 61, hz],
          ],
          0.55,
          14,
        );
        [47, 59].forEach(function (y) {
          g.tube(
            [
              [hx, y, zf - 0.2],
              [hx, y, hz],
            ],
            0.42,
            10,
          );
        });
        var px = cx + (s * cw) / 4;
        g.tube(
          [
            [px - 8, 76.9, hz],
            [px, 76.9, hz],
            [px + 8, 76.9, hz],
          ],
          0.55,
          14,
        );
        [-6, 6].forEach(function (d) {
          g.tube(
            [
              [px + d, 76.9, zf - 0.2],
              [px + d, 76.9, hz],
            ],
            0.42,
            10,
          );
        });
      });
      add('cab', 8, g, [0.8, 0.77, 0.72], 0.26);
    })();

    // табурет: круглое сиденье, четыре ножки враспор, проножка
    g = new Geo();
    (function () {
      var sx = STOOL.x,
        sz = STOOL.z,
        h = 62;
      g.lathe(
        [sx, h - 3.6, sz],
        [
          [0.01, 0],
          [14, 0],
          [16.4, 0.5],
          [17.3, 1.4],
          [17.5, 2.3],
          [17.1, 3.2],
          [16.2, 3.6],
          [12, 3.35],
          [0.01, 3.1],
        ],
        48,
        0.37,
      );
      for (k = 0; k < 4; k++) {
        var a = PI / 4 + (k * PI) / 2 + 0.2,
          c = cos(a),
          s = sin(a),
          L = [];
        for (i = 0; i <= 8; i++) {
          var t = i / 8;
          L.push([sx + c * lerp(18.5, 10.5, t), lerp(0, h - 3.2, t), sz + s * lerp(18.5, 10.5, t)]);
        }
        g.tube(
          L,
          function (t) {
            return 1.25 + 0.55 * sin(PI * min(1, t * 0.9 + 0.12));
          },
          16,
          0.2 + k * 0.17,
        );
      }
      var R = [];
      for (i = 0; i <= 40; i++) {
        var b = (i / 40) * 2 * PI;
        R.push([sx + cos(b) * 15.6, 22, sz + sin(b) * 15.6]);
      }
      g.tube(R, 0.85, 12, 0.55, false);
    })();
    add('stool', 0, g, [0.66, 0.56, 0.5], 0.42, 1);

    // коврик с бахромой: кладётся с лёгкой волной
    g = new Geo();
    (function () {
      var c = cos(RUG.a),
        s = sin(RUG.a),
        w = RUG.w,
        d = RUG.d;
      function m(p) {
        return [p[0] * c + p[2] * s, p[1], -p[0] * s + p[2] * c];
      }
      function wave(px, pz) {
        return (
          0.5 * max(0, noise(px * 0.055 + 3, pz * 0.05) - 0.5) * 3.4 +
          max(0, noise(px * 0.03 + 8, pz * 0.02 + 5) - 0.62) * 4
        );
      }
      g.box([RUG.x, 0.55, RUG.z], [w, 0.9, d], 0.4, {
        ax: 0,
        seg: [46, 1, 28],
        m: function (p) {
          return m([p[0], p[1] + wave(p[0], p[2]), p[2]]);
        },
        mn: m,
        uv: function (p, n, T) {
          return [p[0] / w + 0.5, p[2] / d + 0.5, 0, 0];
        },
      });
      [-1, 1].forEach(function (e) {
        for (i = 0; i < 58; i++) {
          var z0 = -d / 2 + 0.8 + ((d - 1.6) * i) / 57,
            L = [],
            ln = 5 + rnd() * 1.6,
            dz = (rnd() - 0.5) * 2.2,
            hy = wave((e * w) / 2, z0);
          for (k = 0; k <= 5; k++) {
            var t = k / 5,
              q = m([
                e * (w / 2 - 0.3 + ln * t),
                0.5 + hy * (1 - t) - t * 0.18 + sin(t * 5 + i) * 0.1 * t,
                z0 + dz * t * t + sin(t * 6 + i * 1.7) * 0.16,
              ]);
            L.push([RUG.x + q[0], max(0.22, q[1]), RUG.z + q[2]]);
          }
          var st = g.n;
          g.tube(
            L,
            function (t) {
              return 0.34 - 0.16 * t;
            },
            5,
            0.5,
            false,
          );
          for (var v = st; v < g.n; v++) g.v[v * 10 + 9] = 1;
        }
      });
    })();
    add('rug', 3, g, null, 0.95);
    return P;
  }

  // ───────── вода: лужа сверху и пропитка слоёв ─────────
  var PW = 176,
    PH = 156,
    SW = 66,
    SH = 58,
    RX = 260,
    RZ = Z1 - ZB; // лужа — мелкая сетка, пропитка — крупная
  var Pf = new Float32Array(PW * PH),
    Wf = new Float32Array(SW * SH * 4),
    pad = new Float32Array(SW * SH),
    sub = new Float32Array(SW * SH),
    rug = new Float32Array(SW * SH),
    pad0,
    sub0,
    rug0,
    Kp = new Float32Array(SW * SH),
    Ks = new Float32Array(SW * SH),
    srcP = new Float32Array(SW * SH),
    srcS = new Float32Array(SW * SH),
    tmp = new Float32Array(SW * SH),
    rugM = new Float32Array(SW * SH);
  // пятна лужи: x, z, радиус; сырость держится на них, пролитое добавляется
  var BASE = [
      [-52, -78, 30],
      [-30, -60, 24],
      [-12, -42, 21],
      [-34, -36, 15],
      [8, -26, 20],
      [22, -6, 17],
      [2, -8, 13],
      [34, 12, 12],
      [40, -14, 9],
      [-58, -44, 9],
    ],
    blobs = BASE.map(function (b) {
      return { x: b[0], z: b[1], r: b[2], a: 1, base: true };
    });
  function fillP() {
    Pf.fill(0);
    blobs.forEach(function (b) {
      var R = b.r * 2.6,
        i0 = max(0, floor(((b.x - R - X0) / RX) * PW)),
        i1 = min(PW - 1, Math.ceil(((b.x + R - X0) / RX) * PW)),
        j0 = max(0, floor(((b.z - R - ZB) / RZ) * PH)),
        j1 = min(PH - 1, Math.ceil(((b.z + R - ZB) / RZ) * PH)),
        i,
        j,
        k = 1 / (b.r * b.r);
      for (j = j0; j <= j1; j++)
        for (i = i0; i <= i1; i++) {
          var dx = X0 + ((i + 0.5) / PW) * RX - b.x,
            dz = ZB + ((j + 0.5) / PH) * RZ - b.z;
          Pf[j * PW + i] += b.a * 0.92 * exp(-(dx * dx + dz * dz) * k);
        }
    });
    for (var i = 0; i < Pf.length; i++) Pf[i] = Pf[i] < 1.4 ? Pf[i] : 1.4 + (Pf[i] - 1.4) * 0.2;
  }
  function atP(x, z) {
    var i = clamp(floor(((x - X0) / RX) * PW), 0, PW - 1),
      j = clamp(floor(((z - ZB) / RZ) * PH), 0, PH - 1);
    return Pf[j * PW + i];
  }
  function atS(F, x, z) {
    var i = clamp(floor(((x - X0) / RX) * SW), 0, SW - 1),
      j = clamp(floor(((z - ZB) / RZ) * SH), 0, SH - 1);
    return F[j * SW + i];
  }
  // пористая среда: у фронта пропитки резкая граница, как у настоящего пятна на фанере
  function soak(F, K, S, rate, flow) {
    flow = flow || 0.1;
    var i,
      j,
      c,
      n = SW * SH;
    for (c = 0; c < n; c++) tmp[c] = F[c] * F[c] * K[c];
    for (j = 1; j < SH - 1; j++)
      for (i = 1, c = j * SW + 1; i < SW - 1; i++, c++) {
        var v =
          F[c] +
          flow * (tmp[c - 1] + tmp[c + 1] + tmp[c - SW] + tmp[c + SW] - 4 * tmp[c]) +
          S[c] * (1 - F[c]) * rate;
        F[c] = v > 1 ? 1 : v;
      }
    for (j = 0; j < SH; j++) {
      F[j * SW] = F[j * SW + 1];
      F[j * SW + SW - 1] = F[j * SW + SW - 2];
    }
    for (i = 0; i < SW; i++) {
      F[i] = F[SW + i];
      F[(SH - 1) * SW + i] = F[(SH - 2) * SW + i];
    }
  }
  function sources() {
    var i,
      j,
      c = 0;
    for (j = 0; j < SH; j++)
      for (i = 0; i < SW; i++, c++) {
        var x = X0 + ((i + 0.5) / SW) * RX,
          z = ZB + ((j + 0.5) / SH) * RZ;
        srcP[c] = ss(0.42, 0.66, atP(x, z));
        srcS[c] = ss(0.35, 0.8, pad[c]);
      }
  }
  function initWater() {
    var i,
      j,
      c = 0;
    for (j = 0; j < SH; j++)
      for (i = 0; i < SW; i++, c++) {
        var x = X0 + ((i + 0.5) / SW) * RX,
          z = ZB + ((j + 0.5) / SH) * RZ;
        Kp[c] = 0.35 + 1.5 * noise(x * 0.05, z * 0.05 + 3);
        Ks[c] = 0.25 + 1.8 * noise(x * 0.042 + 20, z * 0.042);
        var ca = cos(-RUG.a),
          sa = sin(-RUG.a),
          dx = x - RUG.x,
          dz = z - RUG.z,
          lx = dx * ca + dz * sa,
          lz = -dx * sa + dz * ca;
        rugM[c] = abs(lx) < RUG.w / 2 + 2 && abs(lz) < RUG.d / 2 + 2 ? 1 : 0;
      }
    fillP();
    sources();
    for (i = 0; i < 620; i++) {
      soak(pad, Kp, srcP, 0.25);
      if (i % 60 === 0) sources();
      if (i > 60) soak(sub, Ks, srcS, 0.2);
      if (i > 60) soak(sub, Ks, srcS, 0.2);
    }
    for (c = 0; c < rug.length; c++) srcS[c] = srcP[c] * rugM[c];
    for (i = 0; i < 240; i++) soak(rug, rugM, srcS, 0.3);
    pad0 = pad.slice();
    sub0 = sub.slice();
    rug0 = rug.slice();
    packW();
  }
  function packW() {
    for (var c = 0, o = 0; c < pad.length; c++) {
      Wf[o++] = rug[c];
      Wf[o++] = pad0[c] + (1 - pad0[c]) * padX[c];
      Wf[o++] = sub0[c] + (1 - sub0[c]) * subX[c];
      Wf[o++] = 1;
    }
  }
  // пролитое считается отдельно: расплывается от своего пятна и медленно сохнет
  var padX = new Float32Array(SW * SH),
    subX = new Float32Array(SW * SH),
    srcU = new Float32Array(SW * SH);
  function sourcesX() {
    srcU.fill(0);
    for (var n = BASE.length; n < blobs.length; n++) {
      var b = blobs[n],
        j,
        i,
        c = 0,
        k = 1 / (b.r * b.r * 0.8);
      for (j = 0; j < SH; j++)
        for (i = 0; i < SW; i++, c++) {
          var dx = X0 + ((i + 0.5) / SW) * RX - b.x,
            dz = ZB + ((j + 0.5) / SH) * RZ - b.z;
          srcU[c] = min(1, srcU[c] + exp(-(dx * dx + dz * dz) * k));
        }
    }
    for (c = 0; c < srcU.length; c++) srcS[c] = ss(0.25, 0.8, padX[c]);
  }

  // ───────── ресурсы видеокарты ─────────
  var R = {},
    G = { W: 0, H: 0 },
    parts = null,
    live = false;
  function tex(w, h, inf, fmt, type, data, filt, wrap) {
    var t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, inf, w, h, 0, fmt, type, data || null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filt);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filt);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap || gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap || gl.CLAMP_TO_EDGE);
    return t;
  }
  function fbo(col, dep, layer) {
    var f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    if (col) {
      if (layer != null) gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, col, 0, layer);
      else gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, col, 0);
    } else {
      gl.drawBuffers([gl.NONE]);
      gl.readBuffer(gl.NONE);
    }
    if (dep) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, dep, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return f;
  }
  var SM = 2048,
    TB = 1024;
  function init() {
    return [
      function () {
        R.mat = [];
        R.low = [];
        for (var m = 0; m < 10; m++) {
          R.mat[m] = prog(VS, FS(m, false));
          if (m !== 1 && m !== 2 && m !== 4 && m !== 9) R.low[m] = prog(VS, FS(m, true));
        }
        R.dep = prog(VS, FS0);
        R.bake = prog(VQ, FS_BAKE);
        R.ao = prog(VQ, FS_AO);
        R.bl = prog(VQ, FS_BL);
        R.bg = prog(VQ, FS_BG);
        R.drop = prog(VS, FS_DROP);
        R.qv = gl.createVertexArray();
      },
      function () {
        R.arr = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, R.arr);
        gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 11, gl.RGBA8, TB, TB, 6);
        R.sh = tex(SM, SM, gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null, gl.NEAREST);
        R.fsh = fbo(null, R.sh);
        R.tp = tex(PW, PH, gl.R16F, gl.RED, gl.FLOAT, null, gl.LINEAR);
        R.tw = tex(SW, SH, gl.RGBA16F, gl.RGBA, gl.FLOAT, null, gl.LINEAR);
        R.ball = new Geo()
          .lathe(
            [0, 0, 0],
            (function () {
              var a = [],
                i;
              for (i = 0; i <= 14; i++) {
                var t = -PI / 2 + (PI * i) / 14;
                a.push([max(0.001, cos(t)), sin(t)]);
              }
              return a;
            })(),
            20,
          )
          .mesh();
        parts = build();
      },
      initWater,
    ];
  }
  function ready() {
    var ps = R.mat.concat(R.low.filter(Boolean), [R.dep, R.bake, R.ao, R.bl, R.bg, R.drop]);
    for (var i = 0; i < ps.length; i++) if (!ps[i].ok()) return false;
    return true;
  }
  function bake() {
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.useProgram(R.bake.p);
    gl.bindVertexArray(R.qv);
    gl.viewport(0, 0, TB, TB);
    for (var k = 0; k < 6; k++) {
      var f = fbo(R.arr, null, k);
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.uniform1i(R.bake.u('uK'), k);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.deleteFramebuffer(f);
    }
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, R.arr);
    gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT);
    if (aniso)
      gl.texParameterf(
        gl.TEXTURE_2D_ARRAY,
        aniso.TEXTURE_MAX_ANISOTROPY_EXT,
        min(8, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)),
      );
  }
  function targets() {
    for (var s = 0; s < 6; s++) {
      gl.activeTexture(gl.TEXTURE0 + s);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
    ['td', 'ta', 'tb', 'tr', 'trd'].forEach(function (k) {
      if (R[k]) gl.deleteTexture(R[k]);
    });
    ['fd', 'fa', 'fb', 'fr'].forEach(function (k) {
      if (R[k]) gl.deleteFramebuffer(R[k]);
    });
    var w = cv.width,
      h = cv.height,
      w2 = Math.ceil(w / 2),
      h2 = Math.ceil(h / 2);
    G.w2 = w2;
    G.h2 = h2;
    R.td = tex(w2, h2, gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null, gl.NEAREST);
    R.fd = fbo(null, R.td);
    R.ta = tex(w2, h2, gl.RG16F, gl.RG, gl.HALF_FLOAT, null, gl.NEAREST);
    R.fa = fbo(R.ta);
    R.tb = tex(w2, h2, gl.RG16F, gl.RG, gl.HALF_FLOAT, null, gl.NEAREST);
    R.fb = fbo(R.tb);
    R.tr = tex(w2, h2, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, null, gl.LINEAR);
    R.trd = tex(w2, h2, gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null, gl.NEAREST);
    R.fr = fbo(R.tr, R.trd);
  }

  // ───────── камера и расхождение слоёв ─────────
  function mul(a, b) {
    var o = new Float32Array(16),
      i,
      j;
    for (i = 0; i < 4; i++)
      for (j = 0; j < 4; j++)
        o[j * 4 + i] =
          a[i] * b[j * 4] + a[i + 4] * b[j * 4 + 1] + a[i + 8] * b[j * 4 + 2] + a[i + 12] * b[j * 4 + 3];
    return o;
  }
  function inv(m) {
    var r = [],
      i,
      j,
      k,
      a = [];
    for (i = 0; i < 4; i++) {
      a[i] = [];
      for (j = 0; j < 4; j++) {
        a[i][j] = m[j * 4 + i];
        a[i][j + 4] = i === j ? 1 : 0;
      }
    }
    for (i = 0; i < 4; i++) {
      k = i;
      for (j = i + 1; j < 4; j++) if (abs(a[j][i]) > abs(a[k][i])) k = j;
      var t = a[i];
      a[i] = a[k];
      a[k] = t;
      t = a[i][i];
      for (j = 0; j < 8; j++) a[i][j] /= t;
      for (k = 0; k < 4; k++)
        if (k !== i) {
          t = a[k][i];
          for (j = 0; j < 8; j++) a[k][j] -= t * a[i][j];
        }
    }
    for (i = 0; i < 4; i++) for (j = 0; j < 4; j++) r[j * 4 + i] = a[i][j + 4];
    return new Float32Array(r);
  }
  function look(e, t) {
    var z = [e[0] - t[0], e[1] - t[1], e[2] - t[2]],
      l = hyp(z[0], z[1], z[2]);
    z = [z[0] / l, z[1] / l, z[2] / l];
    var x = [z[2], 0, -z[0]];
    l = hyp(x[0], x[2]);
    x = [x[0] / l, 0, x[2] / l];
    var y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
    return new Float32Array([
      x[0],
      y[0],
      z[0],
      0,
      x[1],
      y[1],
      z[1],
      0,
      x[2],
      y[2],
      z[2],
      0,
      -(x[0] * e[0] + x[1] * e[1] + x[2] * e[2]),
      -(y[0] * e[0] + y[1] * e[1] + y[2] * e[2]),
      -(z[0] * e[0] + z[1] * e[1] + z[2] * e[2]),
      1,
    ]);
  }
  var LK = [-0.505, 0.64, 0.579],
    FOV = 0.42;
  // кадры: угол, наклон, точка взгляда, масштаб (доля от G.k)
  var SHOTS = [
      [34, 26],
      [38, 22],
      [17, 14],
      [35, 27],
    ],
    FIT = [
      ['floor', 'joist', 'dry', 'cab'],
      ['floor', 'joist', 'dry', 'cab'],
      ['floor', 'sub', 'dry', 'cab', 'frame'],
      ['floor', 'joist', 'dry', 'cab'],
    ];
  var S = {
    s: 0,
    sv: 0,
    st: 0,
    az: 0,
    azv: 0,
    azt: 0,
    el: 0,
    elv: 0,
    elt: 0,
    drag: 0,
    dragv: 0,
    hot: {},
    t: 0,
    seen: false,
    wall: 0,
    wallt: 0,
    imp: [],
    drops: [],
    spilled: 0,
    near: false,
  };
  var OFF = {},
    E = { f: 0, w: 0, c: 0 };
  function apart(s) {
    E.f = ss(0.04, 0.96, s);
    E.w = ss(1.06, 1.94, s);
    E.c = ss(2.06, 2.94, s);
    var ef = E.f * (1 - 0.34 * E.w - 0.14 * E.c),
      h = S.hot,
      ew = E.w * (1 - 0.55 * E.c);
    function H(n) {
      return h[n] ? h[n].x : 0;
    }
    OFF.floor = [0, 0, 0];
    OFF.pad = [0, -36 * ef, 0];
    OFF.sub = [0, -76 * ef, 0];
    OFF.joist = [0, -122 * ef, 0];
    OFF.dry = [0, 0, 0];
    OFF.ins = [58 * ew, 0, -34 * ew];
    OFF.frame = [112 * ew, 0, -72 * ew];
    OFF.cab = [0, 30 * E.c, 0];
    OFF.stool = [0, 40 * E.c, 0];
    OFF.rug = [0, 24 * E.c, 0];
    OFF.pad[2] += H('pad') * 7 * ef;
    OFF.sub[2] += H('sub') * 7 * ef;
    OFF.joist[2] += H('joist') * 7 * ef;
    OFF.ins[0] += H('ins') * 7 * E.w;
    OFF.frame[0] += H('frame') * 7 * E.w;
    ['cab', 'stool', 'rug'].forEach(function (n) {
      OFF[n][1] += H(n) * 5 * E.c;
    });
    return ef;
  }
  // каждый кадр сам вписывается в свободную часть экрана
  function fit() {
    var hot = S.hot;
    S.hot = {};
    SHOTS.forEach(function (q, i) {
      apart(i);
      var az = (q[0] * PI) / 180,
        el = (q[1] * PI) / 180,
        r = [cos(az), 0, -sin(az)],
        u = [-sin(el) * sin(az), cos(el), -sin(el) * cos(az)],
        a = [1e9, 1e9],
        b = [-1e9, -1e9];
      FIT[i].forEach(function (n) {
        var B = BOXES[n],
          o = OFF[n],
          c,
          k;
        for (c = 0; c < 8; c++) {
          var p = [B[c & 1 ? 3 : 0] + o[0], B[c & 2 ? 4 : 1] + o[1], B[c & 4 ? 5 : 2] + o[2]],
            v = [p[0] * r[0] + p[2] * r[2], p[0] * u[0] + p[1] * u[1] + p[2] * u[2]];
          for (k = 0; k < 2; k++) {
            a[k] = min(a[k], v[k]);
            b[k] = max(b[k], v[k]);
          }
        }
      });
      if (i === 2) b[0] -= 44;
      var m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      q[2] = r[0] * m[0] + u[0] * m[1];
      q[3] = u[1] * m[1];
      q[4] = r[2] * m[0] + u[2] * m[1];
      q[5] = min(G.aw / (b[0] - a[0]), G.ah / (b[1] - a[1]));
      q.r = r;
      q.u = u;
    });
    SHOTS.forEach(function (q, i) {
      var r = q.r,
        u = q.u,
        lab = i === 1 && G.two ? 44 : 0,
        cx = G.cx + lab / 2;
      // перспектива увеличивает ближние углы: уточняем по настоящей проекции
      var keep = [S.s, S.az, S.el, S.drag, S.in_];
      S.s = i;
      S.az = S.el = S.drag = 0;
      S.in_ = 1;
      for (var it = 0; it < 4; it++) {
        pose();
        var x0 = 1e9,
          x1 = -1e9,
          y0 = 1e9,
          y1 = -1e9;
        FIT[i].forEach(function (n) {
          var B = BOXES[n],
            o = OFF[n];
          for (var c = 0; c < 8; c++) {
            var v = screen([B[c & 1 ? 3 : 0] + o[0], B[c & 2 ? 4 : 1] + o[1], B[c & 4 ? 5 : 2] + o[2]]);
            x0 = min(x0, v[0]);
            x1 = max(x1, v[0]);
            y0 = min(y0, v[1]);
            y1 = max(y1, v[1]);
          }
        });
        if (i === 2) x1 -= 44 * q[5];
        var dx = ((x0 + x1) / 2 - cx) / q[5],
          dy = -((y0 + y1) / 2 - G.cy) / q[5];
        q[2] += r[0] * dx + u[0] * dy;
        q[3] += u[1] * dy;
        q[4] += r[2] * dx + u[2] * dy;
        q[5] *= min((G.aw - lab) / (x1 - x0), G.ah / (y1 - y0));
      }
      S.s = keep[0];
      S.az = keep[1];
      S.el = keep[2];
      S.drag = keep[3];
      S.in_ = keep[4];
    });
    S.hot = hot;
  }
  function pose() {
    var s = S.s,
      i = min(2, floor(s)),
      f = ss(0, 1, s - i),
      a = SHOTS[i],
      b = SHOTS[i + 1],
      q = [],
      k,
      ef = apart(s);
    for (k = 0; k < 6; k++) q[k] = lerp(a[k], b[k], f);
    G.az = clamp(q[0] + S.az * 6 + ((S.q || 0) - 0.5) * 7 + S.drag - (1 - S.in_) * 16, -52, 84);
    var az = (G.az * PI) / 180,
      el = (clamp(q[1] + S.el * 4 + (1 - S.in_) * 9, 6, 60) * PI) / 180,
      tan = Math.tan(FOV / 2),
      kk = q[5],
      D = G.H / (2 * tan * kk),
      t = [q[2], q[3], q[4]],
      e = [t[0] + sin(az) * cos(el) * D, t[1] + sin(el) * D, t[2] + cos(az) * cos(el) * D];
    var p0 = G.H / G.W / tan,
      p1 = 1 / tan,
      sx = -((2 * G.cx) / G.W - 1),
      sy = (2 * G.cy) / G.H - 1,
      n = max(60, D - 420),
      fr = D + 620,
      P = new Float32Array([
        p0,
        0,
        0,
        0,
        0,
        p1,
        0,
        0,
        sx,
        sy,
        (fr + n) / (n - fr),
        -1,
        0,
        0,
        (2 * fr * n) / (n - fr),
        0,
      ]);
    G.eye = e;
    G.V = look(e, t);
    G.VP = mul(P, G.V);
    G.IV = inv(G.VP);
    G.pj = [p0, p1, sx, sy];
    G.nf = [n, fr];
    G.D = D;
    G.px = kk;
    // свет: направленная карта теней вокруг модели
    var c = [10, -30, -10],
      r = 285,
      le = [c[0] + LK[0] * 600, c[1] + LK[1] * 600, c[2] + LK[2] * 600],
      lv = look(le, c);
    G.L = mul(
      new Float32Array([1 / r, 0, 0, 0, 0, 1 / r, 0, 0, 0, 0, -1 / 700, 0, 0, 0, -950 / 700 + 0, 1]),
      lv,
    );
    G.ground = YJ - JH - 122 * ef - 34;
  }
  function M(o) {
    return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, o[0], o[1], o[2], 1]);
  }
  function screen(p) {
    var m = G.VP,
      w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15],
      x = (m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]) / w,
      y = (m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]) / w;
    return [(x * 0.5 + 0.5) * G.W, (0.5 - y * 0.5) * G.H];
  }
  function ray(x, y) {
    var a = (x / G.W) * 2 - 1,
      b = 1 - (y / G.H) * 2,
      m = G.IV,
      w = m[3] * a + m[7] * b + m[11] + m[15],
      p = [
        (m[0] * a + m[4] * b + m[8] + m[12]) / w,
        (m[1] * a + m[5] * b + m[9] + m[13]) / w,
        (m[2] * a + m[6] * b + m[10] + m[14]) / w,
      ],
      e = G.eye,
      d = [p[0] - e[0], p[1] - e[1], p[2] - e[2]],
      l = hyp(d[0], d[1], d[2]);
    return [d[0] / l, d[1] / l, d[2] / l];
  }
  var BOXES = {
    floor: [X0, -TF, Z0, X1, 0, Z1],
    pad: [X0, YP - TP, ZB, X1, YP, Z1],
    sub: [X0, YS - TS, ZB, X1, YS, Z1],
    joist: [X0, YJ - JH, ZB, X1, YJ, Z1],
    dry: [X0, -1, Z0 - 1.3, X1, HW - 1, Z0],
    ins: [X0, -1, ZB, X1, HW - 1, Z0 - 1.3],
    frame: [X0, -1, ZB, X1, HW - 1, Z0 - 1.3],
    cab: [CAB.x - CAB.w / 2 - 2.5, 0, CAB.z0, CAB.x + CAB.w / 2 + 2.5, 90, CAB.z1 + 3],
    stool: [STOOL.x - 17, 0, STOOL.z - 17, STOOL.x + 17, 62, STOOL.z + 17],
    rug: [RUG.x - 60, 0, RUG.z - 37, RUG.x + 60, 1.4, RUG.z + 37],
  };
  function pick(x, y) {
    var d = ray(x, y),
      e = G.eye,
      best = 1e9,
      hit = null,
      n,
      k;
    for (n in BOXES) {
      var b = BOXES[n],
        o = OFF[n],
        t0 = -1e9,
        t1 = 1e9;
      for (k = 0; k < 3; k++) {
        var a = (b[k] + o[k] - e[k]) / d[k],
          c = (b[k + 3] + o[k] - e[k]) / d[k];
        if (a > c) {
          var q = a;
          a = c;
          c = q;
        }
        t0 = max(t0, a);
        t1 = min(t1, c);
      }
      if (t0 <= t1 && t0 > 0 && t0 < best) {
        best = t0;
        hit = n;
      }
    }
    return hit ? { n: hit, p: [e[0] + d[0] * best, e[1] + d[1] * best, e[2] + d[2] * best] } : null;
  }

  // ───────── кадр ─────────
  function unit(k, t, a) {
    gl.activeTexture(gl.TEXTURE0 + k);
    gl.bindTexture(a ? gl.TEXTURE_2D_ARRAY : gl.TEXTURE_2D, t);
  }
  function geom(p, sel, mir) {
    parts.forEach(function (q) {
      if (sel && !sel(q)) return;
      gl.uniformMatrix4fv(p.u('uM'), false, M(OFF[q.g]));
      gl.uniform1f(p.u('uCurl'), q.m === 9 ? S.curl : 0);
      gl.bindVertexArray(q.mesh.v);
      gl.drawElements(gl.TRIANGLES, q.mesh.n, gl.UNSIGNED_INT, 0);
    });
  }
  function shade(set, sel, mir) {
    var last = null,
      hits = new Float32Array(24);
    S.imp.forEach(function (h, i) {
      hits.set([h.x, h.z, S.t - h.t, h.a], i * 4);
    });
    parts.forEach(function (q) {
      if (sel && !sel(q)) return;
      var p = set[q.m];
      if (p !== last) {
        gl.useProgram(p.p);
        last = p;
        gl.uniformMatrix4fv(p.u('uVP'), false, G.VP);
        gl.uniformMatrix4fv(p.u('uL'), false, G.L);
        gl.uniform3fv(p.u('uEye'), G.eye);
        gl.uniform1f(p.u('uMir'), mir ? 1 : 0);
        gl.uniform2f(p.u('uRes'), cv.width, cv.height);
        gl.uniform1i(p.u('uSh'), 0);
        gl.uniform1i(p.u('uP'), 1);
        gl.uniform1i(p.u('uW'), 2);
        gl.uniform1i(p.u('uAO'), 3);
        gl.uniform1i(p.u('uR'), 4);
        gl.uniform1i(p.u('uT'), 6);
        gl.uniform1f(p.u('uWall'), S.wall);
        if (q.m === 0) gl.uniform4fv(p.u('uHit[0]'), hits);
      }
      gl.uniform3fv(p.u('uC'), q.c);
      gl.uniform1f(p.u('uRo'), q.ro);
      gl.uniform1f(p.u('uGlow'), q.glow);
      gl.uniform1f(p.u('uCurl'), q.m === 9 ? S.curl : 0);
      gl.uniformMatrix4fv(p.u('uM'), false, M(OFF[q.g]));
      gl.bindVertexArray(q.mesh.v);
      gl.drawElements(gl.TRIANGLES, q.mesh.n, gl.UNSIGNED_INT, 0);
    });
  }
  var ABOVE = { cab: 1, dry: 1, stool: 1, rug: 1 };
  function draw() {
    var p;
    pose();
    S.curl = E.f * 1.0;
    unit(1, R.tp);
    if (S.pd) {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, PW, PH, gl.RED, gl.FLOAT, Pf);
      S.pd = false;
    }
    unit(2, R.tw);
    if (S.wd) {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SW, SH, gl.RGBA, gl.FLOAT, Wf);
      S.wd = false;
    }
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.enable(gl.CULL_FACE);
    gl.frontFace(gl.CCW);
    // тени: свет стоит на месте, поэтому карта теней нужна новая, только когда сдвинулись сами предметы
    var k1 =
        S.curl.toFixed(3) +
        ' ' +
        Object.keys(OFF)
          .map(function (n) {
            return OFF[n].map(function (x) {
              return x.toFixed(2);
            });
          })
          .join(),
      k2 =
        k1 +
        ' ' +
        G.w2 +
        'x' +
        G.h2 +
        ' ' +
        Array.prototype.map
          .call(G.VP, function (x) {
            return x.toFixed(4);
          })
          .join();
    p = R.dep;
    gl.useProgram(p.p);
    if (k1 !== S.k1) {
      S.k1 = k1;
      gl.bindFramebuffer(gl.FRAMEBUFFER, R.fsh);
      gl.viewport(0, 0, SM, SM);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.disable(gl.CULL_FACE);
      gl.uniformMatrix4fv(p.u('uVP'), false, G.L);
      gl.uniform1f(p.u('uMir'), 0);
      geom(p);
      gl.enable(gl.CULL_FACE);
    }
    // глубина и затенение: то же самое, но ещё и камера
    if (k2 !== S.k2) {
      S.k2 = k2;
      gl.uniform1f(p.u('uMir'), 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, R.fd);
      gl.viewport(0, 0, G.w2, G.h2);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.uniformMatrix4fv(p.u('uVP'), false, G.VP);
      geom(p);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.CULL_FACE);
      gl.bindVertexArray(R.qv);
      gl.bindFramebuffer(gl.FRAMEBUFFER, R.fa);
      p = R.ao;
      gl.useProgram(p.p);
      unit(5, R.td);
      gl.uniform1i(p.u('uD'), 5);
      gl.uniform4fv(p.u('uPj'), G.pj);
      gl.uniform2fv(p.u('uNF'), G.nf);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, R.fb);
      p = R.bl;
      gl.useProgram(p.p);
      unit(5, R.ta);
      gl.uniform1i(p.u('uA'), 5);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.enable(gl.DEPTH_TEST);
      gl.enable(gl.CULL_FACE);
    }
    // отражение в луже
    unit(0, R.sh);
    unit(3, R.tb);
    unit(4, null);
    unit(6, R.arr, true);
    gl.bindFramebuffer(gl.FRAMEBUFFER, R.fr);
    gl.viewport(0, 0, G.w2, G.h2);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.frontFace(gl.CW);
    shade(
      R.low,
      function (q) {
        return ABOVE[q.g];
      },
      true,
    );
    gl.frontFace(gl.CCW);
    // сцена
    unit(4, R.tr);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, cv.width, cv.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    shade(R.mat, null, false);
    gl.bindVertexArray(R.qv);
    gl.disable(gl.CULL_FACE);
    gl.depthFunc(gl.LEQUAL);
    p = R.bg;
    gl.useProgram(p.p);
    gl.uniform1i(p.u('uSh'), 0);
    gl.uniformMatrix4fv(p.u('uL'), false, G.L);
    gl.uniformMatrix4fv(p.u('uIV'), false, G.IV);
    gl.uniform3fv(p.u('uEye'), G.eye);
    gl.uniform3fv(p.u('uDeep'), G.deep);
    gl.uniform4f(p.u('uPl'), G.cx / G.W, 1 - G.cy / G.H, G.ground, 1);
    gl.uniform2f(p.u('uRes'), G.W, G.H);
    gl.uniform1f(p.u('uTop'), G.two ? 0 : 1);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.depthFunc(gl.LESS);
    if (S.drops.length) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.enable(gl.CULL_FACE);
      p = R.drop;
      gl.useProgram(p.p);
      gl.uniformMatrix4fv(p.u('uVP'), false, G.VP);
      gl.uniform1f(p.u('uMir'), 0);
      gl.uniform1f(p.u('uCurl'), 0);
      gl.uniform3fv(p.u('uEye'), G.eye);
      gl.bindVertexArray(R.ball.v);
      S.drops.forEach(function (d) {
        var sy = d.r * d.sy,
          sx = d.r / sqrt(max(0.3, d.sy));
        gl.uniform1f(p.u('uA'), d.al == null ? 1 : d.al);
        gl.uniformMatrix4fv(
          p.u('uM'),
          false,
          new Float32Array([sx, 0, 0, 0, 0, sy, 0, 0, 0, 0, sx, 0, d.x, d.y, d.z, 1]),
        );
        gl.drawElements(gl.TRIANGLES, R.ball.n, gl.UNSIGNED_INT, 0);
      });
      gl.disable(gl.BLEND);
    }
    gl.bindVertexArray(null);
    labels();
  }

  // ───────── подписи слоёв ─────────
  var LB = [
    ['floor', 'Finished floor', 'f'],
    ['pad', 'Underlayment', 'f'],
    ['sub', 'Subfloor', 'f'],
    ['joist', 'Joists', 'f'],
    ['dry', 'Drywall', 'w'],
    ['ins', 'Insulation', 'w'],
    ['frame', 'Framing', 'w'],
  ].map(function (l) {
    var e = document.createElement('span');
    e.className = 'under__lb under__lb--' + l[2];
    e.textContent = l[1];
    e.setAttribute('aria-hidden', 'true');
    box.appendChild(e);
    return { g: l[0], k: l[2], e: e, y: { floor: -TF / 2, pad: YP, sub: YS - 1, joist: YJ - JH / 2 }[l[0]] };
  });
  function labels() {
    var lim = G.W;
    LB.slice()
      .reverse()
      .forEach(function (l) {
        var o = OFF[l.g],
          a =
            l.k === 'f'
              ? ss(0.45, 0.95, S.s) * (1 - ss(1.1, 1.6, S.s))
              : ss(1.5, 1.95, S.s) * (1 - ss(2.1, 2.6, S.s)),
          p;
        if (a < 0.01) {
          if (l.a) {
            l.e.style.opacity = 0;
            l.a = 0;
          }
          return;
        }
        l.a = a;
        p =
          l.k === 'f'
            ? screen([X0 + o[0], l.y + o[1], lerp(l.g === 'floor' ? Z0 : ZB, Z1, ss(-9, 9, G.az)) + o[2]])
            : screen([
                (l.g === 'dry' ? X0 + 34 : X1 - 21) + o[0],
                HW + o[1],
                Z0 - (l.g === 'dry' ? 0 : 5) + o[2],
              ]);
        if (l.k === 'w') {
          l.w = l.w || l.e.offsetWidth;
          p[0] = min(p[0], lim - l.w / 2 - 14);
          lim = p[0] - l.w / 2 - 4;
        }
        l.e.style.opacity = (a * (S.hotN && S.hotN !== l.g ? 0.6 : 1)).toFixed(3);
        l.e.style.transform =
          'translate(' +
          p[0].toFixed(1) +
          'px,' +
          p[1].toFixed(1) +
          'px) ' +
          (l.k === 'f' ? 'translate(calc(-100% - 14px),-50%)' : 'translate(-50%,calc(-100% - 10px))');
      });
  }
  // ───────── раскладка ─────────
  var col = sheet.firstElementChild,
    mark = document.createElement('i'),
    spillBtn = document.createElement('button'),
    QS = [0.29, 0.57, 0.93];
  function layout() {
    var two = window.matchMedia('(min-width: 901px)').matches;
    if (G.two !== two) {
      G.two = two;
      (two || calm ? col : box).appendChild(list);
      (calm ? col : box).appendChild(hint);
      items.forEach(function (it) {
        it.style.opacity = it.style.transform = '';
      });
    }
    var W = box.clientWidth,
      H = box.clientHeight;
    if (!W || !H) return false;
    var d = min(window.devicePixelRatio || 1, 2, sqrt(3e6 / (W * H))) * Q.k,
      w = Math.round(W * d),
      h = Math.round(H * d);
    if (cv.width !== w || cv.height !== h) {
      cv.width = w;
      cv.height = h;
      targets();
    }
    G.W = W;
    G.H = H;
    if (two) {
      var c = col.getBoundingClientRect(),
        x0 = c.right - box.getBoundingClientRect().left + 34;
      G.aw = W - x0 - max(18, W * 0.035) - 70;
      G.ah = min(H, window.innerHeight) - 74 - 60;
      G.cx = x0 + 70 + G.aw / 2;
      G.cy = 74 + 26 + G.ah / 2;
    } else {
      var low = calm ? 24 : H - list.getBoundingClientRect().top + box.getBoundingClientRect().top + 14;
      if (!calm) {
        var m = 0;
        items.forEach(function (it) {
          m = max(m, it.scrollHeight);
        });
        low = m + 58 + 12 + 40;
      }
      G.aw = W - 30;
      G.ah = max(170, H - 78 - low);
      G.cx = W * 0.5;
      G.cy = 78 + G.ah / 2;
    }
    var bg = (getComputedStyle(sheet).backgroundColor.match(/[\d.]+/g) || [8, 35, 56]).map(Number);
    G.deep = [bg[0] / 255, bg[1] / 255, bg[2] / 255];
    fit();
    return true;
  }
  // прокрутка: текст едет сам, сцена стоит и разбирается под тот пункт, что дошёл до середины экрана
  function anchors(top, vh) {
    if (!G.two) {
      QS = [0.24, 0.57, 0.9];
      return;
    }
    QS = items.map(function (it) {
      var r = it.getBoundingClientRect();
      return clamp((r.top + r.height / 2 - top - vh * 0.5) / max(1, S.tail), 0.02, 0.98);
    });
  }
  function stage(q) {
    if (q <= QS[0]) return clamp((q / QS[0] - 0.34) / 0.5, 0, 1);
    for (var i = 0; i < 2; i++)
      if (q <= QS[i + 1]) return i + 1 + clamp(((q - QS[i]) / (QS[i + 1] - QS[i]) - 0.26) / 0.5, 0, 1);
    return 3;
  }
  var cur = -2;
  function scrolled() {
    var r = mark.getBoundingClientRect(),
      vh = window.innerHeight;
    S.tail = (G.two ? sec : sheet).getBoundingClientRect().bottom - r.top - box.offsetHeight;
    S.enter = clamp(1 - r.top / vh, 0, 1);
    if (calm) {
      S.st = S.s = S.pick == null ? 2 : S.pick + 1;
      return;
    }
    anchors(r.top, vh);
    var q = (S.q = clamp(-r.top / max(1, S.tail), 0, 1)),
      st = stage(q);
    if (abs(st - S.keep) > 0.25) {
      S.dragt = 0;
      S.keep = st;
    }
    S.st = st;
    var c = q > (QS[1] + QS[2]) / 2 ? 2 : q > (QS[0] + QS[1]) / 2 ? 1 : !G.two || q > QS[0] * 0.42 ? 0 : -1;
    if (c !== cur) {
      cur = c;
      items.forEach(function (it, i) {
        it.classList.toggle('is-cur', i === c);
        it.classList.toggle('is-past', i < c);
      });
    }
    // телефон: текст под сценой идёт за пальцем, у середины замедляется, чтобы успеть прочитать
    if (!G.two)
      items.forEach(function (it, i) {
        var u = (QS[i] - q) / 0.33;
        if (!i) u = min(u, 0.19);
        if (i === 2) u = max(u, -0.19);
        it.style.transform =
          'translate3d(0,' + (vh * 0.72 * (0.05 * u + 1.25 * u * u * u)).toFixed(1) + 'px,0)';
        it.style.opacity = (1 - ss(0.35, 0.49, abs(u))).toFixed(3);
      });
  }
  function goTo(i) {
    var y = window.scrollY + mark.getBoundingClientRect().top + S.tail * QS[i];
    window.scrollTo({ top: y, behavior: calm ? 'auto' : 'smooth' });
  }

  // ───────── вода падает, растекается и уходит вниз ─────────
  var GV = 620,
    busy = 0;
  S.keep = 0;
  S.dragt = 0;
  S.enter = 1;
  S.next = 0.6;
  S.px = null;
  function spill(x, z, n) {
    for (var i = 0; i < (n || 5); i++)
      S.drops.push({
        x: x + (rnd() - 0.5) * 2.2,
        z: z + (rnd() - 0.5) * 2.2,
        y: 58 + i * 8 + rnd() * 3,
        v: -40,
        r: 1.15 + rnd() * 0.85,
        sy: 1.15,
        k: 'pour',
        to: 0,
      });
    S.spilled++;
  }
  function land(d) {
    S.imp.push({ x: d.x, z: d.z, t: S.t, a: 0.1 + d.r * 0.05 });
    if (S.imp.length > 6) S.imp.shift();
    var ca = cos(-RUG.a),
      sa = sin(-RUG.a),
      dx = d.x - RUG.x,
      dz = d.z - RUG.z,
      onRug = abs(dx * ca + dz * sa) < RUG.w / 2 && abs(-dx * sa + dz * ca) < RUG.d / 2,
      i,
      j;
    if (onRug && E.c < 0.4) {
      for (j = 0; j < SH; j++)
        for (i = 0; i < SW; i++) {
          var ex = X0 + ((i + 0.5) / SW) * RX - d.x,
            ez = ZB + ((j + 0.5) / SH) * RZ - d.z,
            c = j * SW + i;
          rug[c] = min(1, rug[c] + rugM[c] * 0.55 * exp(-(ex * ex + ez * ez) / 34));
        }
    } else {
      var b = null;
      blobs.forEach(function (o) {
        if (!o.base && hyp(o.x - d.x, o.z - d.z) < o.r * 0.7 + 3) b = b || o;
      });
      if (b) {
        b.rt = min(23, sqrt(b.rt * b.rt + 34 * d.r));
        b.t = S.t;
        b.x += (d.x - b.x) * 0.12;
        b.z += (d.z - b.z) * 0.12;
      } else {
        if (blobs.length > 26) blobs.splice(BASE.length, 1);
        blobs.push({ x: d.x, z: d.z, r: 2.6, rt: 6.5, rv: 0, a: 1, t: S.t });
      }
      S.pw = true;
    }
    for (i = 0; i < 4; i++) {
      var a = rnd() * 6.283,
        v = 34 + rnd() * 62;
      S.drops.push({
        x: d.x + cos(a) * 1.4,
        z: d.z + sin(a) * 1.4,
        y: 0.4,
        vx: cos(a) * v,
        vz: sin(a) * v,
        v: 70 + rnd() * 95,
        r: 0.2 + rnd() * 0.34,
        sy: 1,
        k: 'bit',
        to: 0,
      });
    }
    if (d.z < -60) S.wallt = min(1, S.wallt + 0.12);
    busy = S.t + 30;
  }
  var GAP = [
    ['floor', -TF, 'pad', YP, pad],
    ['pad', YP - TP, 'sub', YS, sub],
    ['sub', YS - TS, 'ground', 0, sub],
  ];
  function seep() {
    var g = GAP[floor(rnd() * 3)],
      i,
      x,
      z;
    for (i = 0; i < 14; i++) {
      x = -100 + rnd() * 205;
      z = 6 + rnd() * 98;
      if (atS(g[4], x, z) > 0.3) break;
    }
    if (i === 14) return;
    if (S.drops.length > 60) return;
    S.drops.push({
      x: x,
      z: z,
      top: g,
      r: 0.08,
      rt: 0.72 + rnd() * 0.3,
      y: 0,
      v: 0,
      sy: 1,
      k: 'hang',
      a0: S.t,
    });
  }
  function water(dt) {
    var out = [],
      was = S.drops;
    S.drops = [];
    was.forEach(function (d) {
      if (d.k === 'hang') {
        var o = OFF[d.top[0]],
          k = clamp((S.t - d.a0) / 0.75, 0, 1);
        d.r = d.rt * sqrt(k);
        d.sy = 1 + 0.35 * k * k;
        d.y = d.top[1] + o[1] - d.r * 0.55 * d.sy;
        d.zz = d.z;
        if (E.f < 0.35) return;
        if (k >= 1) {
          d.k = 'fall';
          d.v = 0;
        }
        out.push(d);
        return;
      }
      d.v -= GV * dt;
      d.y += d.v * dt;
      if (d.vx) {
        d.x += d.vx * dt;
        d.z += d.vz * dt;
      }
      d.sy = d.k === 'bit' ? 1 : 1 + min(0.55, abs(d.v) * 0.0016);
      if (d.k === 'fall') {
        var g = d.top[2] === 'ground' ? G.ground : d.top[3] + OFF[d.top[2]][1];
        if (d.top[2] === 'ground') d.al = clamp((d.y - g) / 26, 0, 1);
        if (d.y < g + 0.2) {
          if (d.top[2] !== 'ground')
            for (var i = 0; i < 3; i++) {
              var a = rnd() * 6.283,
                v = 16 + rnd() * 26;
              out.push({
                x: d.x,
                z: d.z,
                y: g + 0.3,
                vx: cos(a) * v,
                vz: sin(a) * v,
                v: 38 + rnd() * 34,
                r: 0.16 + rnd() * 0.18,
                k: 'bit',
                to: g,
                sy: 1,
              });
            }
          return;
        }
        out.push(d);
        return;
      }
      if (d.y <= d.to + 0.1) {
        if (d.k === 'pour') land(d);
        return;
      }
      if (d.k === 'bit' && (abs(d.x) > X1 || d.z > Z1 || d.z < Z0) && d.to === 0) d.to = -200;
      out.push(d);
    });
    S.drops = out.concat(S.drops);
    // лужа: растекается быстро, потом медленно уходит в швы
    for (var i = BASE.length; i < blobs.length; i++) {
      var b = blobs[i],
        age = S.t - b.t;
      if (age > 5) b.rt -= dt * 0.55;
      b.r += (b.rt - b.r) * (1 - exp(-dt * (b.rt > b.r ? 4.2 : 2)));
      S.pw = true;
      if (b.r < 2.2) {
        blobs.splice(i--, 1);
      }
    }
    if (S.pw) {
      fillP();
      S.pd = true;
      S.pw = false;
      busy = max(busy, S.t + 6);
    }
    if (S.t < busy) {
      S.f = (S.f || 0) + 1;
      if (S.f % 4 === 0) sourcesX();
      soak(padX, Kp, srcU, 0.09, 0.045);
      soak(subX, Ks, srcS, 0.05, 0.03);
      for (i = 0; i < pad.length; i++) {
        padX[i] *= 0.9975;
        subX[i] *= 0.9982;
        rug[i] += (rug0[i] - rug[i]) * 0.0007;
      }
      packW();
      S.wd = true;
    }
  }

  // ───────── время ─────────
  function ease(o, k, t, w, dt) {
    var v = k + 'v',
      x = o[k],
      a = (t - x) * w * w - 2 * w * o[v];
    o[v] += a * dt;
    o[k] += o[v] * dt;
  }
  function tick(dt) {
    S.t += dt;
    ease(S, 's', S.st, 7.5, dt);
    S.s = clamp(S.s, 0, 3);
    ease(S, 'az', S.azt, 5, dt);
    ease(S, 'el', S.elt, 5, dt);
    if (!S.hold) {
      S.dragt = clamp(S.dragt + S.throw_ * dt, -84, 50);
      S.throw_ *= exp(-dt * 3.4);
    }
    ease(S, 'drag', S.dragt, 13, dt);
    ease(S, 'wall', S.wallt, 1.2, dt);
    ease(S, 'in_', S.enter, 6, dt);
    ['pad', 'sub', 'joist', 'ins', 'frame', 'cab', 'stool', 'rug'].forEach(function (n) {
      var h = S.hot[n] || (S.hot[n] = { x: 0, xv: 0 });
      ease(h, 'x', S.hotN === n ? 1 : 0, 13, dt);
    });
    if (S.pour && S.t > S.pour.n) {
      var p = pick(S.pour.x, S.pour.y);
      if (p && (p.n === 'floor' || p.n === 'rug')) spill(p.p[0], p.p[2], 1);
      S.pour.n = S.t + 0.085;
    }
    if (!calm && E.f > 0.6 && S.t > S.next) {
      seep();
      S.next = S.t + 0.22 + rnd() * 0.5;
    }
    water(dt);
  }
  S.throw_ = 0;
  S.in_ = 1;
  S.in_v = 0;
  S.wallv = 0;
  S.dragv = 0;
  var raf = 0,
    last = 0,
    awake = 0;
  function loop(now) {
    raf = 0;
    if (!live) return;
    var r = box.getBoundingClientRect();
    if (r.bottom <= 0 || r.top >= window.innerHeight || document.hidden || (calm && now > awake)) {
      last = 0;
      S.off = true;
      return;
    }
    if (S.off) {
      S.off = false;
      scrolled();
      if (r.top > window.innerHeight * 0.6 || r.bottom < window.innerHeight * 0.4) {
        S.s = S.st;
        S.sv = 0;
      }
    }
    var dt = last ? min(0.05, (now - last) / 1000) : 1 / 60;
    if (last) pace(now - last);
    last = now;
    var k = dt > 0.024 ? 2 : 1,
      i;
    for (i = 0; i < k; i++) tick(dt / k);
    draw();
    raf = window.Pace.frame(loop);
  }
  // видеокарта не успевает — снижаем чёткость, а не плавность
  var Q = { k: 1, n: 0, t: 0 };
  function pace(ms) {
    if (window.Pace.low) return;
    if (ms > 90) {
      Q.n = Q.t = 0;
      return;
    }
    Q.t += ms;
    if (++Q.n < 50) return;
    var a = Q.t / Q.n;
    Q.n = Q.t = 0;
    if (a > 19.5 && Q.k > 0.6) {
      Q.k *= 0.86;
      layout();
    }
  }
  function wake() {
    awake = performance.now() + 1400;
    if (!raf && live) raf = window.Pace.frame(loop);
  }

  // ───────── руки ─────────
  function local(e) {
    var r = box.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }
  function hands() {
    var down = null;
    if (calm)
      ['pointermove', 'pointerdown', 'pointerup', 'pointerleave'].forEach(function (n) {
        box.addEventListener(n, wake);
      }); // без анимаций сцена рисуется, только пока её трогают
    box.addEventListener('pointermove', function (e) {
      var p = local(e);
      if (down && down.id === e.pointerId) {
        var dx = e.clientX - down.x,
          dy = e.clientY - down.y;
        if (!down.drag && !S.pour && hyp(dx, dy) > 7) {
          clearTimeout(down.tm);
          if (e.pointerType === 'touch' && abs(dy) > abs(dx)) {
            down = null;
            return;
          }
          down.drag = true;
          S.hold = true;
          box.classList.add('is-drag');
        }
        if (down.drag) {
          var t = performance.now(),
            v = (e.clientX - down.lx) * -0.24;
          S.dragt = clamp(S.dragt + v, -84, 50);
          S.throw_ = lerp(S.throw_, v / max(0.008, (t - down.lt) / 1000), 0.4);
          down.lx = e.clientX;
          down.lt = t;
        } else if (S.pour) {
          S.pour.x = p[0];
          S.pour.y = p[1];
        }
      }
      if (e.pointerType !== 'touch') {
        S.azt = clamp((p[0] / G.W - 0.6) * 2, -1, 1);
        S.elt = clamp((p[1] / G.H - 0.5) * 2, -1, 1);
        var h = down && down.drag ? null : pick(p[0], p[1]);
        S.hotN = h ? h.n : null;
        box.style.cursor =
          down && down.drag ? 'grabbing' : h ? (h.n === 'floor' || h.n === 'rug' ? 'pointer' : 'grab') : '';
      }
    });
    box.addEventListener('pointerdown', function (e) {
      if (e.button || (e.target.closest && e.target.closest('button,.hidden__items'))) return;
      var p = local(e);
      down = {
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        lx: e.clientX,
        lt: performance.now(),
        t: performance.now(),
      };
      S.throw_ = 0;
      if (e.pointerType !== 'touch') {
        try {
          box.setPointerCapture(e.pointerId);
        } catch (_) {}
        e.preventDefault();
        down.tm = setTimeout(function () {
          var h = pick(p[0], p[1]);
          if (down && !down.drag && h && (h.n === 'floor' || h.n === 'rug'))
            S.pour = { x: p[0], y: p[1], n: S.t };
        }, 190);
      }
    });
    function up(e) {
      if (!down || down.id !== e.pointerId) return;
      clearTimeout(down.tm);
      if (e.type === 'pointerup' && !down.drag && !S.pour) {
        var p = local(e),
          h = pick(p[0], p[1]);
        if (h && (h.n === 'floor' || h.n === 'rug')) spill(h.p[0], h.p[2], 6);
      }
      if (down.drag && performance.now() - down.lt > 80) S.throw_ = 0;
      S.pour = null;
      S.hold = false;
      down = null;
      box.classList.remove('is-drag');
    }
    box.addEventListener('pointerup', up);
    box.addEventListener('pointercancel', up);
    box.addEventListener('pointerleave', function (e) {
      if (e.pointerType === 'touch') return;
      S.azt = S.elt = 0;
      S.hotN = null;
    });
    var spots = [
        [-104, 34],
        [-70, 8],
        [-16, 86],
        [-96, 70],
        [94, -14],
        [-60, 46],
      ],
      si = 0;
    spillBtn.addEventListener('click', function () {
      var q = spots[si++ % spots.length];
      spill(q[0], q[1], 9);
    });
    items.forEach(function (it, i) {
      var b = it.querySelector('button');
      (b || it).addEventListener('click', function () {
        if (!calm) return goTo(i);
        S.pick = i;
        scrolled();
        wake();
      });
    });
  }

  // ───────── срез пола: доска, подложка, фанера — по нему страница уходит под пол ─────────
  var cut = document.createElement('canvas');
  cut.className = 'under__cut';
  cut.setAttribute('aria-hidden', 'true');
  function drawCut() {
    var W = cut.clientWidth,
      H = cut.clientHeight,
      d = min(2, window.devicePixelRatio || 1),
      c = cut.getContext('2d'),
      x,
      y,
      i,
      a,
      h1 = Math.round(H * 0.4),
      h2 = Math.round(H * 0.1),
      y2 = h1 + h2,
      h3 = H - y2;
    if (!W || !H) return;
    cut.width = W * d;
    cut.height = H * d;
    c.scale(d, d);
    seedN = 91;
    function streaks(x0, w, y0, h, n, lo, hi, al) {
      for (i = 0; i < n; i++) {
        var yy = y0 + rnd() * h,
          l = w * (0.1 + rnd() * 0.5),
          xx = x0 + rnd() * w - l * 0.3,
          t = rnd(),
          k = max(xx, x0),
          e = min(xx + l, x0 + w);
        if (e <= k) continue;
        c.fillStyle = 'rgba(' + (t < 0.5 ? lo : hi) + ',' + (al * (0.3 + rnd() * 0.7)).toFixed(3) + ')';
        c.fillRect(k, yy, e - k, 0.4 + rnd() * 0.9);
      }
    }
    x = -rnd() * 200;
    while (x < W) {
      var w = 190 + rnd() * 330,
        t = rnd(),
        g = c.createLinearGradient(0, 0, 0, h1),
        r = 176 + t * 26,
        gg = 136 + t * 22,
        bb = 92 + t * 18;
      g.addColorStop(0, 'rgb(' + [r + 34, gg + 32, bb + 28].map(Math.round) + ')');
      g.addColorStop(0.1, 'rgb(' + [r, gg, bb].map(Math.round) + ')');
      g.addColorStop(1, 'rgb(' + [r * 0.74, gg * 0.72, bb * 0.7].map(Math.round) + ')');
      c.fillStyle = g;
      c.fillRect(x, 0, w, h1);
      streaks(x, w, 1.5, h1 - 2, Math.round(w / 5), '92,56,26', '226,190,142', 0.34);
      c.fillStyle = 'rgba(38,22,10,.75)';
      c.fillRect(x + w - 0.6, 0, 1.2, h1);
      x += w;
    }
    c.fillStyle = '#46606b';
    c.fillRect(0, h1, W, h2);
    c.fillStyle = 'rgba(0,0,0,.42)';
    c.fillRect(0, h1, W, 1);
    c.fillStyle = '#5f4526';
    c.fillRect(0, y2, W, h3);
    for (i = 0; i < W * 1.5; i++) {
      x = rnd() * (W + 40) - 20;
      y = y2 + rnd() * h3;
      a = 8 + rnd() * 34;
      var q = rnd(),
        k = 0.62 + 0.4 * (1 - (y - y2) / h3);
      c.fillStyle =
        'rgba(' + [lerp(96, 190, q) * k, lerp(62, 142, q) * k, lerp(30, 84, q) * k].map(Math.round) + ',.9)';
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x + a * 0.5, y - 0.8 - rnd());
      c.lineTo(x + a, y + rnd() - 0.5);
      c.lineTo(x + a * 0.5, y + 0.6 + rnd());
      c.fill();
    }
    var s = c.createLinearGradient(0, y2, 0, H);
    s.addColorStop(0, 'rgba(6,22,34,.34)');
    s.addColorStop(0.3, 'rgba(6,22,34,.04)');
    s.addColorStop(1, 'rgba(6,22,34,.62)');
    c.fillStyle = s;
    c.fillRect(0, y2, W, h3);
    c.setTransform(1, 0, 0, 1, 0, 0);
  }

  // ───────── запуск частями, чтобы не подвешивать страницу ─────────
  function fail() {
    live = false;
    sec.classList.remove('is-live', 'is-ready', 'is-calm');
    if (list.parentNode !== col) col.appendChild(list);
    if (hint.parentNode) hint.remove();
    box.remove();
    mark.remove();
    cut.remove();
  }
  function boot() {
    sec.classList.add('is-live');
    if (calm) sec.classList.add('is-calm');
    mark.className = 'under__mark';
    sheet.appendChild(box);
    if (document.querySelector('.process.is-live')) {
      sec.insertBefore(cut, sheet);
      drawCut();
    }
    place();
    box.insertBefore(cv, box.firstChild);
    if (!calm) {
      spillBtn.type = 'button';
      spillBtn.textContent = 'Spill some water on the floor';
      hint.appendChild(spillBtn);
    }
    cv.setAttribute('role', 'img');
    var x = sec.querySelector('#xray');
    cv.setAttribute('aria-label', (x && x.getAttribute('aria-label')) || 'Cutaway of a floor and a wall');
    cv.addEventListener('webglcontextlost', function (e) {
      e.preventDefault();
      fail();
    });
    var jobs = init();
    jobs.push(
      function () {
        if (!ready()) {
          fail();
          return true;
        }
      },
      bake,
      function () {
        S.pd = S.wd = true;
        layout();
        scrolled();
        S.s = S.st;
        draw();
        gl.finish();
        live = true;
        sec.classList.add('is-ready');
        hands();
        wake();
      },
    );
    (function next() {
      var j = jobs.shift();
      if (j && !j()) setTimeout(next, near() ? 0 : 60);
    })();
    window.addEventListener(
      'scroll',
      function () {
        scrolled();
        if (!calm) wake();
      },
      { passive: true },
    );
    var rt;
    window.addEventListener('resize', function () {
      clearTimeout(rt);
      rt = setTimeout(function () {
        if (!live) return;
        place();
        layout();
        scrolled();
        S.s = S.st;
        wake();
      }, 120);
    });
    document.addEventListener('visibilitychange', wake);
    if (document.fonts && document.fonts.ready)
      document.fonts.ready.then(function () {
        if (live) {
          layout();
          wake();
        }
      });
  }
  function place() {
    if (cut.parentNode) drawCut();
    if (window.matchMedia('(min-width: 901px)').matches) {
      if (mark.parentNode !== sec) sec.insertBefore(mark, sheet);
    } else if (mark.parentNode !== sheet) sheet.insertBefore(mark, box);
  }
  function near() {
    var r = sec.getBoundingClientRect();
    return r.top < window.innerHeight * 2 && r.bottom > -window.innerHeight;
  }

  boot();
})();
