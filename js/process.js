/* «From the first moisture reading to the repair handoff» — одна стена, которую чинят, пока листают пять шагов.
   Замер → согласование → разборка → сушка → сдача. Влагомер, лист с подписью, гипсокартон и вентиляторы можно трогать.
   Свой WebGL2 без библиотек. Плоскость стены совпадает с пикселями листа, поэтому текст и сцена не расходятся.
   Кадры считаются, только пока что-то движется и блок виден. */
(function () {
  'use strict';
  var sec = document.getElementById('process');
  if (!sec) return;
  var sheet = sec.querySelector('.process__sheet'),
    side = sec.querySelector('.process__side'),
    listEl = sec.querySelector('.process__list'),
    steps = Array.prototype.slice.call(sec.querySelectorAll('.pstep'));
  if (steps.length !== 5) return;
  var cv = document.createElement('canvas'),
    gl = cv.getContext('webgl2', {
      alpha: true,
      antialias: true,
      premultipliedAlpha: true,
      failIfMajorPerformanceCaveat: true,
    });
  if (!gl) return;
  var calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var sin = Math.sin,
    cos = Math.cos,
    abs = Math.abs,
    min = Math.min,
    max = Math.max,
    hyp = Math.hypot,
    PI = Math.PI,
    exp = Math.exp,
    sqrt = Math.sqrt,
    floor = Math.floor;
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
  function noise(x, y) {
    function h(i, j) {
      var s = sin(i * 127.1 + j * 311.7) * 43758.5453;
      return s - floor(s);
    }
    var i = floor(x),
      j = floor(y),
      u = x - i,
      v = y - j;
    u = u * u * (3 - 2 * u);
    v = v * v * (3 - 2 * v);
    return lerp(lerp(h(i, j), h(i + 1, j), u), lerp(h(i, j + 1), h(i + 1, j + 1), u), v);
  }

  // ───────── шейдеры ─────────
  var D = 1400,
    ZN = 640,
    ZF = -120,
    ZA = (D - ZF + (D - ZN)) / (D * (ZF - ZN)),
    ZB = (D - ZF) / D - ZA * ZF,
    LZ = 900;
  var COMMON =
    '#version 300 es\nprecision highp float; precision highp int;\nuniform vec4 uV; uniform vec2 uE,uZ; uniform float uF,uMir,uPx; uniform mat4 uL; uniform vec3 uLd;\n' +
    'vec4 proj(vec3 p){ float D=uV.z,W=(D-p.z)/D; return vec4((p.x-uE.x*p.z/D)/(uV.x*.5),((p.y-uE.y*p.z/D)-uV.y*.5*W)/(uV.y*.5),uZ.x*p.z+uZ.y,W); }\n';
  var NOISE =
    'float h31(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }\n' +
    'float vn(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z); }\n';
  var ENV =
    'vec3 env(vec3 d,float r){ vec3 c=mix(vec3(.045,.055,.07),vec3(.50,.56,.62),smoothstep(-.35,1.,d.y));\n' +
    ' c=mix(c,vec3(.80,.77,.71),smoothstep(.25+r*.4,-.45-r*.2,d.z)*.85);\n' +
    ' vec3 L=normalize(vec3(-.52,.66,.62)), X=normalize(cross(vec3(0,1,0),L)), Y=cross(L,X); float k=dot(d,L); vec2 q=vec2(dot(d,X),dot(d,Y))/max(k,.06); float e=.05+r*1.1;\n' +
    ' c+=vec3(1.,.98,.95)*smoothstep(.62+e,.62-e,abs(q.x))*smoothstep(.36+e,.36-e,abs(q.y))*step(0.,k)*mix(4.6,1.5,min(1.,r*1.5));\n' +
    ' L=normalize(vec3(.93,.12,.34)); X=normalize(cross(vec3(0,1,0),L)); Y=cross(L,X); k=dot(d,L); q=vec2(dot(d,X),dot(d,Y))/max(k,.06);\n' +
    ' c+=vec3(.86,.94,1.)*smoothstep(.13+e,.13-e*.6,abs(q.x))*smoothstep(1.+e,1.-e,abs(q.y))*step(0.,k)*mix(1.9,.7,min(1.,r*1.5)); return c; }\n' +
    'vec3 tone(vec3 x){ x*=.92; x=(x*(2.51*x+.03))/(x*(2.43*x+.59)+.14); return pow(clamp(x,0.,1.),vec3(1./2.2)); }\n';
  var SHADOW =
    'uniform highp sampler2D uSh; uniform vec2 uShR;\n' +
    'float shadow(vec3 p,float soft){ vec4 q=uL*vec4(p,1.); vec3 c=q.xyz*.5+.5; if(any(lessThan(c.xy,vec2(.001)))||any(greaterThan(c.xy,vec2(.999)))) return 1.;\n' +
    ' float rot=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))*6.2832, bl=0., n=0., bias=.0011;\n' +
    ' for(int i=0;i<NB;i++){ float r=sqrt((float(i)+.5)/float(NB)), a=rot+float(i)*2.39996; float z=texture(uSh,c.xy+vec2(cos(a),sin(a))*r*uShR*34.).r; if(z<c.z-bias){ bl+=z; n+=1.; } }\n' +
    ' if(n<.5) return 1.; float pen=clamp((c.z-bl/n)*1800.*.16*soft,1.5,30.), s=0.;\n' +
    ' for(int i=0;i<NP;i++){ float r=sqrt((float(i)+.5)/float(NP)), a=rot+float(i)*2.39996; s+=step(c.z-bias,texture(uSh,c.xy+vec2(cos(a),sin(a))*r*uShR*pen).r); } return s/float(NP); }\n';
  // карта сырости: поле влажности со стены минус то, что уже высохло; видна там, где провели прибором
  var MAP =
    'uniform highp sampler2D uMF; uniform sampler2D uMK; uniform vec4 uFm; uniform float uDry,uFill;\n' +
    'float field(vec2 w){ vec2 u=(w-uFm.xy)/uFm.zw; return max(0.,texture(uMF,clamp(u,vec2(.002),vec2(.998))).r-uDry)*step(0.,u.y)*step(u.y,1.); }\n' +
    'vec4 mapc(vec2 w){ vec2 u=(w-uFm.xy)/uFm.zw; float m=field(w), fw=max(fwidth(m),2e-4), k=max(texture(uMK,clamp(u,vec2(0.),vec2(1.))).r,uFill), t=0., l=0.; float lv[5]=float[5](.07,.24,.42,.60,.78);\n' +
    ' for(int i=0;i<5;i++){ t+=smoothstep(lv[i]-fw*.6,lv[i]+fw*.6,m); l=max(l,(1.-smoothstep(.5,1.5,abs(m-lv[i])/fw))*(i==0?1.:.55)); }\n' +
    ' float a=max(t*.125,l*.8)*k*smoothstep(.0,.05,m); return vec4(mix(vec3(.16,.62,.90),vec3(.0,.27,.66),clamp(t*.22+l*.35,0.,1.)),a); }\n';
  var VS =
    COMMON +
    'layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in vec2 aT; uniform mat4 uM; uniform vec3 uS; out vec3 vP,vN,vO,vL; out vec2 vT;\n' +
    'void main(){ vO=aP*uS; vec4 p=uM*vec4(vO,1.); vP=p.xyz; vL=aN; vN=mat3(uM)*aN; vT=aT; if(uMir>.5) p.y=2.*uF-p.y; gl_Position=proj(p.xyz); }';
  var VS_SH =
    COMMON +
    'layout(location=0) in vec3 aP; uniform mat4 uM; uniform vec3 uS; void main(){ gl_Position=uL*(uM*vec4(aP*uS,1.)); }';
  var FS_SH = '#version 300 es\nprecision mediump float; void main(){}';
  // материалы: 0 краска/пластик, 1 металл, 2 малярная лента, 4 резина, 5 сосна, 6 утеплитель, 7 гипсокартон, 8 печать, 9 корпус с решёткой, 10 экран
  function FSX(kinds, cut, low) {
    return (
      COMMON +
      (low ? 'const int NB=2, NP=3;\n' : 'const int NB=5, NP=8;\n') +
      NOISE +
      SHADOW +
      ENV +
      MAP +
      'in vec3 vP,vN,vO,vL; in vec2 vT; out vec4 o; uniform vec3 uC,uS; uniform vec2 uPo; uniform float uRo,uBu,uBs,uCl,uLit,uAx,uFr; uniform int uK; uniform vec4 uClip; uniform sampler2D uTex;\n' +
      'void main(){ vec2 w=gl_FragCoord.xy/uPx; w.x-=uV.x*.5; if(uMir>.5) w.y=2.*uF-w.y; ' +
      (cut
        ? 'if(uCl>.5&&(w.x<uClip.x||w.x>uClip.y||w.y<uClip.z||w.y>uClip.w)) discard; if(uMir>.5&&vP.y<uF-.5) discard;'
        : '') +
      '\n' +
      ' vec3 eye=vec3(uE.x,uMir>.5?2.*uF-uE.y:uE.y,uV.z), V=normalize(eye-vP), N=normalize(vN); if(uMir>.5) V=normalize(vec3(uE.x,uE.y,uV.z)-vP); bool back=dot(N,V)<0.; if(back) N=-N; vec3 alb=uC; float ro=uRo, met=uK==1?1.:0., cav=1.; vec4 mp=vec4(0.); if(uK==7) mp=mapc(uPo+vO.xy);\n' +
      (low
        ? ''
        : ' if(uBu>0.){ vec3 q=vO*uBs; float b=vn(q)+.5*vn(q*2.1+7.); vec3 g=vec3(vn(q+vec3(.4,0,0))+.5*vn((q+vec3(.4,0,0))*2.1+7.),vn(q+vec3(0,.4,0))+.5*vn((q+vec3(0,.4,0))*2.1+7.),vn(q+vec3(0,0,.4))+.5*vn((q+vec3(0,0,.4))*2.1+7.))-b; N=normalize(N-g*uBu); }\n') +
      ' if(uK==1){ float a=vn(vO*.09+3.)*.6+vn(vO*.3)*.4; ro=clamp(ro+(a-.5)*.3,.12,.8); }\n' +
      ' if(uK==2){ float e=uS.x*.5-1.-3.*vn(vec3(vO.y*.9,uPo)); ' +
      (cut ? 'if(abs(vO.x)>e) discard;' : '') +
      ' float b=vn(vec3(vO.x*.55,vO.y*.08,uPo.x)); N=normalize(N+vec3((b-.5)*.5,0.,0.)); alb*=.9+.2*b; }\n' +
      ' if(uK==5){ vec3 g=uAx>.5?vO.yxz:vO; g+=uPo.xyx*.31; float d=length(vec2(g.x*1.3+18.+7.*vn(vec3(g.y*.012,1.,uPo.x)),g.z+30.)); float r=.5+.5*sin(d*1.15+3.*vn(vec3(g.x*.05,g.y*.02,2.))); float f=vn(vec3(g.x*1.6,g.y*.05,g.z*1.6)); alb=mix(vec3(.66,.42,.21),vec3(.46,.24,.095),r*.55+f*.3); float cell=floor((g.y+uPo.x*37.)/260.), has=step(.55,h31(vec3(cell,uPo.x,3.))); vec2 kv=vec2(g.x-(h31(vec3(cell,uPo.x,8.))-.5)*9.,mod(g.y+uPo.x*37.,260.)-130.)*vec2(1.,.55); float kn=length(kv)+1.6*vn(vec3(kv*.6,1.)); alb=mix(alb*mix(vec3(.50,.36,.27),vec3(1.),smoothstep(2.2,5.2,kn)),alb,1.-has); alb*=1.-has*.16*smoothstep(9.,5.,kn)*(.5+.5*sin(kn*2.6)); float wt=smoothstep(.12,.7,field(vP.xy)); alb*=mix(vec3(1.),vec3(.50,.44,.42),wt); ro=mix(.72,.42,wt); }\n' +
      ' if(uK==6){ float a=vn(vO*.09), b=vn(vO*vec3(.32,.11,.3)+4.), c=vn(vO*vec3(1.4,.5,1.2)); float c2=vn(vO*vec3(.5,2.2,.8)+9.); alb=mix(vec3(.83,.40,.50),vec3(.93,.60,.67),b*.30+c*.30+c2*.40)*(.95+.08*a); float wt=smoothstep(.2,.8,field(vP.xy)); alb*=mix(vec3(1.),vec3(.74,.62,.62),wt); N=normalize(N+vec3((b-.5)*.4+(c-.5)*.5,c2-.5+(c-.5)*.5,0.)*.30); cav=1.; }\n' +
      ' if(uK==7){ if(vL.z>.5){ alb=vec3(.89,.855,.79); } else if(vL.z<-.5) alb=vec3(.40,.34,.27); else { float e=vn(vO*vec3(.6,.6,1.5)); alb=vec3(.86,.85,.82)*(.82+.25*e); } ro=.8; }\n' +
      ' if(uK==8){ vec4 t=texture(uTex,back?vec2(1.-vT.x,vT.y):vT); alb=back?vec3(.86,.85,.82):pow(t.rgb,vec3(2.2)); }\n' +
      ' if(uK==9){ if(abs(vL.x)>.8){ vec2 q=vO.zy-vec2(0.,-18.); float in_=step(max(abs(q.x)-58.,abs(q.y)-58.),0.); vec2 h=vec2(q.x,q.y+(mod(floor(q.x/6.),2.))*3.); vec2 c=mod(h,6.)-3.; float ho=smoothstep(2.5,2.,length(c))*in_; alb=mix(alb,vec3(.004),ho); ro=mix(ro,.7,ho); cav=mix(1.,.35,ho); } }\n' +
      ' if(uK==0||uK==9){ ro=clamp(ro+(vn(vO*.12)-.5)*.14,.08,.95); }\n' +
      ' float nv=clamp(dot(N,V),.03,1.), nl=dot(N,uLd), sh=shadow(vP+N*1.6,.36); float ao=vP.z<-1.?mix(.30,.85,smoothstep(-66.,-8.,vP.z)):mix(.5,1.,smoothstep(-6.,46.,vP.z+N.z*26.)); ao*=cav*mix(.55,1.,smoothstep(0.,34.,vP.y-uF));\n' +
      ' vec3 F0=mix(vec3(.045),alb,met), R=reflect(-V,N), H=normalize(V+uLd); float a=ro*ro, a2=a*a, nh=max(dot(N,H),0.), dd=nh*nh*(a2-1.)+1., Dg=a2/(3.14159*dd*dd), kk=(ro+1.)*(ro+1.)/8., nl0=max(nl,0.);\n' +
      ' float G=(nv/(nv*(1.-kk)+kk))*(nl0/(nl0*(1.-kk)+kk)); vec3 Fh=F0+(1.-F0)*pow(1.-max(dot(H,V),0.),5.); vec3 spec=Dg*G*Fh/(4.*nv*max(nl0,.02))*nl0*sh*2.1;\n' +
      ' vec4 rr=ro*vec4(-1.,-.0275,-.572,.022)+vec4(1.,.0425,1.04,-.04); float a004=min(rr.x*rr.x,exp2(-9.28*nv))*rr.x+rr.y; vec2 AB=vec2(-1.04,1.04)*a004+rr.zw;\n' +
      ' vec3 ibl=env(R,ro)*(F0*AB.x+AB.y)*mix(ao,1.,.25)*mix(.5,1.,sh); if(uK==6||uK==5||uK==7||uK==8){ ibl*=.35; spec*=.4; }\n' +
      ' vec3 amb=mix(vec3(.42,.38,.33),vec3(.60,.65,.71),N.y*.5+.5); amb=mix(amb,vec3(.62,.60,.55),max(0.,-N.z)*.6); vec3 c=alb*(1.-met)*(amb*ao+vec3(1.,.97,.92)*1.55*nl0*sh)+ibl+spec;\n' +
      ' if(uK==10){ o=vec4(pow(texture(uTex,vT).rgb,vec3(1.))+tone(ibl*.5+spec*.4)*.35,1.); return; }\n' +
      ' c=tone(c); if(uK==7&&vL.z>.5&&!back){ c=mix(mix(vec3(.953,.937,.906),vec3(.885,.888,.880),uFr),c,uLit); c=mix(c,mp.rgb,mp.a); } o=vec4(c,1.); }'
    ).replace(/uK==(\d+)/g, function (m, k) {
      return kinds.indexOf(+k) < 0 ? 'false' : kinds.length === 1 ? 'true' : m;
    });
  }
  var KINDS = [[0, 1, 4], [9], [8, 10], [5], [6], [7], [2]]; // материалы по отдельным программам: общий шейдер считал бы всё сразу
  var VQ =
    '#version 300 es\nout vec2 v; void main(){ vec2 p=vec2(gl_VertexID&1,gl_VertexID>>1); v=p; gl_Position=vec4(p*2.-1.,.9999,1.); }';
  var UNP =
    'float zAt(float y){ return uV.z*(uF-y)/(uE.y-y); }\nvec3 fpos(vec2 w){ float z=zAt(w.y); return vec3(w.x*(uV.z-z)/uV.z+uE.x*z/uV.z,uF,z); }\n';
  var FS_HALF =
    COMMON +
    'const int NB=12, NP=24;\n' +
    SHADOW +
    UNP +
    'in vec2 v; out vec4 o; void main(){ vec2 w=v*uV.xy-vec2(uV.x*.5,0.); o=vec4(1.-shadow(w.y>=uF?vec3(w,0.):fpos(w),1.)); }';
  var BLUR =
    'uniform sampler2D uA; uniform vec2 uAs; float soft(vec2 v){ float s=0.; for(int i=-2;i<=2;i++) for(int j=-2;j<=2;j++) s+=texture(uA,v+vec2(i,j)*uAs*1.1).r*float((3-abs(i))*(3-abs(j))); return s/81.; }\n';
  // стена: бумага листа прозрачна, рисуем тени, карту и лёгкий след сырости; вырезанные куски пропускаем
  var FS_WALL =
    COMMON +
    NOISE +
    MAP +
    BLUR +
    'in vec2 v; out vec4 o; uniform vec4 uOp[4],uNr; uniform vec2 uNw; uniform vec3 uPt; void main(){ vec2 w=v*uV.xy-vec2(uV.x*.5,0.); vec4 mp=mapc(w); for(int i=0;i<4;i++) if(w.x>uOp[i].x&&w.x<uOp[i].y&&w.y>uOp[i].z&&w.y<uOp[i].w) discard;\n' +
    ' vec4 nw=vec4(0.); if(uNw.x>.001){ vec2 g=vec2(w.x-uNr.x,w.y-uNr.z); float W=uNr.y-uNr.x, H=uNr.w-uNr.z, pw=W/uV.w, in_=step(0.,g.x)*step(g.x,W)*step(g.y,H); nw=vec4(vec3(.885,.888,.880)*in_,in_)*uNw.x;\n' +
    '  float n=vn(vec3(w*.018,1.))*7.+vn(vec3(w*.06,2.))*2., bx=abs(mod(g.x+pw*.5,pw)-pw*.5), out_=step(-26.,g.x)*step(g.x,W+26.)*step(g.y,H+30.), dv=(bx-10.-n)*step(g.y,H)+1e3*step(H,g.y), dh=abs(g.y-H)-11.-n+1e3*(1.-step(-14.,g.x)*step(g.x,W+14.)); vec2 sc=vec2(mod(g.x+pw*.25,pw*.5)-pw*.25,mod(g.y+6.,46.)-23.); float ds=length(sc*vec2(1.,1.15))-5.-n*.35; ds+=1e3*(1.-in_);\n' +
    '  float d=min(min(dv,dh),ds), md=smoothstep(3.5,-5.5,d)*out_*uNw.y, tr=vn(vec3(w.x*.16,w.y*.012,5.)); vec3 mc=vec3(.984,.980,.968)*(.972+.03*tr); nw=vec4(mc*md+nw.rgb*(1.-md),md+nw.a*(1.-md));\n' +
    '  float u=(w.x-uNr.x+30.)/((W+60.)/uPt.y)+(vn(vec3(w.y*.12,3.,1.))-.5)*.025, ci=floor(u), q=clamp(uPt.x*uPt.y-ci,0.,1.), yy=g.y/(H+34.); if(mod(ci,2.)>.5) yy=1.-yy; float cv=smoothstep(-.02,.02,(.5-.5*cos(3.14159*q))*1.05-yy+(vn(vec3(w*.35,4.))-.5)*.035)*step(.001,q)*step(-1.,ci)*step(ci,uPt.y); nw*=1.-cv; float wp=.10*cv*uPt.z*out_*(.7+.6*vn(vec3(w*.5,6.))); nw=vec4(vec3(.74,.71,.64)*wp+nw.rgb*(1.-wp),wp+nw.a*(1.-wp)); }\n' +
    ' float s=soft(v)*.44, m=field(w), st=smoothstep(.45,1.,m)*.13*(.7+.6*vn(vec3(w*.03,3.))); vec3 c=vec3(.30,.27,.20)*st; float a=st; c+=nw.rgb*(1.-a); a+=nw.a*(1.-a); c=mp.rgb*mp.a+c*(1.-mp.a); a=mp.a+a*(1.-mp.a); c=vec3(.04,.12,.18)*s+c*(1.-s); a=s+a*(1.-s); o=vec4(c,a); }';
  // пол: дубовые доски в перспективе; отражение — настоящее, сцена рисуется вторым проходом зеркально. Лужа темнит дерево и даёт чёткое зеркало
  var FS_FLOOR =
    COMMON +
    NOISE +
    ENV +
    MAP +
    UNP +
    BLUR +
    'in vec2 v; out vec4 o; uniform sampler2D uR; uniform float uPud,uT; uniform vec4 uPc; uniform vec4 uAo[3];\n' +
    'float pud(vec2 q){ vec2 d=(q-uPc.xy)/uPc.zw; float n=vn(vec3(q*vec2(.0085,.012),3.))*.74+vn(vec3(q*.030,9.))*.16; float r2=dot(d,d); return 1.-r2+(n-.42)*1.25*smoothstep(-.1,.8,r2)-(1.-uPud)*2.1; }\n' +
    'void main(){ vec2 w=v*uV.xy-vec2(uV.x*.5,0.); vec3 P=fpos(w); vec2 q=P.xz; float fz=fwidth(q.y), fx=fwidth(q.x);\n' +
    ' float row=floor(q.y/58.), id=h31(vec3(row,3.,1.)), xo=q.x+id*700., col=floor(xo/610.), pid=h31(vec3(row,col,5.)); vec2 g=vec2(xo-col*610.,q.y-row*58.);\n' +
    ' float gr=vn(vec3(xo*.010,q.y*.30,pid*40.))*.55+vn(vec3(xo*.035,q.y*1.1,pid*40.))*.3+vn(vec3(xo*.2,q.y*3.,7.))*.15; float ca=.5+.5*sin((q.y*.16+3.2*vn(vec3(xo*.006,q.y*.02,pid*9.)))*3.+pid*6.);\n' +
    ' vec3 alb=mix(vec3(.455,.315,.195),vec3(.285,.175,.098),gr*.75+ca*.22)*(.84+.30*pid); float gap=max(smoothstep(1.1+fz,.2,min(g.y,58.-g.y)),smoothstep(1.0+fx,.2,min(g.x,610.-g.x))); alb*=1.-.62*gap;\n' +
    ' float S=pud(q), pm=smoothstep(0.,.035,S)*step(.002,uPud), damp=smoothstep(-.55,.05,S)*step(.002,uPud); alb*=mix(vec3(1.),vec3(.66,.62,.59),damp)*mix(vec3(1.),vec3(.50,.47,.46),pm);\n' +
    ' float e=3.; vec2 gS=vec2(pud(q+vec2(e,0.))-S,pud(q+vec2(0.,e))-S); float rim=smoothstep(0.,.03,S)*smoothstep(.16,.03,S)*step(.002,uPud); vec2 rp=vec2(vn(vec3(q*.022,uT*.4)),vn(vec3(q*.022+9.,uT*.4)))-.5; vec3 N=normalize(vec3((gr-.5)*.05*(1.-pm)+rp.x*.026*pm,1.,rp.y*.040*pm)-vec3(gS.x,0.,gS.y)*rim*5.);\n' +
    ' vec3 V=normalize(vec3(uE,uV.z)-P), R=reflect(-V,N); float nv=max(dot(N,V),.02), F=.03+.97*pow(1.-nv,5.); vec2 ru=v+N.xz*vec2(.16,.22)*mix(.6,1.,pm); float lod=mix(3.6+P.z*.004,.4,pm); ru.y=min(ru.y,(uF-3.)/uV.y); vec4 r=textureLod(uR,clamp(ru,vec2(.002),vec2(.998)),lod); vec2 wr=vec2(w.x+N.x*60.,max(uF+1.,2.*uF-w.y+N.z*60.)); vec4 mp=mapc(wr); mp.a*=pm; vec3 bg=mix(vec3(.953,.937,.906),mp.rgb,mp.a); vec3 refl=pow(r.rgb+bg*(1.-r.a),vec3(2.2))*mix(1.,.93,pm);\n' +
    ' float s=1.-soft(v), ao=mix(.55,1.,smoothstep(0.,60.,P.z)); for(int i=0;i<3;i++) if(uAo[i].z>0.){ vec2 d=(q-uAo[i].xy)/uAo[i].zw; ao*=1.-.62*smoothstep(1.35,.55,length(d)); }\n' +
    ' vec3 c=alb*(vec3(.60,.63,.67)*ao+vec3(1.,.96,.9)*1.05*s); c=mix(c,refl*mix(1.,ao,.5),clamp(F*mix(.24,1.02,pm)+.02*pm,0.,.85)); c+=vec3(1.)*pow(max(dot(N,normalize(V+uLd)),0.),mix(40.,420.,pm))*mix(.05,.22,pm)*s; c+=vec3(.55)*rim*max(0.,dot(normalize(gS+1e-5),normalize(vec2(.5,-.8))))*.42; c*=1.-.28*smoothstep(-.03,0.,S)*(1.-pm)*step(.002,uPud);\n' +
    ' o=vec4(tone(c),1.); }';

  function prog(vs, fs) {
    function sh(t, s) {
      var x = gl.createShader(t);
      gl.shaderSource(x, s);
      gl.compileShader(x);
      if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) {
        console.error('process.js', gl.getShaderInfoLog(x));
        return null;
      }
      return x;
    }
    var a = sh(gl.VERTEX_SHADER, vs),
      b = sh(gl.FRAGMENT_SHADER, fs);
    if (!a || !b) return null;
    var p = gl.createProgram();
    gl.attachShader(p, a);
    gl.attachShader(p, b);
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      console.error('process.js', gl.getProgramInfoLog(p));
      return null;
    }
    var u = {};
    return {
      p: p,
      u: function (n) {
        return n in u ? u[n] : (u[n] = gl.getUniformLocation(p, n));
      },
    };
  }

  // ───────── сетки ─────────
  function vao(vb, ib) {
    var v = gl.createVertexArray();
    gl.bindVertexArray(v);
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    for (var i = 0, o = 0, z = [3, 3, 2]; i < 3; i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, z[i], gl.FLOAT, false, 32, o);
      o += z[i] * 4;
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bindVertexArray(null);
    return v;
  }
  function Mesh(data, idx, dyn) {
    var vb = gl.createBuffer(),
      ib = gl.createBuffer();
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, data, dyn ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    this.d = data;
    this.vb = vb;
    this.n = idx.length;
    this.v = vao(vb, ib);
  }
  Mesh.prototype.up = function () {
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vb);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.d);
  };
  function gridIdx(nu, nv, wrapV) {
    var a = [],
      i,
      j,
      m = wrapV ? nv : nv - 1;
    for (i = 0; i < nu - 1; i++)
      for (j = 0; j < m; j++) {
        var j2 = (j + 1) % nv,
          p = i * nv + j,
          q = i * nv + j2,
          r = p + nv,
          s = q + nv;
        a.push(p, r, q, q, r, s);
      }
    return new Uint32Array(a);
  }
  function solid(f, lo, hi, st) {
    var nx = Math.ceil((hi[0] - lo[0]) / st) + 1,
      ny = Math.ceil((hi[1] - lo[1]) / st) + 1,
      nz = Math.ceil((hi[2] - lo[2]) / st) + 1,
      nxy = nx * ny,
      F = new Float32Array(nxy * nz),
      i,
      j,
      k,
      c = 0,
      e;
    for (k = 0; k < nz; k++)
      for (j = 0; j < ny; j++)
        for (i = 0; i < nx; i++) F[c++] = f(lo[0] + i * st, lo[1] + j * st, lo[2] + k * st);
    var id = new Int32Array(nxy * nz).fill(-1),
      vs = [],
      ix = [],
      E = [
        [0, 1],
        [2, 3],
        [4, 5],
        [6, 7],
        [0, 2],
        [1, 3],
        [4, 6],
        [5, 7],
        [0, 4],
        [1, 5],
        [2, 6],
        [3, 7],
      ],
      off = [0, 1, nx, nx + 1, nxy, nxy + 1, nxy + nx, nxy + nx + 1],
      g = new Float32Array(8),
      h = 0.35;
    for (k = 0; k < nz - 1; k++)
      for (j = 0; j < ny - 1; j++)
        for (i = 0; i < nx - 1; i++) {
          c = i + j * nx + k * nxy;
          var m = 0;
          for (e = 0; e < 8; e++) {
            g[e] = F[c + off[e]];
            if (g[e] < 0) m |= 1 << e;
          }
          if (m === 0 || m === 255) continue;
          var x = 0,
            y = 0,
            z = 0,
            n = 0;
          for (e = 0; e < 12; e++) {
            var a = E[e][0],
              b = E[e][1];
            if (g[a] < 0 === g[b] < 0) continue;
            var t = g[a] / (g[a] - g[b]);
            x += lerp(a & 1, b & 1, t);
            y += lerp((a >> 1) & 1, (b >> 1) & 1, t);
            z += lerp(a >> 2, b >> 2, t);
            n++;
          }
          x = lo[0] + (i + x / n) * st;
          y = lo[1] + (j + y / n) * st;
          z = lo[2] + (k + z / n) * st;
          var gx, gy, gz, gl_;
          for (e = 0; e < 3; e++) {
            gx = f(x + h, y, z) - f(x - h, y, z);
            gy = f(x, y + h, z) - f(x, y - h, z);
            gz = f(x, y, z + h) - f(x, y, z - h);
            gl_ = hyp(gx, gy, gz) || 1;
            gx /= gl_;
            gy /= gl_;
            gz /= gl_;
            if (e < 2) {
              var d = clamp(f(x, y, z), -st, st) * 0.8;
              x -= gx * d;
              y -= gy * d;
              z -= gz * d;
            }
          }
          id[c] = vs.length / 8;
          vs.push(x, y, z, gx, gy, gz, 0, 0);
        }
    function quad(a, b, c2, d2, flip) {
      if (a < 0 || b < 0 || c2 < 0 || d2 < 0) return;
      if (flip) ix.push(a, b, c2, a, c2, d2);
      else ix.push(a, c2, b, a, d2, c2);
    }
    for (k = 1; k < nz - 1; k++)
      for (j = 1; j < ny - 1; j++)
        for (i = 1; i < nx - 1; i++) {
          c = i + j * nx + k * nxy;
          var s0 = F[c] < 0;
          if (s0 !== F[c + 1] < 0) quad(id[c - nx - nxy], id[c - nxy], id[c], id[c - nx], s0);
          if (s0 !== F[c + nx] < 0) quad(id[c - 1 - nxy], id[c - 1], id[c], id[c - nxy], s0);
          if (s0 !== F[c + nxy] < 0) quad(id[c - 1 - nx], id[c - nx], id[c], id[c - 1], s0);
        }
    return new Mesh(new Float32Array(vs), new Uint32Array(ix));
  }
  function cube() {
    var a = [],
      x = [],
      n = 0;
    [
      [0, 1, 2],
      [1, 2, 0],
      [2, 0, 1],
    ].forEach(function (ax) {
      [1, -1].forEach(function (s) {
        [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ].forEach(function (q) {
          var p = [0, 0, 0],
            m = [0, 0, 0];
          p[ax[0]] = s * 0.5;
          p[ax[1]] = q[0] * 0.5 * s;
          p[ax[2]] = q[1] * 0.5;
          m[ax[0]] = s;
          a.push(p[0], p[1], p[2], m[0], m[1], m[2], q[0] * 0.5 + 0.5, q[1] * 0.5 + 0.5);
        });
        x.push(n, n + 1, n + 2, n, n + 2, n + 3);
        n += 4;
      });
    });
    return new Mesh(new Float32Array(a), new Uint32Array(x));
  }
  function quad() {
    return new Mesh(
      new Float32Array([
        -0.5, -0.5, 0, 0, 0, 1, 0, 0, 0.5, -0.5, 0, 0, 0, 1, 1, 0, 0.5, 0.5, 0, 0, 0, 1, 1, 1, -0.5, 0.5, 0,
        0, 0, 1, 0, 1,
      ]),
      new Uint32Array([0, 1, 2, 0, 2, 3]),
    );
  }
  function board() {
    // плинтус: профиль тянется вдоль X на единицу длины
    var pr = [
        [0, 0],
        [9, 0],
        [9, 30],
        [8.6, 33],
        [7.2, 34.2],
        [6.2, 36],
        [6, 39],
        [5.4, 42],
        [4, 44.4],
        [2, 45.8],
        [0, 46],
      ],
      a = [],
      x = [],
      i,
      k = 0;
    for (i = 0; i < pr.length - 1; i++) {
      var p = pr[i],
        q = pr[i + 1],
        dz = q[0] - p[0],
        dy = q[1] - p[1],
        l = hyp(dz, dy);
      [
        [-0.5, p],
        [0.5, p],
        [0.5, q],
        [-0.5, q],
      ].forEach(function (v) {
        a.push(v[0], v[1][1], v[1][0], 0, -dz / l, dy / l, 0, 0);
      });
      x.push(k, k + 1, k + 2, k, k + 2, k + 3);
      k += 4;
    }
    [-0.5, 0.5].forEach(function (e) {
      for (i = 1; i < pr.length - 1; i++) {
        [pr[0], pr[i], pr[i + 1]].forEach(function (v) {
          a.push(e, v[1], v[0], e * 2, 0, 0, 0, 0);
        });
        x.push(k, k + 1, k + 2);
        k += 3;
      }
    });
    return new Mesh(new Float32Array(a), new Uint32Array(x));
  }
  function batt(w, h) {
    // утеплитель: пухлая неровная подушка между стойками
    var U = 30,
      V = 26,
      a = new Float32Array(U * V * 8),
      i,
      j,
      o = 0;
    function z(u, v) {
      var e = min(1, min(u, 1 - u) * 7) * min(1, min(v, 1 - v) * 9);
      return (
        22 * sqrt(max(0, e)) + (noise(u * 6 + w, v * 5) - 0.5) * 8 + (noise(u * 19, v * 17 + w) - 0.5) * 2.4
      );
    }
    for (i = 0; i < U; i++)
      for (j = 0; j < V; j++) {
        var u = i / (U - 1),
          v = j / (V - 1),
          d = 0.012,
          nx = -(z(u + d, v) - z(u - d, v)) / (2 * d * w),
          ny = -(z(u, v + d) - z(u, v - d)) / (2 * d * h),
          l = hyp(nx, ny, 1);
        a[o++] = (u - 0.5) * w;
        a[o++] = (v - 0.5) * h;
        a[o++] = z(u, v);
        a[o++] = nx / l;
        a[o++] = ny / l;
        a[o++] = 1 / l;
        a[o++] = u;
        a[o++] = v;
      }
    return new Mesh(a, gridIdx(U, V));
  }
  var SU = 13,
    SV = 17;
  function Paper(w, h) {
    this.w = w;
    this.h = h;
    this.m = new Mesh(new Float32Array(SU * SV * 8), gridIdx(SU, SV), true);
    this.bend(1);
  }
  Paper.prototype.bend = function (k) {
    if (abs((this.k == null ? 9 : this.k) - k) < 0.002) return;
    this.k = k;
    var w = this.w,
      h = this.h,
      d = this.m.d,
      i,
      j,
      o = 0;
    function z(u, v) {
      var c = max(0, u - v * 0.9 + 0.05),
        b = max(0, 0.45 - v);
      return (c * c * 0.2 + b * b * 0.42) * h * 0.55 * k;
    }
    for (i = 0; i < SU; i++)
      for (j = 0; j < SV; j++) {
        var u = i / (SU - 1),
          v = j / (SV - 1),
          e = 0.02,
          nx = -(z(u + e, v) - z(u - e, v)) / (2 * e * w),
          ny = -(z(u, v + e) - z(u, v - e)) / (2 * e * h),
          l = hyp(nx, ny, 1);
        d[o++] = (u - 0.5) * w;
        d[o++] = (v - 0.5) * h;
        d[o++] = z(u, v);
        d[o++] = nx / l;
        d[o++] = ny / l;
        d[o++] = 1 / l;
        d[o++] = u;
        d[o++] = v;
      }
    this.m.up();
  };

  // ───────── формулы вещей ─────────
  function smin(a, b, k) {
    var h = max(k - abs(a - b), 0) / k;
    return min(a, b) - h * h * k * 0.25;
  }
  function smax(a, b, k) {
    return -smin(-a, -b, k);
  }
  function cyl(r, h, rr, a, b) {
    var dx = a - r + rr,
      dy = abs(b) - h + rr;
    return min(max(dx, dy), 0) + hyp(max(dx, 0), max(dy, 0)) - rr;
  } // a — расстояние до оси, b — вдоль оси
  function box(x, y, z, a, b, c, r) {
    x = abs(x) - a + r;
    y = abs(y) - b + r;
    z = abs(z) - c + r;
    return min(max(x, y, z), 0) + hyp(max(x, 0), max(y, 0), max(z, 0)) - r;
  }
  function wob(x, y, z) {
    return x * (1 + 0.0016 * y);
  }
  function meterF(x, y, z) {
    x = wob(x, y, z);
    var d = box(x, y, z, 21.5, 44, 9.6, 6),
      g = hyp((abs(x) - 58) * 1, (y + 16) * 0.62) - 38.5;
    d = smax(d, -g, 5);
    return smin(d, box(x, y - 47, z, 11, 7, 6.5, 3), 5);
  }
  function bumpF(x, y, z) {
    x = wob(x, y, z);
    var d = box(x, y, z, 23.4, 45.8, 8.2, 7.5),
      g = hyp((abs(x) - 60) * 1, (y + 16) * 0.62) - 38.5;
    d = smax(d, -g, 5);
    return smax(d, -box(x, y - 1, z, 17.4, 39.5, 30, 5), 1.6);
  }
  function stad(x, y) {
    return hyp(max(abs(x) - 37, 0), y);
  }
  function fanF(x, y, z) {
    // корпус вентилятора: рама с растянутыми углами-ножками, как у техники на фото
    var ax = abs(x),
      ay = abs(y),
      d = box(x, y, z, 104, 58, 40, 9),
      s = stad(x, y);
    d = smax(d, -(hyp(ax - 133, y) - 46), 7);
    d = smax(d, -(hyp(x * 0.42, ay - 78) - 27), 6);
    d = smax(d, -(s - 49), 3);
    d = smax(d, -box(ax - 91, ay - 47, z, 7, 5.5, 60, 3), 1.5);
    return d;
  }
  function drumF(x, y, z) {
    var s = stad(x, y);
    return min(
      max(abs(s - 48) - 2.6, abs(z) - 42.5),
      max(s - 47, abs(z + 20) - 1.6, 30 - s),
      max(hyp(x, y) - 21, abs(z + 16) - 12),
    );
  }
  function tubes(list, r, V) {
    // прутки: каждая ломаная обтянута трубкой, всё в одной сетке
    var a = [],
      x = [],
      k = 0;
    list.forEach(function (p) {
      var n = p.length,
        i,
        j;
      for (i = 0; i < n; i++) {
        var q = p[max(0, i - 1)],
          w = p[min(n - 1, i + 1)],
          t = [w[0] - q[0], w[1] - q[1], w[2] - q[2]],
          l = hyp(t[0], t[1], t[2]);
        t = t.map(function (v) {
          return v / l;
        });
        var b = [t[1], -t[0], 0],
          bl = hyp(b[0], b[1]) || 1;
        b = [b[0] / bl, b[1] / bl, 0];
        var c = [t[1] * b[2] - t[2] * b[1], t[2] * b[0] - t[0] * b[2], t[0] * b[1] - t[1] * b[0]];
        for (j = 0; j < V; j++) {
          var g = (j / V) * 2 * PI,
            nx = b[0] * cos(g) + c[0] * sin(g),
            ny = b[1] * cos(g) + c[1] * sin(g),
            nz = c[2] * sin(g) + b[2] * cos(g);
          a.push(p[i][0] + nx * r, p[i][1] + ny * r, p[i][2] + nz * r, nx, ny, nz, 0, 0);
          if (i < n - 1) {
            var j2 = (j + 1) % V,
              A = k + i * V + j,
              B = k + i * V + j2,
              C = A + V,
              D2 = B + V;
            x.push(A, B, D2, A, D2, C);
          }
        }
      }
      k += n * V;
    });
    return new Mesh(new Float32Array(a), new Uint32Array(x));
  }
  function grille() {
    var L = [],
      y,
      x,
      i,
      p;
    function z(x, y) {
      var s = stad(x, y);
      return 38.4 - s * s * 0.0012;
    }
    for (y = -36; y <= 36; y += 9) {
      var e = 37 + sqrt(46 * 46 - y * y);
      p = [];
      for (i = 0; i <= 14; i++) {
        x = -e + (2 * e * i) / 14;
        p.push([x, y, z(x, y)]);
      }
      L.push(p);
    }
    [-24, 24].forEach(function (x) {
      p = [];
      for (i = 0; i <= 10; i++) {
        y = -45.5 + 9.1 * i;
        p.push([x, y, z(x, y) - 2]);
      }
      L.push(p);
    });
    return tubes(L, 1.2, 7);
  }
  function rotF(x, y, z) {
    var r = hyp(x, y),
      a = Math.atan2(y, x),
      n = 5,
      s = (2 * PI) / n,
      f = a - Math.round(a / s) * s,
      v = r * sin(f),
      tw = 0.75 - r * 0.006;
    var d = abs(z * cos(tw) - v * sin(tw)) - 1.3,
      w = abs(z * sin(tw) + v * cos(tw)) - (7 + r * 0.17);
    d = max(d, w, r - 41) * 0.8;
    return smin(d, cyl(12, 11, 3, r, z), 3);
  }
  function seg(x, y, z, a, b) {
    var dx = b[0] - a[0],
      dy = b[1] - a[1],
      dz = b[2] - a[2],
      t = clamp(((x - a[0]) * dx + (y - a[1]) * dy + (z - a[2]) * dz) / (dx * dx + dy * dy + dz * dz), 0, 1);
    return hyp(x - a[0] - dx * t, y - a[1] - dy * t, z - a[2] - dz * t);
  }
  function wireF(x, y, z) {
    return (
      min(
        seg(x, y, z, [56, 0, 0], [72, 0, 1]),
        seg(x, y, z, [72, 0, 1], [72, -30, 10]),
        seg(x, y, z, [72, -30, 10], [0, -46, 17]),
        seg(x, y, z, [0, -46, 17], [0, -66, 22]),
      ) - 2.3
    );
  }
  function gripF(x, y, z) {
    var r = seg(x, y, z, [0, -66, 22], [0, -150, 45]),
      v = clamp((-66 - y) / 84, 0, 1);
    return r - (7.2 + 2.2 * sin(v * 5.2 + 0.5));
  }
  function dehLo(x, y, z) {
    var d = box(x, y + 32, z, 90, 66, 78, 13);
    d = smax(d, -box(x, y + 30, z - 80, 70, 46, 5, 4), 2.5);
    return smin(d, box(x, y + 96, z, 92, 5, 80, 4), 3);
  }
  function dehUp(x, y, z) {
    var d = box(x, y - 58, z - 0, 91, 36, 79, 15);
    d = smax(d, -box(x, y - 92, z + 18, 46, 17, 26, 9), 5);
    d = smax(d, (y - 58) * 0.72 + (z - 20) * 0.7 - 40, 9);
    return d;
  }
  function dehBar(x, y, z) {
    var ax = abs(x),
      a = hyp(ax - 84, z - 84),
      d = max(a - 5.6, abs(y + 26) - 58),
      t = hyp(y - 34, z - 84);
    return smin(d, max(t - 5.6, ax - 84), 6);
  }

  // ───────── печать: наряд, фото, смета, экран прибора ─────────
  function css(v, d) {
    return getComputedStyle(document.documentElement).getPropertyValue(v).trim() || d;
  }
  function tex(w, h) {
    var c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    var t = gl.createTexture();
    return {
      c: c,
      x: c.getContext('2d'),
      t: t,
      up: function () {
        gl.activeTexture(gl.TEXTURE5);
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        var ex = gl.getExtension('EXT_texture_filter_anisotropic');
        if (ex) gl.texParameterf(gl.TEXTURE_2D, ex.TEXTURE_MAX_ANISOTROPY_EXT, 8);
      },
    };
  }
  var FAM,
    logo = null,
    ink = [],
    auto = 0; // чернила: штрихи в долях листа
  function form(T, title, rows, foot, est) {
    var x = T.x;
    x.fillStyle = '#fdfcf9';
    x.fillRect(0, 0, 588, 756);
    x.fillStyle = '#1c1e37';
    if (logo) x.drawImage(logo, 44, 40, 150, (150 * logo.height) / logo.width || 54);
    x.font = '700 50px ' + FAM;
    x.fillText(title, 44, 186);
    x.font = '500 27px ' + FAM;
    rows.forEach(function (r, i) {
      var y = 262 + i * 74;
      if (est) {
        x.fillStyle = '#1c1e37';
        x.fillText(r, 44, y);
        x.fillStyle = '#d5dde2';
        x.fillRect(430, y - 20, 114, 22);
        x.fillStyle = '#e8ecee';
        x.fillRect(44, y + 20, 500, 2);
        return;
      }
      x.fillStyle = '#e4ebef';
      x.fillRect(44, y - 29, 38, 38);
      x.fillStyle = '#1c1e37';
      x.fillText(r, 102, y);
      x.strokeStyle = '#0a4e7b';
      x.lineWidth = 6;
      x.lineCap = x.lineJoin = 'round';
      x.beginPath();
      x.moveTo(52, y - 11);
      x.lineTo(61, y - 1);
      x.lineTo(76, y - 23);
      x.stroke();
    });
    x.fillStyle = '#5b6f7d';
    x.font = '500 22px ' + FAM;
    x.fillText(foot, 44, 704);
  }
  function scrib(s) {
    return [
      0.1 + s * 0.52 + 0.035 * sin(s * 41),
      0.182 + (0.045 * sin(s * 33 + 0.6) + 0.018 * sin(s * 71)) * (1.15 - s * 0.7),
    ];
  }
  function drawOrder() {
    var T = R.order,
      x = T.x,
      i,
      j;
    form(
      T,
      'Work order',
      ['What needs to be done', 'Equipment it may take', 'Materials to remove'],
      'Approved by the owner',
    );
    x.fillStyle = '#c4d0d8';
    x.fillRect(44, 664, 500, 3);
    x.strokeStyle = '#0d2f8f';
    x.lineCap = x.lineJoin = 'round';
    function run(p) {
      for (j = 1; j < p.length; j++) {
        var v = hyp(p[j][0] - p[j - 1][0], p[j][1] - p[j - 1][1]);
        x.lineWidth = clamp(8 - v * 90, 3, 7);
        x.beginPath();
        x.moveTo(p[j - 1][0] * 588, (1 - p[j - 1][1]) * 756);
        x.lineTo(p[j][0] * 588, (1 - p[j][1]) * 756);
        x.stroke();
      }
    }
    for (i = 0; i < ink.length; i++) run(ink[i]);
    if (auto > 0) {
      var p = [];
      for (i = 0; i <= 150 * auto; i++) p.push(scrib(i / 150));
      run(p);
    }
    T.up();
  }
  var led = -1;
  function drawScreen(m) {
    var n = Math.round(clamp(m * 1.15, 0, 1) * 12);
    if (n === led) return;
    led = n;
    var T = R.lcd,
      x = T.x,
      i,
      w = m > 0.6 ? 'WET' : m > 0.07 ? 'DAMP' : 'DRY',
      cl = m > 0.6 ? '#ff5a3c' : m > 0.07 ? '#ffc21f' : '#58d873';
    x.fillStyle = '#0a1116';
    x.fillRect(0, 0, 192, 384);
    x.fillStyle = cl;
    x.font = '700 ' + (w.length > 3 ? 56 : 70) + 'px ' + FAM;
    x.textAlign = 'center';
    x.fillText(w, 96, 356);
    for (i = 0; i < 12; i++) {
      var on = i < max(1, n),
        c = i > 7 ? '#ff5a3c' : i > 3 ? '#ffc21f' : '#58d873';
      x.globalAlpha = on ? 1 : 0.13;
      x.fillStyle = c;
      x.fillRect(38, 256 - i * 21, 116, 13);
    }
    x.globalAlpha = 1;
    T.up();
  }

  // ───────── видеопамять ─────────
  var R = null,
    inited = false,
    failed = false,
    SHN = 2048;
  function build() {
    var J = [];
    R = { mats: [] };
    FAM = css('--disp', 'Geist, sans-serif');
    KINDS.forEach(function (k) {
      J.push(function () {
        var p = prog(VS, FSX(k, k[0] !== 0 && k[0] < 8, 0));
        R.mats.push(p);
        return !!p;
      });
    });
    J.push(function () {
      R.plainCut = prog(VS, FSX([0], 1, 0));
      return !!R.plainCut;
    });
    J.push(function () {
      R.low = prog(VS, FSX([0, 1, 2, 4, 5, 6, 7, 8, 9, 10], 1, 1));
      return !!R.low;
    });
    J.push(function () {
      R.sh = prog(VS_SH, FS_SH);
      return !!R.sh;
    });
    J.push(function () {
      R.half = prog(VQ, FS_HALF);
      return !!R.half;
    });
    J.push(function () {
      R.wall = prog(VQ, FS_WALL);
      return !!R.wall;
    });
    J.push(function () {
      R.floor = prog(VQ, FS_FLOOR);
      return !!R.floor;
    });
    J.push(function () {
      R.cube = cube();
    });
    J.push(function () {
      R.quad = quad();
    });
    J.push(function () {
      R.board = board();
    });
    J.push(function () {
      R.meter = solid(meterF, [-26, -48, -13], [26, 58, 13], 1.8);
    });
    J.push(function () {
      R.bump = solid(bumpF, [-28, -50, -11], [28, 50, 11], 1.6);
    });
    J.push(function () {
      R.pin = solid(
        function (x, y, z) {
          return cyl(max(0.35, 1.7 - max(0, y - 2) * 0.13), 10, 0.3, hyp(x, z), y);
        },
        [-3, -11, -3],
        [3, 12, 3],
        0.7,
      );
    });
    J.push(function () {
      R.fan = solid(fanF, [-108, -62, -44], [108, 62, 44], 3.2);
    });
    J.push(function () {
      R.grill = grille();
    });
    J.push(function () {
      R.drum = solid(drumF, [-91, -54, -46], [91, 54, 46], 2.6);
    });
    J.push(function () {
      R.rot = solid(rotF, [-43, -43, -14], [43, 43, 14], 2.2);
    });
    J.push(function () {
      R.nap = solid(
        function (x, y, z) {
          return cyl(12.5, 62, 3.5, hyp(y, z), x);
        },
        [-66, -15, -15],
        [66, 15, 15],
        1.8,
      );
    });
    J.push(function () {
      R.wire = solid(wireF, [-6, -72, -6], [78, 6, 28], 1.5);
    });
    J.push(function () {
      R.grip = solid(gripF, [-12, -164, 8], [12, -54, 60], 1.7);
    });
    J.push(function () {
      R.dlo = solid(dehLo, [-96, -104, -84], [96, 38, 84], 4.4);
    });
    J.push(function () {
      R.dup = solid(dehUp, [-96, 16, -84], [96, 98, 84], 3.6);
    });
    J.push(function () {
      R.dbar = solid(dehBar, [-92, -88, 76], [92, 42, 92], 2.6);
    });
    J.push(function () {
      R.rope = [0, 1].map(function () {
        return new Mesh(new Float32Array(90 * 8 * 8), gridIdx(90, 8, true), true);
      });
      R.order = tex(588, 756);
      R.quote = tex(588, 756);
      R.photo = tex(600, 756);
      R.lcd = tex(192, 384);
      R.plate = tex(512, 160);
      R.pOrder = new Paper(196, 252);
      R.pQuote = new Paper(196, 252);
      R.pPhoto = new Paper(200, 252);
      var x = R.plate.x;
      x.fillStyle = '#c9cfd3';
      x.fillRect(0, 0, 512, 160);
      x.fillStyle = '#12181c';
      x.font = '700 58px ' + FAM;
      x.fillText('LGR', 28, 74);
      x.font = '600 44px ' + FAM;
      x.fillText('Dehumidifier', 28, 128);
      R.plate.up();
      print();
      R.mf = gl.createTexture();
      R.mk = gl.createTexture();
      R.none = gl.createVertexArray();
      R.shT = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, R.shT);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SHN, SHN);
      par(gl.NEAREST, gl.NEAREST);
      R.shF = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, R.shF);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, R.shT, 0);
      gl.drawBuffers([gl.NONE]);
      gl.readBuffer(gl.NONE);
      R.wF = gl.createFramebuffer();
      R.rF = gl.createFramebuffer();
    });
    return J;
  }
  // подготовка мелкими шагами: между ними страница успевает отвечать на прокрутку и нажатия
  function chunks(J, done) {
    var t = performance.now(),
      j;
    while ((j = J.shift())) {
      if (j() === false) return fail();
      if (performance.now() - t > 10) break;
    }
    if (failed) return;
    if (J.length) setTimeout(chunks, 0, J, done);
    else done();
  }
  function par(mi, ma) {
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mi);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, ma);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }
  function print() {
    form(
      R.quote,
      'Repair estimate',
      ['Insulation', 'Drywall and finish', 'Baseboard', 'Paint'],
      'Quoted by our reconstruction team',
      true,
    );
    R.quote.up();
    drawOrder();
    var P = R.photo,
      x = P.x,
      im = sec.querySelector('.process__photo img');
    x.fillStyle = '#fcfbf8';
    x.fillRect(0, 0, 600, 756);
    x.fillStyle = '#8f8676';
    x.fillRect(26, 26, 548, 640);
    if (im && im.complete && im.naturalWidth) {
      var sw = im.naturalWidth,
        sh = (sw * 640) / 548;
      x.drawImage(im, 0, min(im.naturalHeight - sh, im.naturalHeight * 0.06), sw, sh, 26, 26, 548, 640);
    }
    x.fillStyle = '#2b4254';
    x.font = '500 29px ' + FAM;
    x.fillText('Air movers on a drying job', 28, 718);
    P.up();
  }
  function targets(w, h) {
    // тени и зеркало — в половинном размере
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE5);
    if (R.wT) {
      gl.deleteTexture(R.wT);
      gl.deleteTexture(R.rT);
      gl.deleteRenderbuffer(R.rD);
    }
    R.w2 = Math.ceil(w / 2);
    R.h2 = Math.ceil(h / 2);
    R.wT = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, R.wT);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R8, R.w2, R.h2);
    par(gl.LINEAR, gl.LINEAR);
    gl.bindFramebuffer(gl.FRAMEBUFFER, R.wF);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, R.wT, 0);
    R.rT = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, R.rT);
    gl.texStorage2D(gl.TEXTURE_2D, 6, gl.RGBA8, R.w2, R.h2);
    par(gl.LINEAR_MIPMAP_LINEAR, gl.LINEAR);
    R.rD = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, R.rD);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, R.w2, R.h2);
    gl.bindFramebuffer(gl.FRAMEBUFFER, R.rF);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, R.rT, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, R.rD);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  function sweep(m, P, n, rings, sides, rad, coil, turns, tb) {
    var d = m.d,
      o = 0,
      i,
      j,
      up = [0, 0, 1],
      A = new Float32Array(rings * 3),
      B = new Float32Array(rings * 3),
      Nn = new Float32Array(rings * 3),
      C = new Float32Array(rings * 3);
    for (i = 0; i < rings; i++) {
      var s = (i / (rings - 1)) * (n - 1),
        k = min(n - 2, Math.floor(s)),
        t = s - k,
        a = max(0, k - 1) * 3,
        b = k * 3,
        c = b + 3,
        e = min(n - 1, k + 2) * 3,
        t2 = t * t,
        t3 = t2 * t;
      for (j = 0; j < 3; j++)
        A[i * 3 + j] =
          0.5 *
          (2 * P[b + j] +
            (P[c + j] - P[a + j]) * t +
            (2 * P[a + j] - 5 * P[b + j] + 4 * P[c + j] - P[e + j]) * t2 +
            (3 * P[b + j] - P[a + j] - 3 * P[c + j] + P[e + j]) * t3);
    }
    function frame(S) {
      for (i = 0; i < rings; i++) {
        var p = max(0, i - 1) * 3,
          q = min(rings - 1, i + 1) * 3,
          x = S[q] - S[p],
          y = S[q + 1] - S[p + 1],
          z = S[q + 2] - S[p + 2],
          l = hyp(x, y, z) || 1;
        x /= l;
        y /= l;
        z /= l;
        var dd = up[0] * x + up[1] * y + up[2] * z,
          ux = up[0] - x * dd,
          uy = up[1] - y * dd,
          uz = up[2] - z * dd;
        l = hyp(ux, uy, uz) || 1;
        up = [ux / l, uy / l, uz / l];
        Nn[i * 3] = up[0];
        Nn[i * 3 + 1] = up[1];
        Nn[i * 3 + 2] = up[2];
        B[i * 3] = y * up[2] - z * up[1];
        B[i * 3 + 1] = z * up[0] - x * up[2];
        B[i * 3 + 2] = x * up[1] - y * up[0];
      }
    }
    frame(A);
    if (coil) {
      for (i = 0; i < rings; i++) {
        var f = i / (rings - 1),
          cr = coil * ss(0, tb, f) * ss(1, 1 - tb, f),
          an = f * turns * 2 * PI,
          ca = cos(an) * cr,
          sa = sin(an) * cr;
        for (j = 0; j < 3; j++) C[i * 3 + j] = A[i * 3 + j] + Nn[i * 3 + j] * ca + B[i * 3 + j] * sa;
      }
      A = C;
      up = [0, 0, 1];
      frame(A);
    }
    for (i = 0; i < rings; i++)
      for (j = 0; j < sides; j++) {
        var th = (j / sides) * 2 * PI,
          x1 = cos(th),
          y1 = sin(th),
          nx = Nn[i * 3] * x1 + B[i * 3] * y1,
          ny = Nn[i * 3 + 1] * x1 + B[i * 3 + 1] * y1,
          nz = Nn[i * 3 + 2] * x1 + B[i * 3 + 2] * y1;
        d[o++] = A[i * 3] + nx * rad;
        d[o++] = A[i * 3 + 1] + ny * rad;
        d[o++] = A[i * 3 + 2] + nz * rad;
        d[o++] = nx;
        d[o++] = ny;
        d[o++] = nz;
        d[o++] = 0;
        d[o++] = 0;
      }
    m.up();
  }
  function mat(x, y, z, az, ay, ax, s) {
    var c = cos(az || 0),
      q = sin(az || 0),
      c2 = cos(ay || 0),
      s2 = sin(ay || 0),
      c3 = cos(ax || 0),
      s3 = sin(ax || 0);
    s = s || 1;
    return new Float32Array([
      c * c2 * s,
      q * c2 * s,
      -s2 * s,
      0,
      (c * s2 * s3 - q * c3) * s,
      (q * s2 * s3 + c * c3) * s,
      c2 * s3 * s,
      0,
      (c * s2 * c3 + q * s3) * s,
      (q * s2 * c3 - c * s3) * s,
      c2 * c3 * s,
      0,
      x,
      y,
      z,
      1,
    ]);
  }

  // ───────── раскладка сцены ─────────
  var G = {},
    DPR = 2,
    FW = 256,
    FH = 96,
    MW = 144,
    MH = 60,
    F0 = new Float32Array(FW * FH),
    MK = new Float32Array(MW * MH),
    MT = new Float32Array(MW * MH),
    MB = new Uint8Array(MW * MH),
    mkDirty = true;
  function f0(x, y) {
    // насколько сыро в этой точке стены: подсос от пола и отдельное скрытое пятно выше
    var u = (x - G.cx) / (G.ow / 2 + 12),
      v = (y - G.F) / G.fh,
      e = ss(1.02, 0.7, abs(u)),
      h =
        (0.46 + 0.42 * exp(-(u + 0.34) * (u + 0.34) * 7) + 0.1 * exp(-(u - 0.3) * (u - 0.3) * 30)) *
          (0.86 + 0.3 * noise(x * 0.013 + 4, 2)) +
        0.05 * (noise(x * 0.045, y * 0.045) - 0.5),
      a = e * clamp(1.05 - v / max(h, 0.05), 0, 1);
    var dx = (x - G.cx - G.ow * 0.27) / (G.fh * 0.3),
      dy = (y - G.F - G.fh * 0.83) / (G.fh * 0.2),
      d = dx * dx + dy * dy + 0.5 * (noise(x * 0.03, y * 0.03 + 7) - 0.5),
      b = 0.86 * clamp(1.08 - d, 0, 1);
    a = a * (0.9 + 0.2 * noise(x * 0.02, y * 0.02));
    return clamp(1 - (1 - a) * (1 - b), 0, 1);
  }
  function callBar(r) {
    var m = document.querySelector('.mcall');
    return m && getComputedStyle(m).display !== 'none' ? m.offsetHeight + 12 : 0;
  }
  // пункты едут вверх один к одному со скроллом, сцена стоит. y0 — где первый пункт в начале, yT — на этой высоте пункт становится текущим, yE — где останавливается последний
  var B = { P: 0, L: 1, e: [0, 1, 2, 3, 4, 5] };
  function rail() {
    var H = sheet.clientHeight,
      two = getComputedStyle(sheet).gridTemplateColumns.split(' ').length > 1,
      h2 = side.querySelector('.h2'),
      top0 = 0,
      n = h2,
      bh = 0,
      i;
    if (!H) return;
    while (n && n !== sheet) {
      top0 += n.offsetTop;
      n = n.offsetParent;
    }
    steps.forEach(function (s) {
      bh = max(bh, s.offsetHeight);
    });
    var P = Math.round(max(H * 0.38, bh + 60)),
      win = Math.round(two ? max(H * 0.53, top0 + bh + 70) : max(H * 0.5, top0 + h2.offsetHeight + bh + 66));
    B.two = two;
    B.P = P;
    B.y0 = two ? top0 + P * 0.22 : top0 + h2.offsetHeight + 24;
    B.yE = two ? top0 : top0 + 14;
    B.yT = min(two ? top0 + P * 0.45 : 1e4, win - bh - 44);
    B.S = B.y0 + 4 * P - B.yE;
    B.L = Math.round(B.S + P * 0.34);
    B.win = win;
    B.e = [0];
    for (i = 1; i < 5; i++) B.e.push(B.y0 + i * P - B.yT);
    B.e.push(B.L);
    sec.style.setProperty('--pin', B.L + 'px');
    listEl.style.setProperty('--win', win + 'px');
    ride();
  }
  function ride() {
    if (!B.P) return;
    var q = clamp(progress().s, 0, B.S);
    steps.forEach(function (s, i) {
      s.style.transform = 'translate3d(0,' + (B.y0 + i * B.P - q).toFixed(2) + 'px,0)';
    });
    side.style.transform = B.two ? '' : 'translate3d(0,' + -q.toFixed(2) + 'px,0)';
  }
  function textEnd() {
    return B.win;
  }
  function layout() {
    rail();
    var W = sheet.clientWidth,
      H = sheet.clientHeight,
      two = getComputedStyle(sheet).gridTemplateColumns.split(' ').length > 1,
      u = !two ? (W < 640 ? 0.66 : clamp(W / 720, 0.9, 1.25)) : clamp(min(W / 1400, H / 860), 0.7, 1.45),
      r = sheet.getBoundingClientRect(),
      a = side.getBoundingClientRect(),
      tx = steps[0].lastElementChild.getBoundingClientRect(),
      call = two ? 0 : callBar(r),
      hb = hint.getBoundingClientRect().bottom - r.top;
    if (!W || !H) return;
    var dpr = min(DPR, max(1, window.devicePixelRatio || 1), sqrt(3e6 / (W * H)));
    G.W = W;
    G.H = H;
    G.u = u;
    G.w = W / u;
    G.h = H / u;
    G.dpr = dpr;
    G.two = two;
    var lb = textEnd(r, two);
    G.F = (two ? clamp(G.h * 0.185, 92, 158) : clamp(G.h * 0.12, 60, 158)) + (call / u) * 0.86;
    G.x0 = -G.w / 2;
    G.zw = two ? (a.right - r.left) / u + 26 : G.w;
    var top = two ? (H - hb - 14) / u : min(G.h * 0.52, (H - lb - 10) / u);
    G.zh = max(120, top - G.F);
    G.fh = min(262, G.zh * 0.88);
    G.ow = two ? min(640, a.width / u - 40) : min(640, G.w - 60);
    G.cx = two ? G.x0 + (a.left - r.left) / u + 24 + G.ow / 2 : 0;
    G.tx = (tx.left - r.left) / u + G.x0;
    G.oh = min(168, G.fh * 0.64);
    G.n = G.ow > 460 ? 3 : 2;
    G.ns = G.n === 3 ? 5 : 3;
    G.pw = G.ow / G.n;
    G.X0 = G.cx - G.ow / 2;
    G.ey = G.F + 330;
    G.docs = two && (H - lb) / u - G.F - 50 > 112;
    G.dk = G.docs
      ? clamp(((H - lb) / u - G.F - 66) / 252, 0.42, min(0.62, ((r.right - tx.left) / u - 60) / 3 / 214))
      : 0.5;
    var cw = Math.round(W * dpr),
      ch = Math.round(H * dpr);
    if (cv.width !== cw || cv.height !== ch || !R.wT) {
      cv.width = cw;
      cv.height = ch;
      targets(cw, ch);
    }
    var i, j;
    for (j = 0; j < FH; j++)
      for (i = 0; i < FW; i++)
        F0[j * FW + i] = f0(G.x0 + ((i + 0.5) / FW) * G.zw, G.F + ((j + 0.5) / FH) * (G.fh * 1.25));
    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_2D, R.mf);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, FW, FH, 0, gl.RED, gl.FLOAT, F0);
    par(gl.LINEAR, gl.LINEAR);
    if (!R.batt || R.bw !== G.pw) {
      R.bw = G.pw;
      R.batt = [0, 1, 2].map(function (k) {
        return batt(G.pw - 22 - k * 0.01, G.oh + 34);
      });
    }
    // малярная лента идёт по краю сырости короткими прямыми кусками, как её клеят на объекте
    var P = [],
      n = G.n * 2 + 1,
      xs,
      y;
    G.tape = [];
    for (i = 0; i <= n; i++) {
      xs = G.X0 - 22 + ((G.ow + 44) * i) / n;
      var best = 0;
      for (j = -3; j <= 3; j++)
        for (y = G.fh * 1.2; y > 50; y -= 4)
          if (f0(xs + (j * G.ow) / n / 6, G.F + y) > 0.07) {
            best = max(best, y);
            break;
          }
      P.push([xs, G.F + max(best, 62) + 13]);
    }
    G.tape.push([P[0][0], G.F + 47, P[0][0], P[0][1] + 5]);
    for (i = 0; i < n; i++) G.tape.push([P[i][0], P[i][1], P[i + 1][0], P[i + 1][1]]);
    G.tape.push([P[n][0], P[n][1] + 5, P[n][0], G.F + 47]);
    zone.style.width = G.zw * u + 'px';
    zone.style.height = (G.F + G.zh) * u + 'px';
    if (S) {
      snapDocs();
    }
    mkDirty = true;
  }

  // ───────── движение: каждая вещь на своей пружине ─────────
  function Sp(k, c, x) {
    this.k = k;
    this.c = c;
    this.x = this.t = x || 0;
    this.v = 0;
  }
  Sp.prototype.step = function (dt) {
    if (calm) {
      this.x = this.t;
      this.v = 0;
      return this.x;
    }
    var n = Math.ceil(dt / 0.006),
      h = dt / n;
    while (n--) {
      this.v += (this.k * (this.t - this.x) - this.c * this.v) * h;
      this.x += this.v * h;
    }
    if (abs(this.t - this.x) < 4e-4 && abs(this.v) < 4e-3) {
      this.x = this.t;
      this.v = 0;
    }
    return this.x;
  };
  function go(x, t, dt, sp) {
    return calm ? t : x < t ? min(t, x + dt * sp) : max(t, x - dt * sp);
  }
  var S = null,
    cur = -1,
    T01 = 0,
    time = 0,
    P = { x: 0, y: 0, on: false, nx: 0 },
    demo = calm ? 1 : 0,
    demoOn = true,
    puddle = 1,
    dry = 0,
    fill = 0,
    tape = 0,
    signed = false,
    signT = 0,
    fansOn = true,
    spin = 0,
    ang = 0,
    pulled = [0, 0, 0],
    big = null,
    stroke = null,
    fresh = false,
    mud = 0,
    paintK = 0,
    wet = 0;
  function pose(x, y, z, a, s) {
    return {
      x: new Sp(46, 13, x),
      y: new Sp(46, 13, y),
      z: new Sp(46, 12.5, z),
      a: new Sp(50, 11, a || 0),
      s: new Sp(46, 13, s || 1),
    };
  }
  function aim(p, x, y, z, a, s) {
    p.x.t = x;
    p.y.t = y;
    p.z.t = z;
    p.a.t = a;
    p.s.t = s;
  }
  function jump(p) {
    ['x', 'y', 'z', 'a', 's'].forEach(function (k) {
      p[k].x = p[k].t;
      p[k].v = 0;
    });
  }
  function start() {
    S = {
      mx: new Sp(150, 21, G.X0 + 40),
      my: new Sp(150, 21, G.F + 90),
      mz: new Sp(120, 20, 0),
      ma: new Sp(90, 15, 0),
      rz: new Sp(60, 14, 330),
      ex: new Sp(30, 11, 0),
      base: new Sp(16, 8, 0),
      pan: [0, 1, 2].map(function () {
        return new Sp(13, 7.2, 0);
      }),
      ins: [0, 1, 2].map(function () {
        return new Sp(13, 7.2, 0);
      }),
      g: [0, 1, 2].map(function () {
        return new Sp(15, 7.6, 0);
      }),
      order: pose(G.x0 - 260, G.F + 150, 160, -0.3, 1),
      photo: pose(G.w / 2 + 160, G.F + 130, 120, 0.4, G.dk),
      quote: pose(G.w / 2 + 160, G.F + 130, 120, 0.4, G.dk),
    };
  }
  function spot(i) {
    return [
      G.tx + 14 + 98 * G.dk + i * (196 * G.dk + 24),
      G.F + 58 + 126 * G.dk + 4,
      2.5,
      [0.035, -0.022, 0.03][i],
      G.dk,
    ];
  }
  function snapDocs() {
    aims();
    jump(S.photo);
    jump(S.order);
    jump(S.quote);
  }
  function aims() {
    var s = cur,
      t = T01,
      hold = [G.cx + (G.two ? 6 : 0), G.F + G.zh * 0.47, 170],
      hk = min(1.12, (G.zh * 0.8) / 252),
      a,
      i;
    S.base.t = s === 2 || s === 3 || (s === 4 && paintK < 1) ? 1 : 0;
    for (i = 0; i < 3; i++) {
      S.pan[i].t =
        (s === 2 && (t > 0.12 + 0.17 * i || pulled[i])) || s === 3 || (s === 4 && t < 0.05 + 0.07 * i)
          ? 1
          : 0;
      S.ins[i].t = i < G.n - 1 && ((s === 2 && t > 0.66 + 0.1 * i) || s === 3) ? 1 : 0;
      S.g[i].t = s === 3 || (s === 4 && t < 0.05) ? 1 : 0;
    }
    a = spot(0);
    if (s > 0 || t > 0.3) {
      if (G.docs) aim(S.photo, a[0], a[1], a[2], a[3], a[4]);
      else aim(S.photo, G.w / 2 + 160, a[1], 120, 0.4, G.dk);
    } else aim(S.photo, G.w / 2 + 160, G.F + 130, 120, 0.4, G.dk);
    a = spot(1);
    if (s < 1) aim(S.order, G.x0 - 260, G.F + 120, 160, -0.3, hk);
    else if (s === 1 && !(signed && signT > 1.25)) aim(S.order, hold[0], hold[1], hold[2], -0.045, hk);
    else if (G.docs) aim(S.order, a[0], a[1], a[2], a[3], a[4]);
    else aim(S.order, G.x0 - 280, G.F + G.zh * 0.7, 160, -0.4, hk);
    a = spot(2);
    if (s === 4 && t > 0.45) {
      if (G.docs) aim(S.quote, a[0], a[1], a[2], a[3], a[4]);
      else if (paintK === 1) aim(S.quote, G.cx - G.ow * 0.24, G.F + 60 + 126 * 0.62, 2.5, -0.035, 0.62);
      else aim(S.quote, G.x0 - 260, G.F + 130, 120, -0.4, 0.62);
    } else aim(S.quote, G.w / 2 + 160, G.F + 130, 120, 0.4, G.dk);
    if (big && G.docs) aim(S[big], G.cx + 20, G.F + G.zh * 0.5, 240, -0.03, min(1.25, (G.zh * 0.86) / 252));
  }
  function progress() {
    var r = sec.getBoundingClientRect(),
      cs = getComputedStyle(sec),
      top = parseFloat(getComputedStyle(sheet).top) || 0,
      y0 = r.top + parseFloat(cs.paddingTop),
      len = r.height - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - sheet.offsetHeight;
    var s = clamp(top - y0, 0, len),
      e = B.e,
      k = 0;
    while (k < 4 && s >= e[k + 1]) k++;
    return {
      d: min(4.99999, k + clamp((s - e[k]) / max(1, e[k + 1] - e[k]), 0, 0.99999)),
      s: s,
      y: y0 + scrollY - top,
      len: len,
    };
  }
  function setStep(s) {
    if (s === cur) return;
    cur = s;
    big = null;
    steps.forEach(function (el, i) {
      el.classList.toggle('is-cur', i === s);
      el.classList.toggle('is-past', i < s);
      var b = el.querySelector('.pstep__b');
      if (b) {
        if (i === s) b.setAttribute('aria-current', 'step');
        else b.removeAttribute('aria-current');
      }
    });
    if (s === 0) {
      signed = false;
      signT = 0;
      ink = [];
      auto = 0;
      drawOrder();
    }
    if (s >= 2 && !signed) {
      signed = true;
      signT = 9;
      auto = ink.length ? 0 : 1;
      drawOrder();
    }
    if (s < 2) pulled = [0, 0, 0];
    if (s < 3) fansOn = true;
    tellZone();
  }
  function tellZone() {
    zone.className =
      'proc__zone' + (big ? '' : cur === 1 && !signed ? ' has-pen' : cur === 2 ? ' has-hand' : ' has-meter');
  }
  var said = '';
  function tell() {
    var t,
      act = false,
      all = (pulled[0] && pulled[1] && (G.n < 3 || pulled[2])) || T01 > 0.46;
    if (cur === 0) t = 'Move the meter along the wall';
    else if (cur === 1) {
      act = !signed;
      t = signed ? 'Approved. The water comes out first.' : 'Sign to start the work';
    } else if (cur === 2) {
      act = !all;
      t = all ? 'Only what can’t dry in place comes out' : 'Pull the next panel';
    } else if (cur === 3) {
      act = true;
      t = fansOn ? 'Turn the air movers off' : 'Turn the air movers back on';
    } else t = paintK < 1 ? 'Closing the wall back up' : 'Now try to find a wet spot';
    if (t === said) return;
    said = t;
    hint.classList.add('is-swap');
    clearTimeout(tell.t);
    tell.t = setTimeout(
      function () {
        hint.textContent = said;
        hint.disabled = !act;
        hint.classList.remove('is-swap');
      },
      calm ? 0 : 230,
    );
  }
  function sign() {
    if (signed || cur !== 1) return;
    signed = true;
    signT = 0;
    tellZone();
    wake();
  }
  function pull(i) {
    if (i == null) for (i = 0; i < G.n; i++) if (!pulled[i] && S.pan[i].t < 1) break;
    if (i < G.n) {
      pulled[i] = 1;
      buzz(10);
    }
    wake();
  }
  function buzz(n) {
    if (navigator.vibrate)
      try {
        navigator.vibrate(n);
      } catch (e) {
        /* вибрации может не быть */
      }
  }
  function read() {
    return max(0, f0(S.mx.x, S.my.x) - dry) * (S.my.x > G.F ? 1 : 0);
  }

  function advance(dt) {
    var pr = progress(),
      i,
      busy = false;
    T01 = pr.d - floor(pr.d);
    setStep(min(4, floor(pr.d)));
    time += dt;
    aims();
    tell();
    // прибор: сам проходит по стене, пока до него не дотронулись, потом едет за рукой
    var free = cur !== 1 && !big && !(cur === 2);
    if (demoOn && cur === 0) {
      demo += dt / 5.2;
      var q = min(1, demo),
        sx = G.X0 + 26 + (G.ow - 60) * q;
      S.mx.t = sx;
      S.my.t = G.F + G.fh * (0.34 + 0.36 * q + 0.17 * sin(q * 15));
      busy = demo < 1.15;
    } else if (free && P.on) {
      S.mx.t = clamp(P.x, G.x0 + 20, G.x0 + G.zw);
      S.my.t = clamp(P.y, G.F + 50, G.F + G.zh);
    } else if (cur === 3 && !P.on) {
      S.mx.t = G.cx + G.ow * 0.27;
      S.my.t = G.F + G.fh * 0.83;
    } else if (cur === 4 && !P.on) {
      S.mx.t = G.cx + G.ow * 0.27;
      S.my.t = G.F + G.fh * 0.83;
    }
    var rolling = cur === 4 && paintK < 1;
    if (rolling) free = false;
    S.rz.t = rolling && mud > 0.6 && paintK < 0.995 ? 0 : 330;
    S.mz.t = free ? 0 : 330;
    S.ma.t = clamp(-S.mx.v * 0.0007, -0.28, 0.28);
    S.ex.t = P.near ? P.nx * 78 : 0;
    var L = [S.mx, S.my, S.mz, S.rz, S.ma, S.ex, S.base].concat(S.pan, S.ins, S.g);
    ['order', 'photo', 'quote'].forEach(function (k) {
      var p = S[k];
      L.push(p.x, p.y, p.z, p.a, p.s);
    });
    for (i = 0; i < L.length; i++) {
      L[i].step(dt);
      if (L[i].v || L[i].x !== L[i].t) busy = true;
    }
    if (signed && cur >= 1) {
      if (signT < 9) {
        signT += dt;
        busy = true;
        if (!ink.length && auto < 1) {
          auto = calm ? 1 : min(1, signT / 0.95);
          drawOrder();
        }
      }
    } else if (cur === 1 && T01 > 0.62) sign();
    if (cur === 4) fresh = true;
    else if (cur < 2 || S.pan[0].x + S.pan[1].x + (G.n > 2 ? S.pan[2].x : 1) > 2.95) fresh = false;
    var seat = true;
    for (i = 0; i < G.n; i++) if (S.pan[i].x > 0.004) seat = false;
    var m0 = mud;
    mud = go(mud, fresh && seat ? 1 : 0, dt, fresh ? 0.9 : 9);
    var p0 = paintK;
    paintK = fresh ? go(paintK, seat && mud === 1 ? 1 : 0, dt, seat ? 0.33 : 9) : 0;
    wet = go(wet, paintK > 0 && paintK < 1 ? 1 : 0, dt, paintK === 1 ? 0.45 : 4);
    if (mud !== m0 || paintK !== p0 || wet > 0) busy = true;
    var a = [puddle, dry, fill, tape, spin];
    puddle = go(puddle, cur < 1 || (cur === 1 && !(signed && signT > 0.9)) ? 1 : 0, dt, 0.62);
    var dt1 = cur < 3 ? 0 : cur === 3 ? 0.06 + T01 * 0.94 : 1.2;
    if (cur === 3 && !fansOn) dt1 = min(dry, dt1);
    dry += calm ? dt1 - dry : (dt1 - dry) * (1 - exp(-dt * 3.2));
    if (abs(dt1 - dry) < 0.002) dry = dt1;
    fill = go(fill, cur > 0 || T01 > 0.62 ? 1 : 0, dt, 0.9);
    tape = go(tape, (cur === 0 && T01 > 0.42) || cur === 1 ? 1 : 0, dt, cur > 1 ? 1.6 : 0.75);
    var st = fansOn && cur === 3 && !calm ? 15 : 0;
    spin += (st - spin) * (1 - exp(-dt * (st ? 1.6 : 1.1)));
    if (spin < 0.08 && !st) spin = 0;
    ang += spin * dt;
    if (spin) busy = true;
    [puddle, dry, fill, tape, spin].forEach(function (x, k) {
      if (x !== a[k]) busy = true;
    });
    if (free && S.mz.x < 40) {
      var cxm = ((S.mx.x - G.x0) / G.zw) * MW,
        cym = ((S.my.x - G.F) / (G.fh * 1.25)) * MH,
        rx = (74 / G.zw) * MW,
        ry = (74 / (G.fh * 1.25)) * MH,
        j;
      for (j = max(0, floor(cym - ry)); j < min(MH, cym + ry); j++)
        for (i = max(0, floor(cxm - rx)); i < min(MW, cxm + rx); i++) {
          var d = hyp((i - cxm) / rx, (j - cym) / ry),
            v = ss(1, 0.45, d);
          if (v > MT[j * MW + i]) {
            MT[j * MW + i] = v;
            mkDirty = true;
          }
        }
    }
    if (mkDirty) {
      var mv = false;
      for (i = 0; i < MK.length; i++) {
        var df = MT[i] - MK[i];
        if (df > 0.004) {
          MK[i] += calm ? df : df * (1 - exp(-dt * 6));
          mv = true;
        }
        MB[i] = MK[i] * 255;
      }
      mkDirty = mv;
      busy = busy || mv;
      gl.activeTexture(gl.TEXTURE5);
      gl.bindTexture(gl.TEXTURE_2D, R.mk);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, MW, MH, 0, gl.RED, gl.UNSIGNED_BYTE, MB);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      par(gl.LINEAR, gl.LINEAR);
    }
    drawScreen(read());
    placeDocs();
    return busy;
  }

  // ───────── что стоит в кадре ─────────
  var ID = mat(0, 0, 0),
    ONE = [1, 1, 1];
  function mul(a, b) {
    var o = new Float32Array(16),
      i,
      j,
      k;
    for (i = 0; i < 4; i++)
      for (j = 0; j < 4; j++) {
        var s = 0;
        for (k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k];
        o[i * 4 + j] = s;
      }
    return o;
  }
  function items() {
    var A = [],
      i,
      x,
      q,
      M,
      F = G.F,
      clip = [G.X0, G.X0 + G.ow, F, F + G.oh],
      pine = [0.6, 0.4, 0.2];
    function add(m, M, k, c, ro, o) {
      o = o || {};
      o.m = m;
      o.M = M;
      o.k = k;
      o.c = c;
      o.ro = ro;
      A.push(o);
      return o;
    }
    var open = 0;
    for (i = 0; i < G.n; i++) open = max(open, S.pan[i].x);
    if (open > 0.002) {
      // внутри стены: обшивка, нижний брус, стойки, утеплитель
      add(R.cube, mat(G.cx, F + G.oh / 2 + 20, -68), 0, [0.23, 0.19, 0.14], 0.9, {
        s: [G.ow + 160, G.oh + 120, 4],
        clip: clip,
        bu: 0.25,
        bs: 0.2,
      });
      add(R.cube, mat(G.cx, F - 2, -34), 0, [0.42, 0.4, 0.37], 0.9, {
        s: [G.ow + 160, 4.2, 70],
        clip: clip,
        bu: 0.2,
        bs: 0.15,
      });
      add(R.cube, mat(G.cx, F + 11, -39), 5, pine, 0.7, {
        s: [G.ow + 160, 22, 54],
        clip: clip,
        ax: 1,
        po: [3, 5],
      });
      for (i = 0; i <= G.n; i++) {
        x = G.X0 + i * G.pw + (i === 0 ? 8 : i === G.n ? -8 : 0);
        add(R.cube, mat(x, F + 22 + G.oh / 2 + 20, -39), 5, pine, 0.7, {
          s: [22, G.oh + 60, 54],
          clip: clip,
          po: [i * 2.7 + 1, i * 1.3],
        });
      }
      for (i = 0; i < G.n; i++) {
        q = S.ins[i].x;
        if (q < 0.99) {
          M = away(G.X0 + G.pw * (i + 0.5), F + 22 + (G.oh + 34) / 2, -42, q, i);
          add(R.batt[i], M, 6, ONE, 0.95, { clip: q < 0.02 ? clip : null });
        }
      }
      [G.X0 - 20, G.X0 + G.ow + 20].forEach(function (e) {
        add(R.cube, mat(e, F + G.oh / 2, -6.6), 7, ONE, 0.8, { s: [40, G.oh + 30, 12], clip: clip, lit: 1 });
      });
    }
    for (i = 0; i < G.n; i++) {
      q = S.pan[i].x;
      if (q > 0.002 && q < 0.985) {
        x = G.X0 + G.pw * (i + 0.5);
        add(R.cube, away(x, F + G.oh / 2, -6, q, i), 7, ONE, 0.8, {
          s: [G.pw - 1, G.oh, 12],
          po: [x, F + G.oh / 2],
          lit: ss(0, 0.09, q),
        });
      }
    }
    q = S.base.x;
    var wh = [0.8, 0.785, 0.74],
      xl = G.x0 - 40,
      xr = -xl;
    if (q < 0.002) add(R.board, mat(0, F, 0), 0, wh, 0.36, { s: [xr - xl, 1, 1] });
    else {
      add(R.board, mat((xl + G.X0) / 2, F, 0), 0, wh, 0.36, { s: [G.X0 - xl, 1, 1] });
      add(R.board, mat((xr + G.X0 + G.ow) / 2, F, 0), 0, wh, 0.36, { s: [xr - G.X0 - G.ow, 1, 1] });
      if (q < 0.985) add(R.board, away(G.cx, F, 0, q, 0), 0, wh, 0.36, { s: [G.ow, 1, 1] });
    }
    if (tape > 0)
      G.tape.forEach(function (t, k) {
        var v = clamp(tape * G.tape.length - k, 0, 1);
        if (!v) return;
        var l = hyp(t[2] - t[0], t[3] - t[1]),
          a = Math.atan2(t[3] - t[1], t[2] - t[0]),
          h = v * (l + 12);
        add(
          R.cube,
          mat(
            t[0] - cos(a) * 6 + (cos(a) * h) / 2,
            t[1] - sin(a) * 6 + (sin(a) * h) / 2,
            0.9 + (k % 2) * 0.5,
            a,
          ),
          2,
          [0.012, 0.17, 0.52],
          0.62,
          { s: [h, 10.5, 0.7], po: [k * 3.7, k], cast: 0 },
        );
      });
    // техника на полу
    var blue = [0.01, 0.155, 0.5],
      blk = [0.014, 0.015, 0.017],
      g,
      gx,
      gz,
      sc = 0.86;
    G.ao = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    (G.two
      ? [
          [G.cx - G.ow * 0.255, 226, 0.4, -1],
          [G.cx + G.ow * 0.115, 178, -0.34, -1],
        ]
      : [[G.cx - G.ow * 0.2, 200, 0.36, -1]]
    ).forEach(function (f, k) {
      g = S.g[k].x;
      if (g < 0.004) return;
      gx = f[0] + f[3] * (1 - g) * (f[0] - G.x0 + 260);
      gz = f[1];
      M = mat(gx, F + 60 * sc, gz, 0, f[2] + (1 - g) * 0.5, -0.05, sc);
      add(R.fan, M, 0, blue, 0.36);
      add(R.drum, M, 0, blk, 0.6);
      add(R.grill, M, 0, blk, 0.42, { cast: 0 });
      add(R.rot, mul(M, mat(0, 0, 2, -ang * (k ? 1.07 : 1) - k)), 0, [0.03, 0.032, 0.036], 0.4);
      G.ao.splice(k * 4, 4, gx, gz, 112 * sc, 56 * sc);
      var s1 = k ? 1 : -1,
        p = [],
        n = 9,
        j;
      for (j = 0; j < n; j++) {
        var v = j / (n - 1);
        p.push(
          gx + s1 * (70 + v * (k ? 235 : 420)),
          F + (j ? 2.7 : 20),
          k
            ? lerp(gz - 30, 46, ss(0, 0.42, v)) + 9 * sin(v * 11) * v
            : gz - 30 + sin(v * 7) * 26 * v + v * 70,
        );
      }
      sweep(R.rope[k], p, n, 90, 8, 2.7);
      add(R.rope[k], ID, 4, [0.02, 0.021, 0.024], 0.5);
    });
    g = S.g[2].x;
    if (g > 0.004) {
      gx = G.two ? G.cx + G.ow * 0.5 + 20 : G.cx + G.ow * 0.27;
      var hx = gx + (1 - g) * (G.w / 2 - gx + 220);
      gz = G.two ? 168 : 120;
      M = mat(hx, F + 101 * sc * 0.86, gz, 0, -0.5, 0, sc * 0.86);
      add(R.dlo, M, 9, blk, 0.5);
      add(R.dup, M, 0, blue, 0.36);
      add(R.dbar, M, 0, blk, 0.34);
      add(R.quad, mul(M, mat(0, -30, 76.2)), 8, ONE, 0.35, { s: [112, 35, 1], tex: R.plate.t, cast: 0 });
      G.ao.splice(8, 4, hx, gz, 112 * sc, 100 * sc);
    }
    // бумаги
    [
      ['photo', R.pPhoto, R.photo],
      ['order', R.pOrder, R.order],
      ['quote', R.pQuote, R.quote],
    ].forEach(function (d) {
      var p = S[d[0]];
      if (abs(p.x.x) > G.w / 2 + 150) return;
      var near = ss(4, 60, p.z.x);
      d[1].bend(0.35 + near * 0.5 + clamp(hyp(p.x.v, p.y.v) * 0.0011, 0, 0.9));
      M = mat(p.x.x, p.y.x, max(1.2, p.z.x), p.a.x, clamp(p.x.v * 0.0005, -0.4, 0.4), -0.1 * near, p.s.x);
      add(d[1].m, M, 8, ONE, 0.75, { tex: d[2].t });
      if (near < 0.5)
        add(R.cube, mul(M, mat(0, 126, 2.5, 0.04)), 2, [0.012, 0.17, 0.52], 0.62, {
          s: [70 * (1 - near * 2), 22, 1.2],
          po: [d[0].length * 2.3, 2],
          cast: 0,
        });
    });
    if (cur === 4 && S.rz.x < 300) {
      var pk = min(paintK, 0.9999) * G.ns,
        ci = floor(pk),
        qf = pk - ci,
        ey = 0.5 - 0.5 * cos(PI * qf),
        wS = (G.ow + 60) / G.ns,
        sx = ss(0.9, 1.1, qf) * (ci < G.ns - 1 ? 1 : 0) - ss(0.1, -0.1, qf) * (ci > 0 ? 1 : 0),
        rh = 12 + (ci % 2 ? 1 - ey : ey) * (G.oh + 16),
        rx = G.X0 - 30 + (ci + 0.5 + sx) * wS,
        rs = wS / 134;
      M = mat(rx, F + rh, 13 * rs + S.rz.x, 0, 0, 0, rs);
      add(R.nap, mul(M, mat(0, 0, 0, 0, 0, -rh / 12.5)), 0, [0.86, 0.83, 0.76], 0.8, { bu: 0.5, bs: 0.55 });
      add(R.wire, M, 1, [0.62, 0.62, 0.62], 0.3);
      add(R.grip, M, 0, [0.01, 0.155, 0.5], 0.42);
    }
    // влагомер: иглы упираются в стену, корпус отклонён к зрителю
    if (S.mz.x < 300) {
      var tl = 0.62 - ss(0, 300, S.mz.x) * 0.3,
        m0 = mat(0, 0, 0, S.ma.x, 0, -tl);
      M = mat(
        S.mx.x - m0[4] * 66,
        S.my.x - m0[5] * 66 - S.mz.x * 1.1,
        0.5 - m0[6] * 66 + S.mz.x,
        S.ma.x,
        0,
        -tl,
      );
      add(R.meter, M, 0, [0.02, 0.022, 0.025], 0.46, { bu: 0.06, bs: 0.9 });
      add(R.bump, M, 0, [0.86, 0.36, 0.012], 0.42, { bu: 0.03, bs: 0.8 });
      add(R.quad, mul(M, mat(0, 13, 10.1)), 10, ONE, 0.18, { s: [27, 54, 1], tex: R.lcd.t, cast: 0 });
      [-5, 5].forEach(function (e) {
        add(R.pin, mul(M, mat(e, 58, 0)), 1, [0.8, 0.79, 0.76], 0.22);
      });
    }
    return A;
  }
  function away(x, y, z, q, i) {
    var o = ss(0, 0.34, q),
      g = ss(0.16, 1, q),
      d = x - G.x0 + G.pw * 0.5 + 330;
    return mat(
      x - d * g * g * (1.6 - 0.6 * g),
      y + 9 * o - 30 * g,
      z + (150 + i * 14) * o,
      -0.05 * o - 0.05 * g,
      0.42 * g,
      0.16 * o * (1 - g),
    );
  }

  // ───────── кадр ─────────
  var Ld = [-0.44, 0.72, 0.74],
    ll = hyp(Ld[0], Ld[1], Ld[2]);
  Ld = Ld.map(function (x) {
    return x / ll;
  });
  function lightM() {
    var x = [Ld[2], 0, -Ld[0]],
      l = hyp(x[0], x[2]);
    x = [x[0] / l, 0, x[2] / l];
    var y = [Ld[1] * x[2] - Ld[2] * x[1], Ld[2] * x[0] - Ld[0] * x[2], Ld[0] * x[1] - Ld[1] * x[0]],
      c = [0, G.F + 90, 120],
      ex = G.w / 2 + 130,
      ey = 460;
    function dt(a) {
      return a[0] * c[0] + a[1] * c[1] + a[2] * c[2];
    }
    G.shr = [1 / (2 * ex), 1 / (2 * ey)];
    return new Float32Array([
      x[0] / ex,
      y[0] / ey,
      -Ld[0] / LZ,
      0,
      x[1] / ex,
      y[1] / ey,
      -Ld[1] / LZ,
      0,
      x[2] / ex,
      y[2] / ey,
      -Ld[2] / LZ,
      0,
      -dt(x) / ex,
      -dt(y) / ey,
      dt(Ld) / LZ,
      1,
    ]);
  }
  var LM;
  function common(p, mir, px) {
    gl.useProgram(p.p);
    gl.uniform4f(p.u('uV'), G.w, G.h, D, 1);
    gl.uniform2f(p.u('uE'), S.ex.x, G.ey);
    gl.uniform2f(p.u('uZ'), ZA, ZB);
    gl.uniform1f(p.u('uF'), G.F);
    gl.uniform1f(p.u('uMir'), mir ? 1 : 0);
    gl.uniform1f(p.u('uPx'), px);
    gl.uniformMatrix4fv(p.u('uL'), false, LM);
    gl.uniform3fv(p.u('uLd'), Ld);
    gl.uniform1i(p.u('uSh'), 1);
    gl.uniform2fv(p.u('uShR'), G.shr);
    gl.uniform1i(p.u('uMF'), 2);
    gl.uniform1i(p.u('uMK'), 3);
    gl.uniform4f(p.u('uFm'), G.x0, G.F, G.zw, G.fh * 1.25);
    gl.uniform1f(p.u('uDry'), dry);
    gl.uniform1f(p.u('uFill'), fill);
  }
  function paint(A, mir, px) {
    if (mir) return some(A, R.low, 1, px, 2);
    R.mats.forEach(function (p, i) {
      some(A, p, 0, px, KINDS[i]);
    });
    some(A, R.plainCut, 0, px, null);
  }
  function some(A, p, mir, px, want) {
    var i, e;
    if (
      !mir &&
      !A.some(function (e) {
        return want ? want.indexOf(e.k) >= 0 : e.k === 0 && e.clip;
      })
    )
      return;
    common(p, mir, px);
    gl.uniform1i(p.u('uTex'), 4);
    for (i = 0; i < A.length; i++) {
      e = A[i];
      if (!mir && (want ? want.indexOf(e.k) < 0 || (e.k === 0 && e.clip) : e.k !== 0 || !e.clip)) continue;
      if (mir && e.clip && !puddle) continue;
      gl.uniformMatrix4fv(p.u('uM'), false, e.M);
      gl.uniform3fv(p.u('uS'), e.s || ONE);
      gl.uniform1i(p.u('uK'), e.k);
      gl.uniform3fv(p.u('uC'), e.c);
      gl.uniform1f(p.u('uRo'), e.ro);
      gl.uniform1f(p.u('uBu'), e.bu || 0);
      gl.uniform1f(p.u('uBs'), e.bs || 1);
      gl.uniform1f(p.u('uCl'), e.clip ? 1 : 0);
      if (e.clip) gl.uniform4fv(p.u('uClip'), e.clip);
      gl.uniform1f(p.u('uLit'), e.lit == null ? 1 : e.lit);
      gl.uniform1f(p.u('uAx'), e.ax || 0);
      gl.uniform1f(p.u('uFr'), fresh ? 1 : 0);
      gl.uniform2fv(p.u('uPo'), e.po || [0, 0]);
      if (e.tex) {
        gl.activeTexture(gl.TEXTURE4);
        gl.bindTexture(gl.TEXTURE_2D, e.tex);
      }
      gl.bindVertexArray(e.m.v);
      gl.drawElements(gl.TRIANGLES, e.m.n, gl.UNSIGNED_INT, 0);
    }
  }
  function draw() {
    var A = items().sort(function (a, b) {
        return b.M[14] - a.M[14];
      }),
      p,
      i,
      e,
      W = cv.width,
      H = cv.height,
      px = W / G.w,
      fy = Math.round(G.F * px),
      op = [],
      big0 = 4000;
    LM = lightM();
    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    for (i = 0; i < 4; i++) {
      var o = i < G.n && S.pan[i].x > 0.002;
      op.push(o ? G.X0 + i * G.pw : 9e5, o ? G.X0 + (i + 1) * G.pw : 9e5, G.F - 1, G.F + G.oh);
    }
    [
      [1, R.shT],
      [2, R.mf],
      [3, R.mk],
    ].forEach(function (t) {
      gl.activeTexture(gl.TEXTURE0 + t[0]);
      gl.bindTexture(gl.TEXTURE_2D, t[0] === 1 ? null : t[1]);
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, R.shF);
    gl.viewport(0, 0, SHN, SHN);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    p = R.sh;
    gl.useProgram(p.p);
    gl.uniformMatrix4fv(p.u('uL'), false, LM);
    function cast(m, M, s) {
      gl.uniformMatrix4fv(p.u('uM'), false, M);
      gl.uniform3fv(p.u('uS'), s || ONE);
      gl.bindVertexArray(m.v);
      gl.drawElements(gl.TRIANGLES, m.n, gl.UNSIGNED_INT, 0);
    }
    for (i = 0; i < A.length; i++) {
      e = A[i];
      if (e.cast !== 0 && !(e.clip && e.k === 7)) cast(e.m, e.M, e.s);
    }
    // сама стена тоже отбрасывает тень — внутрь проёма
    function slab(a, b, c, d) {
      if (b > a && d > c) cast(R.cube, mat((a + b) / 2, (c + d) / 2, -7.4), [b - a, d - c, 11]);
    }
    slab(-big0, G.X0, G.F, big0);
    slab(G.X0 + G.ow, big0, G.F, big0);
    slab(G.X0, G.X0 + G.ow, G.F + G.oh, big0);
    for (i = 0; i < G.n; i++)
      if (S.pan[i].x <= 0.002) slab(G.X0 + i * G.pw, G.X0 + (i + 1) * G.pw, G.F, G.F + G.oh);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, R.shT);
    gl.disable(gl.DEPTH_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, R.wF);
    gl.viewport(0, 0, R.w2, R.h2);
    common(R.half, 0, px / 2);
    gl.bindVertexArray(R.none);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.enable(gl.DEPTH_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, R.rF);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(0, 0, R.w2, (fy >> 1) + 2);
    paint(A, 1, (px * R.w2) / W);
    gl.disable(gl.SCISSOR_TEST);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, R.rT);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.depthMask(false);
    gl.enable(gl.SCISSOR_TEST);
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, R.wT);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, R.rT);
    gl.bindVertexArray(R.none);
    gl.scissor(0, fy, W, H - fy);
    p = R.wall;
    common(p, 0, px);
    gl.uniform4f(p.u('uV'), G.w, G.h, D, G.n);
    gl.uniform1i(p.u('uA'), 4);
    gl.uniform2f(p.u('uAs'), 1 / R.w2, 1 / R.h2);
    gl.uniform4fv(p.u('uOp[0]'), op);
    gl.uniform4f(p.u('uNr'), G.X0, G.X0 + G.ow, G.F, G.F + G.oh);
    gl.uniform2f(p.u('uNw'), fresh ? 1 : 0, mud);
    gl.uniform3f(p.u('uPt'), paintK, G.ns, wet);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.scissor(0, 0, W, fy);
    p = R.floor;
    common(p, 0, px);
    gl.uniform1i(p.u('uA'), 4);
    gl.uniform1i(p.u('uR'), 0);
    gl.uniform2f(p.u('uAs'), 1 / R.w2, 1 / R.h2);
    gl.uniform1f(p.u('uPud'), puddle * puddle * (3 - 2 * puddle));
    gl.uniform1f(p.u('uT'), time);
    gl.uniform4f(p.u('uPc'), G.cx - G.ow * 0.02, 96, G.ow * 0.5, 224);
    gl.uniform4fv(p.u('uAo[0]'), G.ao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.disable(gl.SCISSOR_TEST);
    gl.depthMask(true);
    paint(A, 0, px);
    gl.bindVertexArray(null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  // ───────── цикл, размеры, руки ─────────
  var seen = false,
    running = false,
    last = 0,
    slow = 0,
    warm = 0;
  function loop(now) {
    if (!running) return;
    if (!seen || document.hidden) {
      running = false;
      return;
    }

    var raw = now - last,
      dt = clamp(raw / 1000, 0.001, 0.034);
    last = max(now, last);
    if (raw > 0 && raw < 200 && !window.Pace.low && ++warm > 30) {
      if (raw > 24) slow++;
      if (warm > 150) {
        if (slow > 80 && DPR > 1) {
          DPR = max(1, DPR - 0.5);
          layout();
        }
        warm = slow = 0;
      }
    }
    var b = advance(dt);
    draw();
    if (b) window.Pace.frame(loop);
    else running = false;
  }
  function wake() {
    if (!running && seen && inited && !failed) {
      running = true;
      last = performance.now();
      window.Pace.frame(loop);
    }
  }
  function fail() {
    failed = true;
    running = false;
    sec.classList.remove('is-live', 'is-drawn');
    side.style.transform = '';
    steps.forEach(function (s) {
      s.style.transform = '';
    });
    [cv, zone, hint].concat(docB).forEach(function (n) {
      n.remove();
    });
    steps.forEach(function (s) {
      var b = s.querySelector('.pstep__b');
      if (b) b.replaceWith(document.createTextNode(b.textContent));
    });
  }
  function init() {
    if (inited || failed) return;
    im.loading = 'eager';
    chunks(build(), ready3d);
  }
  function ready3d() {
    inited = true;
    layout();
    start();
    advance(0.016);
    jump(S.photo);
    jump(S.order);
    jump(S.quote);
    draw();
    sec.classList.add('is-drawn');
    wake();
  }

  var zone = document.createElement('div'),
    hint = document.createElement('button'),
    docB = [
      ['photo', 'Enlarge the job photo'],
      ['order', 'Enlarge the work order'],
      ['quote', 'Enlarge the repair estimate'],
    ].map(function (d) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'proc__doc';
      b.setAttribute('aria-label', d[1]);
      b.hidden = true;
      b.dataset.k = d[0];
      b.addEventListener('click', function () {
        big = big === d[0] ? null : d[0];
        tellZone();
        wake();
      });
      return b;
    });
  function placeDocs() {
    docB.forEach(function (b, i) {
      var a = spot(i),
        on = G.docs && [cur > 0 || T01 > 0.4, cur > 1, cur === 4 && T01 > 0.55][i];
      if (b.hidden === on) b.hidden = !on;
      if (on) {
        var w = 200 * G.dk * G.u,
          h = 256 * G.dk * G.u,
          s = (a[0] + G.w / 2) * G.u - w / 2 + ',' + a[1];
        if (b.at !== s) {
          b.at = s;
          b.style.cssText =
            'left:' +
            ((a[0] + G.w / 2) * G.u - w / 2) +
            'px;bottom:' +
            (a[1] * G.u - h / 2) +
            'px;width:' +
            w +
            'px;height:' +
            h +
            'px';
        }
      }
    });
  }
  cv.className = 'proc__cv';
  cv.setAttribute('aria-hidden', 'true');
  zone.className = 'proc__zone';
  hint.type = 'button';
  hint.className = 'proc__hint';
  hint.textContent = said = 'Move the meter along the wall';
  hint.disabled = true;
  sheet.appendChild(cv);
  sheet.appendChild(zone);
  side.appendChild(hint);
  docB.forEach(function (b) {
    sheet.appendChild(b);
  });
  sec.classList.add('is-live');
  steps.forEach(function (s, i) {
    var h = s.querySelector('.h3'),
      b = document.createElement('button');
    b.type = 'button';
    b.className = 'pstep__b';
    b.textContent = h.textContent;
    h.textContent = '';
    h.appendChild(b);
    function to() {
      var p = progress();
      window.scrollTo({
        top: p.y + (i > 3 ? B.L - 3 : i ? B.e[i] + (B.two ? max(B.P * 0.47, B.yT - B.yE) : B.yT - B.yE) : 2),
        behavior: calm ? 'auto' : 'smooth',
      });
    }
    b.addEventListener('click', to);
    b.addEventListener('focus', function () {
      if (b.matches(':focus-visible')) to();
    });
    s.querySelector('.pstep__n').addEventListener('click', to);
  });
  hint.addEventListener('click', function () {
    if (cur === 1) sign();
    else if (cur === 2) pull();
    else if (cur === 3) {
      fansOn = !fansOn;
      wake();
    }
  });

  function loc(e) {
    var r = sheet.getBoundingClientRect();
    P.x = (e.clientX - r.left) / G.u - G.w / 2;
    P.y = (r.bottom - e.clientY) / G.u;
    P.nx = clamp(((e.clientX - r.left) / r.width) * 2 - 1, -1, 1);
  }
  function paperUV() {
    var p = S.order,
      M = mat(p.x.x, p.y.x, p.z.x, p.a.x, 0, -0.1, 1),
      E = [S.ex.x, G.ey, D],
      d = [P.x - E[0], P.y - E[1], -E[2]],
      n = [M[8], M[9], M[10]],
      o = [M[12], M[13], M[14]],
      k =
        ((o[0] - E[0]) * n[0] + (o[1] - E[1]) * n[1] + (o[2] - E[2]) * n[2]) /
        (d[0] * n[0] + d[1] * n[1] + d[2] * n[2]),
      q = [E[0] + d[0] * k - o[0], E[1] + d[1] * k - o[1], E[2] + d[2] * k - o[2]];
    return [
      (q[0] * M[0] + q[1] * M[1] + q[2] * M[2]) / p.s.x / 196 + 0.5,
      (q[0] * M[4] + q[1] * M[5] + q[2] * M[6]) / p.s.x / 252 + 0.5,
    ];
  }
  sheet.addEventListener('pointermove', function (e) {
    if (!inited || e.pointerType === 'touch') return;
    loc(e);
    P.near = true;
    wake();
  });
  sheet.addEventListener('pointerleave', function () {
    P.near = false;
    P.on = false;
    wake();
  });
  zone.addEventListener('pointerenter', function (e) {
    if (!inited) return;
    loc(e);
    P.on = true;
    if (cur === 0) demoOn = false;
    wake();
  });
  zone.addEventListener('pointermove', function (e) {
    if (!inited) return;
    loc(e);
    P.on = true;
    if (cur === 0) demoOn = false;
    if (stroke) {
      var u = paperUV();
      if (u[0] > 0.01 && u[0] < 0.99 && u[1] > 0.01 && u[1] < 0.99) {
        var q = stroke[stroke.length - 1];
        if (!q || hyp(q[0] - u[0], q[1] - u[1]) > 0.004) {
          stroke.push(u);
          drawOrder();
        }
      }
    }
    wake();
  });
  zone.addEventListener('pointerleave', function () {
    P.on = false;
    up();
    wake();
  });
  zone.addEventListener('pointerdown', function (e) {
    if (!inited) return;
    loc(e);
    P.on = true;
    if (big) {
      big = null;
      tellZone();
      wake();
      return;
    }
    if (cur === 1 && !signed) {
      stroke = [];
      ink.push(stroke);
      try {
        zone.setPointerCapture(e.pointerId);
      } catch (x) {
        /* мышь могла уйти */
      }
    }
    if (cur === 2) {
      var i = floor((P.x - G.X0) / G.pw);
      if (i >= 0 && i < G.n && P.y < G.F + G.oh + 30 && S.pan[i].t < 1) pull(i);
    }
    if (cur === 3 && P.y < G.F + 70) {
      fansOn = !fansOn;
    }
    wake();
  });
  function up() {
    if (!stroke) return;
    var l = 0,
      i,
      k;
    for (k = 0; k < ink.length; k++)
      for (i = 1; i < ink[k].length; i++)
        l += hyp(ink[k][i][0] - ink[k][i - 1][0], ink[k][i][1] - ink[k][i - 1][1]);
    if (stroke.length < 2) ink.pop();
    stroke = null;
    if (l > 0.35) sign();
  }
  zone.addEventListener('pointerup', function (e) {
    up();
    if (e.pointerType !== 'mouse') P.on = false;
    wake();
  });
  zone.addEventListener('pointercancel', function () {
    stroke = null;
    P.on = false;
  });
  cv.addEventListener('webglcontextlost', function (e) {
    e.preventDefault();
    fail();
  });
  window.addEventListener(
    'scroll',
    function () {
      if (failed) return;
      if (seen) ride();
      wake();
    },
    { passive: true },
  );
  rail();
  window.addEventListener('resize', function () {
    if (!failed && !inited) rail();
  });
  if (document.fonts && document.fonts.ready)
    document.fonts.ready.then(function () {
      if (!failed) {
        if (inited) layout();
        else rail();
        wake();
      }
    });
  if ('ResizeObserver' in window)
    new ResizeObserver(function () {
      if (inited && !failed) {
        layout();
        warm = slow = 0;
        advance(0.016);
        draw();
        wake();
      }
    }).observe(sheet);
  var im = sec.querySelector('.process__photo img');
  im.addEventListener('load', function () {
    if (inited) {
      print();
      wake();
    }
  });
  logo = new Image();
  logo.onload = function () {
    if (inited) {
      print();
      wake();
    }
  };
  logo.src = 'img/encore-logo-1.svg';
  function ready() {
    return document.fonts && document.fonts.load
      ? Promise.all(
          ['500 27px ', '700 50px '].map(function (f) {
            return document.fonts.load(f + css('--disp', 'Geist'), 'Work');
          }),
        ).catch(function () {})
      : Promise.resolve();
  }
  new IntersectionObserver(
    function (es, o) {
      if (es[0].isIntersecting) {
        o.disconnect();
        ready().then(function () {
          (window.requestIdleCallback || setTimeout)(init, { timeout: 400 });
        });
      }
    },
    { rootMargin: '1100px' },
  ).observe(sec);
  new IntersectionObserver(
    function (es) {
      seen = es[es.length - 1].isIntersecting;
      if (seen) {
        if (!failed) ride();
        wake();
      }
    },
    { rootMargin: '-1px 0px' },
  ).observe(sheet);
})();
