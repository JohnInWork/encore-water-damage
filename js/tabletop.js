/* Общий стол для блоков #cost и #insurer: один контекст WebGL2 на двоих.
   Смотрим строго сверху, плоскость страницы — это стол: единица сцены = 1 css-пиксель, x вправо, y вверх, z к зрителю.
   Каждый блок рисуется в общий холст и копируется в свой обычный canvas. Рисуем только пока что-то движется. */
(function () {
  'use strict';
  var PI = Math.PI,
    sin = Math.sin,
    cos = Math.cos,
    sqrt = Math.sqrt,
    min = Math.min,
    max = Math.max,
    abs = Math.abs;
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
  var seedN = 11;
  function rnd() {
    seedN = (seedN * 16807) % 2147483647;
    return seedN / 2147483647;
  }
  var calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var D = 1900,
    LD = (function () {
      var l = [-0.46, 0.62, 0.8],
        k = sqrt(l[0] * l[0] + l[1] * l[1] + l[2] * l[2]);
      return l.map(function (x) {
        return x / k;
      });
    })(),
    EZ = 760,
    SM = 1536,
    TB = 1024;
  var gl,
    glc,
    R = {},
    scenes = [],
    state = 0,
    raf = 0,
    last = 0,
    aniso;

  // ───────── шейдеры ─────────
  var HEAD = '#version 300 es\nprecision highp float; precision highp int; precision highp sampler2DArray;\n';
  var NOISE =
    'float h21(vec2 p){ vec3 q=fract(p.xyx*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }\n' +
    'float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }\n' +
    'float fbm(vec2 p){ float s=0.,a=.5; for(int i=0;i<5;i++){ s+=a*vn(p); p=p*2.03+17.1; a*=.5; } return s/.97; }\n';
  var LDS =
    'const vec3 LD=vec3(' +
    LD.map(function (x) {
      return x.toFixed(5);
    }).join(',') +
    ');\n';
  // светлая комната: сверху мягкий ящик со стороны света страницы, по горизонту темнее — чтобы металл читался металлом
  var ENV =
    LDS +
    'vec3 env(vec3 d,float r){ float z=d.z; vec3 c=mix(vec3(.30,.335,.37),vec3(.80,.835,.86),smoothstep(.02-r*.5,.80+r*.2,z)); c=mix(c,vec3(.72,.76,.79),smoothstep(.05,-.35-r*.4,z));\n' +
    ' vec3 X=normalize(cross(vec3(0,1,0),LD)),Y=cross(LD,X); float k=dot(d,LD),e=.03+r*.9; vec2 q=vec2(dot(d,X),dot(d,Y))/max(k,.05); c+=vec3(1.,.985,.95)*smoothstep(.62+e,.62-e,abs(q.x))*smoothstep(.34+e,.34-e,abs(q.y))*step(0.,k)*mix(1.9,.5,min(1.,r*1.4));\n' +
    ' c*=1.-.55*smoothstep(.16+r*.5,.0,abs(d.x*.55-d.y*.83-.38))*(1.-r)*smoothstep(-.1,.3,z); return c; }\n' +
    'vec3 tone(vec3 x){ vec3 k=.72+.28*(1.-exp(-(x-.72)/.28)); x=mix(x,k,step(.72,x)); return pow(clamp(x,0.,1.),vec3(1./2.2)); }\n';
  var SHADOW =
    'uniform highp sampler2D uSh; uniform mat4 uL; uniform float uE; uniform ivec2 uNs; const float EZ=' +
    EZ.toFixed(1) +
    ';\nfloat ign(){ return fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))); }\n' +
    'float shadow(vec3 p,vec3 n,float wide){ vec3 c=(uL*vec4(p+n*1.1,1.)).xyz*.5+.5; if(any(lessThan(c.xy,vec2(.002)))||any(greaterThan(c.xy,vec2(.998)))) return 1.; float rot=ign()*6.2832,bl=0.,k=0.,bias=.7/EZ,px=.5/uE;\n' +
    ' for(int i=0;i<uNs.x;i++){ float r=(float(i)+.5)/float(uNs.x),a=rot+float(i)*2.39996; float z=texture(uSh,c.xy+vec2(cos(a),sin(a))*r*wide*px).r; if(z<c.z-bias){ bl+=z; k+=1.; } } if(k<.5) return 1.; float pen=clamp((c.z-bl/k)*2.*EZ*.34,1.3,wide)*px,s=0.;\n' +
    ' for(int i=0;i<uNs.y;i++){ float r=sqrt((float(i)+.5)/float(uNs.y)),a=rot+float(i)*2.39996; s+=step(c.z-bias,texture(uSh,c.xy+vec2(cos(a),sin(a))*r*pen).r); } return s/float(uNs.y); }\n';
  // формы: 0 — жёсткая вещь, 1 — лента рулетки, 2 — лист, который перегибается через зажим, 3 — ковёр, который скатывается
  var VS =
    HEAD +
    'layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in vec4 aT; uniform mat4 uVP,uM; uniform int uG; uniform vec4 uF,uF2; out vec3 vP,vN,vO; out vec4 vT; const float PI=3.14159265;\n' +
    'float st(float a,float b,float x){ x=clamp((x-a)/(b-a),0.,1.); return x*x*(3.-2.*x); }\n' +
    'void main(){ vO=aP; vT=aT; vec3 p=aP,n=aN;\n' +
    ' if(uG==1){ float x=mix(uF.x,uF.y+26.,aP.x),m=uF.y,h0=st(20.,110.,x-uF2.x),c=aP.y*2.,k=mix(1.,.45,st(m-150.,m,x)),e=1.,lf=uF2.z*pow(st(m-230.,m+8.,x),1.5); lf=(lf+uF2.w*sin((m-x)*.021)*exp(-(m-x)*.0045)*st(0.,60.,m-x))*h0; float zz=c*c*uF.w*k+lf; float x2=x+e,lf2=uF2.z*pow(st(m-230.,m+8.,x2),1.5)+uF2.w*sin((m-x2)*.021)*exp(-(m-x2)*.0045)*st(0.,60.,m-x2); lf2*=h0; float sl=(lf2-(zz-c*c*uF.w*k))/e; p=vec3(x,aP.y*uF.z,zz+.6); n=normalize(vec3(-sl,-c*4.*uF.w*k/uF.z,1.)); vT=vec4((x-uF2.x)/uF2.y,.5-aP.y,0.,0.); vO=p; }\n' +
    // лист: s — расстояние от зажима; едет сгиб (uF.x), потом свободная часть уходит за планшет (uF.z)
    ' if(uG==2){ float s=aP.y,a=uF.x+uF.w*(uF2.w*.5-aP.x),r=uF2.x,T=uF.y,B=uF.z,Q=uF2.z+a,r2=uF2.y,y=-s,z=0.,t=0.; if(s>a){ float d=s-a,l1=T*r; if(d<l1){ t=d/r; y=-a-r*sin(t); z=r*(1.-cos(t)); } else { t=T; y=-a-r*sin(T); z=r*(1.-cos(T)); float e=d-l1,e1=min(e,Q); y-=cos(T)*e1; z+=sin(T)*e1; float f=e-e1; if(f>0.){ float g=min(f/r2,B); y-=r2*(sin(T+g)-sin(T)); z+=r2*(cos(T)-cos(T+g)); t=T+g; float h=max(0.,f-B*r2); y-=cos(t)*h; z+=sin(t)*h; } } }\n' +
    '  p=vec3(aP.x,y,z+aP.z); n=vec3(0.,sin(t),cos(t)); n=vec3(0.,n.y,n.z); vT=vec4(aT.xy,t,0.); }\n' +
    // ковёр: uF.x — где сейчас рулон, uF.y — длина, uF.z — толщина; aN.z — лицо или изнанка
    ' if(uG==3){ float s=aP.x+uF.y*.5,a=uF.x,th=uF.z,x=s,z=0.,t=0.,r0=uF.w; vec2 T=vec2(1.,0.); if(s>a){ float Ra=sqrt(r0*r0+(uF.y-a)*th/PI),R=sqrt(r0*r0+(uF.y-s)*th/PI); t=(Ra-R)*2.*PI/th; x=a+R*sin(t); z=Ra-R*cos(t); T=vec2(cos(t),sin(t)); } vec2 nn=vec2(-T.y,T.x); float o=aP.z; p=vec3(x-uF.y*.5+nn.x*o,aP.y,z+nn.y*o+uF2.x); n=normalize(vec3(nn.x*aN.z+T.x*aN.x,aN.y,nn.y*aN.z+T.y*aN.x)); }\n' +
    ' vP=(uM*vec4(p,1.)).xyz; vN=mat3(uM)*n; gl_Position=uVP*vec4(vP,1.); }';
  var FS0 = '#version 300 es\nprecision mediump float; void main(){}';
  // стол: прозрачный, только тень на фоне страницы
  var FS_G =
    HEAD +
    LDS +
    SHADOW +
    'in vec3 vP; out vec4 o; uniform vec4 uK2; void main(){ float s=1.-shadow(vec3(vP.xy,0.),vec3(0.,0.,1.),58.); float a=s*.40; vec3 c=(uL*vec4(vP.xy,3.,1.)).xyz*.5+.5; float px=.5/uE,w=0.,rot=ign()*6.2832; for(int i=0;i<14;i++){ float r=sqrt((float(i)+.5)/14.),t=rot+float(i)*2.39996; w+=step(texture(uSh,c.xy+vec2(cos(t),sin(t))*r*34.*px-vec2(0.)).r,c.z-.8/EZ); } a+=(1.-a)*w/14.*.13; a*=uK2.x; o=vec4(vec3(.028,.095,.15)*a,a); }';
  var FS_UP =
    HEAD +
    'in vec2 v; out vec4 o; uniform sampler2D uA; uniform vec4 uK2; void main(){ vec2 p=uK2.xy,m=uK2.zw-p*.5,q=min(v*uK2.zw,m); vec4 s=texture(uA,q)*.28; for(int i=0;i<8;i++){ float a=float(i)*.7854+.39; s+=texture(uA,min(q+vec2(cos(a),sin(a))*p*(i%2==0?1.1:2.1),m))*.09; } o=s; }';
  var FS =
    HEAD +
    NOISE +
    ENV +
    SHADOW +
    'in vec3 vP,vN,vO; in vec4 vT; out vec4 o; uniform sampler2DArray uT; uniform sampler2D uPg; uniform int uK; uniform vec3 uEye,uC; uniform vec4 uWet,uK2; uniform vec2 uOff; uniform vec3 uAs; uniform float uRo,uMet,uMurk,uSd;\n' +
    'vec4 tx(vec2 uv,float l){ return texture(uT,vec3(uv,l)); }\n' +
    'vec3 bump(vec3 N,vec2 uv,float l,float k){ float h=tx(uv,l).a; vec3 dx=dFdx(vP),dy=dFdy(vP); float hx=tx(uv+dFdx(uv),l).a-h,hy=tx(uv+dFdy(uv),l).a-h; vec3 a=cross(dy,N),b=cross(N,dx); float d=dot(dx,a); return normalize(abs(d)*N-sign(d)*(hx*a+hy*b)*k); }\n' +
    'float spot(vec2 q){ q=(q-uWet.xy)/uAs.z; vec2 n=tx(q/900.+.37,2.).rg; return length(q*uAs.xy)+(n.r-.5)*92.+(n.g-.5)*24.; }\n' +
    'void main(){ vec3 V=normalize(uEye-vP),N=normalize(vN); bool bk=uK==5?gl_FrontFacing:dot(N,V)<0.; if(bk) N=-N; if(uK==5&&dot(N,V)<.02) N=normalize(N+V*(.02-dot(N,V))); vec3 alb=uC; float ro=uRo,met=uMet,cav=1.,sheen=0.,tr=0.; vec2 q=vO.xy+uOff;\n' +
    // дуб: волокна вдоль x, торцы темнее
    ' if(uK==1){ vec2 uv=vec2(vO.x/430.+uSd*7.31,vO.y/430.+uSd*3.77); vec4 t=tx(uv,0.); alb=pow(t.rgb,vec3(2.2))*uC*(.92+.2*fract(uSd*13.7)); ro=.42+.2*(1.-t.a); N=bump(N,uv,0.,1.2); if(abs(vN.x)>.6) alb*=.62; if(vN.z<.93) ro=.8; }\n' +
    // сосновая стойка: те же волокна вдоль y, светлее
    ' if(uK==9){ vec2 uv=vec2(vO.y/520.+uSd*3.1,vO.x/300.+uSd*5.7); vec4 t=tx(uv,0.); alb=pow(t.rgb,vec3(2.2))*vec3(1.75,1.72,1.62); alb=mix(alb,vec3(.62,.44,.26),.35); ro=.7; N=bump(N,uv,0.,.7); }\n' +
    // ковёр: петли сверху, джутовая изнанка
    ' if(uK==2){ if(vT.x>.5){ vec2 uv=vO.xy/250.+.5; vec4 t=tx(uv,1.); alb=pow(t.rgb,vec3(2.2))*uC; cav=.66+.34*t.a; N=bump(N,uv,1.,2.6); ro=.95; sheen=.10; } else { vec2 w=vO.xy/3.4; float wv=.5+.5*sin(w.x*6.283)*sin(w.y*6.283); alb=vec3(.43,.36,.26)*(.62+.45*wv)*(.85+.3*vn(vO.xy*.4)); ro=.95; } }\n' +
    // гипсокартон: сверху краска с шагренью, на срезе гипс между двумя слоями бумаги
    ' if(uK==3){ if(abs(vN.z)>.55){ vec2 u=vO.xy/300.; float a=tx(u,2.).b; vec2 g=vec2(tx(u+vec2(1.2/300.,0.),2.).b-a,tx(u+vec2(0.,1.2/300.),2.).b-a)*.95; N=normalize(N-vec3(g*uK2.x,0.)); ro=.62; } else { float z=vO.z/uK2.y+.5,pa=max(smoothstep(.13,.09,z),smoothstep(.87,.91,z)); alb=mix(vec3(.80,.79,.76)*(.80+.28*vn(vP.xy*.5+vO.z*.6)),vec3(.60,.52,.42),pa); ro=.95; } }\n' +
    // лента рулетки
    ' if(uK==4){ vec4 t=texture(uPg,vT.xy); alb=bk?vec3(.55,.42,.05):pow(t.rgb,vec3(2.2)); ro=.30; }\n' +
    // бумага: лицо с печатью, изнанка чуть просвечивает
    ' if(uK==5){ if(bk){ vec4 t=textureLod(uPg,vec2(vT.x,vT.y),2.2); alb=mix(vec3(.90,.90,.885),pow(t.rgb,vec3(2.2)),.10); } else alb=pow(texture(uPg,vT.xy).rgb,vec3(2.2)); alb*=1.07+.03*vn(vO.xy*1.3); ro=.86; tr=.30; }\n' +
    // шлифованный алюминий
    ' if(uK==6){ float s=vn(vec2(vO.x*1.9,vO.y*.018+3.))*.6+vn(vec2(vO.x*4.7,vO.y*.05+9.))*.4; ro=.30+.16*s; alb*=.90+.16*s; N=normalize(N+vec3((s-.5)*.05,0.,0.)); }\n' +
    // вспененная подложка: крошка разных цветов
    ' if(uK==7){ vec2 p=(vO.xy+vO.z*1.7)/7.; vec2 i=floor(p); float bd=9.; vec2 id=i; for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 c=i+vec2(x,y); vec2 w=c+vec2(h21(c),h21(c+7.)); float dd=length(p-w); if(dd<bd){ bd=dd; id=c; } } float h=h21(id+3.); alb=h<.36?vec3(.40,.47,.51):h<.58?vec3(.56,.45,.41):h<.80?vec3(.59,.55,.44):vec3(.34,.38,.40); alb*=.72+.40*vn(vO.xy*.9); ro=1.; }\n' +
    // пластик с печатью в прямоугольнике uK2
    ' if(uK==8){ vec2 u=(vO.xy-uK2.xy)/uK2.zw+.5; if(vN.z>.6&&all(greaterThan(u,vec2(0.)))&&all(lessThan(u,vec2(1.)))){ vec4 t=texture(uPg,vec2(u.x,1.-u.y)); alb=mix(alb,pow(t.rgb/max(t.a,.01),vec3(2.2)),t.a); } float g=vn(vO.xy*1.4)+vn(vO.yz*1.4); N=normalize(N+(vec3(vn(vO.xy*1.9),vn(vO.yx*1.9+5.),0.)-.5)*.05); ro+=.05*g; }\n' +
    // вода: пятно тает к середине, грязь оставляет кромку
    ' float w=0.,l=0.; if(uWet.w>.001||uMurk>.001) l=spot(q); if(uWet.w>.001){ float R=uWet.z; w=smoothstep(R+7.,R-7.,l)*uWet.w; float dp=smoothstep(R+58.,R-4.,l)*uWet.w; float mk=uMurk*uWet.w; float ww=max(w,dp*.36); vec3 wetc=uK==1||uK==9?mix(alb,pow(alb,vec3(1.22,1.34,1.42))*.66,ww):alb*mix(vec3(1.),vec3(.44,.43,.45),ww); wetc=mix(wetc,wetc*vec3(.80,.66,.47)+vec3(.012,.008,.002),mk*max(w,dp*.4)); alb=wetc; ro=mix(ro,uK==2?.62:vN.z<.93?.7:.20,w*.85); }\n' +
    ' if(uMurk>.001){ float R0=uK2.w; float ring=exp(-pow((l-R0)/5.,2.))*.75+exp(-pow((l-R0*.8)/7.,2.))*.35, film=smoothstep(R0,R0-26.,l)*(.18+.24*tx(q/uAs.z/520.,2.).r); alb=mix(alb,vec3(.155,.115,.062),clamp((ring+film)*uMurk,0.,.8)); }\n' +
    ' float nv=clamp(dot(N,V),.04,1.),nl=dot(N,LD),sh=nl>0.?shadow(vP,N,46.):0.; vec3 F0=mix(vec3(.04),alb,met),Rv=reflect(-V,N),H=normalize(V+LD); float a=ro*ro,a2=a*a,nh=max(dot(N,H),0.),dd=nh*nh*(a2-1.)+1.,Dg=a2/(3.14159*dd*dd),kk=(ro+1.)*(ro+1.)/8.,n0=max(nl,0.),Gg=(nv/(nv*(1.-kk)+kk))*(n0/(n0*(1.-kk)+kk)); vec3 Fh=F0+(1.-F0)*pow(1.-max(dot(H,V),0.),5.); vec3 spec=min(Dg*Gg*Fh/(4.*nv*max(n0,.03)),vec3(9.))*n0*sh*1.5;\n' +
    ' vec4 rr=ro*vec4(-1.,-.0275,-.572,.022)+vec4(1.,.0425,1.04,-.04); float a4=min(rr.x*rr.x,exp2(-9.28*nv))*rr.x+rr.y; vec2 AB=vec2(-1.04,1.04)*a4+rr.zw; vec3 ibl=env(Rv,ro)*(F0*AB.x+AB.y)*mix(.62,1.,sh);\n' +
    ' float amb=.40+.16*N.z+.05*N.y; vec3 c=alb*(1.-met)*(vec3(.93,.98,1.04)*amb*cav*mix(.80,1.,sh)+vec3(1.02,.995,.955)*.62*n0*sh)+ibl*(uK==5||uK==2?.5:1.)*cav+spec; c+=alb*tr*max(0.,dot(-N,LD))*.55; c+=alb*sheen*pow(1.-nv,2.);\n' +
    ' o=vec4(tone(c)+(ign()-.5)/255.,1.); }';
  var FS_BAKE =
    HEAD +
    NOISE +
    'in vec2 v; out vec4 o; uniform int uK; void main(){ vec3 c=vec3(.5); float h=.5;\n' +
    ' if(uK==0){ vec2 p=v*120.; float w=fbm(vec2(p.x*.011,p.y*.075))*13.+fbm(vec2(p.x*.05,p.y*.3)+40.)*1.1; float r=p.y*.55+w,f=fract(r),yr=h21(vec2(floor(r),3.)); float early=smoothstep(.0,.10,f)*smoothstep(.52,.12,f); float fib=vn(vec2(p.x*.35,p.y*11.))*.5+vn(vec2(p.x*1.1,p.y*26.)+9.)*.5; float po=smoothstep(.62,.80,vn(vec2(p.x*.62,p.y*15.)+70.))*(.25+.9*early); c=mix(vec3(.520,.345,.190),vec3(.385,.230,.112),early*.62+yr*.30); c*=.86+.26*fib; c*=1.-.46*po; c*=.90+.20*fbm(p*.03+5.); h=.62+.20*fib-.55*po-.12*early; }\n' +
    // петлевой ворс: ряды петель, у каждой свой наклон и тон
    ' if(uK==1){ vec2 p=v*70.; float best=-1.; vec3 bc=vec3(.2,.17,.13); for(int y=-2;y<=2;y++) for(int x=-2;x<=2;x++){ vec2 i=floor(p)+vec2(x,y); vec2 j=vec2(h21(i),h21(i+31.))-.5; vec2 d=p-i-.5-j*1.15; float a=h21(i+77.)*6.283; d=mat2(cos(a),-sin(a),sin(a),cos(a))*d; float r=length(d*vec2(1.,.72)),t=h21(i+9.); float k=1.-r/.86+(t-.5)*.35; if(r<.86&&k>best){ best=k; float s=.5+.5*sin(d.x*15.+d.y*7.+t*6.); bc=mix(vec3(.50,.435,.34),vec3(.70,.635,.525),t)*(.86+.16*s)*(.78+.30*sqrt(max(1.-r/.86,0.))); } } c=bc*(.88+.24*fbm(p*.10)); h=clamp(best,0.,1.); }\n' +
    ' if(uK==2){ vec2 q=v*900.; float a=fbm(q*.017+7.),b=(vn(q*.07)-.5)*.62+(vn(q*.3)-.5)*.17+.5,n=clamp((fbm(v*300.*.16)*.6+vn(v*300.*.5)*.4-.5)*1.7+.5,0.,1.); o=vec4(a,b,n,1.); return; }\n' +
    ' o=vec4(pow(clamp(c,0.,1.),vec3(1./2.2)),clamp(h,0.,1.)); }';
  var VQ =
    '#version 300 es\nout vec2 v; void main(){ v=vec2(gl_VertexID&1,gl_VertexID>>1); gl_Position=vec4(v*2.-1.,0.,1.); }';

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
        return gl.getProgramParameter(p, gl.LINK_STATUS);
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
    this.v.push(p[0], p[1], p[2], n[0], n[1], n[2], t[0], t[1], t[2] || 0, t[3] || 0);
    return this.n++;
  };
  // брусок со скруглёнными рёбрами: c — центр, s — размер, b — радиус (steps — сколько граней на скругление)
  Geo.prototype.box = function (c, s, b, steps, warp) {
    var g = this,
      h = [s[0] / 2, s[1] / 2, s[2] / 2],
      r = min(b, h[0] * 0.99, h[1] * 0.99, h[2] * 0.99),
      N = steps || 3;
    warp =
      warp ||
      function (p) {
        return p;
      };
    function cs(a) {
      var q = [],
        i;
      for (i = 0; i <= N; i++) q.push(-h[a] + r - r * Math.tan(((1 - i / N) * PI) / 4));
      for (i = 0; i <= N; i++) q.push(h[a] - r + r * Math.tan(((i / N) * PI) / 4));
      return q;
    }
    for (var f = 0; f < 3; f++)
      for (var sg = -1; sg <= 1; sg += 2) {
        var a1 = (f + 1) % 3,
          a2 = (f + 2) % 3,
          U = cs(a1),
          V = cs(a2),
          st = g.n,
          i,
          j,
          k;
        for (i = 0; i < U.length; i++)
          for (j = 0; j < V.length; j++) {
            var p = [0, 0, 0],
              q = [0, 0, 0],
              n = [0, 0, 0],
              l = 0;
            p[f] = sg * h[f];
            p[a1] = U[i];
            p[a2] = V[j];
            for (k = 0; k < 3; k++) {
              q[k] = clamp(p[k], -h[k] + r, h[k] - r);
              n[k] = p[k] - q[k];
              l += n[k] * n[k];
            }
            l = sqrt(l) || 1;
            for (k = 0; k < 3; k++) {
              n[k] /= l;
              p[k] = q[k] + n[k] * r + c[k];
            }
            g.vert(warp(p), n, [0, 0, f, sg]);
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
  // трубка вдоль точек
  Geo.prototype.tube = function (P, rad, sides) {
    var g = this,
      st = g.n,
      n = P.length,
      up = [0.31, 0.2, 0.93],
      i,
      j;
    for (i = 0; i < n; i++) {
      var a = P[max(0, i - 1)],
        b = P[min(n - 1, i + 1)],
        T = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
        l = sqrt(T[0] * T[0] + T[1] * T[1] + T[2] * T[2]) || 1;
      T = [T[0] / l, T[1] / l, T[2] / l];
      var d = up[0] * T[0] + up[1] * T[1] + up[2] * T[2];
      up = [up[0] - T[0] * d, up[1] - T[1] * d, up[2] - T[2] * d];
      l = sqrt(up[0] * up[0] + up[1] * up[1] + up[2] * up[2]) || 1;
      up = [up[0] / l, up[1] / l, up[2] / l];
      var bn = [T[1] * up[2] - T[2] * up[1], T[2] * up[0] - T[0] * up[2], T[0] * up[1] - T[1] * up[0]],
        r = typeof rad === 'function' ? rad(i / (n - 1)) : rad;
      for (j = 0; j <= sides; j++) {
        var th = (j / sides) * 2 * PI,
          x = cos(th),
          y = sin(th),
          nn = [up[0] * x + bn[0] * y, up[1] * x + bn[1] * y, up[2] * x + bn[2] * y];
        g.vert([P[i][0] + nn[0] * r, P[i][1] + nn[1] * r, P[i][2] + nn[2] * r], nn, [0, 0]);
      }
    }
    for (i = 0; i < n - 1; i++)
      for (j = 0; j < sides; j++) {
        var A = st + i * (sides + 1) + j,
          B = A + sides + 1;
        g.i.push(A, A + 1, B, A + 1, B + 1, B);
      }
    [0, n - 1].forEach(function (e) {
      var a = P[e],
        b = P[e ? n - 2 : 1],
        T = [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
        l = sqrt(T[0] * T[0] + T[1] * T[1] + T[2] * T[2]);
      T = [T[0] / l, T[1] / l, T[2] / l];
      var c = g.vert(a, T, [0, 0]),
        s0 = g.n,
        j;
      for (j = 0; j <= sides; j++) {
        var o = (st + e * (sides + 1) + j) * 10;
        g.vert([g.v[o], g.v[o + 1], g.v[o + 2]], T, [0, 0]);
      }
      for (j = 0; j < sides; j++) g.i.push(c, s0 + j, s0 + j + 1);
    });
    return g;
  };
  // ровная сетка: fn(u, v) → [точка, нормаль, uv]
  Geo.prototype.grid = function (nu, nv, fn) {
    var g = this,
      st = g.n,
      i,
      j;
    for (i = 0; i <= nu; i++)
      for (j = 0; j <= nv; j++) {
        var q = fn(i / nu, j / nv);
        g.vert(q[0], q[1], q[2]);
      }
    for (i = 0; i < nu; i++)
      for (j = 0; j < nv; j++) {
        var A = st + i * (nv + 1) + j,
          B = A + nv + 1;
        g.i.push(A, B, A + 1, A + 1, B, B + 1);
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
    return { v: v, n: this.i.length, b: [vb, ib] };
  };

  function free(m) {
    if (!m) return;
    gl.deleteVertexArray(m.v);
    m.b.forEach(function (b) {
      gl.deleteBuffer(b);
    });
  }
  // картинка с обычного холста: для печати на ленте, листов и логотипа
  function print(w, h, old) {
    var c = document.createElement('canvas'),
      t = old || gl.createTexture();
    c.width = w;
    c.height = h;
    return {
      c: c,
      x: c.getContext('2d'),
      t: t,
      w: w,
      h: h,
      up: function (free) {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, c);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
        if (free) {
          c.width = c.height = 1;
        }
      },
    };
  }
  // матрица вещи: сдвиг, поворот вокруг z (a), наклоны tx (вокруг x) и ty (вокруг y), масштаб
  function place(x, y, z, a, tx, ty, k) {
    k = k || 1;
    var ca = cos(a || 0),
      sa = sin(a || 0),
      cx = cos(tx || 0),
      sx = sin(tx || 0),
      cy = cos(ty || 0),
      sy = sin(ty || 0);
    return new Float32Array([
      k * (ca * cy - sa * sx * sy),
      k * (sa * cy + ca * sx * sy),
      -k * cx * sy,
      0,
      -k * sa * cx,
      k * ca * cx,
      k * sx,
      0,
      k * (ca * sy + sa * sx * cy),
      k * (sa * sy - ca * sx * cy),
      k * cx * cy,
      0,
      x,
      y,
      z,
      1,
    ]);
  }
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

  // ───────── запуск ─────────
  function boot() {
    glc = document.createElement('canvas');
    gl = glc.getContext('webgl2', {
      antialias: true,
      alpha: true,
      premultipliedAlpha: true,
      failIfMajorPerformanceCaveat: true,
    });
    if (!gl) return false;
    aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    glc.addEventListener('webglcontextlost', function (e) {
      e.preventDefault();
      fail();
    });
    R.main = prog(VS, FS);
    R.dep = prog(VS, FS0);
    R.gr = prog(
      HEAD +
        'layout(location=0) in vec3 aP; uniform mat4 uVP; uniform vec2 uHalf; out vec3 vP; void main(){ vP=vec3(aP.xy*uHalf,0.); gl_Position=uVP*vec4(vP,1.); }',
      FS_G,
    );
    R.up = prog(VQ.replace('0.,1.)', '.99999,1.)'), FS_UP);
    R.bake = prog(VQ, FS_BAKE);
    return true;
  }
  function rest() {
    if (
      ![R.main, R.dep, R.gr, R.up, R.bake].every(function (p) {
        return p.ok();
      })
    ) {
      return false;
    }
    var f = gl.createFramebuffer(),
      qv = gl.createVertexArray(),
      k;
    R.arr = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, R.arr);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 11, gl.RGBA8, TB, TB, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.useProgram(R.bake.p);
    gl.bindVertexArray(qv);
    gl.viewport(0, 0, TB, TB);
    gl.disable(gl.DEPTH_TEST);
    for (k = 0; k < 3; k++) {
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, R.arr, 0, k);
      gl.uniform1i(R.bake.u('uK'), k);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(f);
    gl.deleteProgram(R.bake.p);
    gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT);
    if (aniso) gl.texParameterf(gl.TEXTURE_2D_ARRAY, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    R.sh = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, R.sh);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.DEPTH_COMPONENT24,
      SM,
      SM,
      0,
      gl.DEPTH_COMPONENT,
      gl.UNSIGNED_INT,
      null,
    );
    [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER].forEach(function (p) {
      gl.texParameteri(gl.TEXTURE_2D, p, gl.NEAREST);
    });
    [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T].forEach(function (p) {
      gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
    });
    R.fs = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, R.fs);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, R.sh, 0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    R.qv = qv;
    R.fg = gl.createFramebuffer();
    R.quad = new Geo()
      .grid(1, 1, function (u, v) {
        return [
          [u * 2 - 1, v * 2 - 1, 0],
          [0, 0, 1],
          [u, v],
        ];
      })
      .mesh();
    R.white = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, R.white);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      1,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      new Uint8Array([255, 255, 255, 255]),
    );
    return true;
  }
  function fail() {
    if (state === 3) return;
    state = 3;
    window.Pace.drop(frame);
    raf = 0;
    scenes.forEach(function (s) {
      s.live = false;
      if (s.fail) s.fail();
    });
  }
  function start() {
    if (state) return;
    state = 1;
    if (!boot()) return fail();
    setTimeout(function () {
      if (state !== 1) return;
      if (!rest()) return fail();
      state = 2;
      var L = scenes.slice();
      (function next() {
        var s = L.shift();
        if (!s || state !== 2) return;
        s.live = true;
        s.build();
        size(s);
        s.ready();
        s.wake();
        setTimeout(next, 30);
      })();
    }, 60);
  }

  // ───────── кадр ─────────
  var Q = { k: 0.74, n: 0, t: 0 };
  function size(s) {
    var w = s.cv.clientWidth,
      h = s.cv.clientHeight,
      d,
      W,
      H;
    if (!w || !h) return;
    d = min(window.devicePixelRatio || 1, 2, sqrt(4.4e6 / (w * h)));
    s.W = w;
    s.H = h;
    W = Math.round(w * d);
    H = Math.round(h * d);
    if (s.cv.width !== W || s.cv.height !== H) {
      s.cv.width = W;
      s.cv.height = H;
      s.cx.imageSmoothingQuality = 'high';
    }
    W = H = 0;
    scenes.forEach(function (q) {
      if (!q.live) return;
      W = max(W, q.cv.width);
      H = max(H, q.cv.height);
    });
    if (glc.width !== W || glc.height !== H) {
      glc.width = W;
      glc.height = H;
      gl.deleteTexture(R.tg);
      R.tw = Math.ceil(W / 3);
      R.th = Math.ceil(H / 3);
      R.tg = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, R.tg);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, R.tw, R.th);
      [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T].forEach(function (p) {
        gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
      });
      [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER].forEach(function (p) {
        gl.texParameteri(gl.TEXTURE_2D, p, gl.LINEAR);
      });
      gl.bindFramebuffer(gl.FRAMEBUFFER, R.fg);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, R.tg, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    s.layout();
  }
  function uni(p, q) {
    gl.uniformMatrix4fv(p.u('uM'), false, q.m);
    gl.uniform1i(p.u('uG'), q.g || 0);
    if (q.g) {
      gl.uniform4fv(p.u('uF'), q.f);
      gl.uniform4fv(p.u('uF2'), q.f2);
    }
  }
  function render(s, still) {
    var qk = still ? 1 : Q.k;
    s.pw = Math.round(s.cv.width * qk);
    s.ph = Math.round(s.cv.height * qk);
    var L = s.list(),
      W = s.W,
      H = s.H,
      ex = s.ex || 0,
      ey = s.ey || 0,
      n = 500,
      f = D + 500,
      K = (f + n) / (f - n),
      Z = (2 * f * n) / (f - n),
      VP = new Float32Array([
        (2 * D) / W,
        0,
        0,
        0,
        0,
        (2 * D) / H,
        0,
        0,
        (-ex * 2) / W,
        (-ey * 2) / H,
        -K,
        -1,
        0,
        0,
        D * K - Z,
        D,
      ]);
    var c = s.lc || [0, 0],
      e = s.le || sqrt(W * W + H * H) / 2,
      x = [LD[2], 0, -LD[0]],
      l = sqrt(x[0] * x[0] + x[2] * x[2]);
    x = [x[0] / l, 0, x[2] / l];
    var y = [LD[1] * x[2] - LD[2] * x[1], LD[2] * x[0] - LD[0] * x[2], LD[0] * x[1] - LD[1] * x[0]];
    var LM = new Float32Array([
      x[0] / e,
      y[0] / e,
      -LD[0] / EZ,
      0,
      x[1] / e,
      y[1] / e,
      -LD[1] / EZ,
      0,
      x[2] / e,
      y[2] / e,
      -LD[2] / EZ,
      0,
      -(x[0] * c[0] + x[1] * c[1]) / e,
      -(y[0] * c[0] + y[1] * c[1]) / e,
      (LD[0] * c[0] + LD[1] * c[1]) / EZ,
      1,
    ]);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    gl.depthMask(true);
    gl.bindFramebuffer(gl.FRAMEBUFFER, R.fs);
    gl.viewport(0, 0, SM, SM);
    gl.disable(gl.SCISSOR_TEST);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1.2, 2);
    gl.useProgram(R.dep.p);
    gl.uniformMatrix4fv(R.dep.u('uVP'), false, LM);
    L.forEach(function (q) {
      if (q.noShadow) return;
      uni(R.dep, q);
      gl.bindVertexArray(q.mesh.v);
      gl.drawElements(gl.TRIANGLES, q.mesh.n, gl.UNSIGNED_INT, 0);
    });
    gl.disable(gl.POLYGON_OFFSET_FILL);
    // тени на столе: втрое мельче, зато мягко и дёшево
    var gw = Math.ceil(s.pw / 3),
      gh = Math.ceil(s.ph / 3),
      p = R.gr;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, R.arr);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, R.sh);
    gl.bindFramebuffer(gl.FRAMEBUFFER, R.fg);
    gl.viewport(0, 0, gw, gh);
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(p.p);
    gl.uniformMatrix4fv(p.u('uVP'), false, VP);
    gl.uniform2f(p.u('uHalf'), W / 2, H / 2);
    gl.uniformMatrix4fv(p.u('uL'), false, LM);
    gl.uniform1f(p.u('uE'), e);
    gl.uniform1i(p.u('uSh'), 0);
    gl.uniform2i(p.u('uNs'), 16, 26);
    gl.uniform4f(p.u('uK2'), s.shade == null ? 1 : s.shade, 0, 0, 0);
    gl.bindVertexArray(R.quad.v);
    gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_INT, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    var y0 = glc.height - s.ph;
    gl.viewport(0, y0, s.pw, s.ph);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(0, y0 - 4, s.pw + 4, s.ph + 4);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.scissor(0, y0, s.pw, s.ph);
    gl.enable(gl.DEPTH_TEST);
    p = R.main;
    gl.useProgram(p.p);
    gl.uniformMatrix4fv(p.u('uVP'), false, VP);
    gl.uniformMatrix4fv(p.u('uL'), false, LM);
    gl.uniform1f(p.u('uE'), e);
    gl.uniform1i(p.u('uSh'), 0);
    gl.uniform1i(p.u('uT'), 1);
    gl.uniform1i(p.u('uPg'), 2);
    gl.uniform2i(p.u('uNs'), still ? 9 : 5, still ? 18 : 8);
    gl.uniform3f(p.u('uEye'), ex, ey, D);
    gl.activeTexture(gl.TEXTURE2);
    L.forEach(function (q) {
      uni(p, q);
      gl.bindTexture(gl.TEXTURE_2D, q.tex || R.white);
      gl.uniform1i(p.u('uK'), q.k || 0);
      gl.uniform3fv(p.u('uC'), q.c || [1, 1, 1]);
      gl.uniform1f(p.u('uRo'), q.ro == null ? 0.5 : q.ro);
      gl.uniform1f(p.u('uMet'), q.met || 0);
      gl.uniform4fv(p.u('uWet'), q.wet || [0, 0, 0, 0]);
      gl.uniform1f(p.u('uMurk'), q.murk || 0);
      gl.uniform4fv(p.u('uK2'), q.k2 || [0, 0, 0, 0]);
      gl.uniform2fv(p.u('uOff'), q.off || [0, 0]);
      gl.uniform1f(p.u('uSd'), q.sd || 0);
      gl.uniform3fv(p.u('uAs'), q.as || [1, 1, 1]);
      gl.bindVertexArray(q.mesh.v);
      gl.drawElements(gl.TRIANGLES, q.mesh.n, gl.UNSIGNED_INT, 0);
    });
    p = R.up;
    gl.useProgram(p.p);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, R.tg);
    gl.uniform1i(p.u('uA'), 2);
    gl.uniform4f(p.u('uK2'), 1 / R.tw, 1 / R.th, gw / R.tw, gh / R.th);
    gl.depthFunc(gl.LEQUAL);
    gl.bindVertexArray(R.qv);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.depthFunc(gl.LESS);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindVertexArray(null);
    s.cx.globalCompositeOperation = 'copy';
    s.cx.drawImage(glc, 0, 0, s.pw, s.ph, 0, 0, s.cv.width, s.cv.height);
  }
  function frame(now) {
    raf = 0;
    if (state !== 2) return;
    var ms = now - last,
      dt = min(ms, 40) / 1000,
      more = false;
    last = now;
    if (window.Pace.low) {
      Q.n = Q.t = 0;
    } else if (ms < 90) {
      Q.t += ms;
      if (++Q.n >= 50) {
        var a = Q.t / Q.n;
        Q.n = Q.t = 0;
        if (a > 19.5 && Q.k > 0.45) {
          Q.k *= 0.86;
        }
      }
    } else Q.n = Q.t = 0;
    scenes.forEach(function (s) {
      if (!s.live || !s.awake || !s.vis) return;
      var k = s.step(dt || 0.016, now / 1000);
      if (k) more = true;
      else s.awake = false;
      render(s, !k);
    });
    if (more) raf = window.Pace.frame(frame);
  }
  function kick() {
    if (raf || state !== 2 || document.hidden) return;
    last = performance.now() - 16;
    Q.n = Q.t = 0;
    raf = window.Pace.frame(frame);
  }
  // пружина: k — жёсткость, c — затухание
  function Sp(k, c, x) {
    this.k = k;
    this.c = c;
    this.x = this.t = x || 0;
    this.v = 0;
  }
  Sp.prototype.step = function (dt) {
    var n = 3,
      h = dt / n;
    while (n--) {
      this.v += (this.k * (this.t - this.x) - this.c * this.v) * h;
      this.x += this.v * h;
    }
    if (abs(this.t - this.x) < 0.002 * max(1, abs(this.t)) && abs(this.v) < 0.02) {
      this.x = this.t;
      this.v = 0;
      return false;
    }
    return true;
  };

  window.Desk = {
    calm: calm,
    D: D,
    Geo: Geo,
    Sp: Sp,
    print: print,
    free: free,
    place: place,
    mul: mul,
    clamp: clamp,
    ss: ss,
    lerp: lerp,
    rnd: rnd,
    ok: !!window.WebGL2RenderingContext && !!window.IntersectionObserver,
    scene: function (s) {
      s.cx = s.cv.getContext('2d');
      s.awake = true;
      s.vis = false;
      scenes.push(s);
      s.wake = function () {
        s.awake = true;
        if (s.vis) kick();
      };
      new IntersectionObserver(
        function (es) {
          if (es[0].isIntersecting) start();
        },
        { rootMargin: '120% 0px' },
      ).observe(s.sec);
      new IntersectionObserver(
        function (es) {
          s.vis = es[0].isIntersecting;
          if (s.vis) s.wake();
        },
        { rootMargin: '60px 0px' },
      ).observe(s.cv);
      var rt,
        re = function () {
          clearTimeout(rt);
          rt = setTimeout(function () {
            if (s.live) {
              size(s);
              s.wake();
            }
          }, 60);
        };
      window.addEventListener('resize', re);
      if (window.ResizeObserver) {
        var ro = new ResizeObserver(re);
        [s.cv].concat(s.watch || []).forEach(function (e) {
          ro.observe(e);
        });
      }
      document.addEventListener('visibilitychange', function () {
        if (!document.hidden) s.wake();
      });
      if (document.fonts && document.fonts.ready)
        document.fonts.ready.then(function () {
          if (s.live) {
            size(s);
            s.wake();
          }
        });

      return s;
    },
  };
})();
