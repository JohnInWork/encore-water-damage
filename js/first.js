/* «Before we arrive» — три вещи, которые можно потрогать: лента не пускает к воде,
   вентиль перекрывает течь, трубка снимается с крючков.
   Свой WebGL2 без библиотек: модели собираются из формул (SDF → сетка), ткань, шнур, вода и вентиль — физика.
   Рисуется один общий холст, готовые кадры копируются в карточки. Пока блок не виден, ничего не считается. */
(function () {
  'use strict';
  var list = document.querySelector('.first__list');
  if (!list) return;
  var lis = Array.prototype.slice.call(list.children);
  if (lis.length !== 3) return;
  var glc = document.createElement('canvas'),
    gl = glc.getContext('webgl2', {
      alpha: true,
      antialias: false,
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
    sqrt = Math.sqrt;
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
  function rnd(a, b) {
    return a + Math.random() * (b - a);
  }
  list.classList.add('is-live');

  // ───────── шейдеры ─────────
  var D = 950,
    Z0 = 26; // расстояние до глаза; глубина стены под трубой
  var COMMON =
    '#version 300 es\nprecision highp float; precision highp int;\n' +
    'uniform vec4 uV; uniform vec2 uE; uniform mat4 uL; uniform vec3 uLd;\n' +
    'vec4 proj(vec3 p){ float D=uV.z, W=(D-p.z)/D, a=-(2.*D-200.)/(400.*D), b=(D+100.)/D+100.*a;\n' +
    ' return vec4((p.x-uE.x*p.z/D)/(uV.x*.5),((p.y-uE.y*p.z/D)-uV.y*.5*W)/(uV.y*.5),a*p.z+b,W); }\n';
  var NOISE =
    'float h31(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }\n' +
    'float vn(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z); }\n';
  var SHADOW =
    'uniform highp sampler2D uSh; uniform float uShR;\n' +
    'float shadow(vec3 p,float soft){ vec4 q=uL*vec4(p,1.); vec3 c=q.xyz*.5+.5; if(any(lessThan(c.xy,vec2(.001)))||any(greaterThan(c.xy,vec2(.999)))) return 1.;\n' +
    ' float rot=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))*6.2832, bl=0., n=0.; float bias=.0022;\n' +
    ' for(int i=0;i<NB;i++){ float r=sqrt((float(i)+.5)/float(NB)), a=rot+float(i)*2.39996; float z=texture(uSh,c.xy+vec2(cos(a),sin(a))*r*uShR*26.).r; if(z<c.z-bias){ bl+=z; n+=1.; } }\n' +
    ' if(n<.5) return 1.; float pen=clamp((c.z-bl/n)*800.*.13*soft,1.3,20.), s=0.;\n' +
    ' for(int i=0;i<NP;i++){ float r=sqrt((float(i)+.5)/float(NP)), a=rot+float(i)*2.39996; s+=step(c.z-bias,texture(uSh,c.xy+vec2(cos(a),sin(a))*r*uShR*pen).r); } return s/float(NP); }\n';
  // студийный свет: большое окно слева сверху, узкая полоса справа, тёмная комната за спиной зрителя и тёплый отсвет бумаги
  var ENV =
    'vec3 env(vec3 d,float r){ vec3 c=mix(vec3(.045,.055,.07),vec3(.50,.56,.62),smoothstep(-.35,1.,d.y));\n' +
    ' c=mix(c,vec3(.80,.77,.71),smoothstep(.25+r*.4,-.45-r*.2,d.z)*.85);\n' +
    ' vec3 L=normalize(vec3(-.52,.66,.62)), X=normalize(cross(vec3(0,1,0),L)), Y=cross(L,X); float k=dot(d,L); vec2 q=vec2(dot(d,X),dot(d,Y))/max(k,.06); float e=.05+r*1.1;\n' +
    ' c+=vec3(1.,.98,.95)*smoothstep(.62+e,.62-e,abs(q.x))*smoothstep(.36+e,.36-e,abs(q.y))*step(0.,k)*mix(4.6,1.5,min(1.,r*1.5));\n' +
    ' L=normalize(vec3(.93,.12,.34)); X=normalize(cross(vec3(0,1,0),L)); Y=cross(L,X); k=dot(d,L); q=vec2(dot(d,X),dot(d,Y))/max(k,.06);\n' +
    ' c+=vec3(.86,.94,1.)*smoothstep(.13+e,.13-e*.6,abs(q.x))*smoothstep(1.+e,1.-e,abs(q.y))*step(0.,k)*mix(1.9,.7,min(1.,r*1.5)); return c; }\n' +
    'vec3 tone(vec3 x){ x*=.92; x=(x*(2.51*x+.03))/(x*(2.43*x+.59)+.14); return pow(clamp(x,0.,1.),vec3(1./2.2)); }\n';

  var VS =
    COMMON +
    'layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in vec2 aT; uniform mat4 uM; out vec3 vP,vN,vO; out vec2 vT;\n' +
    'void main(){ vec4 p=uM*vec4(aP,1.); vP=p.xyz; vN=mat3(uM)*aN; vO=aP; vT=aT; gl_Position=proj(p.xyz); }';
  var VS_SH =
    COMMON +
    'layout(location=0) in vec3 aP; uniform mat4 uM; void main(){ gl_Position=uL*(uM*vec4(aP,1.)); }';
  var FS_SH = '#version 300 es\nprecision mediump float; void main(){}';
  // материалы: 0 — эмаль/пластик, 1 — металл, 2 — лента, 3 — розетка, 4 — резина
  var FS =
    COMMON +
    'const int NB=5, NP=8;\n' +
    NOISE +
    SHADOW +
    ENV +
    'in vec3 vP,vN,vO; in vec2 vT; out vec4 o; uniform vec3 uC; uniform float uRo,uBu,uBs,uWl; uniform int uK; uniform sampler2D uTape;\n' +
    'void main(){ vec3 V=normalize(vec3(uE,uV.z)-vP), N=normalize(vN); bool back=dot(N,V)<0.; if(back) N=-N; vec3 alb=uC; float ro=uRo, met=uK==1?1.:0., cav=1.;\n' +
    ' if(uBu>0.){ vec3 q=vO*uBs; float b=vn(q)+.5*vn(q*2.1+7.); vec3 g=vec3(vn(q+vec3(.4,0,0))+.5*vn((q+vec3(.4,0,0))*2.1+7.),vn(q+vec3(0,.4,0))+.5*vn((q+vec3(0,.4,0))*2.1+7.),vn(q+vec3(0,0,.4))+.5*vn((q+vec3(0,0,.4))*2.1+7.))-b; N=normalize(N-g*uBu); }\n' +
    ' if(uK==1){ float a=vn(vO*.055+3.)*.6+vn(vO*.16)*.4; ro=clamp(ro+(a-.5)*.34,.12,.8); alb=mix(alb,alb*vec3(.62,.52,.44),smoothstep(.45,.85,a)*.6); }\n' +
    ' if(uK==0){ ro=clamp(ro+(vn(vO*.09)-.5)*.14,.08,.9); }\n' +
    ' if(uK==2){ vec4 t=texture(uTape,vec2(vT.x,back?1.-vT.y:vT.y)); alb=pow(t.rgb,vec3(2.2))*vec3(1.,.86,1.); float b=vn(vec3(vT.x*34.,vT.y*2.2,1.)), b2=vn(vec3(vT.x*34.+.35,vT.y*2.2,1.)), b3=vn(vec3(vT.x*34.,vT.y*2.2+.3,1.)); N=normalize(N+vec3(b-b2,b-b3,0.)*.42); }\n' +
    ' if(uK==3){ vec2 p=vO.xy; p.y=abs(p.y)-19.; float s=1e9; vec2 r=abs(vec2(abs(p.x)-6.2,p.y-(vO.y>0.?2.6:-2.6)))-vec2(1.25,4.2); s=max(r.x,r.y); vec2 gq=vec2(p.x,p.y+(vO.y>0.?6.4:-6.4)); s=min(s,length(gq)-2.7); s=min(s,length(vO.xy)-2.3);\n' +
    '  float in_=smoothstep(.35,-.35,s)*step(2.,vO.z); float scr=step(length(vO.xy),3.2); alb=mix(alb,scr>.5?vec3(.52):vec3(.012),in_); ro=mix(ro,.5,in_); cav=1.-.35*smoothstep(1.6,0.,s)*step(2.,vO.z)*(1.-in_); }\n' +
    ' float nv=clamp(dot(N,V),.03,1.), nl=dot(N,uLd), sh=shadow(vP+N*1.4,.5); float ao=mix(.42,1.,smoothstep(-6.,46.,vP.z+N.z*26.))*cav; ao*=mix(.72,1.,smoothstep(0.,40.,vP.y-uWl));\n' +
    ' vec3 F0=mix(vec3(.045),alb,met), R=reflect(-V,N), H=normalize(V+uLd); float a=ro*ro, a2=a*a, nh=max(dot(N,H),0.), dd=nh*nh*(a2-1.)+1., Dg=a2/(3.14159*dd*dd), kk=(ro+1.)*(ro+1.)/8., nl0=max(nl,0.);\n' +
    ' float G=(nv/(nv*(1.-kk)+kk))*(nl0/(nl0*(1.-kk)+kk)); vec3 Fh=F0+(1.-F0)*pow(1.-max(dot(H,V),0.),5.); vec3 spec=Dg*G*Fh/(4.*nv*max(nl0,.02))*nl0*sh*2.1;\n' +
    ' vec4 rr=ro*vec4(-1.,-.0275,-.572,.022)+vec4(1.,.0425,1.04,-.04); float a004=min(rr.x*rr.x,exp2(-9.28*nv))*rr.x+rr.y; vec2 AB=vec2(-1.04,1.04)*a004+rr.zw;\n' +
    ' if(uK==2) spec*=.35; vec3 ibl=min(env(R,ro),vec3(uK==2?1.3:9.))*(F0*AB.x+AB.y)*mix(ao,1.,.35)*mix(.55,1.,sh);\n' +
    ' vec3 amb=mix(vec3(.40,.385,.36),vec3(.60,.65,.71),N.y*.5+.5); amb=mix(amb,vec3(.62,.60,.55),max(0.,-N.z)*.6);\n' +
    ' float wrap=uK==2?max(nl0,max(0.,-nl)*.45):nl0; vec3 dif=alb*(1.-met)*(amb*ao+vec3(1.,.97,.92)*1.55*wrap*mix(sh,1.,uK==2&&nl<0.?.6:0.));\n' +
    ' o=vec4(tone(dif+ibl+spec),1.); }';
  var VQ =
    '#version 300 es\nout vec2 v; void main(){ vec2 p=vec2(gl_VertexID&1,gl_VertexID>>1); v=p; gl_Position=vec4(p*2.-1.,.9999,1.); }';
  // стена: бумага прозрачна, рисуем только тени и мокрую полосу над водой
  var FS_WSH =
    COMMON +
    'const int NB=12, NP=24;\n' +
    SHADOW +
    'in vec2 v; out vec4 o; void main(){ o=vec4(1.-shadow(vec3(v*uV.xy-vec2(uV.x*.5,0.),0.),1.)); }';
  var FS_WALL =
    COMMON +
    NOISE +
    'in vec2 v; out vec4 o; uniform sampler2D uA; uniform vec4 uAs; uniform float uWl,uWet; void main(){ vec2 p=v*uV.xy-vec2(uV.x*.5,0.); float s=0.; for(int i=-2;i<=2;i++) for(int j=-2;j<=2;j++) s+=texture(uA,min(v*uAs.xy+vec2(i,j)*uAs.zw*1.1,uAs.xy-uAs.zw)).r*float((3-abs(i))*(3-abs(j))); s*=.42/81.;\n' +
    ' float n=vn(vec3(p.x*.016,1.,2.))*7.+vn(vec3(p.x*.07,4.,1.))*2.6+vn(vec3(p*.33,4.))*1.6; float e=uWet+4.+n, wet=smoothstep(e+3.,e-9.,p.y), rim=smoothstep(3.2,0.,abs(p.y-e+1.))*.5; float a=wet*.13+rim*.035; a=1.-(1.-a)*(1.-s);\n' +
    ' vec3 c=mix(vec3(.30,.30,.25),vec3(.04,.12,.18),s/(s+wet*.13+.001)); o=vec4(c*a,a); }';
  var VS_W =
    COMMON +
    'layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in vec2 aT; out vec3 vP,vN; out float vC; void main(){ vP=aP; vN=aN; vC=aT.x; gl_Position=proj(aP); }';
  // вода на полу: отражает стену и вещи, под ней виден мокрый пол, чем дальше луч идёт в воде, тем она синее
  var FS_W =
    COMMON +
    NOISE +
    ENV +
    'in vec3 vP,vN; in float vC; out vec4 o; uniform sampler2D uA; uniform vec2 uAs; uniform float uWl,uT; uniform vec3 uPap,uImp;\n' +
    'vec3 scene(vec2 q){ q=clamp(q,vec2(.002),vec2(.998)); vec4 c=texture(uA,q*uAs); return c.rgb+uPap*(1.-c.a); }\n' +
    'void main(){ vec2 sp=gl_FragCoord.xy/uV.w/uV.xy; vec3 N=normalize(vN); vec2 mq=vP.xz*vec2(.030,.055); float t=uT*.55;\n' +
    ' float m0=vn(vec3(mq,t))+.5*vn(vec3(mq*2.3+5.,t*1.4)), mx=vn(vec3(mq+vec2(.25,0.),t))+.5*vn(vec3((mq+vec2(.25,0.))*2.3+5.,t*1.4)), mz=vn(vec3(mq+vec2(0.,.25),t))+.5*vn(vec3((mq+vec2(0.,.25))*2.3+5.,t*1.4)); N=normalize(N+vec3(m0-mx,0.,m0-mz)*.22);\n' +
    ' vec3 V=normalize(vec3(uE,uV.z)-vP); float nv=clamp(dot(N,V),0.,1.), F=.02+.98*pow(1.-nv,5.); F=min(1.,F*1.25);\n' +
    ' float wy=uWl/uV.y; vec2 d=N.xz*vec2(.34,.5); vec3 refl=scene(vec2(sp.x+d.x*.55,2.*wy-sp.y+abs(d.y)*.42+.004))*.97;\n' +
    ' vec3 Tr=refract(-V,N,1./1.333); float tf=vP.y/max(-Tr.y,.02), tw=vP.z/max(-Tr.z,.02), s=min(tf,tw); vec3 hit=vP+Tr*s; vec3 bed=scene(vec2(sp.x+d.x*.4,min(sp.y+d.y*.12,wy-.004)));\n' +
    ' float tile=vn(vec3(hit.xz*.05,2.))*.10+vn(vec3(hit.xz*.21,6.))*.06; vec3 fl=vec3(.66,.67,.64)-tile; bed=mix(bed*.90,fl,smoothstep(2.,-10.,tf-tw)); bed*=1.+clamp(vC,-1.,1.6)*.55;\n' +
    ' vec3 ab=exp(-s*vec3(.0125,.0052,.0036)); vec3 body=bed*ab+vec3(.20,.37,.47)*(1.-ab);\n' +
    ' vec3 c=mix(body,refl,F); vec3 R=reflect(-V,N); float gl1=pow(max(dot(R,normalize(vec3(-.34,.42,-.84))),0.),90.); c+=vec3(1.,.99,.96)*gl1*.75;\n' +
    ' if(uImp.z>.01){ vec2 q=(vP.xz-uImp.xy)*vec2(1.,.9); float r=length(q), bb=vn(vec3(q*.42,uT*7.))*.6+vn(vec3(q*.95,uT*11.))*.4, fo=smoothstep(1.,.15,r/(13.+22.*uImp.z))*uImp.z; c=mix(c,vec3(.94,.97,.98),clamp(smoothstep(.62-fo*.42,.86-fo*.42,bb)*fo*1.25,0.,.92)); }\n' +
    ' c=mix(c,c*.66,smoothstep(5.,0.,vP.z)*.65); c+=vec3(.9)*smoothstep(1.4,0.,abs(vP.z-5.5))*.16; o=vec4(c,1.); }';
  // струя и капли: линза, в которой перевёрнут фон, тёмная кромка и острый блик
  var FS_D =
    COMMON +
    ENV +
    'in vec3 vP,vN,vO; in vec2 vT; out vec4 o; uniform sampler2D uA; uniform vec2 uAs; uniform vec3 uPap; uniform float uRe,uT;\n' +
    NOISE +
    'void main(){ vec3 N=normalize(vN), V=normalize(vec3(uE,uV.z)-vP); float jet=step(20.,uRe), tiny=step(uRe,10.); if(jet>.5){ vec3 q=vec3(N.x*3.2,vP.y*.022+uT*9.,N.z*1.4); float a=vn(q)+.5*vn(q*vec3(2.3,2.6,2.)+3.), b=vn(q+vec3(.3,0.,0.))+.5*vn((q+vec3(.3,0.,0.))*vec3(2.3,2.6,2.)+3.), e=vn(q+vec3(0.,.3,0.))+.5*vn((q+vec3(0.,.3,0.))*vec3(2.3,2.6,2.)+3.); N=normalize(N+vec3(a-b,(a-e)*.35,0.)*1.5); } float nv=clamp(dot(N,V),0.,1.), f=1.-nv; vec2 sp=gl_FragCoord.xy/uV.w/uV.xy; vec2 q=clamp(sp-N.xy*vec2(uRe)/uV.xy*(.5+f),vec2(.002),vec2(.998)); vec4 b=texture(uA,q*uAs); vec3 c=b.rgb+uPap*(1.-b.a);\n' +
    ' c*=mix(vec3(1.02),vec3(.36,.45,.52),smoothstep(mix(.30,.62,jet),.98,f)*mix(.9,.40,tiny)); c*=mix(.86,1.08,smoothstep(.6,-.6,dot(N,uLd))); float F=.02+.98*pow(f,5.); vec3 R=reflect(-V,N); c=mix(c,tone(env(R,.04)),clamp(F*.75+.05,0.,1.)); c+=vec3(1.)*pow(max(dot(N,normalize(V+uLd)),0.),mix(160.,46.,jet))*mix(.95,.55,jet); c=mix(c,vec3(.95,.97,.98),tiny*.45); o=vec4(min(c,1.),1.); }';

  function prog(vs, fs) {
    function sh(t, s) {
      var x = gl.createShader(t);
      gl.shaderSource(x, s);
      gl.compileShader(x);
      if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) {
        console.error('first.js', gl.getShaderInfoLog(x));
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
      console.error('first.js', gl.getProgramInfoLog(p));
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
  // формула расстояния → гладкая сетка (surface nets): вершины садятся точно на поверхность, нормали берутся из формулы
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
  function lathe(prof, seg) {
    // тело вращения вокруг оси X; prof: [x, r]
    var n = prof.length,
      a = new Float32Array(n * seg * 8),
      i,
      j,
      o = 0;
    for (i = 0; i < n; i++) {
      var p = prof[max(0, i - 1)],
        q = prof[min(n - 1, i + 1)],
        dx = q[0] - p[0],
        dr = q[1] - p[1],
        l = hyp(dx, dr) || 1;
      for (j = 0; j < seg; j++) {
        var t = (j / seg) * 2 * PI,
          c = cos(t),
          s = sin(t);
        a[o++] = prof[i][0];
        a[o++] = c * prof[i][1];
        a[o++] = s * prof[i][1];
        a[o++] = -dr / l;
        a[o++] = (c * dx) / l;
        a[o++] = (s * dx) / l;
        a[o++] = 0;
        a[o++] = 0;
      }
    }
    return new Mesh(a, gridIdx(n, seg, true));
  }
  function ball(n, m) {
    var a = [],
      i,
      j;
    for (i = 0; i <= n; i++)
      for (j = 0; j < m; j++) {
        var t = (i / n) * PI,
          p = (j / m) * 2 * PI,
          x = sin(t) * cos(p),
          y = cos(t),
          z = sin(t) * sin(p);
        a.push(x, y, z, x, y, z, 0, 0);
      }
    return new Mesh(new Float32Array(a), gridIdx(n + 1, m, true));
  }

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
  function hex(x, y, ap) {
    x = abs(x);
    y = abs(y);
    return max(y * 0.8660254 + x * 0.5, x) - ap;
  }
  function hexn(x, y, b, ap, h, r) {
    var d = hex(x, y, ap - r),
      e = abs(b) - h + r;
    return min(max(d, e), 0) + hyp(max(d, 0), max(e, 0)) - r;
  }
  function wheelF(x, y, z) {
    // литой маховик: обод с выемками под пальцы, пять спиц, ступица
    var a = Math.atan2(y, x),
      rr = hyp(x, y),
      wv = cos(a * 10),
      R = 57 + wv * 0.9,
      d = hyp(rr - R, z * 0.94) - (8 + wv * 1.15);
    var s = (2 * PI) / 5,
      f = a - Math.round(a / s) * s,
      u = rr * cos(f),
      v = rr * sin(f),
      t = clamp((u - 8) / 46, 0, 1),
      zc = -5 * (1 - t) * (1 - t) * 1.4;
    var sp = hyp(max(0, u - 54), max(0, 8 - u), v / (1.18 + 0.35 * (1 - t)), (z - zc) / 0.82) * 0.92 - 4.3;
    d = smin(d, sp, 9);
    return smin(d, cyl(15, 9, 3, rr, z + 6), 7);
  }
  function bodyF(x, y, z) {
    // латунный корпус крана; ось трубы — X, шток — к зрителю
    var rx = hyp(y, z),
      rz = hyp(x, y),
      d = cyl(20.5, 38, 3, rx, x);
    d = smin(d, hyp(x, y, z) - 27, 8);
    d = smin(d, cyl(16, 22, 2, rz, z - 22), 7);
    d = min(d, smin(hexn(y, z, abs(x) - 40, 23.5, 8, 1.8), d, 2));
    d = min(d, smin(hexn(x, y, z - 40, 19, 7, 1.8), d, 2));
    d = smin(d, cyl(10.5, 11, 2, rz, z - 54), 2.5);
    return min(d, cyl(5, 30, 1, rz, z - 62));
  }
  function nutF(x, y, z) {
    return min(
      hexn(x, y, z, 9, 4.6, 1.3),
      cyl(12, 1.4, 0.8, hyp(x, y), z + 5),
      smax(hyp(x, y, z - 1) - 7.6, -z, 1),
    );
  }
  function handF(x, y, z) {
    // трубка: дуга с овальным сечением и две чаши
    var Rr = 186,
      ax = abs(x),
      cy = 24 - Rr,
      rho = hyp(x, y - cy),
      ang = Math.atan2(ax, y - cy),
      am = 0.5,
      qx,
      qy,
      d;
    if (ang < am) d = hyp((rho - Rr) * 1.12, z * 0.8) - 12.6;
    else {
      qx = ax - sin(am) * Rr;
      qy = y - cy - cos(am) * Rr;
      d = hyp(qx * 1.05, qy * 1.05, z * 0.8) - 12.6;
    }
    var ca = 0.985,
      sa = 0.17,
      px = ax - 92,
      py = y + 15,
      bx = px * ca - py * sa * -1,
      by = py * ca - px * sa,
      rd = hyp(bx, z);
    d = smin(d, cyl(26, 15, 6, rd, by), 15);
    var gr = hyp(rd - 26.4, by + 3.5) - 1.5;
    return smax(d, -gr, 1);
  }
  function plugF(x, y, z) {
    var t = clamp(-y / 30, 0, 1),
      d = box(x, y + 6, z, 10 - 2 * t, 11, 9 - 2 * t, 3.4);
    return smin(d, max(hyp(x, z) - 5.2 + t * 1.6, abs(y + 24) - 11), 5);
  }

  // ───────── всё, что лежит в видеопамяти ─────────
  var R = null,
    inited = false,
    failed = false;
  function tapeTex() {
    var c = document.createElement('canvas'),
      x = c.getContext('2d'),
      fam =
        getComputedStyle(document.documentElement).getPropertyValue('--disp').trim() || 'Geist, sans-serif';
    c.width = 1536;
    c.height = 160;
    x.fillStyle = '#f7b515';
    x.fillRect(0, 0, 1536, 160);
    x.fillStyle = '#17171a';
    x.textBaseline = 'middle';
    x.textAlign = 'center';
    if ('letterSpacing' in x) x.letterSpacing = '2px';
    x.font = '800 112px ' + fam;
    x.save();
    x.translate(384, 86);
    x.scale(1.12, 1);
    x.fillText('CAUTION', 0, 0);
    x.restore();
    x.save();
    x.translate(1152, 86);
    x.scale(0.98, 1);
    x.fillText('KEEP CLEAR', 0, 0);
    x.restore();
    var t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    var ex = gl.getExtension('EXT_texture_filter_anisotropic');
    if (ex) gl.texParameterf(gl.TEXTURE_2D, ex.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    return t;
  }
  var SHN = 1536,
    TN = 46,
    TW = 5,
    WX = 84,
    WZ = 30,
    WD = 8,
    STN = 34,
    STS = 12;
  function build() {
    var J = [];
    R = {};
    J.push(function () {
      R.main = prog(VS, FS);
      return !!R.main;
    });
    J.push(function () {
      R.sh = prog(VS_SH, FS_SH);
      return !!R.sh;
    });
    J.push(function () {
      R.wall = prog(VQ, FS_WALL);
      return !!R.wall;
    });
    J.push(function () {
      R.wsh = prog(VQ, FS_WSH);
      return !!R.wsh;
    });
    J.push(function () {
      R.water = prog(VS_W, FS_W);
      return !!R.water;
    });
    J.push(function () {
      R.drop = prog(VS, FS_D);
      return !!R.drop;
    });
    J.push(function () {
      R.wheel = solid(wheelF, [-70, -70, -19], [70, 70, 11], 2.0);
    });
    J.push(function () {
      R.body = solid(bodyF, [-52, -30, -31], [52, 30, 96], 1.9);
    });
    J.push(function () {
      R.nut = solid(nutF, [-14, -14, -9], [14, 14, 11], 0.9);
    });
    J.push(function () {
      R.hand = solid(handF, [-128, -44, -33], [128, 42, 33], 2.2);
    });
    J.push(function () {
      R.plate = solid(
        function (x, y, z) {
          var py = abs(y) - 19,
            d = smax(box(x, y, z, 23, 37, 3, 2.2), -box(x, py, z - 3, 14, 13.6, 1.5, 1.2), 0.6);
          return min(d, max(box(x, py, z - 1.2, 13, 12.6, 2.8, 1.2), hyp(x, py) - 14.6));
        },
        [-26, -40, -5],
        [26, 40, 7],
        0.95,
      );
    });
    J.push(function () {
      R.plug = solid(plugF, [-14, -40, -13], [14, 10, 13], 1.2);
    });
    J.push(function () {
      R.jack = solid(
        function (x, y, z) {
          return smin(box(x, y, z, 17, 17, 6, 4), cyl(7.5, 9, 2.5, hyp(x, z - 2), y - 14), 4);
        },
        [-21, -21, -9],
        [21, 27, 13],
        1.1,
      );
    });
    J.push(function () {
      R.pipe = lathe(
        [
          [-900, 14],
          [900, 14],
        ],
        40,
      );
      var pr = [
        [-24, 13.6],
        [-24, 16.4],
        [-22.8, 17.6],
        [-19, 17.8],
        [-16.5, 17],
        [-14, 17],
        [14, 17],
        [16.5, 17],
        [19, 17.8],
        [22.8, 17.6],
        [24, 16.4],
        [24, 13.6],
      ];
      R.coup = lathe(pr, 40);
    });
    J.push(function () {
      R.peg = solid(
        function (x, y, z) {
          var d = cyl(4.6, 28, 1.5, hyp(x, y), z - 27);
          d = smin(d, cyl(10.5, 2.4, 1.2, hyp(x, y), z - 1), 3);
          return smin(d, hyp(x, y, (z - 57) * 1.15) - 7.2, 3.5);
        },
        [-13, -13, -3],
        [13, 13, 66],
        1.05,
      );
    });
    J.push(function () {
      R.ball = ball(12, 16);
    });
    J.push(function () {
      R.tapes = [0, 1].map(function () {
        return new Mesh(new Float32Array(TN * TW * 8), gridIdx(TN, TW), true);
      });
    });
    J.push(function () {
      R.rope = new Mesh(new Float32Array(120 * 8 * 8), gridIdx(120, 8, true), true);
    });
    J.push(function () {
      R.coil = new Mesh(new Float32Array(620 * 7 * 8), gridIdx(620, 7, true), true);
    });
    J.push(function () {
      R.pool = new Mesh(new Float32Array(WX * WZ * 8), gridIdx(WX, WZ), true);
    });
    J.push(function () {
      R.stream = new Mesh(new Float32Array(STN * STS * 8), gridIdx(STN, STS, true), true);
    });
    J.push(function () {
      R.tape = tapeTex();
    });
    J.push(function () {
      R.none = gl.createVertexArray();
    });
    J.push(function () {
      R.shT = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, R.shT);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SHN, SHN);
      [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER].forEach(function (k) {
        gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
      });
      [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T].forEach(function (k) {
        gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
      });
      R.shF = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, R.shF);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, R.shT, 0);
      gl.drawBuffers([gl.NONE]);
      gl.readBuffer(gl.NONE);
      R.msF = gl.createFramebuffer();
      R.msC = gl.createRenderbuffer();
      R.msD = gl.createRenderbuffer();
      R.aF = gl.createFramebuffer();
      R.wF = gl.createFramebuffer();
      R.aT = R.wT = null;
      R.cw = R.ch = 0;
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
  function target(w, h) {
    // общий холст растёт до самой большой карточки
    if (w <= R.cw && h <= R.ch) return;
    R.cw = max(w, R.cw);
    R.ch = max(h, R.ch);
    glc.width = R.cw;
    glc.height = R.ch;
    var sm = min(4, gl.getParameter(gl.MAX_SAMPLES));
    gl.bindRenderbuffer(gl.RENDERBUFFER, R.msC);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, sm, gl.RGBA8, R.cw, R.ch);
    gl.bindRenderbuffer(gl.RENDERBUFFER, R.msD);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, sm, gl.DEPTH_COMPONENT24, R.cw, R.ch);
    gl.bindFramebuffer(gl.FRAMEBUFFER, R.msF);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, R.msC);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, R.msD);
    if (R.aT) gl.deleteTexture(R.aT);
    R.aT = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, R.aT);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, R.cw, R.ch);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, R.aF);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, R.aT, 0);
    if (R.wT) gl.deleteTexture(R.wT);
    R.ww = Math.ceil(R.cw / 2);
    R.wh = Math.ceil(R.ch / 2);
    R.wT = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, R.wT);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R8, R.ww, R.wh);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, R.wF);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, R.wT, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  // ───────── физика ─────────
  var L = 34,
    LMIN = 25,
    LMAX = 74,
    wetTop = 36,
    time = 0,
    shake = 0; // уровень воды общий на все три карточки: комната одна
  function Cloth(n) {
    this.p = new Float32Array(n * 3);
    this.q = new Float32Array(n * 3);
    this.w = new Float32Array(n).fill(1);
    this.c = [];
  }
  Cloth.prototype.put = function (i, x, y, z) {
    var p = this.p,
      q = this.q;
    i *= 3;
    p[i] = q[i] = x;
    p[i + 1] = q[i + 1] = y;
    p[i + 2] = q[i + 2] = z;
  };
  Cloth.prototype.link = function (a, b, l, k) {
    this.c.push(a, b, l, k);
  };
  Cloth.prototype.move = function (h, g, dmp, ax) {
    var p = this.p,
      q = this.q,
      w = this.w,
      i,
      n = w.length,
      gy = g * h * h,
      f = Math.pow(dmp, h * 60) * clamp(h / (this.ph || h), 0.5, 2),
      top = 640 * h;
    this.ph = h;
    for (i = 0; i < n; i++) {
      if (!w[i]) {
        q[i * 3] = p[i * 3];
        q[i * 3 + 1] = p[i * 3 + 1];
        q[i * 3 + 2] = p[i * 3 + 2];
        continue;
      }
      for (var k = 0, j = i * 3; k < 3; k++, j++) {
        var t = p[j];
        p[j] += clamp((t - q[j]) * f, -top, top) + (k === 1 ? gy : k === 2 && ax ? ax[i] * h * h : 0);
        q[j] = t;
      }
    }
  };
  Cloth.prototype.solve = function (it) {
    var p = this.p,
      w = this.w,
      c = this.c,
      m = c.length;
    while (it--)
      for (var i = 0; i < m; i += 4) {
        var a = c[i],
          b = c[i + 1],
          wa = w[a],
          wb = w[b],
          s = wa + wb;
        if (!s) continue;
        a *= 3;
        b *= 3;
        var x = p[b] - p[a],
          y = p[b + 1] - p[a + 1],
          z = p[b + 2] - p[a + 2],
          l = sqrt(x * x + y * y + z * z) || 1e-6,
          e = (((l - c[i + 2]) / l) * c[i + 3]) / s;
        wa *= e;
        wb *= e;
        p[a] += x * wa;
        p[a + 1] += y * wa;
        p[a + 2] += z * wa;
        p[b] -= x * wb;
        p[b + 1] -= y * wb;
        p[b + 2] -= z * wb;
      }
  };

  function Pool(w) {
    this.w = w;
    this.nx = WX;
    this.dx = (w + 60) / (WX - 1);
    this.h = new Float32Array(WX * WZ);
    this.v = new Float32Array(WX * WZ);
    this.acc = 0;
  }
  Pool.prototype.hit = function (x, z, a, r) {
    var i0 = (x + this.w / 2 + 30) / this.dx,
      k0 = z / WD,
      ri = r / this.dx,
      rk = r / WD,
      i,
      k;
    for (i = max(0, Math.floor(i0 - ri * 2)); i <= min(WX - 1, i0 + ri * 2); i++)
      for (k = max(0, Math.floor(k0 - rk * 2)); k <= min(WZ - 1, k0 + rk * 2); k++) {
        var u = (i - i0) / ri,
          t = (k - k0) / rk;
        this.v[i * WZ + k] += a * exp(-(u * u + t * t) * 1.6);
      }
  };
  Pool.prototype.step = function (dt) {
    var h = 1 / 150,
      n,
      i,
      k,
      c2 = 200 * 200,
      ax = c2 / (this.dx * this.dx),
      az = c2 / (WD * WD),
      H = this.h,
      V = this.v;
    this.acc = min(this.acc + dt, 0.05);
    while (this.acc >= h) {
      this.acc -= h;
      for (i = 0; i < WX; i++)
        for (k = 0; k < WZ; k++) {
          n = i * WZ + k;
          var c = H[n],
            l = i ? H[n - WZ] : c,
            r = i < WX - 1 ? H[n + WZ] : c,
            u = k ? H[n - 1] : c,
            d = k < WZ - 1 ? H[n + 1] : c * 0.4;
          V[n] += (ax * (l + r - 2 * c) + az * (u + d - 2 * c) - c * 5) * h;
          V[n] *= 0.9905;
        }
      var mean = 0;
      for (n = 0; n < H.length; n++) {
        H[n] = clamp(H[n] + V[n] * h, -11, 11);
        mean += H[n];
      }
      mean /= H.length;
      for (n = 0; n < H.length; n++) H[n] -= mean;
    }
  };
  Pool.prototype.mesh = function (m) {
    var d = m.d,
      i,
      k,
      o = 0,
      H = this.h;
    for (i = 0; i < WX; i++)
      for (k = 0; k < WZ; k++) {
        var n = i * WZ + k,
          c = H[n],
          l = H[i ? n - WZ : n],
          r = H[i < WX - 1 ? n + WZ : n],
          u = H[k ? n - 1 : n],
          b = H[k < WZ - 1 ? n + 1 : n],
          gx = (r - l) / (2 * this.dx),
          gz = (b - u) / (2 * WD);
        d[o++] = i * this.dx - this.w / 2 - 30;
        d[o++] = L + c;
        d[o++] = k * WD;
        d[o++] = -gx;
        d[o++] = 1;
        d[o++] = -gz;
        d[o++] = -((l + r - 2 * c) / this.dx + (u + b - 2 * c) / WD) * 1.1;
        d[o++] = 0;
      }
    m.up();
  };

  // гладкая кривая через узлы + труба вдоль неё; coil > 0 — витой шнур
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
  var ID = mat(0, 0, 0);

  // ───────── карточки ─────────
  function Scene(li, i) {
    this.li = li;
    this.i = i;
    this.cv = document.createElement('canvas');
    this.cv.className = 'fx__cv';
    this.cv.setAttribute('aria-hidden', 'true');
    this.c2 = this.cv.getContext('2d');
    li.appendChild(this.cv);
    this.w = this.h = 0;
    this.ptr = { x: 0, y: 0, on: false, px: 0, py: 0 };
    this.vis = false;
    this.nextDrip = rnd(0.6, 2);
  }
  var S = lis.map(function (li, i) {
    return new Scene(li, i);
  });

  // 1 — лента
  // ленты и шнур оседают заранее, ещё до показа: при запуске - порциями, при смене ширины - сразу
  var soft = null;
  function settle(s, n, done) {
    function go(k) {
      while (k--) s.sim(1 / 60, true);
    }
    if (!soft) {
      go(n);
      if (done) done();
      return;
    }
    for (; n > 0; n -= 10) soft.push(go.bind(null, min(10, n)));
    if (done) soft.push(done);
  }
  S[0].setup = function () {
    var w = this.w,
      a = w / 2 + 34,
      me = this;
    this.ox = w * 0.1;
    this.oy = 140;
    this.t = [
      [-a, 222, 36, a, 150, 36, 1],
      [-a, 112, 78, a, 204, 74, 0],
    ].map(function (e, m) {
      var c = new Cloth(TN * TW),
        i,
        j,
        len = hyp(e[3] - e[0], e[4] - e[1], e[5] - e[2]),
        W = 37,
        dl = (len * (m ? 0.99 : 0.996)) / (TN - 1),
        dw = W / (TW - 1),
        nx = -(e[4] - e[1]) / len,
        ny = (e[3] - e[0]) / len;
      for (i = 0; i < TN; i++) {
        var f = i / (TN - 1),
          tw = e[6] ? PI * ss(0.03, 0.24, f) : -0.12;
        for (j = 0; j < TW; j++) {
          var o = (j - (TW - 1) / 2) * dw,
            k = i * TW + j;
          c.put(
            k,
            lerp(e[0], e[3], f) + nx * o * cos(tw),
            lerp(e[1], e[4], f) + ny * o * cos(tw),
            lerp(e[2], e[5], f) + o * sin(tw),
          );
          if (i === 0 || i === TN - 1) c.w[k] = 0;
        }
      }
      for (i = 0; i < TN; i++)
        for (j = 0; j < TW; j++) {
          k = i * TW + j;
          if (i < TN - 1) c.link(k, k + TW, dl, 0.9);
          if (j < TW - 1) c.link(k, k + 1, dw, 1);
          if (i < TN - 1 && j < TW - 1) {
            c.link(k, k + TW + 1, hyp(dl, dw), 0.55);
            c.link(k + 1, k + TW, hyp(dl, dw), 0.55);
          }
          if (i < TN - 2) c.link(k, k + 2 * TW, 2 * dl, 0.1);
          if (j < TW - 2) c.link(k, k + 2, 2 * dw, 0.8);
        }
      c.rest = null;
      c.side = 0;
      c.held = false;
      c.free = 0;
      c.ul = (dl * (TN - 1)) / 330;
      return c;
    });
    var r = (this.r = new Cloth(16)),
      px = this.ox,
      py = this.oy - 19 - 34;
    for (var i = 0; i < 16; i++) r.put(i, px + i * 5, py - i * 5, 14 + i * 2);
    r.w[0] = r.w[1] = 0;
    for (i = 0; i < 15; i++) r.link(i, i + 1, 10, 1);
    for (i = 0; i < 14; i++) r.link(i, i + 2, 20, 0.35);
    r.w[15] = 0;
    r.put(0, px, py + 9, 14);
    r.put(1, px, py, 14);
    r.put(15, px + 78, 6, 60);
    settle(me, 240, function () {
      me.t.forEach(function (c) {
        c.rest = new Float32Array(TN * 2);
        for (var i = 0; i < TN; i++) {
          var k = (i * TW + 2) * 3;
          c.rest[i * 2] = c.p[k];
          c.rest[i * 2 + 1] = c.p[k + 1];
        }
      });
    });
  };
  function lineY(c, x) {
    var p = c.p,
      i,
      a,
      b;
    for (i = 0; i < TN - 1; i++) {
      a = (i * TW + 2) * 3;
      b = a + TW * 3;
      if (p[a] <= x && p[b] >= x) return lerp(p[a + 1], p[b + 1], (x - p[a]) / (p[b] - p[a] || 1));
    }
    return NaN;
  }
  function restY(c, x) {
    var r = c.rest,
      i;
    for (i = 0; i < TN - 1; i++)
      if (r[i * 2] <= x && r[i * 2 + 2] >= x)
        return lerp(r[i * 2 + 1], r[i * 2 + 3], (x - r[i * 2]) / (r[i * 2 + 2] - r[i * 2] || 1));
    return NaN;
  }
  S[0].sim = function (dt, quiet) {
    var me = this,
      h = dt / 4,
      k,
      wind = this.wind || (this.wind = new Float32Array(TN * TW)),
      P = this.ptr,
      Rp = 21,
      HW = 18.5;
    this.t.forEach(function (c, m) {
      for (var i = 0; i < TN; i++) {
        var g =
          quiet || calm
            ? 0
            : 20 * sin(time * 0.9 + i * 0.12 + m * 2) +
              9 * sin(time * 1.9 - i * 0.2 + m) +
              shake * 420 * sin((PI * i) / (TN - 1));
        for (var j = 0; j < TW; j++) wind[i * TW + j] = g;
      }
      var e = unproj(me, P.x, P.y, 58),
        py = e[1],
        px = e[0],
        act = false;
      if (!quiet && c.rest) {
        var ry = restY(c, px),
          ly = lineY(c, px);
        if (!P.on || isNaN(ry)) {
          c.held = false;
          c.side = 0;
          c.free = 0;
        } else if (c.free) {
          if (abs(py - ry) > HW + Rp + 6 && abs(ly - ry) < 12) {
            c.free = 0;
            c.side = 0;
          }
        } else {
          var sd = py > (c.held ? ry : ly) ? 1 : -1;
          if (!c.side) {
            if (abs(py - ly) > HW + Rp * 0.5) c.side = sd;
            else c.free = 1;
          }
          var pen = c.side ? c.side * (ry - py) + HW + Rp : 0; // насколько палец продавил ленту
          c.held = pen > 0;
          act = c.held;
          if (pen > 104) {
            c.free = 1;
            c.held = act = false;
            me.snap = 1;
          }
        }
      }
      for (k = 0; k < 4; k++) {
        c.move(h, -760, 0.9, wind);
        c.solve(7);
        if (act) {
          var p = c.p,
            q;
          for (q = 0; q < TN * TW; q++) {
            if (!c.w[q]) continue;
            var a = q * 3,
              dx = p[a] - px,
              jj = q % TW,
              i0 = q - jj,
              dir = p[(i0 + TW - 1) * 3 + 1] >= p[i0 * 3 + 1] ? 1 : -1,
              off = ((jj - 2) / 2) * HW * dir;
            if (abs(dx) < Rp * 2.2) {
              var arc = Rp - (dx * dx) / (Rp * 2.6),
                lim = py - c.side * (arc + HW) + off;
              if (c.side > 0 ? p[a + 1] > lim : p[a + 1] < lim) {
                p[a + 1] = lerp(p[a + 1], lim, 0.75);
              }
            }
          }
        }
      }
    });
    for (k = 0; k < 4; k++) {
      this.r.move(h, -900, 0.9);
      this.r.solve(10);
    }
  };
  S[0].geom = function () {
    this.t.forEach(function (c, m) {
      var M = R.tapes[m],
        d = M.d,
        p = c.p,
        i,
        j,
        o = 0;
      for (i = 0; i < TN; i++)
        for (j = 0; j < TW; j++) {
          var k = (i * TW + j) * 3,
            a = (max(0, i - 1) * TW + j) * 3,
            b = (min(TN - 1, i + 1) * TW + j) * 3,
            e = (i * TW + max(0, j - 1)) * 3,
            f = (i * TW + min(TW - 1, j + 1)) * 3,
            ux = p[b] - p[a],
            uy = p[b + 1] - p[a + 1],
            uz = p[b + 2] - p[a + 2],
            vx = p[f] - p[e],
            vy = p[f + 1] - p[e + 1],
            vz = p[f + 2] - p[e + 2],
            nx = uy * vz - uz * vy,
            ny = uz * vx - ux * vz,
            nz = ux * vy - uy * vx,
            l = hyp(nx, ny, nz) || 1;
          d[o++] = p[k];
          d[o++] = p[k + 1];
          d[o++] = p[k + 2];
          d[o++] = nx / l;
          d[o++] = ny / l;
          d[o++] = nz / l;
          d[o++] = (i / (TN - 1)) * c.ul + m * 0.37;
          d[o++] = j / (TW - 1);
        }
      M.up();
    });
    sweep(R.rope, this.r.p, 16, 120, 8, 2.9);
    return [
      [R.plate, mat(this.ox, this.oy, 1), 3, [0.8, 0.79, 0.75], 0.34],
      [R.plug, mat(this.ox, this.oy - 19, 15), 4, [0.028, 0.03, 0.034], 0.55, 0.05, 0.5],
      [R.rope, ID, 4, [0.028, 0.03, 0.034], 0.5],
      [R.tapes[1], ID, 2, [1, 1, 1], 0.36],
      [R.tapes[0], ID, 2, [1, 1, 1], 0.36],
    ];
  };

  // 2 — вентиль
  var TURN = 2.35 * PI; // от «открыт» до «закрыт»
  S[1].setup = function () {
    var w = this.w;
    this.vx = -w * 0.13;
    this.vy = 200;
    this.cx = min(w / 2 - 44, this.vx + 158);
    if (this.th == null) {
      this.th = 0;
      this.om = 0;
      this.tt = null;
      this.drops = [];
      this.pend = 0;
      this.spl = [];
    }
  };
  S[1].q = function () {
    return 1 - ss(0.04, 0.97, this.th / TURN);
  };
  S[1].sim = function (dt) {
    var n = 4,
      h = dt / n,
      k,
      f,
      q,
      me = this;
    for (k = 0; k < n; k++) {
      f = 0;
      if (this.grab) f += (this.gt - this.th) * 620 - this.om * 40;
      else if (this.tt != null) {
        f += (this.tt - this.th) * 26 - this.om * 8.5;
        if (abs(this.tt - this.th) < 0.01 && abs(this.om) < 0.05) this.tt = null;
      }
      var fr = this.grab ? 2 : 3.2 + 2.6 * ss(0.8, 1, this.th / TURN);
      f -= this.om * fr;
      this.om += f * h;
      if (!this.grab && this.tt == null) {
        var st = 0.9 * h;
        this.om = abs(this.om) < st ? 0 : this.om - (this.om > 0 ? st : -st);
      }
      this.th += this.om * h;
      if (this.th < 0) {
        this.th = 0;
        if (this.om < -1.5) buzz(12);
        this.om *= -0.22;
      }
      if (this.th > TURN) {
        this.th = TURN;
        if (this.om > 1.5) buzz(18);
        this.om *= -0.16;
      }
    }
    q = this.flow = this.q();
    var y0 = this.vy - 17,
      z = Z0 + 8;
    if (q < 0.004) this.off = true;
    else if (q > 0.06) this.off = false;
    // тонкая струя рвётся на капли, последняя долго висит на муфте
    this.brk = q > 0.24 ? 1e9 : max(0, q * 620 - 6);
    if (q < 0.24) {
      this.pend += dt * (q > 0.004 ? lerp(1.2, 17, q / 0.24) : this.pend > 0.05 && this.pend < 1 ? 0.35 : 0);
      if (this.pend >= 1) {
        this.pend = 0;
        this.drops.push({
          x: this.cx + rnd(-0.6, 0.6),
          y: y0 - min(this.brk, 200) - 5,
          z: z,
          v: q > 0.05 ? 200 + 500 * q : 20,
          r: rnd(3.6, 4.6),
        });
      }
    } else this.pend = 0;
    for (k = this.drops.length - 1; k >= 0; k--) {
      var d = this.drops[k];
      d.v += 3600 * dt;
      d.y -= d.v * dt;
      if (d.y < L) {
        this.pool.hit(d.x, d.z, -330, 9);
        splash(this, d.x, d.z, 4, 0.8);
        this.drops.splice(k, 1);
      }
    }
    if (q >= 0.24 && !calm) {
      this.pool.hit(
        this.cx + rnd(-3, 3),
        z + rnd(-2, 4),
        (sin(time * 41) * 150 + rnd(-90, 60)) * q * dt * 60,
        8 + 3 * q,
      );
      this.sa = (this.sa || 0) + dt * 60 * q;
      while (this.sa > 1) {
        this.sa--;
        if (Math.random() < 0.8) splash(this, this.cx, z, 1, 0.75 + 0.35 * q);
      }
    }
    for (k = this.spl.length - 1; k >= 0; k--) {
      d = this.spl[k];
      d.vy -= 1500 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      if (d.z < 2) {
        d.z = 2;
        d.vz *= -0.2;
      }
      if (d.y < L && d.vy < 0) {
        if (Math.random() < 0.6) this.pool.hit(d.x, d.z, -d.r * 34, 6);
        this.spl.splice(k, 1);
      }
    }
    void me;
  };
  function splash(s, x, z, n, k) {
    while (n--) {
      var a = rnd(0, 2 * PI),
        v = rnd(24, 78) * k;
      if (s.spl && s.spl.length < 46)
        s.spl.push({
          x: x + cos(a) * 4,
          y: L + 1,
          z: max(3, z + sin(a) * 4),
          vx: cos(a) * v,
          vz: sin(a) * v,
          vy: rnd(110, 270) * k,
          r: rnd(0.5, 1.35),
        });
    }
  }
  S[1].geom = function () {
    var q = this.flow,
      y0 = this.vy - 16,
      len = min(this.brk, y0 - L + 3),
      zc = Z0 + 8,
      d = R.stream.d,
      i,
      j,
      o = 0,
      r0 = 7.4 * sqrt(min(1, q * 1.15)) + 0.6;
    this.hasS = len > 8 && q > 0.01;
    if (this.hasS) {
      for (i = 0; i < STN; i++) {
        var f = i / (STN - 1),
          y = f * len,
          r = r0 * Math.pow(1 + y / 26, -0.21) * (1 + 0.55 * exp(-y / 5)),
          dn = ss(18, 120, y);
        r *=
          1 +
          0.05 * sin(y * 0.42) * exp(-y / 50) +
          dn * (0.1 * sin(y * 0.15 - time * 58) + 0.09 * sin(y * 0.31 - time * 83 + 2));
        if (this.brk < 1e8) r *= 1 - 0.75 * ss(0.72, 1, f);
        else r *= 1 + 0.25 * exp(-(len - y) / 5);
        var wx = dn * 1.3 * sin(y * 0.05 - time * 23) * (0.4 + q);
        this.rs = r;
        for (j = 0; j < STS; j++) {
          var t = (j / STS) * 2 * PI,
            c = cos(t),
            s = sin(t),
            ov = 1 + 0.16 * cos(2 * t + y * 0.05);
          d[o++] = this.cx + wx + c * r * ov;
          d[o++] = y0 - y;
          d[o++] = zc + s * r;
          d[o++] = c;
          d[o++] = 0.1 * cos(y * 0.23 - time * 58) * dn + (y < 10 ? -0.3 : 0);
          d[o++] = s;
          d[o++] = 0;
          d[o++] = 0;
        }
      }
      R.stream.up();
    }
    var zv = Z0 + 8,
      tz = 74 - (5 * this.th) / TURN,
      cop = [0.93, 0.5, 0.34],
      bra = [0.8, 0.56, 0.24];
    return [
      [R.pipe, mat(0, this.vy, zv), 1, cop, 0.3],
      [R.coup, mat(this.cx, this.vy, zv), 1, cop, 0.38],
      [R.body, mat(this.vx, this.vy, zv), 1, bra, 0.36, 0.035, 0.35],
      [R.wheel, mat(this.vx, this.vy, zv + tz, -this.th, 0, 0), 0, [0.36, 0.014, 0.012], 0.27, 0.05, 0.42],
      [R.nut, mat(this.vx, this.vy, zv + tz + 7, -this.th), 1, bra, 0.3],
    ];
  };
  S[0].top = function () {
    return 352;
  };
  S[1].top = function () {
    return 306;
  };
  S[2].top = function () {
    return this.b.y + 150;
  };
  S[1].wet = function (dr) {
    var i, d, k;
    if (this.hasS) dr(R.stream, ID, 26);
    if (this.pend > 0.05 && this.flow < 0.24 && !this.hasS) {
      k = 4.4 * Math.cbrt(this.pend);
      dr(
        R.ball,
        scl(this.cx, this.vy - 17 - k * 0.7, Z0 + 8, k * 0.92, k * (1.05 + 0.3 * this.pend), k * 0.92),
        14,
      );
    }
    for (i = 0; i < this.drops.length; i++) {
      d = this.drops[i];
      k = 1 + min(0.55, d.v / 2200);
      dr(R.ball, scl(d.x, d.y, d.z, d.r / sqrt(k), d.r * k, d.r / sqrt(k)), 14);
    }
    for (i = 0; i < this.spl.length; i++) {
      d = this.spl[i];
      dr(R.ball, along(d), 8);
    }
  };
  function along(d) {
    var v = hyp(d.vx, d.vy, d.vz) || 1,
      x = d.vx / v,
      y = d.vy / v,
      z = d.vz / v,
      k = 1 + min(1.5, v / 130),
      a = d.r / sqrt(k),
      b = d.r * k,
      l = hyp(x, y) || 1,
      px = y / l,
      py = -x / l;
    return new Float32Array([
      px * a,
      py * a,
      0,
      0,
      x * b,
      y * b,
      z * b,
      0,
      -py * z * a,
      px * z * a,
      (py * x - px * y) * a,
      0,
      d.x,
      d.y,
      d.z,
      1,
    ]);
  }
  function scl(x, y, z, a, b, c) {
    return new Float32Array([a, 0, 0, 0, 0, b, 0, 0, 0, 0, c, 0, x, y, z, 1]);
  }

  // 3 — трубка
  S[2].setup = function () {
    var w = this.w,
      i;
    this.hx = -min(8, w * 0.02);
    this.hy = 214;
    this.hz = 38;
    this.k = min(1, (w - 40) / 268);
    this.jx = w / 2 - 58;
    this.jy = 112;
    this.b = { x: this.hx, y: this.hy, z: this.hz, a: 0, t: 0, vx: 0, vy: 0, vz: 0, va: 0, vt: 0 };
    var c = (this.c = new Cloth(24)),
      e = this.cup(),
      len = hyp(this.jx - e[0], this.jy + 23 - e[1]) * 1.15;
    for (i = 0; i < 24; i++) {
      var f = i / 23;
      c.put(i, lerp(e[0], this.jx, f), lerp(e[1], this.jy + 22, f) - 88 * sin(PI * f), lerp(e[2], 10, f));
      if (i < 23) c.link(i, i + 1, len / 23, 0.8);
      if (i < 22) c.link(i, i + 2, (2 * len) / 23, 0.05);
    }
    c.w[0] = c.w[23] = 0;
    settle(this, 420);
  };
  S[2].cup = function () {
    var b = this.b,
      k = this.k,
      x = -95 * k,
      y = -31 * k,
      c = cos(b.a),
      s = sin(b.a);
    return [b.x + x * c - y * s, b.y + x * s + y * c, b.z];
  };
  S[2].sim = function (dt, quiet) {
    var b = this.b,
      n = 4,
      h = dt / n,
      k,
      c = this.c,
      g = this.grab,
      P = this.ptr,
      e;
    if (g) e = unproj(this, P.x, P.y, 84);
    this.ring = max(0, (this.ring || 0) - dt);
    for (k = 0; k < n; k++) {
      var tx = this.hx,
        ty = this.hy,
        tz = this.hz,
        ta = 0,
        tt = 0,
        K = 170,
        C = 21;
      if (g) {
        tx = clamp(e[0] - g[0], -this.w / 2 + 40, this.w / 2 - 40);
        ty = clamp(e[1] - g[1], L + 40, this.h - 60);
        tz = 84;
        ta = clamp(g[0] * 0.0075 - b.vx * 0.0011, -0.75, 0.75);
        tt = 0.22;
        K = 260;
        C = 22;
      }
      b.vx += ((tx - b.x) * K - b.vx * C) * h;
      b.vy += ((ty - b.y) * K - b.vy * C) * h;
      b.vz += ((tz - b.z) * K * 0.8 - b.vz * C) * h;
      b.va += ((ta - b.a) * 120 - b.va * 15) * h;
      b.vt += ((tt - b.t) * 120 - b.vt * 10) * h;
      this.rg = this.ring > 0 && !g ? sin((time + k * h) * 118) * 0.011 * min(1, this.ring * 6) : 0;
      if (shake) {
        b.va += shake * 8 * h;
        b.vy += shake * 300 * h;
      }
      b.x += b.vx * h;
      b.y += b.vy * h;
      b.z += b.vz * h;
      b.a += b.va * h;
      b.t += b.vt * h;
      if (!g && b.z < this.hz) {
        b.z = this.hz;
        b.vz *= -0.3;
      }
      var q = this.cup();
      c.p[0] = q[0];
      c.p[1] = q[1];
      c.p[2] = q[2];
      c.p[69] = this.jx;
      c.p[70] = this.jy + 23;
      c.p[71] = 12;
      c.move(h, -1300, 0.89);
      c.solve(9);
      for (var i = 1; i < 23; i++) {
        var a = i * 3;
        if (c.p[a + 2] < 9) c.p[a + 2] = 9;
        if (!quiet && c.p[a + 1] < L && Math.random() < 0.02)
          this.pool.hit(c.p[a], c.p[a + 2], (c.p[a + 1] - c.q[a + 1]) * 60, 8);
      }
    }
  };
  S[2].geom = function () {
    var b = this.b,
      k = this.k,
      blue = [0.003, 0.04, 0.092],
      bra = [0.8, 0.56, 0.24],
      px = 46 * k,
      py = this.hy + (24 - 186 + sqrt(186 * 186 - 46 * 46)) * k - 12 * k - 5.5;
    sweep(R.coil, this.c.p, 24, 620, 7, 2.0 * k + 0.2, 6.6 * k, 50, 0.055);
    return [
      [R.jack, mat(this.jx, this.jy, 6), 0, [0.8, 0.79, 0.75], 0.34],
      [R.peg, mat(this.hx - px, py, 0), 1, bra, 0.3],
      [R.peg, mat(this.hx + px, py, 0), 1, bra, 0.3],
      [R.coil, ID, 0, blue, 0.3],
      [R.hand, mat(b.x, b.y, b.z, b.a + (this.rg || 0), 0, b.t, k), 0, blue, 0.17],
    ];
  };

  // ───────── кадр карточки ─────────
  function unproj(s, x, y, z) {
    return [(x * (D - z)) / D, (y * (D - z) + s.ey * z) / D];
  }
  function proj2(s, x, y, z) {
    return [(x * D) / (D - z), (y * D - s.ey * z) / (D - z)];
  }
  var Ld = [-0.46, 0.7, 0.78],
    ll = hyp(Ld[0], Ld[1], Ld[2]);
  Ld = Ld.map(function (x) {
    return x / ll;
  });
  function lightM(s) {
    var x = [Ld[2], 0, -Ld[0]],
      l = hyp(x[0], x[2]);
    x = [x[0] / l, 0, x[2] / l];
    var y = [Ld[1] * x[2] - Ld[2] * x[1], Ld[2] * x[0] - Ld[0] * x[2], Ld[0] * x[1] - Ld[1] * x[0]],
      cx = [0, min(s.h, 560) / 2 - 10, 30],
      ex = s.w / 2 + 50,
      ey = min(s.h, 560) / 2 + 60,
      ez = 400;
    function dt(a) {
      return a[0] * cx[0] + a[1] * cx[1] + a[2] * cx[2];
    }
    s.shr = 1 / (2 * max(ex, ey));
    ex = ey = max(ex, ey);
    return new Float32Array([
      x[0] / ex,
      y[0] / ey,
      -Ld[0] / ez,
      0,
      x[1] / ex,
      y[1] / ey,
      -Ld[1] / ez,
      0,
      x[2] / ex,
      y[2] / ey,
      -Ld[2] / ez,
      0,
      -dt(x) / ex,
      -dt(y) / ey,
      dt(Ld) / ez,
      1,
    ]);
  }
  // цвет карточки берём со страницы: вода просвечивает им
  var paper = (getComputedStyle(S[0].li).backgroundColor.match(/[\d.]+/g) || [255, 255, 255])
    .slice(0, 3)
    .map(function (c) {
      return c / 255;
    });
  function common(p, s) {
    gl.useProgram(p.p);
    gl.uniform4f(p.u('uV'), s.w, s.h, D, s.dpr);
    gl.uniform2f(p.u('uE'), 0, s.ey);
    gl.uniformMatrix4fv(p.u('uL'), false, s.lm);
    gl.uniform3fv(p.u('uLd'), Ld);
    gl.uniform1f(p.u('uWl'), L);
  }
  function draw(s) {
    var W = s.cw,
      H = s.ch,
      i,
      e,
      p;
    target(W, H);
    s.lm = lightM(s);
    var it = s.geom();
    s.pool.mesh(R.pool);
    gl.bindFramebuffer(gl.FRAMEBUFFER, R.shF);
    gl.viewport(0, 0, SHN, SHN);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    p = R.sh;
    gl.useProgram(p.p);
    gl.uniformMatrix4fv(p.u('uL'), false, s.lm);
    for (i = 0; i < it.length; i++) {
      e = it[i];
      gl.uniformMatrix4fv(p.u('uM'), false, e[1]);
      gl.bindVertexArray(e[0].v);
      gl.drawElements(gl.TRIANGLES, e[0].n, gl.UNSIGNED_INT, 0);
    }
    var Hs = min(H, Math.ceil(s.top() * s.dpr)),
      w2 = Math.ceil(W / 2),
      h2 = Math.ceil(H / 2);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, R.shT);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, R.wF);
    gl.viewport(0, 0, w2, h2);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(0, 0, w2, min(h2, (Hs >> 1) + 4));
    gl.disable(gl.DEPTH_TEST);
    p = R.wsh;
    common(p, s);
    gl.uniform1i(p.u('uSh'), 1);
    gl.uniform1f(p.u('uShR'), s.shr);
    gl.bindVertexArray(R.none);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.enable(gl.DEPTH_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, R.msF);
    gl.viewport(0, 0, W, H);
    gl.clearColor(0, 0, 0, 0);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(0, 0, W, Hs);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, R.shT);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, R.tape);
    gl.activeTexture(gl.TEXTURE0);
    p = R.wall;
    common(p, s);
    gl.uniform1i(p.u('uA'), 0);
    gl.bindTexture(gl.TEXTURE_2D, R.wT);
    gl.uniform4f(p.u('uAs'), w2 / R.ww, h2 / R.wh, 1 / R.ww, 1 / R.wh);
    gl.uniform1f(p.u('uWet'), wetTop);
    gl.depthMask(false);
    gl.bindVertexArray(R.none);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.depthMask(true);
    p = R.main;
    common(p, s);
    gl.uniform1i(p.u('uSh'), 1);
    gl.uniform1i(p.u('uTape'), 2);
    gl.uniform1f(p.u('uShR'), s.shr);
    for (i = it.length - 1; i >= 0; i--) {
      e = it[i];
      gl.uniformMatrix4fv(p.u('uM'), false, e[1]);
      gl.uniform1i(p.u('uK'), e[2]);
      gl.uniform3fv(p.u('uC'), e[3]);
      gl.uniform1f(p.u('uRo'), e[4]);
      gl.uniform1f(p.u('uBu'), e[5] || 0);
      gl.uniform1f(p.u('uBs'), e[6] || 1);
      gl.bindVertexArray(e[0].v);
      gl.drawElements(gl.TRIANGLES, e[0].n, gl.UNSIGNED_INT, 0);
    }
    function resolve(to) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, R.msF);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to);
      gl.blitFramebuffer(0, 0, R.cw, R.ch, 0, 0, R.cw, R.ch, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    }
    function keep(p) {
      gl.uniform1i(p.u('uA'), 0);
      gl.uniform3fv(p.u('uPap'), paper);
      gl.uniform2f(p.u('uAs'), W / R.cw, H / R.ch);
    }
    resolve(R.aF);
    gl.bindFramebuffer(gl.FRAMEBUFFER, R.msF);
    gl.bindTexture(gl.TEXTURE_2D, R.aT);
    p = R.water;
    common(p, s);
    keep(p);
    gl.uniform1f(p.u('uT'), time);
    gl.uniform3f(p.u('uImp'), s.cx || 0, Z0 + 10, s.i === 1 ? ss(0.2, 0.75, s.flow) : 0);
    gl.bindVertexArray(R.pool.v);
    gl.drawElements(gl.TRIANGLES, R.pool.n, gl.UNSIGNED_INT, 0);
    if (s.wet) {
      resolve(R.aF);
      gl.bindFramebuffer(gl.FRAMEBUFFER, R.msF);
      p = R.drop;
      common(p, s);
      keep(p);
      gl.uniform1f(p.u('uT'), time);
      s.wet(function (m, M, re) {
        gl.uniformMatrix4fv(p.u('uM'), false, M);
        gl.uniform1f(p.u('uRe'), re);
        gl.bindVertexArray(m.v);
        gl.drawElements(gl.TRIANGLES, m.n, gl.UNSIGNED_INT, 0);
      });
    }
    resolve(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.disable(gl.SCISSOR_TEST);
    s.c2.clearRect(0, 0, W, H);
    s.c2.drawImage(glc, 0, R.ch - Hs, W, Hs, 0, H - Hs, W, Hs);
  }

  // ───────── размеры, цикл, руки ─────────
  var DPR = 2,
    seen = false,
    running = false,
    last = 0,
    awake = 0,
    lastS = scrollY;
  function size() {
    if (!inited && !soft) return;
    S.forEach(function (s) {
      var w = s.li.clientWidth,
        h = s.li.clientHeight;
      if (!w || !h) return;
      s.dpr = min(DPR, max(1, window.devicePixelRatio || 1));
      s.cw = Math.round(w * s.dpr);
      s.ch = Math.round(h * s.dpr);
      if (s.cv.width !== s.cw || s.cv.height !== s.ch) {
        s.cv.width = s.cw;
        s.cv.height = s.ch;
      }
      if (w !== s.w || h !== s.h) {
        var nw = w !== s.w;
        s.w = w;
        s.h = h;
        s.ey = 330;
        if (nw) {
          s.pool = new Pool(w);
          s.setup();
        }
      }
    });
    grips();
  }
  function buzz(n) {
    if (navigator.vibrate)
      try {
        navigator.vibrate(n);
      } catch (e) {
        /* вибрации может не быть */
      }
  }
  function grips() {
    var a = S[1],
      b = S[2],
      c,
      r;
    if (a.w && a.grip) {
      c = proj2(a, a.vx, a.vy, Z0 + 82);
      r = 78;
      a.grip.style.cssText =
        'width:' +
        2 * r +
        'px;height:' +
        2 * r +
        'px;transform:translate(' +
        (c[0] + a.w / 2 - r) +
        'px,' +
        (a.h - c[1] - r) +
        'px)';
    }
    if (b.w && b.grip) {
      c = proj2(b, b.hx, b.hy + 2, b.hz + 14);
      var w = 262 * b.k,
        h = 104;
      b.grip.style.cssText =
        'width:' +
        w +
        'px;height:' +
        h +
        'px;transform:translate(' +
        (c[0] + b.w / 2 - w / 2) +
        'px,' +
        (b.h - c[1] - h / 2) +
        'px)';
    }
  }
  function advance(dt) {
    time += dt;
    var q = S[1].flow == null ? 1 : S[1].flow;
    if (!calm)
      L = clamp(
        L +
          (q > 0.03 ? q * 5.5 : -6.5) *
            dt *
            (q > 0.03 ? 1 - ss(LMAX - 14, LMAX, L) * 0.9 : ss(LMIN - 3, LMIN + 10, L)),
        LMIN,
        LMAX,
      );
    wetTop = max(L, wetTop - dt * 1.6);
    S.forEach(function (s) {
      if (!s.w) return;
      s.sim(dt);
      var P = s.ptr;
      if (P.on && !calm) {
        var e = P.y;
        if (e < L + 6) {
          var z = clamp(((L - e) / L) * 100 + 6, 6, 200),
            sp = min(60, hyp(P.x - P.px, P.y - P.py));
          if (sp > 0.4) s.pool.hit(unproj(s, P.x, P.y, z)[0], z, -sp * 7, 11);
        }
      }
      P.px = P.x;
      P.py = P.y;
      if (!calm && s.i !== 1) {
        s.nextDrip -= dt;
        if (s.nextDrip <= 0) {
          s.nextDrip = rnd(1.4, 4);
          s.pool.hit(rnd(-s.w / 2, s.w / 2), rnd(10, 120), -rnd(90, 200), 9);
        }
      }
      if (shake) s.pool.hit(rnd(-s.w / 2, s.w / 2), rnd(5, 90), -shake * 160, 26);
      s.pool.step(dt);
    });
    shake *= exp(-dt * 9);
    if (abs(shake) < 0.02) shake = 0;
  }
  var warm = 0,
    slow = 0,
    tries = 0;
  function loop(now) {
    if (!running) return;
    if (!seen || document.hidden || (calm && now > awake)) {
      running = false;
      return;
    }
    window.Pace.frame(loop);

    var raw = now - last,
      dt = clamp(raw / 1000, 0.001, 0.034);
    last = max(now, last);
    if (raw > 0 && raw < 200 && !window.Pace.low && ++warm > 30) {
      if (raw > 24) slow++;
      if (warm > 150) {
        if (slow > 80 && DPR > 1) {
          DPR = max(1, DPR - 0.5);
          size();
        }
        warm = slow = 0;
      }
    } // слабой видеокарте — меньше точек
    advance(dt);
    S.forEach(function (s) {
      if (s.vis && s.w) draw(s);
    });
  }
  function wake() {
    awake = performance.now() + 1600;
    if (!running && seen && inited && !failed) {
      running = true;
      last = performance.now();
      window.Pace.frame(loop);
    }
  }
  function init() {
    if (inited || failed) return;
    chunks(build(), ready3d);
  }
  function ready3d() {
    soft = [];
    size();
    var J = soft;
    soft = null;
    chunks(J, first3d);
  }
  function first3d() {
    inited = true;
    size();
    advance(0.016);
    S.forEach(function (s) {
      if (s.w) draw(s);
    });
    list.classList.add('is-drawn');
    wake();
  }
  function fail() {
    failed = true;
    running = false;
    list.classList.remove('is-live', 'is-drawn');
    S.forEach(function (s) {
      [s.cv, s.grip].forEach(function (n) {
        if (n) n.remove();
      });
    });
  }
  glc.addEventListener('webglcontextlost', function (e) {
    e.preventDefault();
    fail();
  });

  function local(s, e) {
    var r = s.li.getBoundingClientRect(),
      k = s.w / (r.width || 1);
    s.ptr.x = (e.clientX - r.left) * k - s.w / 2;
    s.ptr.y = (r.bottom - e.clientY) * k;
  }
  S.forEach(function (s) {
    s.li.addEventListener('pointermove', function (e) {
      if (!s.w) return;
      local(s, e);
      if (!s.ptr.on) {
        s.ptr.px = s.ptr.x;
        s.ptr.py = s.ptr.y;
        s.ptr.on = true;
      }
      wake();
    });
    s.li.addEventListener('pointerdown', function (e) {
      if (!s.w) return;
      local(s, e);
      s.ptr.on = true;
      wake();
    });
    function out() {
      if (!s.grab) s.ptr.on = false;
    }
    s.li.addEventListener('pointerleave', out);
    s.li.addEventListener('pointercancel', out);
    s.li.addEventListener('pointerup', function (e) {
      if (e.pointerType !== 'mouse') s.ptr.on = false;
    });
  });

  var v = S[1],
    vg = (v.grip = document.createElement('div'));
  vg.className = 'fx__grip fx__grip--round';
  vg.tabIndex = 0;
  vg.setAttribute('role', 'slider');
  vg.setAttribute('aria-label', 'Water shutoff valve');
  vg.setAttribute('aria-valuemin', '0');
  vg.setAttribute('aria-valuemax', '100');
  function aria() {
    var k = Math.round(((v.grab ? v.gt : v.tt != null ? v.tt : v.th || 0) / TURN) * 100);
    vg.setAttribute('aria-valuenow', k);
    vg.setAttribute(
      'aria-valuetext',
      k > 96 ? 'Closed, water is off' : k < 4 ? 'Open, water is running' : k + '% closed',
    );
  }
  aria();
  v.li.appendChild(vg);
  function ang(e) {
    var c = proj2(v, v.vx, v.vy, Z0 + 82),
      r = v.li.getBoundingClientRect();
    return Math.atan2(r.bottom - e.clientY - c[1], e.clientX - r.left - v.w / 2 - c[0]);
  }
  vg.addEventListener('pointerdown', function (e) {
    vg.setPointerCapture(e.pointerId);
    v.grab = { a: ang(e), m: 0 };
    v.gt = v.th;
    v.tt = null;
    vg.classList.add('is-held');
    wake();
  });
  vg.addEventListener('pointermove', function (e) {
    if (!v.grab) return;
    var a = ang(e),
      d = a - v.grab.a;
    d -= Math.round(d / (2 * PI)) * 2 * PI;
    v.grab.a = a;
    v.grab.m += abs(d);
    v.gt = clamp(v.gt - d, -0.12, TURN + 0.12);
    if (v.grab.m > 0.08) v.touchd = true;
    aria();
    wake();
  });
  function vup() {
    if (!v.grab) return;
    var tap = v.grab.m < 0.08;
    v.grab = null;
    vg.classList.remove('is-held');
    if (tap) {
      v.touchd = true;
      v.tt = v.th > TURN / 2 ? 0 : TURN;
      awake += 2500;
    }
    aria();
    wake();
    awake += 1500;
  }
  vg.addEventListener('pointerup', vup);
  vg.addEventListener('pointercancel', vup);
  vg.addEventListener('keydown', function (e) {
    var k = e.key,
      t = v.tt != null ? v.tt : v.th;
    if (k === 'ArrowRight' || k === 'ArrowUp') t += TURN / 8;
    else if (k === 'ArrowLeft' || k === 'ArrowDown') t -= TURN / 8;
    else if (k === 'End' || k === 'Enter' || k === ' ') t = k === 'End' ? TURN : v.th > TURN / 2 ? 0 : TURN;
    else if (k === 'Home') t = 0;
    else return;
    e.preventDefault();
    v.touchd = true;
    v.tt = clamp(t, 0, TURN);
    aria();
    wake();
    awake += 2500;
  });

  var h = S[2],
    hg = (h.grip = document.createElement('a'));
  hg.className = 'fx__grip fx__grip--bar';
  hg.href = 'tel:4255484877';
  hg.draggable = false;
  hg.setAttribute('aria-label', 'Call Encore, 425-548-4877');
  h.li.appendChild(hg);
  hg.addEventListener('pointerdown', function (e) {
    if (e.button) return;
    hg.setPointerCapture(e.pointerId);
    local(h, e);
    var p = unproj(h, h.ptr.x, h.ptr.y, h.hz + 14);
    h.grab = [p[0] - h.b.x, p[1] - h.b.y];
    h.mv = 0;
    h.sx = e.clientX;
    h.sy = e.clientY;
    h.ring = 0;
    hg.classList.add('is-held');
    e.preventDefault();
    wake();
  });
  hg.addEventListener('pointermove', function (e) {
    if (h.grab) {
      h.mv = max(h.mv, hyp(e.clientX - h.sx, e.clientY - h.sy));
    }
  });
  function hup() {
    h.grab = null;
    hg.classList.remove('is-held');
    wake();
    awake += 1500;
  }
  hg.addEventListener('pointerup', hup);
  hg.addEventListener('pointercancel', hup);
  hg.addEventListener('click', function (e) {
    if (h.mv > 6) e.preventDefault();
    h.mv = 0;
  });
  hg.addEventListener('pointerenter', function (e) {
    if (!h.grab && !calm && e.pointerType === 'mouse') {
      h.ring = 0.3;
      wake();
    }
  });

  if ('ResizeObserver' in window) {
    var ro = new ResizeObserver(function () {
      if (inited) {
        size();
        wake();
        if (!running)
          S.forEach(function (s) {
            if (s.w) draw(s);
          });
      }
    });
    lis.forEach(function (l) {
      ro.observe(l);
    });
  } else window.addEventListener('resize', size);
  window.addEventListener(
    'scroll',
    function () {
      var d = scrollY - lastS;
      lastS = scrollY;
      if (seen && !calm) {
        shake = clamp(shake + d * 0.002, -0.5, 0.5);
        wake();
      }
    },
    { passive: true },
  );
  function ready() {
    return document.fonts && document.fonts.load
      ? document.fonts
          .load(
            '800 40px ' +
              (getComputedStyle(document.documentElement).getPropertyValue('--disp').trim() || 'Geist'),
            'CAUTION',
          )
          .catch(function () {})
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
    { rootMargin: '900px' },
  ).observe(list);
  new IntersectionObserver(
    function (es) {
      seen = es[0].isIntersecting;
      if (seen) {
        if (DPR < 2 && tries++ < 2) {
          DPR = 2;
          warm = slow = 0;
          size();
        }
        wake();
        if (!calm && !h.rang) {
          h.rang = 1;
          setTimeout(function () {
            h.ring = 0.5;
          }, 1500);
          setTimeout(function () {
            h.ring = 0.5;
          }, 2250);
          if (v.w && !v.touchd) {
            setTimeout(function () {
              if (!v.grab && !v.touchd) v.om = 2.4;
            }, 900);
          }
        }
      }
    },
    { threshold: 0.12 },
  ).observe(list);
  S.forEach(function (s) {
    new IntersectionObserver(
      function (es) {
        s.vis = es[es.length - 1].isIntersecting;
        if (s.vis) wake();
      },
      { rootMargin: '-1px 0px' },
    ).observe(s.li);
  });
})();
