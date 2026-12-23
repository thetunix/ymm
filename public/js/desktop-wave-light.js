/* Right-hand light for the desktop stage. It is intentionally independent of
   the radio's main WebGL ripple: one stationary composition, two moving folds.
   No downloads, second player, audio analyser or full-resolution render target. */
(function(w){
  'use strict';
  const vertex='attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
  const fragment=`precision mediump float;
    uniform vec2 size; uniform float clock; uniform vec3 tint;
    void main(){
      vec2 uv=gl_FragCoord.xy/size;
      vec2 p=vec2(uv.x,1.-uv.y);
      float t=clock;
      float left=.32+.11*sin(5.1*p.y+.45*sin(t*.71))+.055*cos(10.3*p.y+t*.45);
      float right=.92+.13*sin(3.2*p.y-t*.53)+.07*sin(8.7*p.y+t*.34);
      float f=p.x-left, g=p.x-right;
      float body=.39*smoothstep(-.30,.20,f);
      float ridge=.24*exp(-abs(f+.025)*6.)+.14*exp(-abs(g)*12.);
      float ribbon=.13*exp(-abs(f-.085)*13.)*(.6+.4*sin(5.6*p.y+t*.32));
      float shade=.11*smoothstep(-.17,.10,g)-.22*exp(-abs(f+.14)*7.);
      float value=clamp(.06+body+ridge+ribbon+shade,.02,.94);
      vec3 deep=tint*.15, mid=tint*.69, high=tint*.88+vec3(.12,.12,.15);
      vec3 color=mix(mix(deep,mid,smoothstep(.04,.54,value)),high,smoothstep(.45,.88,value));
      float alpha=smoothstep(.01,.42,p.x)*(.70+.24*value);
      gl_FragColor=vec4(color,alpha);
    }`;
  w.ymmDesktopSideLight=function(canvas){
    let gl=null,program=null,buffer=null,loc=null,raf=0,dead=false,lost=false,failed=false,playing=false,animating=false,lite=false,elapsed=1.6,last=0,
      tint=[.27,.53,.69],cw=1,ch=1;
    const c=canvas,shell=c.parentElement;
    function compile(kind,source){
      const s=gl.createShader(kind);if(!s)return null;gl.shaderSource(s,source);gl.compileShader(s);
      if(gl.getShaderParameter(s,gl.COMPILE_STATUS))return s;gl.deleteShader(s);return null;
    }
    function init(){
      if(gl&&program)return true;if(dead||lost||failed)return false;
      try{
        const opts={alpha:true,antialias:false,depth:false,stencil:false,premultipliedAlpha:false,preserveDrawingBuffer:false,powerPreference:'low-power'};
        gl=gl||c.getContext('webgl',opts);if(!gl)throw Error();
        const vs=compile(gl.VERTEX_SHADER,vertex),fs=compile(gl.FRAGMENT_SHADER,fragment);
        if(!vs||!fs){if(vs)gl.deleteShader(vs);if(fs)gl.deleteShader(fs);throw Error();}
        program=gl.createProgram();gl.attachShader(program,vs);gl.attachShader(program,fs);gl.linkProgram(program);
        gl.deleteShader(vs);gl.deleteShader(fs);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error();
        gl.useProgram(program);buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
        const pos=gl.getAttribLocation(program,'p');gl.enableVertexAttribArray(pos);gl.vertexAttribPointer(pos,2,gl.FLOAT,false,0,0);
        loc={size:gl.getUniformLocation(program,'size'),clock:gl.getUniformLocation(program,'clock'),tint:gl.getUniformLocation(program,'tint')};return true;
      }catch(_){failed=true;free();return false;}
    }
    function free(){
      if(!lost&&gl){if(buffer)gl.deleteBuffer(buffer);if(program)gl.deleteProgram(program);}buffer=program=loc=null;shell.classList.remove('has-light');
    }
    function paint(){
      if(!program||!cw||!ch||dead||lost)return;
      // The material is deliberately soft. Capping the longest edge also protects
      // 1440p/4K displays and the desktop's Acrylic renderer from additive fill cost.
      const k=Math.min(lite?.36:.60,(lite?420:750)/Math.max(cw,ch));
      const x=Math.max(2,Math.round(cw*k)),y=Math.max(2,Math.round(ch*k));
      if(c.width!==x||c.height!==y){c.width=x;c.height=y;gl.viewport(0,0,x,y);}
      gl.uniform2f(loc.size,x,y);gl.uniform1f(loc.clock,elapsed);gl.uniform3fv(loc.tint,tint);gl.drawArrays(gl.TRIANGLES,0,3);shell.classList.add('has-light');
    }
    function tick(now){
      raf=0;if(!animating||dead||lost||document.hidden||!program)return;
      const dt=now-last;if(!last||dt>=(lite?91:52)){elapsed=(elapsed+Math.min(dt||0,180)/1000*(playing?.32:.17))%2048;last=now;paint();}
      raf=requestAnimationFrame(tick);
    }
    function wake(){if(!raf&&animating&&!dead&&!document.hidden&&init()){last=0;raf=requestAnimationFrame(tick);}}
    function stop(){cancelAnimationFrame(raf);raf=0;last=0;}
    const size=new ResizeObserver(([e])=>{if(!e||dead)return;cw=e.contentRect.width;ch=e.contentRect.height;if(animating)wake();});
    size.observe(c);
    function onLost(e){e.preventDefault();lost=true;stop();free();}
    function onBack(){lost=false;failed=false;if(animating)wake();}
    c.addEventListener('webglcontextlost',onLost);c.addEventListener('webglcontextrestored',onBack);
    return {
      setTint(v){tint=v;},setPlaying(v){playing=v;},
      setMotion(v,low){animating=v;lite=low;if(v){wake();}else{stop();shell.classList.remove('has-light');}},
      destroy(){dead=true;stop();size.disconnect();c.removeEventListener('webglcontextlost',onLost);c.removeEventListener('webglcontextrestored',onBack);free();if(gl&&!lost)gl.getExtension('WEBGL_lose_context')?.loseContext();gl=null;}
    };
  };
})(window);
