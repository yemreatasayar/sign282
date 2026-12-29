'use strict';

// Endpoints are projected in the original 1920 × 1080 scene coordinates.
const stageAxes = [
  [[450.63,785],[655.78,241]],
  [[681.69,785],[888.66,241]],
  [[912.05,785],[1121.50,241]],
  [[1142.22,785],[1353.41,241]],
  [[1373.81,785],[1588.80,241]]
];

const stageAxesV2 = [
  [[359.44,875],[616.53,200]],
  [[590.19,875],[848.46,200]],
  [[820.08,875],[1078.21,200]],
  [[1048.43,875],[1307.61,200]],
  [[1279.91,875],[1539.89,200]]
];

async function createStageRenderer(canvas) {
  const gl = canvas.getContext('webgl2', {alpha:false, antialias:false, powerPreference:'high-performance'});
  if (!gl) throw Error('WebGL 2 unavailable. Enable hardware acceleration in Chrome.');

  function shader(kind, source) {
    const result = gl.createShader(kind);
    gl.shaderSource(result, source);
    gl.compileShader(result);
    if (!gl.getShaderParameter(result, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(result));
    return result;
  }

  const vertex = `#version 300 es
    layout(location=0) in vec2 aPos;
    out vec2 uv;
    void main() {
      gl_Position=vec4(aPos,0.,1.);
      uv=vec2((aPos.x+1.)*.5,(1.-aPos.y)*.5);
    }`;
  const axis = ([a,b]) => {
    const point = p => 'vec2(' + (p[0]/1920).toFixed(7) + ',' + (p[1]/1080).toFixed(7) + ')';
    return 'tubePosition(uv,' + point(a) + ',' + point(b) + ')';
  };
  const fragment = `#version 300 es
    precision highp float;
    in vec2 uv;
    out vec4 outColor;
    uniform sampler2D baseTex;
    uniform sampler2D lamp0;
    uniform sampler2D lamp1;
    uniform sampler2D lamp2;
    uniform sampler2D lamp3;
    uniform sampler2D lamp4;
    uniform vec3 hue[5];
    uniform float strength[5];
    uniform vec2 motion[5];
    uniform vec4 flow[5];
    uniform bool sceneV2;
    uniform bool sceneV3;
    uniform float arcTime;
    uniform bool tenArcs;

    float grain(vec2 seed) {
      return fract(sin(dot(seed,vec2(127.1,311.7)))*43758.5453);
    }

    float arcNoise(float along, float lane) {
      vec2 p=vec2(along,arcTime*11.+lane*13.);
      vec2 cell=floor(p);
      vec2 blend=smoothstep(vec2(0.),vec2(1.),fract(p));
      return mix(mix(grain(cell),grain(cell+vec2(1,0)),blend.x),
        mix(grain(cell+vec2(0,1)),grain(cell+1.),blend.x),blend.y)-.5;
    }

    vec3 arcField(vec2 pixel, float lane, float spacing, int i) {
      vec2 offset=pixel-vec2(280.6+spacing*lane,1080.);
      float along=dot(offset,vec2(.355,-.935))/941.;
      float across=dot(offset,vec2(.935,.355));
      float tip=.995+.012*arcNoise(abs(across)*.10+21.,lane);
      float tipFade=1.-smoothstep(tip-.09,tip+.035,along);
      float sideFade=1.-smoothstep(42.,105.,abs(across));
      float ends=tipFade*sideFade;
      float loudest=max(max(strength[0],strength[1]),max(strength[2],max(strength[3],strength[4])));
      if (ends<=0. || loudest<=0.) return vec3(0.);
      float level=max(strength[i],loudest*.18);
      float energy=clamp(level,0.,1.);
      vec2 wave=motion[i];
      vec4 fronts=flow[i];
      float reach=mix(.42,1.03,max(pow(energy,1.8),wave.x*sqrt(wave.y)));
      float envelope=.16+.84*(1.-smoothstep(reach-.065,reach+.035,along));
      if (fronts.z+fronts.w>0.) {
        vec2 distances=vec2(along,1.-along)-fronts.xy;
        vec2 fill=1.-smoothstep(vec2(-.045),vec2(.06),distances);
        envelope=.16+min(.94,dot(fill,fronts.zw));
      }

      float coarse=arcNoise(along*19.,lane);
      float fine=arcNoise(along*93.+19.,lane);
      float sparks=arcNoise(along*217.+33.,lane);
      float trace=coarse*(7.+14.*energy)+fine*(3.+5.*energy)+sparks*2.7;
      float distance=abs(across-trace);
      float width=mix(.8,2.7,sqrt(energy))*(1.+fine*.32);
      float core=1.-smoothstep(width*.50,width+.55,distance);
      float sleeve=exp(-pow(distance/(width*2.8),2.));
      float halo=exp(-distance/(5.+5.*energy))*.74
        +exp(-distance/(15.+10.*energy))*(.21+.18*energy);

      // Two fork families share the main trace and split at different positions.
      float segment=along*16.;
      float cell=floor(segment);
      float phase=fract(segment);
      float seed=grain(vec2(cell,lane+19.));
      float drift=arcNoise(cell*.79+43.,lane);
      float side=seed+drift*.45>.5 ? 1. : -1.;
      float activity=smoothstep(.02,.23,energy-seed*.70-drift*.23);
      float reachSide=18.+48.*energy+12.*drift;
      float curl=(fine*8.+sparks*4.)*smoothstep(0.,.20,phase);
      float primary=across-trace-side*(pow(phase,.78)*reachSide+curl);
      float fork=exp(-abs(primary)*.79)*(1.-smoothstep(.20,.94,phase))*activity;

      float split=max(0.,phase-.27);
      float twigOffset=side*(pow(.27,.78)*reachSide-split*(28.+20.*energy)-curl);
      float twig=exp(-abs(across-trace-twigOffset)*1.25)
        *smoothstep(.27,.32,phase)*(1.-smoothstep(.52,.78,phase))*activity;
      float oppositePhase=fract(segment+.51);
      float filament=exp(-abs(across-trace+side*oppositePhase*(15.+33.*energy)-curl)*1.05)
        *(1.-smoothstep(.15,.80,oppositePhase))*smoothstep(.25,.95,energy);
      float pulse=1.-smoothstep(.02,.13,abs(fract(along-arcTime*.48+lane*.13)-.5));

      vec3 tint=hue[i];
      vec3 ember=mix(tint,vec3(1.),.14);
      vec3 hot=mix(tint,vec3(1.),.90);
      return level*envelope*ends*(tint*(halo+.45*sleeve+.62*filament)
        +ember*(1.55*fork+.82*twig)+hot*core*(3.25+1.15*pulse+.65*fine));
    }

    float tubePosition(vec2 point, vec2 a, vec2 b) {
      // Correct for the scene's aspect ratio before projecting onto a tube.
      vec2 scale=vec2(1920.,1080.);
      vec2 direction=(b-a)*scale;
      vec2 relative=(point-a)*scale;
      float position=dot(relative,direction)/dot(direction,direction);
      return clamp(position,0.,1.);
    }

    vec3 pass(sampler2D tex,vec3 color,float intensity,float along,vec2 wave,vec4 fronts) {
      vec3 map=texture(tex,uv).rgb;
      // Keep the tube filled from its base and let the soft leading edge travel upward.
      float reach=max(pow(clamp(intensity,0.,1.),1.8),wave.x*sqrt(wave.y));
      float height=mix(.60,1.04,reach);
      float fill=1.-smoothstep(height-.035,height+.025,along);
      float edge=(1.-smoothstep(0.,.10,abs(along-height)))*fill;
      float modulation=mix(.045, .84, fill)+.16*edge*wave.y;
      if (fronts.z+fronts.w>0.) {
        vec2 distances=vec2(along,1.-along)-fronts.xy;
        vec2 fills=1.-smoothstep(vec2(-.045),vec2(.025),distances);
        vec2 heads=1.-smoothstep(vec2(0.),vec2(.11),abs(distances));
        modulation=.045+min(1.05,dot(fronts.zw,fills*.82+heads*.18));
      }
      // RGB stores the measured light contribution at three reference intensities.
      vec3 reference=map*map*7.;
      float level=intensity*modulation/.84;
      if (sceneV2) {
        float core=smoothstep(.15,2.,reference.g);
        vec3 tinted=max(reference.r,max(reference.g,reference.b))*mix(color,vec3(1.),.26*core);
        float recolor=smoothstep(.035,.38,length(color-vec3(1.,.025,.025)));
        return level*mix(reference,tinted,recolor);
      }
      float veryLow=clamp(level/.30,0.,1.);
      float radiance=reference.r*veryLow*veryLow;
      radiance+=mix(0.,reference.g-reference.r,smoothstep(.30,.60,level));
      radiance+=mix(0.,reference.b-reference.g,smoothstep(.60,1.,level));
      radiance+=reference.b*max(0.,level-1.);
      // Diffuse spill gets a stronger tint without flattening the bright glass core.
      float core=smoothstep(.06,.55,radiance);
      float gain=mix(1.70,1.20,core);
      float whiteCore=.16*smoothstep(.8,5.,radiance);
      return radiance*gain*mix(color,vec3(1.),whiteCore);
    }
    vec3 linearize(vec3 x) {
      return mix(x/12.92,pow((x+.055)/1.055,vec3(2.4)),step(vec3(.04045),x));
    }
    vec3 srgb(vec3 x) {
      return mix(12.92*x,1.055*pow(x,vec3(1./2.4))-.055,step(vec3(.0031308),x));
    }
    void main() {
      vec3 col;
      if (sceneV3) {
        vec2 pixel=uv*vec2(1920.,1080.);
        float position=pixel.x+(pixel.y-200.)*.38-615.;
        if (tenArcs) {
          // Enlarge the field around the viewport center so arcs extend beyond it.
          pixel = vec2(960.,540.) + (pixel - vec2(960.,540.)) / 1.98;
          position = pixel.x+(pixel.y-200.)*.38-615.;
          float spacing=920./9.;
          float lane=clamp(floor(position/spacing),0.,8.);
          col=1.25*(arcField(pixel,lane,spacing,int(lane)/2)
            +arcField(pixel,lane+1.,spacing,int(lane+1.)/2));
        } else {
          float lane=clamp(floor(position/230.+.5),0.,4.);
          col=arcField(pixel,lane,230.,int(lane));
        }
      } else {
        vec3 base=sceneV2 ? vec3(0.) : texture(baseTex,uv).rgb;
        col=-log(max(vec3(1e-6),1.-linearize(base)))/.94;
      ${stageAxes.map((points,i) => `col+=pass(lamp${i},hue[${i}],strength[${i}],sceneV2 ? ${axis(stageAxesV2[i])} : ${axis(points)},motion[${i}],flow[${i}]);`).join('\n')}
      }
      col=1.-exp(-.94*max(col,vec3(0.)));
      outColor=vec4(clamp(srgb(col),0.,1.),1.);
    }`;
  const program = gl.createProgram();
  gl.attachShader(program, shader(gl.VERTEX_SHADER, vertex));
  gl.attachShader(program, shader(gl.FRAGMENT_SHADER, fragment));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, 1,-1, 1,1, -1,1]), gl.STATIC_DRAW);
  const attribute = gl.getAttribLocation(program, 'aPos');
  gl.enableVertexAttribArray(attribute);
  gl.vertexAttribPointer(attribute, 2, gl.FLOAT, false, 0, 0);

  let drawTV;
  const files = ['stage-tubes-off.jpg', ...Array.from({length:5}, (_,i) => 'stage-light-'+(i+1)+'.png'),
    ...Array.from({length:5}, (_,i) => 'stage-v2-light-'+(i+1)+'.png')];
  const images = await Promise.all(files.map(file => new Promise((resolve,reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(Error('Could not load assets/'+file));
    image.src = 'assets/'+file;
  })));
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  const textures = images.map(image => {
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image);
    return texture;
  });
  for (let i=0;i<6;i++) {
    gl.uniform1i(gl.getUniformLocation(program, i ? 'lamp'+(i-1) : 'baseTex'),i);
  }
  const scene = gl.getUniformLocation(program, 'sceneV2');
  const sceneArc = gl.getUniformLocation(program, 'sceneV3');
  const arcClock = gl.getUniformLocation(program, 'arcTime');
  const tenArcs = gl.getUniformLocation(program, 'tenArcs');
  let activeVersion;
  const level = gl.getUniformLocation(program, 'strength[0]');
  const color = gl.getUniformLocation(program, 'hue[0]');
  const movement = gl.getUniformLocation(program, 'motion[0]');
  const flowLocation = gl.getUniformLocation(program, 'flow[0]');
  const still = new Float32Array(10);
  const noFronts = new Float32Array(20);

  return {
    draw(strengths, hues, motion, blackout = false, fronts = null, version = 'v1', storm = 0, tv) {
      if (gl.isContextLost()) return;
      const sharp = version === 'v3' && canvas.clientWidth > 0;
      const pixelWidth = sharp ? Math.max(1920, Math.min(2560,
        Math.round(canvas.clientWidth * (window.devicePixelRatio || 1)))) : 1920;
      const pixelHeight = Math.round(pixelWidth * 9 / 16);
      if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
        canvas.width = pixelWidth;
        canvas.height = pixelHeight;
        gl.useProgram(program);
      }
      gl.viewport(0,0,canvas.width,canvas.height);
      if (blackout) {
        gl.clearColor(0,0,0,1);
        gl.clear(gl.COLOR_BUFFER_BIT);
        return;
      }
      if (version === 'v4') {
        drawTV ??= createDistortedTV(gl, vertex, shader);
        canvas.dataset.version = version;
        activeVersion = version;
        drawTV(canvas.width, canvas.height, tv);
        return;
      }
      gl.useProgram(program);
      if (activeVersion !== version) {
        const version2 = version === 'v2';
        gl.uniform1i(scene, version2 ? 1 : 0);
        gl.uniform1i(sceneArc, version === 'v3' ? 1 : 0);
        for (let i=0;i<6;i++) {
          gl.activeTexture(gl.TEXTURE0+i);
          gl.bindTexture(gl.TEXTURE_2D, textures[i && version2 ? i+5 : i]);
        }
        canvas.dataset.version = version;
        activeVersion = version;
      }
      if (version === 'v3') {
        gl.uniform1f(arcClock, performance.now()/1000);
        gl.uniform1i(tenArcs, storm ? 1 : 0);
      }
      gl.uniform1fv(level, strengths);
      gl.uniform3fv(color, hues);
      gl.uniform2fv(movement, motion || still);
      gl.uniform4fv(flowLocation, fronts || noFronts);
      gl.drawArrays(gl.TRIANGLES,0,6);
    }
  };
}
