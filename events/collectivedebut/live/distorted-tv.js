'use strict';

function createDistortedTV(gl, vertex, compileShader) {
  const fragment = `#version 300 es
    precision highp float;
    in vec2 uv;
    out vec4 outColor;
    uniform vec2 resolution;
    uniform float time;
    uniform vec4 audio;
    uniform vec4 controls;
    uniform vec3 tint;
    uniform float phrase;
    uniform bool verticalRoll;
    uniform float waveform[32];

    float hash(vec2 p) {
      vec3 q = fract(vec3(p.xyx)*.1031);
      q += dot(q,q.yzx+33.33);
      return fract((q.x+q.y)*q.z);
    }
    float noise(vec2 p) {
      vec2 i=floor(p), f=fract(p);
      f=f*f*(3.-2.*f);
      return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
                 mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
    }
    float signedNoise(vec2 p) { return 2.*noise(p)-1.; }

    vec3 trace(vec2 p, float center, float width, float level) {
      float d=(p.x-center)/width;
      float core=exp(-abs(d)*abs(d)*1.95);
      float halo=exp(-abs(d)*1.65);
      vec3 spill=tint*(.16+.42*controls.z)*halo;
      float fringes=.15*exp(-abs(abs(d)-.87)*5.);
      vec3 prism=mix(vec3(.48,.62,1.),vec3(1.,.51,.64),smoothstep(-.4,.4,d));
      return level*(vec3(core*1.52)+spill+fringes*prism);
    }

    void main() {
      float kick=audio.x, bass=audio.y, mids=audio.z, highs=audio.w;
      float gentle=controls.w;
      float distortion=controls.x;
      float interference=controls.y;
      // Shift signal coordinates while scanlines and phosphor stay on the glass.
      float y=uv.y;
      if (verticalRoll) {
        float drift=.16*sin(time*1.35);
        float cycle=floor(time/18.);
        float elapsed=mod(time,18.);
        float start=5.+5.*hash(vec2(cycle,17.));
        float turns=1.+floor(3.*hash(vec2(cycle,41.)));
        float direction=mod(cycle,2.)<1. ? 1. : -1.;
        float progress=smoothstep(start,start+2.+turns*.85,elapsed);
        y=fract(y-drift-direction*turns*progress);
      }
      float slow=time*.092+phrase*7.;
      float tracking=noise(vec2(y*8.,time*3.1));
      float tear=sign(tracking-.53)*pow(abs(tracking-.53)*2.,2.2);
      float wander=signedNoise(vec2(y*11.+time*.92,time*1.35));
      float flutter=signedNoise(vec2(y*43.,time*4.8));
      float sampleAt=y*31.;
      int row=min(30,int(sampleAt));
      float wave=mix(waveform[row],waveform[row+1],sampleAt-float(row))-.5;
      float displacement=distortion*(.18*wander+.084*flutter
        +tear*(.14+.24*kick*(1.-gentle*.67)));
      displacement+=.024*distortion*signedNoise(vec2(y*137.,time*7.2));
      displacement+=wave*distortion*(.48+.18*kick);
      vec2 p=vec2(uv.x+displacement,y);

      float center=.57+.29*signedNoise(vec2(slow,y*1.8))-.14*y;
      float upper=.025+.24*noise(vec2(slow*.95,21.));
      float mask=smoothstep(upper-.08,upper+.02,y);
      float dropout=noise(vec2(y*19.,time*1.42));
      mask*=mix(1.,.17,smoothstep(.72,.93,dropout)*distortion*(1.-gentle*.77));
      float tailEnd=.987+.011*signedNoise(vec2(slow,17.));
      float taper=1.-smoothstep(tailEnd-.17,tailEnd,y);
      float body=(.011+.036*pow(noise(vec2(y*36.,time*2.2)),1.6)+.025*bass)
        *mix(.12,1.,sqrt(taper));
      vec3 signal=trace(p,center,body,mask*taper*(.81+.19*bass));

      // Short-lived fragments share the vertical sync error but have independent envelopes.
      for (int i=0;i<5;i++) {
        float lane=float(i);
        float anchor=noise(vec2(lane*13.+5.,slow*.85));
        float height=.014+.13*noise(vec2(lane*9.,slow+.4));
        float region=exp(-pow(abs(y-anchor)/height,2.1));
        float dropoutMask=smoothstep(.37,.73,noise(vec2(y*(20.+lane*4.),time*1.75+lane*11.)));
        float x=.08+.84*noise(vec2(lane*19.,slow*.9+4.));
        x+=.14*signedNoise(vec2(y*7.+lane,time*1.7))*(.4+mids*.6);
        float width=.006+.027*noise(vec2(y*27.+lane,time*.6));
        signal+=trace(p,x,width,region*dropoutMask*(.25+.46*mids));
      }

      signal*=1.-smoothstep(.96,.999,y);
      float line=sin(uv.y*resolution.y*3.14159265);
      float phosphor=.91+.09*sin(uv.x*resolution.x*2.0944);
      float grain=hash(floor(uv*resolution)+vec2(17.,31.)*floor(time*26.));
      float fleck=smoothstep(.997,.9997,hash(floor(uv*vec2(205.,360.))+vec2(13.,29.)*floor(time*6.)));
      float staticLevel=interference*(.36+.64*highs)*(1.-gentle*.55);
      signal=signal*(.94+.06*line)*phosphor;
      signal+=vec3(grain*.018+fleck*.12)*staticLevel*(.25+.75*min(1.,signal.r+signal.g+signal.b));
      outColor=vec4(clamp(signal,0.,1.),1.);
    }`;
  const program = gl.createProgram();
  gl.attachShader(program, compileShader(gl.VERTEX_SHADER, vertex));
  const shader = compileShader(gl.FRAGMENT_SHADER, fragment);
  gl.attachShader(program, shader);
  gl.linkProgram(program);
  gl.deleteShader(shader);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  const uniforms = Object.fromEntries(['resolution','time','audio','controls','tint','phrase','verticalRoll']
    .map(name => [name, gl.getUniformLocation(program, name)]));
  const waveform = gl.getUniformLocation(program, 'waveform[0]');
  const flatWave = new Float32Array(32).fill(.5);
  const idle = [0,0,0,0,.8,.42,.55,1,1,.173,.173,0];
  return (width, height, values = idle) => {
    gl.useProgram(program);
    gl.uniform2f(uniforms.resolution, width, height);
    gl.uniform1f(uniforms.time, performance.now()/1000);
    gl.uniform4f(uniforms.audio, ...values.slice(0,4));
    gl.uniform4f(uniforms.controls, ...values.slice(4,8));
    gl.uniform3f(uniforms.tint, ...values.slice(8,11));
    gl.uniform1f(uniforms.phrase, values[11]);
    gl.uniform1i(uniforms.verticalRoll, values[44] === 1 ? 1 : 0);
    gl.uniform1fv(waveform, values.length >= 44 ? values.slice(12,44) : flatWave);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  };
}

let distortedTVPhrase = 0;
const tvWaveSamples = new Float32Array(256);
function distortedTVFrame(now, dt, lastBeat, beat, energy, sensitivity, audible, analyser) {
  const distortion = Number(document.getElementById('tv-distortion').value);
  const noise = Number(document.getElementById('tv-noise').value);
  const bloom = Number(document.getElementById('tv-bloom').value);
  const cadence = Number(document.getElementById('tv-color-cadence').value);
  const reduced = document.getElementById('tv-reduced-flash').checked;
  const gain = sensitivity*.5;
  if (audible) distortedTVPhrase = (distortedTVPhrase + dt*(.055+.065*energy[0]))%100;
  const phrase = .5+.5*Math.sin(distortedTVPhrase);
  const accent = colors[Math.floor(Math.max(0, beat)/cadence)%colors.length];
  const kick = audible ? Math.exp(-Math.max(0, now-lastBeat)/(reduced ? .36 : .16))*gain : 0;
  const waveform = new Array(32).fill(.5);
  if (audible && analyser) {
    analyser.getFloatTimeDomainData(tvWaveSamples);
    let sumSquares = 0;
    for (const sample of tvWaveSamples) sumSquares += sample*sample;
    const rms = Math.sqrt(sumSquares/tvWaveSamples.length);
    const scale = sensitivity * Math.min(7, .36/Math.max(.004,rms)) * (reduced ? .78 : 1);
    for (let row=0; row<waveform.length; row++) {
      let average = 0;
      for (let offset=0; offset<8; offset++) average += tvWaveSamples[row*8+offset]/8;
      waveform[row] = .5+.5*Math.tanh(average*scale);
    }
  }
  return [kick, energy[0]*gain, (energy[2]+energy[3])*.5*gain, energy[4]*gain,
    distortion, noise, bloom, Number(reduced), ...accent, phrase, ...waveform,
    Number(document.getElementById('tv-motion').value === 'roll')];
}
