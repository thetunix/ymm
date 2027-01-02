/*! Liquid Glass UI Switch renderer — MIT copyright 2026 Bilal Abdullah Gürşen. Pinned upstream 64e81488d06060c6e5d3a4625a25d8fcf31afc0b. See ymm-liquid-glass-switch.LICENSE.txt. */
function Me(a,o,{omega:m,zeta:p},h){let t=a.x-o;if(p>.9995){let M=a.v+m*t,F=Math.exp(-m*h);a.x=o+(t+M*h)*F,a.v=(a.v-m*M*h)*F}else{let M=m*Math.sqrt(1-p*p),F=(a.v+p*m*t)/M,v=Math.exp(-p*m*h),H=Math.cos(M*h),N=Math.sin(M*h),r=(t*H+F*N)*v;a.x=o+r,a.v=v*M*(F*H-t*N)-p*m*r}let E=Math.max(1,Math.abs(o)),R=Math.abs(a.x-o)<5e-4*E&&Math.abs(a.v)<.005*E;return R&&(a.x=o,a.v=0),!R}var Te={amount:3.55,stack:3,select:.45,selectReach:1.6,selectSpread:1.2,selectLeave:.5,reach:1.65,spread:3,hold:.2,riseSpeed:60,fadeSpeed:5.5,spreadSpeed:5,cover:.9,coverUntil:.1,coverFadeSpeed:10,halo:.35};var Ie={...Te,reach:.7,spread:.7,riseSpeed:24,coverUntil:.5};var Ee={...Te,stack:3.5,hold:.5},rt={...Ie,stack:Ee.stack,hold:Ee.hold},C={on:!0,strength:.3,strengthDark:.16,press:1,size:.9,sizeMin:36,sizeMax:180,rise:.24,riseBounce:.2,fade:.42};var Re=new WeakSet;var Se={light:{surface:"#dedfe2",track:"#c6c5c9",accent:"#3291FF",accentDeep:"#02458f",frostCenter:"#f9fafc",frostEdge:"#e2e4e9",text:"#1d1d1f",textMuted:"#6e6e75",well:"rgba(0, 0, 0, 0.055)"},dark:{surface:"#17181c",track:"#34353b",accent:"#3291FF",accentDeep:"#02458f",frostCenter:"#2a2c31",frostEdge:"#1c1d21",text:"#f5f5f7",textMuted:"#8d8d95",well:"rgba(255, 255, 255, 0.06)"}};function Fe(a){let o=a.replace("#",""),m=parseInt(o.length===3?o.replace(/./g,"$&$&"):o.slice(0,6),16);return[(m>>16&255)/255,(m>>8&255)/255,(m&255)/255]}var We=1e3,qe=2.27;function Ve(){return{size:[1,1],unit:1,devicePx:1,blurShift:0,center:[0,0],half:[1,1],radius:1,bevel:1,refract:0,mag:0,disp:0,blurC:.35,blurE:2.2,frost:0,rim:.55,caustic:.08,inner:.1,topRefl:.3,shOp:.12,shSoft:34,shOff:22,stretch:[1,1],shift:[0,0],frostCenter:[.98,.98,.99],frostEdge:[.89,.89,.91],surface:[.87,.87,.89],lensOn:1,lightDir:[0,-1],lightMix:0,light:[0,0,1,0]}}var Ye=new Float32Array([-1,1,0,1,-1,-1,0,0,1,1,1,1,-1,-1,0,0,1,-1,1,0,1,1,1,1]),$e=`#version 300 es
in vec2 aPos;
in vec2 aUv;
out vec2 vUv;
void main() {
  vUv = aUv;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`,Ke=`#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

layout( std140 ) uniform Lens {
  vec2 uSize;
  float uUnit;
  vec2 uCenter;
  vec2 uStretch;
  vec2 uHalf;
  float uRadius;
  float uBevel;
  float uRefract;
  vec2 uShift;
  float uMag;
  float uDisp;
  float uBlurC;
  float uBlurE;
  float uBlurShift;
  vec3 uSurface;
  float uTopRefl;
  vec3 uFrostCenter;
  vec3 uFrostEdge;
  float uFrost;
  float uInner;
  vec2 uLightDir;
  float uLightMix;
  float uDevicePx;
  float uRim;
  float uCaustic;
  vec4 uLight;
  float uLensOn;
  float uFgHide;
  float uShSoft;
  float uShOff;
  float uShOp;
};
uniform sampler2D uBack;
uniform sampler2D uFront;

in vec2 vUv;
out vec4 outColor;

vec2 px;
vec2 p;
vec2 st;
vec2 stBack;
vec4 baseTexel;
vec4 base;
vec2 local;
vec2 q;
float dist;
vec2 qH;
float h;
vec2 qHx;
vec2 qHy;
vec3 normal;
float depth;
float edge;
vec2 qDx;
vec2 qDy;
vec2 sdfSlope;
vec2 sdfDir;
vec2 refr;
vec2 origin;
vec2 magnified;
vec2 atG;
vec2 uvG;
float disp;
vec2 atR;
vec2 uvR;
vec2 stR;
float lod;
vec4 texelR;
vec2 uvGreen;
vec2 stG;
vec4 texelG;
vec2 atB;
vec2 uvB;
vec2 stB;
vec4 texelB;
vec3 glass;
float nx;
float up;
float left;
float right;
float down;
float lightCos;
float facing;
vec3 rimCol;
float away;
float lean;
float rimW;
float aa;
float mask;
vec2 stFg;
vec2 stFront;
vec4 fgTexel;
vec4 fg;
vec2 qNear;
vec2 qFar;
float keep;
vec4 col;

void main() {
  px = ( vec2( vUv.x, ( 1.0 - vUv.y ) ) * uSize );
  p = ( px / vec2( uUnit ) );
  st = vec2( vUv.x, vUv.y );
  stBack = st;
  baseTexel = texture( uBack, stBack );
  base = baseTexel;

  local = ( ( p - uCenter ) / uStretch );
  q = ( ( abs( local ) - uHalf ) + vec2( uRadius ) );
  dist = ( ( length( max( q, 0.0 ) ) + min( max( q.x, q.y ), 0.0 ) ) - uRadius );

  qH = ( ( abs( local ) - uHalf ) + vec2( uRadius ) );
  h = sqrt( ( 1.0 - pow( ( 1.0 - pow( clamp( ( ( - ( ( length( max( qH, 0.0 ) ) + min( max( qH.x, qH.y ), 0.0 ) ) - uRadius ) ) / uBevel ), 0.0, 1.0 ), 0.7142857142857143 ) ), 2.0 ) ) );
  qHx = ( ( abs( ( local + vec2( 1.25, 0.0 ) ) ) - uHalf ) + vec2( uRadius ) );
  qHy = ( ( abs( ( local + vec2( 0.0, 1.25 ) ) ) - uHalf ) + vec2( uRadius ) );
  normal = normalize( vec3( ( - ( ( vec2( ( sqrt( ( 1.0 - pow( ( 1.0 - pow( clamp( ( ( - ( ( length( max( qHx, 0.0 ) ) + min( max( qHx.x, qHx.y ), 0.0 ) ) - uRadius ) ) / uBevel ), 0.0, 1.0 ), 0.7142857142857143 ) ), 2.0 ) ) ) - h ), ( sqrt( ( 1.0 - pow( ( 1.0 - pow( clamp( ( ( - ( ( length( max( qHy, 0.0 ) ) + min( max( qHy.x, qHy.y ), 0.0 ) ) - uRadius ) ) / uBevel ), 0.0, 1.0 ), 0.7142857142857143 ) ), 2.0 ) ) ) - h ) ) / vec2( 1.25 ) ) * vec2( 42.0 ) ) ), 1.0 ) );
  depth = clamp( ( 1.0 - h ), 0.0, 1.0 );
  edge = smoothstep( ( uBevel * 0.35 ), 0.0, ( - dist ) );
  qDx = ( ( abs( ( local + vec2( 1.25, 0.0 ) ) ) - uHalf ) + vec2( uRadius ) );
  qDy = ( ( abs( ( local + vec2( 0.0, 1.25 ) ) ) - uHalf ) + vec2( uRadius ) );
  sdfSlope = vec2( ( ( ( length( max( qDx, 0.0 ) ) + min( max( qDx.x, qDx.y ), 0.0 ) ) - uRadius ) - dist ), ( ( ( length( max( qDy, 0.0 ) ) + min( max( qDy.x, qDy.y ), 0.0 ) ) - uRadius ) - dist ) );
  sdfDir = ( dot( sdfSlope, sdfSlope ) > 0.0 ) ? normalize( sdfSlope ) : vec2( 0.0 );

  refr = ( - ( ( sdfDir * vec2( uRefract ) ) * vec2( pow( edge, 1.6 ) ) ) );
  origin = ( uCenter + uShift );
  magnified = ( local * vec2( ( 1.0 / ( ( uMag * h ) + 1.0 ) ) ) );
  atG = ( ( ( origin + magnified ) + refr ) * vec2( uUnit ) );
  uvG = clamp( vec2( ( atG.x / uSize.x ), ( 1.0 - ( atG.y / uSize.y ) ) ), vec2( 0.0005, 0.0005 ), vec2( 0.9995, 0.9995 ) );
  disp = ( uDisp * 0.35 );
  atR = ( ( ( origin + magnified ) + ( refr * vec2( ( disp + 1.0 ) ) ) ) * vec2( uUnit ) );
  uvR = clamp( vec2( ( atR.x / uSize.x ), ( 1.0 - ( atR.y / uSize.y ) ) ), vec2( 0.0005, 0.0005 ), vec2( 0.9995, 0.9995 ) );
  stR = uvR;
  lod = max( ( mix( uBlurC, uBlurE, pow( edge, 1.3 ) ) + uBlurShift ), 0.0 );
  texelR = textureLod( uBack, stR, lod );
  uvGreen = uvG;
  stG = uvGreen;
  texelG = textureLod( uBack, stG, lod );
  atB = ( ( ( origin + magnified ) + ( refr * vec2( ( 1.0 - disp ) ) ) ) * vec2( uUnit ) );
  uvB = clamp( vec2( ( atB.x / uSize.x ), ( 1.0 - ( atB.y / uSize.y ) ) ), vec2( 0.0005, 0.0005 ), vec2( 0.9995, 0.9995 ) );
  stB = uvB;
  texelB = textureLod( uBack, stB, lod );
  glass = vec3( ( texelR.xyz + ( vec3( ( 1.0 - texelR.w ) ) * uSurface ) ).x, ( texelG.xyz + ( vec3( ( 1.0 - texelG.w ) ) * uSurface ) ).y, ( texelB.xyz + ( vec3( ( 1.0 - texelB.w ) ) * uSurface ) ).z );

  nx = ( local.x / uHalf.x );
  glass = ( glass * pow( clamp( ( vec3( 1.0 ) - ( vec3( 1.0, 1.0, 0.72 ) * vec3( ( ( ( ( smoothstep( 0.75, -0.05, ( local.y / uHalf.y ) ) * ( ( nx * -0.12 ) + 1.0 ) ) * uTopRefl ) * 0.6 ) + 0.02 ) ) ) ), vec3( 0.0 ), vec3( 1.0 ) ), vec3( 0.45454545454545453 ) ) );

  glass = mix( glass, mix( uFrostCenter, uFrostEdge, pow( depth, 1.6 ) ), uFrost );

  up = clamp( ( - sdfDir.y ), 0.0, 1.0 );
  left = clamp( ( - sdfDir.x ), 0.0, 1.0 );
  right = clamp( sdfDir.x, 0.0, 1.0 );
  down = clamp( sdfDir.y, 0.0, 1.0 );
  glass = ( glass * vec3( pow( clamp( ( 1.0 - ( ( ( smoothstep( ( uBevel * -0.19 ), ( uBevel * -0.024 ), dist ) * ( ( ( up + ( left * 0.6 ) ) + ( right * 0.3 ) ) + ( down * 0.15 ) ) ) * uInner ) * 2.2 ) ), 0.0, 1.0 ), 0.45454545454545453 ) ) );
  glass = ( glass * vec3( pow( clamp( ( 1.0 - ( ( ( smoothstep( ( uBevel * -0.73 ), ( uBevel * -0.13 ), dist ) * left ) * uInner ) * 2.0 ) ), 0.0, 1.0 ), 0.45454545454545453 ) ) );
  glass = ( glass * vec3( pow( clamp( ( 1.0 - ( ( ( exp( ( - pow( abs( ( ( dist + ( uBevel * 0.45 ) ) / ( uBevel * 0.26 ) ) ), 2.0 ) ) ) * ( ( ( ( right * 0.9 ) + ( up * 0.5 ) ) + ( left * 0.4 ) ) + ( down * 0.3 ) ) ) * uInner ) * 1.5 ) ), 0.0, 1.0 ), 0.45454545454545453 ) ) );

  lightCos = dot( sdfDir, uLightDir );
  facing = clamp( lightCos, 0.0, 1.0 );
  rimCol = mix( vec3( 1.0, 1.0, 1.0 ), mix( vec3( 0.82, 0.9, 1.08 ), vec3( 1.2, 0.95, 0.78 ), smoothstep( 0.1, -0.5, nx ) ), ( down * 0.6 ) );
  away = clamp( ( - lightCos ), 0.0, 1.0 );
  lean = ( uLightMix * 0.4 );
  rimCol = mix( rimCol, vec3( 0.12, 0.6, 1.2 ), ( mix( left, away, lean ) * 0.85 ) );
  rimW = max( ( uDevicePx * 1.1 ), 1.0 );
  glass = ( glass + ( rimCol * vec3( ( ( ( smoothstep( ( rimW * 1.6 ), 0.0, abs( ( dist + ( rimW * 1.8 ) ) ) ) * mix( ( ( ( ( pow( right, 2.0 ) * exp( ( - pow( abs( ( local.y / 30.0 ) ), 2.0 ) ) ) ) * 0.9 ) + ( pow( down, 2.0 ) * 0.2 ) ) + ( pow( left, 2.0 ) * 0.55 ) ), ( ( pow( facing, 2.0 ) * 0.9 ) + ( pow( away, 2.0 ) * 0.55 ) ), lean ) ) * uRim ) + ( ( pow( clamp( ( 1.0 - normal.z ), 0.0, 1.0 ), 6.0 ) * mix( right, facing, lean ) ) * 0.02 ) ) ) ) );

  glass = ( glass + ( vec3( 1.0, 0.92, 0.86 ) * vec3( ( ( smoothstep( 0.72, 0.98, depth ) * down ) * uCaustic ) ) ) );

  glass = mix( glass, vec3( 1.0, 1.0, 1.0 ), ( uLight.w * max( ( 1.0 - ( length( ( ( p - uCenter ) - uLight.xy ) ) / max( uLight.z, 0.001 ) ) ), 0.0 ) ) );

  aa = max( fwidth( dist ), 0.0001 );
  mask = ( smoothstep( aa, ( - aa ), dist ) * uLensOn );

  stFg = vec2( vUv.x, vUv.y );
  stFront = stFg;
  fgTexel = texture( uFront, stFront );
  fg = ( fgTexel * vec4( ( 1.0 - ( ( mask * ( 1.0 - uFrost ) ) * uFgHide ) ) ) );

  qNear = ( ( abs( ( local - vec2( 0.0, uShOff ) ) ) - uHalf ) + vec2( uRadius ) );
  qFar = ( ( abs( ( local - vec2( 0.0, ( uShOff * 1.6 ) ) ) ) - uHalf ) + vec2( uRadius ) );
  keep = pow( clamp( ( 1.0 - ( ( clamp( ( ( ( ( ( 1.0 - smoothstep( -6.0, uShSoft, ( ( length( max( qNear, 0.0 ) ) + min( max( qNear.x, qNear.y ), 0.0 ) ) - uRadius ) ) ) * uShOp ) + ( ( 1.0 - smoothstep( -10.0, ( uShSoft * 1.5 ), ( ( length( max( qFar, 0.0 ) ) + min( max( qFar.x, qFar.y ), 0.0 ) ) - uRadius ) ) ) * uShOp ) ) * ( ( smoothstep( -0.1, 0.9, ( local.y / uHalf.y ) ) * 0.92 ) + 0.08 ) ) * smoothstep( -4.0, 14.0, dist ) ), 0.0, 0.85 ) * smoothstep( 0.0, 14.0, min( min( px.x, px.y ), min( ( uSize.x - px.x ), ( uSize.y - px.y ) ) ) ) ) * uLensOn ) ), 0.0, 1.0 ), 0.45454545454545453 );

  col = ( fg + ( mix( vec4( ( base.xyz * vec3( keep ) ), ( base.w + ( ( 1.0 - base.w ) * ( 1.0 - keep ) ) ) ), vec4( clamp( glass, vec3( 0.0 ), vec3( 1.0 ) ), 1.0 ), mask ) * vec4( ( 1.0 - fg.w ) ) ) );
  outColor = max( vec4( col.xyz, col.w ), 0.0 );
}
`,Le=["uSize","uUnit","uCenter","uStretch","uHalf","uRadius","uBevel","uRefract","uShift","uMag","uDisp","uBlurC","uBlurE","uBlurShift","uSurface","uTopRefl","uFrostCenter","uFrostEdge","uFrost","uInner","uLightDir","uLightMix","uDevicePx","uRim","uCaustic","uLight","uLensOn","uFgHide","uShSoft","uShOff","uShOp"],je=/^(#[\da-f]+|rgba?\([\d\s.,/%]+\))$/i,me=(a,o)=>[Math.min(a[0],o[0]),Math.min(a[1],o[1]),Math.max(a[2],o[2]),Math.max(a[3],o[3])],ne=([a,o,m,p])=>(m-a)*(p-o);function Ce(){let a=document.createElement("canvas");return a.width=2,a.height=2,a}function Be(a){let o=a.closest("[data-theme]")?.getAttribute("data-theme");return o?o==="dark"?"dark":"light":document.documentElement.classList.contains("dark")?"dark":"light"}function he(a,o){let[m,p,h]=Fe(o);a[0]=m,a[1]=p,a[2]=h}var be=()=>Math.min(window.devicePixelRatio||1,2);async function Je(a){let o=document.createElement("canvas"),m=Math.round((a?.width??1)*be()),p=Math.round((a?.height??1)*be());o.width=Math.max(m,256),o.height=m>256?p:Math.max(p,256);let h=o.getContext("webgl2",{alpha:!0,premultipliedAlpha:!0,antialias:!1,depth:!1,stencil:!1});if(!h)throw new Error("WebGL2 is not available");let t=h,E=0,R,M=0,F=0,v,H,N=!1,r,f=new Float32Array(0),w=!1;function B(){t.getExtension("KHR_parallel_shader_compile");let e=(u,c)=>{let l=t.createShader(u);return t.shaderSource(l,c),t.compileShader(l),l};H=[e(t.VERTEX_SHADER,$e),e(t.FRAGMENT_SHADER,Ke)],v=t.createProgram();for(let u of H)t.attachShader(v,u);t.bindAttribLocation(v,0,"aPos"),t.bindAttribLocation(v,1,"aUv"),t.linkProgram(v),t.flush(),N=!1,t.bindBuffer(t.ARRAY_BUFFER,t.createBuffer()),t.bufferData(t.ARRAY_BUFFER,Ye,t.STATIC_DRAW),t.enableVertexAttribArray(0),t.vertexAttribPointer(0,2,t.FLOAT,!1,16,0),t.enableVertexAttribArray(1),t.vertexAttribPointer(1,2,t.FLOAT,!1,16,8),t.disable(t.BLEND),t.disable(t.DEPTH_TEST),t.enable(t.SCISSOR_TEST),t.pixelStorei(t.UNPACK_FLIP_Y_WEBGL,!0),t.pixelStorei(t.UNPACK_PREMULTIPLY_ALPHA_WEBGL,!0),t.pixelStorei(t.UNPACK_COLORSPACE_CONVERSION_WEBGL,t.NONE),t.activeTexture(t.TEXTURE1),t.bindTexture(t.TEXTURE_2D,t.createTexture()),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_MIN_FILTER,t.LINEAR),t.texImage2D(t.TEXTURE_2D,0,t.RGBA8,1,1,0,t.RGBA,t.UNSIGNED_BYTE,new Uint8Array(4)),t.activeTexture(t.TEXTURE0),R=t.createFramebuffer(),t.bindFramebuffer(t.FRAMEBUFFER,R);let n=t.createRenderbuffer();t.bindRenderbuffer(t.RENDERBUFFER,n),t.framebufferRenderbuffer(t.FRAMEBUFFER,t.COLOR_ATTACHMENT0,t.RENDERBUFFER,n),t.bindFramebuffer(t.FRAMEBUFFER,null),M=F=0}B(),w=!0;function re(){if(N)return!0;if(!t.getProgramParameter(v,t.LINK_STATUS)){if(t.isContextLost())return!1;for(let u of H)t.getShaderParameter(u,t.COMPILE_STATUS)||console.warn("[liquid-glass] control shader failed to compile",t.getShaderInfoLog(u));return console.warn("Liquid glass renderer unavailable: the glass shader did not link"),w=!1,ee(!0),!1}N=!0,t.useProgram(v);let e=t.getUniformBlockIndex(v,"Lens");t.uniformBlockBinding(v,e,0);let n=t.getActiveUniforms(v,t.getUniformIndices(v,[...Le]),t.UNIFORM_OFFSET);return r=Object.fromEntries(Le.map((u,c)=>[u,n[c]/4])),f=new Float32Array(t.getActiveUniformBlockParameter(v,e,t.UNIFORM_BLOCK_DATA_SIZE)/4),t.bindBufferBase(t.UNIFORM_BUFFER,0,t.createBuffer()),t.bufferData(t.UNIFORM_BUFFER,f.byteLength,t.DYNAMIC_DRAW),t.uniform1i(t.getUniformLocation(v,"uBack"),0),t.uniform1i(t.getUniformLocation(v,"uFront"),1),!0}function oe(e,n){return e?t.bindTexture(t.TEXTURE_2D,e):(e=t.createTexture(),t.bindTexture(t.TEXTURE_2D,e),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_WRAP_S,t.CLAMP_TO_EDGE),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_WRAP_T,t.CLAMP_TO_EDGE),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_MAG_FILTER,t.LINEAR),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_MIN_FILTER,t.LINEAR_MIPMAP_LINEAR)),t.texImage2D(t.TEXTURE_2D,0,t.RGBA8,t.RGBA,t.UNSIGNED_BYTE,n),t.generateMipmap(t.TEXTURE_2D),e}function se(e,n,u,c,l){if(!Number.isFinite(n+u+c+l))return[0,0,e.devW,e.devH];let b=s=>Math.min(Math.max(s,0),e.devW),d=s=>Math.min(Math.max(s,0),e.devH);return[b(Math.floor(n)-3),d(Math.floor(u)-3),b(Math.ceil(c)+3),d(Math.ceil(l)+3)]}function ue(e){let{center:n,half:u,stretch:c,unit:l,shOp:b,shSoft:d,shOff:s}=e.u;if(!f.every(Number.isFinite)||b!==0&&!(d>0))return[0,0,e.devW,e.devH];let i=T=>b===0?0:Math.max(0,d+T*s,1.5*d+T*1.6*s),y=(u[0]+i(0))*c[0];return se(e,(n[0]-y)*l,(n[1]-(u[1]+i(-1))*c[1])*l,(n[0]+y)*l,(n[1]+(u[1]+i(1))*c[1])*l)}function P(e){let n=e.bgCanvas.getContext("2d");return n.setTransform(1,0,0,1,0,0),n.clearRect(0,0,e.devW,e.devH),n.setTransform(e.dpr,0,0,e.dpr,0,0),n}function ce(e,n,u){if(!w)return;let c=[n,...Object.values(u)],l=e.painted;if(l&&c.every((T,G)=>Object.is(T,l[G])&&(typeof T!="string"||je.test(T))))return;e.painted=c;let[b,d,s,i]=n(P(e),u);e.bgTex=oe(e.bgTex,e.bgCanvas);let y=se(e,b*e.dpr,d*e.dpr,s*e.dpr,i*e.dpr);e.fresh=me(e.inked??y,y),e.inked=y}let X=new Set,S=window.matchMedia("(prefers-reduced-motion: reduce)"),Z=0,D=()=>{Z||(Z=requestAnimationFrame(we))},q=!1,Q=0,ee=e=>{if(clearTimeout(Q),q!==e){q=e;for(let n of X)n.onGone(q)}};o.addEventListener("webglcontextlost",e=>{e.preventDefault(),w=!1,clearTimeout(Q),Q=window.setTimeout(()=>ee(!0),We)}),o.addEventListener("webglcontextrestored",()=>{for(let e of X)e.bgTex=e.painted=e.sent=null,e.dirty=!0;B(),w=re(),w&&ee(!1),D()});let V=new IntersectionObserver(e=>{for(let n of e)for(let u of X)u.canvas===n.target&&(u.visible=n.isIntersecting,u.visible&&(u.dirty=!0));D()}),te=()=>{X.forEach(e=>e.dirty=!0),D()};new MutationObserver(te).observe(document.documentElement,{attributes:!0,attributeFilter:["data-theme"],subtree:!0}),new MutationObserver(te).observe(document.documentElement,{attributes:!0,attributeFilter:["class"]});function U(e,n){let u=be(),c=Math.max(2,Math.round(n.width*u)),l=Math.max(2,Math.round(n.height*u));c===e.devW&&l===e.devH&&u===e.dpr||(e.devW=c,e.devH=l,e.dpr=u,e.canvas.width=c,e.canvas.height=l,e.bgCanvas.width=c,e.bgCanvas.height=l,e.painted=e.sent=null)}let g={x:0,y:0,active:!1,moved:!1,mix:0};window.addEventListener("pointermove",e=>{g.x=e.clientX,g.y=e.clientY,g.active=!0,g.moved=!0,D()},{passive:!0}),window.addEventListener("scroll",()=>{g.moved=!0,D()},{passive:!0,capture:!0}),document.documentElement.addEventListener("pointerleave",()=>{g.active=!1,g.moved=!0,D()});for(let e of["pointerdown","pointerup","pointercancel","pointerout"])window.addEventListener(e,D,{passive:!0,capture:!0});let x={x:0,y:0,over:null,id:-1};window.addEventListener("pointermove",e=>{!C.on||e.pointerId!==x.id||(x.x=e.clientX,x.y=e.clientY,x.over=e.target)},{passive:!0,capture:!0}),window.addEventListener("pointerdown",e=>{!C.on||e.button!==0||Re.has(e)||(x.x=e.clientX,x.y=e.clientY,x.over=e.target,x.id=e.pointerId)},{passive:!0,capture:!0});let Y=e=>{if(e.pointerId===x.id){x.id=-1;for(let n of X)n.light.press=!1}};window.addEventListener("pointerup",Y,{passive:!0,capture:!0}),window.addEventListener("pointercancel",Y,{passive:!0,capture:!0});let O=e=>{if(e.key!==" "&&e.key!=="Enter")return;let n=e.type==="keydown";if(n&&(!C.on||e.repeat))return;let u=document.activeElement;for(let c of X){let l=c.canvas.parentElement,b=n&&!!u&&!!l&&(l.contains(u)||u.contains(l));b&&!c.light.key&&!c.light.press&&(c.light.x=c.light.y=0),c.light.key=b}D()};window.addEventListener("keydown",O,!0),window.addEventListener("keyup",O,!0),window.addEventListener("focusout",()=>{for(let e of X)e.light.key=!1;D()},!0);function I(e,n,u,c){let l=e.light,b=e.u.light;if(!C.on&&l.glow.x===0&&b[3]===0)return{changed:!1,moving:!1};if(C.on&&e.lensHx>0&&x.id!==-1&&!l.press){let k=e.canvas.getBoundingClientRect(),j=k.left+e.lensX*n.unit,ye=k.top+e.lensY*n.unit,de=e.canvas.parentElement;Math.abs(x.x-j)<=e.lensHx*n.unit&&Math.abs(x.y-ye)<=e.lensHy*n.unit&&!!de&&x.over instanceof Node&&de.contains(x.over)&&!de.matches(':disabled, [data-disabled], [aria-disabled="true"]')&&(l.press=!0,l.x=x.x-j,l.y=x.y-ye)}let d=l.press||l.key,s=C.on&&d?C.press:0,i=!1;c?(l.glow.x=s,l.glow.v=0):i=Me(l.glow,s,d?{omega:2*Math.PI/Math.max(C.rise,.01),zeta:Math.min(1,Math.max(.05,1-C.riseBounce))}:{omega:2*Math.PI/Math.max(C.fade,.01),zeta:1},u);let y=Math.min(1,Math.max(0,l.glow.x)),T=Be(e.canvas)==="dark"?C.strengthDark:C.strength,G=Math.min(Math.max(C.sizeMin,C.sizeMax),Math.max(C.sizeMin,C.size*2*Math.max(e.lensHx,e.lensHy)*n.unit)),_=y>0?[l.x/n.unit,l.y/n.unit,G/n.unit,y*Math.min(1,Math.max(0,T))]:[0,0,1,0],K=_[0]!==b[0]||_[1]!==b[1]||_[2]!==b[2]||_[3]!==b[3];if(K)for(let k=0;k<4;k++)b[k]=_[k];return{changed:K,moving:i}}function W(e,n){let u=e.canvas.getBoundingClientRect(),c=g.x-(u.left+e.lensX*n.unit),l=g.y-(u.top+e.lensY*n.unit),d=Math.hypot(c,l)>.5?Math.round(Math.atan2(l,c)*(360/Math.PI)):e.aim,s=n.cursorLight?g.mix:0,i=s===e.u.lightMix&&(s===0||d===e.aim);return d!==e.aim&&(e.aim=d,e.u.lightDir[0]=Math.cos(d*Math.PI/360),e.u.lightDir[1]=Math.sin(d*Math.PI/360)),e.u.lightMix=s,!i}let $=[];function ae(e){if(!w||!e.bgTex||!re())return;E=Math.max(E,e.devH),o.width<e.devW&&(o.width=e.devW),o.height<E&&(o.height=E);let n=e.u;f.set(n.size,r.uSize),f[r.uUnit]=n.unit,f[r.uDevicePx]=n.devicePx,f[r.uBlurShift]=n.blurShift,f.set(n.center,r.uCenter),f.set(n.half,r.uHalf),f[r.uRadius]=n.radius,f[r.uBevel]=n.bevel,f[r.uRefract]=n.refract,f[r.uMag]=n.mag,f[r.uDisp]=n.disp,f[r.uBlurC]=n.blurC,f[r.uBlurE]=n.blurE,f[r.uFrost]=n.frost,f[r.uRim]=n.rim,f[r.uCaustic]=n.caustic,f[r.uInner]=n.inner,f[r.uTopRefl]=n.topRefl,f[r.uShOp]=n.shOp,f[r.uShSoft]=n.shSoft,f[r.uShOff]=n.shOff,f.set(n.stretch,r.uStretch),f.set(n.shift,r.uShift),f.set(n.frostCenter,r.uFrostCenter),f.set(n.frostEdge,r.uFrostEdge),f.set(n.surface,r.uSurface),f[r.uLensOn]=n.lensOn,f.set(n.lightDir,r.uLightDir),f[r.uLightMix]=n.lightMix,f.set(n.light,r.uLight);let u=E-e.devH,c=new Uint32Array(f.buffer),l=u===e.low?e.sent:null;if(!e.fresh&&l?.every((i,y)=>i===c[y]))return;let b=ue(e),d=[0,0,e.devW,e.devH],s=[d];if(l){let i=me(e.lens,b),y=me(i,e.fresh??i),T=e.fresh&&ne(y)>ne(i)+ne(e.fresh)?[i,e.fresh]:[y];T.reduce((G,_)=>G+ne(_),0)<ne(d)/2&&(s=T)}e.sent=c.slice(),e.low=u,e.lens=b,e.fresh=null,e.parts=s,$.push(e)}function fe(){let e=$.length>1;e&&(M!==o.width||F!==o.height)&&(M=o.width,F=o.height,t.renderbufferStorage(t.RENDERBUFFER,t.RGBA8,M,F));let n=[],u=()=>{for(let{v:d,part:s,x:i,y}of n.splice(0)){let[T,G,_,K]=s,k=_-T,j=K-G;d.ctx.clearRect(T,G,k,j),d.ctx.drawImage(o,i,o.height-y-j,k,j,T,G,k,j)}},c=0,l=0,b=0;for(let d of $){let s=d.low+d.devH;e&&t.bindFramebuffer(t.FRAMEBUFFER,R),t.viewport(0,d.low,d.devW,d.devH),t.bindTexture(t.TEXTURE_2D,d.bgTex),t.bufferSubData(t.UNIFORM_BUFFER,0,d.sent);for(let[i,y,T,G]of d.parts)t.scissor(i,s-G,T-i,G-y),t.drawArrays(t.TRIANGLES,0,6);e&&t.bindFramebuffer(t.DRAW_FRAMEBUFFER,null);for(let i of d.parts){let[y,T,G,_]=i,K=G-y,k=_-T;if(!e){n.push({v:d,part:i,x:y,y:s-_});continue}c+K>o.width&&(l+=b,c=b=0),l+k>o.height&&(u(),c=l=b=0),t.scissor(c,l,K,k),n.length||t.clear(t.COLOR_BUFFER_BIT),t.blitFramebuffer(y,s-_,G,s-T,c,l,c+K,l+k,t.COLOR_BUFFER_BIT,t.NEAREST),n.push({v:d,part:i,x:c,y:l}),c+=K,b=Math.max(b,k)}}u(),e&&t.bindFramebuffer(t.FRAMEBUFFER,null),$.length=0}let Xe=null;function ze(e,n){let u=e.spec();U(e,u);let c=Be(e.canvas),l=Se[c],b=!0,d=e.direct?P(e):e.bgCanvas.getContext("2d"),s=u.draw(d,Xe??(Xe=Ce().getContext("2d")),l,c,(y,T)=>{b=!1,ce(e,y,T)});e.direct=b,b&&w&&(e.bgTex=oe(e.bgTex,e.bgCanvas),e.fresh=[0,0,e.devW,e.devH]);let i=e.u;i.size[0]=e.devW,i.size[1]=e.devH,i.unit=u.unit*e.dpr,i.devicePx=1/(u.unit*e.dpr),i.blurShift=Math.log2(Math.max(u.unit*e.dpr/qe,.001)),i.center[0]=s.x,i.center[1]=s.y,i.half[0]=Math.max(s.hx,.5),i.half[1]=Math.max(s.hy,.5),i.radius=Math.max(0,Math.min(s.radius,Math.min(s.hx,s.hy)-.5)),i.bevel=Math.max(s.bevel,1),i.refract=s.refract,i.mag=s.mag,i.disp=s.disp,i.blurC=s.blurCenter,i.blurE=s.blurEdge,i.frost=s.frost,i.rim=s.rim,i.caustic=s.caustic,i.inner=s.inner,i.topRefl=s.topRefl,i.shOp=s.shadowOpacity,i.shSoft=s.shadowSoftness,i.shOff=s.shadowOffset,i.stretch[0]=s.stretchX,i.stretch[1]=s.stretchY,i.shift[0]=s.shiftX,i.shift[1]=0,he(i.frostCenter,s.frostCenter??l.frostCenter),he(i.frostEdge,s.frostEdge??l.frostEdge),(n||!e.surface)&&(e.surface=getComputedStyle(e.canvas).getPropertyValue("--glass-surface").trim()||l.surface),he(i.surface,e.surface.startsWith("#")?e.surface:l.surface),i.lensOn=s.visible===!1?0:1,e.lensX=s.x,e.lensY=s.y,e.lensHx=s.visible===!1?0:s.hx*s.stretchX,e.lensHy=s.visible===!1?0:s.hy*s.stretchY,W(e,u),ae(e)}let ie=0;function we(e){Z=0;let n=ie?Math.min((e-ie)/1e3,1/30):1/60;ie=e;let u=g.active?1:0,c=g.mix;g.mix=S.matches?u:g.mix+(u-g.mix)*Math.min(1,n*6),Math.abs(g.mix-u)<.002&&(g.mix=u);let l=g.moved||g.mix!==c;g.moved=!1;let b=g.mix!==u;for(let d of X){let s=d.spec(),i=s.step?.(n,S.matches)??!1;if(i&&(b=!0),!d.visible)continue;let y=I(d,s,n,S.matches);if(y.moving&&(b=!0),i||d.dirty){let T=d.dirty;d.dirty=!1,ze(d,T)}else if(l&&d.devW>0){let T=d.spec();(T.cursorLight&&W(d,T)||y.changed)&&ae(d)}else y.changed&&d.devW>0&&ae(d)}$.length&&fe(),b?Z=requestAnimationFrame(we):ie=0}return D(),{async createView(e,n,u){let c={canvas:e,ctx:e.getContext("2d",{willReadFrequently:!1}),spec:n,onGone:u,bgCanvas:Ce(),bgTex:null,painted:null,direct:!0,inked:null,fresh:null,sent:null,low:0,lens:[0,0,0,0],parts:[],u:Ve(),devW:0,devH:0,dpr:0,dirty:!0,visible:!0,surface:"",lensX:0,lensY:0,aim:9999,lensHx:0,lensHy:0,light:{glow:{x:0,v:0},x:0,y:0,press:!1,key:!1}};X.add(c);for(let l of[e,c.bgCanvas])l.addEventListener("contextrestored",()=>c.painted=c.sent=null);return q&&u(!0),V.observe(e),U(c,n()),D(),{invalidate:()=>{c.dirty=!0,D()},dispose:()=>{X.delete(c),V.unobserve(e),t.deleteTexture(c.bgTex)}}}}}var ke=null;function Ae(a){return ke??(ke=Je(a)),ke}function Pe(a,o,m,p,h,t){let E=Math.max(0,Math.min(t,p/2,h/2));a.beginPath(),a.roundRect(o,m,Math.max(p,0),Math.max(h,0),E)}function De(a,o){let{x:m,y:p,length:h,height:t,fillEnd:E}=o;Pe(a,m,p-t/2,h,t,t/2),a.fillStyle=o.track,a.fill();let R=Math.max(m+t,E),M=[m,p-t/2,Math.max(m+h,R),p+t/2];return E<=m||(o.fillOpacity??1)<=0||(a.save(),a.globalAlpha=o.fillOpacity??1,Pe(a,m,p-t/2,R-m,t,t/2),a.fillStyle=o.accent,a.fill(),a.restore()),M}function Ue(a,o){return{...a,refraction:a.refraction*o,restRefraction:a.restRefraction*o,bevelWidth:a.bevelWidth*o,shadowSoftness:a.shadowSoftness*o,shadowOffset:a.shadowOffset*o}}function le(a,o,m,p,h){let t=a.x-o;if(p>.9995){let R=a.v+m*t,M=Math.exp(-m*h);a.x=o+(t+R*h)*M,a.v=(a.v-m*R*h)*M}else{let R=m*Math.sqrt(1-p*p),M=(a.v+p*m*t)/R,F=Math.exp(-p*m*h),v=Math.cos(R*h),H=Math.sin(R*h),N=(t*v+M*H)*F;a.x=o+N,a.v=F*R*(M*v-t*H)-p*m*N}let E=Math.abs(a.x-o)<5e-4*Math.max(1,Math.abs(o))&&Math.abs(a.v)<.005;return E&&(a.x=o,a.v=0),!E}var pe={omega:16,zeta:.6};var z=(a,o,m)=>a+(o-a)*m,xe=a=>Math.max(0,Math.min(1,a)),ge={refraction:37,restRefraction:6,bevelWidth:62,cornerRadius:126,magnification:0,dispersion:.12,blurCenter:.35,blurEdge:2.2,frostBlur:4,rimIntensity:.55,topReflection:.3,innerShading:.1,causticStrength:.08,shadowOpacity:.12,shadowSoftness:34,shadowOffset:22};function Ge(a,o,m,p,h=ge){let t=Math.max(-.12,Math.min(1.15,a)),E=xe(a),R=z(o.w/2,m.w/2,t),M=z(o.h/2,m.h/2,t),F=p*(1-E),v=1-F;return{hx:R,hy:M,radius:Math.min(z(o.h/2,h.cornerRadius,E),Math.min(R,M)-1),bevel:Math.max(z(o.h*.42,h.bevelWidth,E),2),refract:z(h.restRefraction,h.refraction,E)*z(.06,1,v),mag:h.magnification*E,disp:h.dispersion*v,blurCenter:z(h.blurCenter,h.frostBlur,F),blurEdge:z(h.blurEdge,h.frostBlur,F),frost:F,rim:h.rimIntensity*z(.04,1,v),caustic:h.causticStrength*v,inner:h.innerShading*v,topRefl:h.topReflection*v,shadowOpacity:h.shadowOpacity*z(.55,1,E)*v,shadowSoftness:h.shadowSoftness*z(.6,1,E),shadowOffset:h.shadowOffset*z(.5,1,E)}}var A={w:137,h:60},J={w:81,h:51},He=(A.h-J.h)/2,L={x:60,top:50,bottom:130},Ze=A.w-J.w-He*2,ve=1.55,Qe=26,et=.3,tt="input.setting-toggle,.eq-switch>input[type=checkbox],#sheet button.sit-toggle",Ne=a=>a instanceof HTMLInputElement?a.checked:a.getAttribute("aria-pressed")==="true",Oe=a=>a.matches(':disabled,[aria-disabled="true"]');function _e(a){return a.matches(".setting-toggle")?a:a instanceof HTMLInputElement?a.nextElementSibling:a.querySelector(".sheet-switch")}function at(a,o){if(o===a){if(!o.parentElement?.classList.contains("ymm-upstream-switch-host")){let m=document.createElement("span");m.className="ymm-upstream-switch-host",o.before(m),m.append(o)}return{host:o.parentElement,height:28,top:0,surface:"#141416"}}return a instanceof HTMLInputElement?{host:o.parentElement,height:28,top:10,surface:"#202024"}:{host:o,height:22,top:0,surface:"#1b1b20"}}function bt(){if(!document.documentElement.classList.contains("ymm-mobile-cover-gestures"))return;let a=new Map,o=new WeakMap,m=!1,p=0,h=r=>getComputedStyle(r).getPropertyValue("--acc").trim()||"#ffdd60";function t(r){r.generation++,r.mounted=!1,r.observe?.disconnect(),r.observe=void 0,r.handle?.dispose(),r.handle=void 0,r.track.classList.remove("ymm-upstream-ready"),r.canvas?.remove(),r.canvas=void 0,r.timer&&clearTimeout(r.timer),r.timer=void 0}async function E(r){if(m||r.mounted||!r.action.isConnected)return;r.mounted=!0,r.gone=!1;let f=++r.generation,w=r.action,B=r.track,{host:re,height:oe,top:se,surface:ue}=at(w,B),P=oe/A.h,ce=A.w*P,X=A.h*P,S=document.createElement("canvas");S.className="ymm-upstream-switch-canvas",S.setAttribute("aria-hidden","true"),S.dataset.theme="dark",S.style.cssText=`left:${-L.x*P}px;top:${se-L.top*P}px;width:${(A.w+L.x*2)*P}px;height:${(A.h+L.top+L.bottom)*P}px;--glass-surface:${ue};visibility:hidden`,re.append(S),r.canvas=S;let Z=h(B),D=getComputedStyle(B).direction==="rtl"?-1:1,q=Oe(w);S.style.opacity=q?"0.46":"1";let Q={pos:{x:Ne(w)?1:0,v:0},press:{x:0,v:0}},ee={width:(A.w+L.x*2)*P,height:(A.h+L.top+L.bottom)*P,unit:P,cursorLight:!0,step(U,g){let x=Q,O=B.classList.contains("switch-dragging")?parseFloat(B.style.getPropertyValue("--switch-drag-fill"))/100:null,I=B.classList.contains("switch-held")&&!q,W=O!==null&&Number.isFinite(O)?O:Ne(w)?1:0;if(g)return x.pos={x:W,v:0},x.press={x:I?1:0,v:0},!1;let $=O===null&&Math.abs(x.pos.x-W)>.08,ae=O!==null?le(x.pos,W,40,1,U):le(x.pos,W,15,1-et,U),fe=le(x.press,I||$?1:0,pe.omega,pe.zeta,U);return ae||fe},draw(U,g,x,Y,O=(I,W)=>void I(U,W)){let I=Q;O(De,{x:L.x*P,y:(L.top+A.h/2)*P,length:ce,height:X,fillEnd:(L.x+A.w)*P,track:x.track,accent:Z||x.accent,fillOpacity:xe(I.pos.x)});let W=J.h*ve/120,$={...Ue(ge,W),refraction:Qe,cornerRadius:999};return{...Ge(I.press.x,J,{w:J.w*ve,h:J.h*ve},1,$),x:L.x+He+J.w/2+(D===1?I.pos.x:1-I.pos.x)*Ze,y:L.top+A.h/2,stretchX:1,stretchY:1,shiftX:0,frostCenter:"#ffffff",frostEdge:"#e9ebef"}}},V=()=>f===r.generation&&S.isConnected,te=(U=performance.now())=>requestAnimationFrame(()=>{if(!(!V()||r.gone)){try{let g=S.getContext("2d"),x=Math.min(S.width-1,Math.round((L.x+A.w/2)/(A.w+L.x*2)*S.width)),Y=Math.min(S.height-1,Math.round((L.top+A.h/2)/(A.h+L.top+L.bottom)*S.height));if(g&&S.width>2&&g.getImageData(x,Y,1,1).data[3]>0){S.style.visibility="visible",B.classList.add("ymm-upstream-ready");return}}catch{}performance.now()-U<2e3&&r.near&&window.setTimeout(()=>te(U),50)}});try{let U=await Ae(ee);if(!V())return;let g=await U.createView(S,()=>ee,x=>{V()&&(r.gone=x,x?(S.style.visibility="hidden",B.classList.remove("ymm-upstream-ready")):te())});if(!V()){g.dispose();return}r.handle=g,r.observe=new MutationObserver(x=>{if(!V())return;q=Oe(w);let Y=q?"0.46":"1";S.style.opacity!==Y&&(S.style.opacity=Y),D=B.closest("[dir]")?.getAttribute("dir")==="rtl"?-1:1,!x.every(O=>O.target===B&&O.attributeName==="style"&&B.classList.contains("switch-dragging"))&&g.invalidate()}),r.observe.observe(B,{attributes:!0,attributeFilter:["class","style","checked","disabled","dir"]}),w!==B&&r.observe.observe(w,{attributes:!0,attributeFilter:["class","checked","disabled","aria-pressed","aria-disabled","dir"]}),te()}catch(U){V()&&(m=!0,t(r),console.warn("Liquid Glass Switch renderer unavailable; retaining the original plain control",U))}}let R=new IntersectionObserver(r=>{for(let f of r){let w=o.get(f.target);w&&(w.near=f.isIntersecting,w.timer&&(clearTimeout(w.timer),w.timer=void 0),w.near?E(w):w.mounted&&(w.timer=window.setTimeout(()=>{w.near||t(w)},300)))}},{rootMargin:"0px"});function M(){p=0;for(let[r,f]of a)(!r.isConnected||_e(r)!==f.track)&&(R.unobserve(f.track),t(f),a.delete(r));for(let r of document.querySelectorAll(tt)){if(a.has(r))continue;let f=_e(r);if(!f)continue;let w={action:r,track:f,near:!1,generation:0,mounted:!1,gone:!1};a.set(r,w),o.set(f,w),R.observe(f)}}function F(){p||(p=requestAnimationFrame(M))}let v=document.getElementById("app")||document.body,H=new MutationObserver(F);H.observe(v,{subtree:!0,childList:!0});let N=document.getElementById("sheet");N&&!v.contains(N)&&H.observe(N,{subtree:!0,childList:!0}),document.addEventListener("change",r=>{a.get(r.target)?.handle?.invalidate()},!0);for(let r of["ymm-settings-changed","ymm-equalizer-changed"])window.addEventListener(r,()=>{for(let f of a.values())f.handle?.invalidate()});M()}export{bt as installYmmUpstreamSwitches};
