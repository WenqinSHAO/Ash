// A world-direction background. Composite after sampling geometry so a sky
// never changes occupancy, edge detection, picks or voxel colour.
import { cameraBasis, perspectiveBasis, type Vec3 } from "./camera.ts";
import { alpha, blue, green, parseColor, red, rgba } from "./color.ts";
import { posterColor } from "./illustration.ts";
import type { Environment } from "./environment.ts";
import type { Lighting } from "./lighting.ts";
import type { Image } from "./png.ts";

const clamp = (x:number) => Math.min(1,Math.max(0,x));
function mix(a:number,b:number,t:number) {
  return rgba(Math.round(red(a)+(red(b)-red(a))*t), Math.round(green(a)+(green(b)-green(a))*t),
    Math.round(blue(a)+(blue(b)-blue(a))*t));
}

// Time, zenith, horizon and cloud highlights.
const colors = [
  [0,"#080f2b","#343e66","#627197"],
  [4.5,"#101932","#444772","#786f93"],
  [5.5,"#36386f","#f29789","#ffc69e"],
  [6.5,"#546eaf","#ffd1a0","#ffedca"],
  [8,"#377dc4","#c4e0ef","#fff9e9"],
  [12,"#2266b3","#c1e3f4","#fffefa"],
  [16,"#3d75b6","#d6e0e6","#fff9e9"],
  [17.5,"#505799","#ffba76","#ffe6af"],
  [18,"#393979","#ff9264","#ffc481"],
  [18.75,"#222551","#ae627b","#ca8394"],
  [19.5,"#0e1840","#494977","#706995"],
  [21,"#080f2b","#343e66","#627197"],
  [24,"#080f2b","#343e66","#627197"],
] as const;

export function skyPalette(env: Environment) {
  const i = colors.findIndex((key,i)=>i>0 && key[0]>=env.hour);
  const a = colors[i-1], b = colors[i];
  const t = (env.hour-a[0])/(b[0]-a[0]);
  const color = (k:1|2|3) => mix(parseColor(a[k]),parseColor(b[k]),t);
  const night = clamp((Math.abs(env.hour-12)-6)/1.8);
  const warmth = clamp(1-Math.abs(Math.abs(env.hour-12)-6)/2.5);
  return {zenith:env.zenith ? parseColor(env.zenith) : color(1),
    horizon:env.horizon ? parseColor(env.horizon) : color(2), cloud:color(3), night,warmth};
}

// A homogeneous path attenuates surface light and replaces the same fraction
// with scattered skylight. Approximate the field lighting the air with a
// broad sky sample. No environment means a neutral daylight chromaticity.
// Approximate linear light with gamma 2 so bright lamps survive more
// haze than an interpolation of display bytes would allow.
export function atmosphere(light: Lighting, palette=light.environment && skyPalette(light.environment)) {
  const sky = palette ? mix(palette.horizon,palette.zenith,.46) : rgba(184,207,224);
  // The horizon palette already darkens at dusk. At the far limit let it
  // take over at ordinary sky fill, but never add light in a blackout.
  const energy = Math.sqrt(clamp(light.sky*1.6 + .4*light.sun));
  const source = mix(rgba(0,0,0),sky,energy);
  const extinction = light.haze/160, horizonWeight = clamp(energy*2);
  const channel = (surface:number,air:number,t:number) =>
    Math.round(Math.sqrt(surface*surface*t + air*air*(1-t)));
  return (surface:number, metres:number, backdrop=0, fade=0) => {
    const air = fade ? mix(source,backdrop,fade*horizonWeight) : source;
    const t = Math.exp(-metres*extinction);
    return rgba(channel(red(surface),red(air),t),channel(green(surface),green(air),t),
      channel(blue(surface),blue(air),t),alpha(surface));
  };
}

function hash(x:number,y:number,seed:number) {
  let n = Math.imul(x,374761393) ^ Math.imul(y,668265263) ^ Math.imul(seed,1274126177);
  n = Math.imul(n ^ (n>>>13),1274126177);
  return ((n ^ (n>>>16))>>>0)/4294967296;
}

function smooth(x:number) {
  const t=clamp(x);
  return t*t*(3-2*t);
}

// Continuous, periodic noise keeps the bands fixed in world space while
// the camera moves. Only the star seed lives on a discrete grid.
function noise(x:number,y:number,period:number,seed:number) {
  const i = Math.floor(x), j = Math.floor(y);
  const u = smooth(x-i), v = smooth(y-j);
  const a = i%period, b = (i+1)%period;
  return (1-v)*((1-u)*hash(a,j,seed)+u*hash(b,j,seed)) +
    v*((1-u)*hash(a,j+1,seed)+u*hash(b,j+1,seed));
}

// Chord distance is nearly angular distance for these small discs.
// Keep a soft rim even with a long lens, and cover at least a pixel
// when the moving viewport is rendering at reduced resolution.
function disc(azimuth:number,elevation:number,radius:number,pixel:number) {
  const [a,b,c]=cameraBasis(azimuth,elevation).forward;
  const edge=Math.max(radius*.12,pixel*.85);
  return (x:number,y:number,z:number,strength:number,glow:number) => {
    const d2=Math.max(0,2*(1+x*a+y*b+z*c));
    const halo=glow/(1+d2*46);
    const cover=d2>(radius+edge)**2?0:smooth(.5+(radius-Math.sqrt(d2))/(2*edge));
    return strength*(halo+(1-halo)*cover);
  };
}

// Ease the square-root gradient at the horizon to avoid a bright seam.
function clearGradient({horizon,zenith}: ReturnType<typeof skyPalette>) {
  return (z:number) => mix(horizon,zenith,(Math.sqrt(clamp(z)+.0225)-.15)/(Math.sqrt(1.0225)-.15));
}

// Study B. Sample in world elevation so the bands stay fixed across
// camera moves, preview sizes and exports. Only the transitions soften.
const skySteps=2048;
function inkRamp(env:Environment,widthDegrees:number) {
  const gradient=clearGradient(skyPalette(env));
  const width=Math.sin(widthDegrees*Math.PI/180)*skySteps;
  const first=posterColor(gradient(0));
  const steps=[];
  let previous=first;
  for(let i=1;i<=skySteps;i++) {
    const next=posterColor(gradient(i/skySteps));
    if(next===previous)continue;
    steps.push({centre:i-.5,r:red(next)-red(previous),g:green(next)-green(previous),b:blue(next)-blue(previous)});
    previous=next;
  }
  const ramp=new Uint32Array(skySteps+1);
  for(let i=0;i<=skySteps;i++) {
    let r=red(first),g=green(first),b=blue(first);
    // Summing increments allows neighbouring transitions to overlap.
    for(const step of steps) {
      if(i<=step.centre-width/2)break;
      const weight=smooth(.5+(i-step.centre)/width);
      r+=weight*step.r;g+=weight*step.g;b+=weight*step.b;
    }
    ramp[i]=rgba(Math.round(r),Math.round(g),Math.round(b));
  }
  return ramp;
}

// One lookup table per active look, shared by the backdrop and distant
// haze. Blend three-minute stops to avoid palette jumps during time-lapse.
let lastSky: {key:string; gradient:(z:number)=>number} | undefined;
function illustratedGradient(env:Environment,widthDegrees:number) {
  const key=JSON.stringify([env.hour,env.horizon,env.zenith,widthDegrees]);
  if(lastSky?.key===key)return lastSky.gradient;
  const tick=env.hour*20,from=Math.floor(tick),t=tick-from;
  const ramp=inkRamp({...env,hour:from/20},widthDegrees);
  if(t) {
    const next=inkRamp({...env,hour:(from+1)/20},widthDegrees);
    for(let i=0;i<=skySteps;i++)ramp[i]=mix(ramp[i],next[i],t);
  }
  const gradient=(z:number)=>ramp[Math.round(clamp(z)*skySteps)];
  lastSky={key,gradient};
  return gradient;
}

export function skySampler(light: Lighting, env: Environment, pixel=0, widthDegrees=light.illustrated ? 2.5 : 0) {
  const palette=skyPalette(env);
  const {cloud,night,warmth}=palette;
  const gradient=widthDegrees>0 ? illustratedGradient(env,widthDegrees) : clearGradient(palette);
  const sun = light.sun>0 && disc(light.azimuth,light.elevation,.036,pixel);
  const sunColor = mix(rgba(255,253,216),rgba(255,222,141),warmth);
  // An artistic clock like the sun. The moon rises in the east, peaks
  // at midnight and sets in the west. It adds no second shadow source.
  const moon = night>0 && disc(360-env.hour*15,43*Math.cos(env.hour*Math.PI/12),.028,pixel);
  const period = Math.round(13/env.cloudScale);
  const sunStrength=clamp(light.sun*2.5);
  const stars=night && env.stars;
  const hasClouds=env.clouds && env.cloudOpacity;

  const base=gradient(0);
  function sample(x:number,y:number,z:number) {
    if (z<=0) return base;
    let color = gradient(z);
    const horizonFade=smooth(z/.075);
    if (sun) color=mix(color,sunColor,sun(x,y,z,sunStrength,.56)*horizonFade);
    const longitude = stars || hasClouds ? Math.atan2(y,x)/(2*Math.PI)+.5 : 0;
    if (stars) {
      const sx=longitude*1536,sy=z*256,u=Math.floor(sx)%1536,v=Math.floor(sy);
      if (hash(u,v,env.seed+9)<env.stars*.006) {
        const r2=(sx%1-.5)**2+(sy%1-.5)**2;
        const star=smooth(1-4*r2)*night*clamp(z*7)*(.48+.48*hash(u,v,env.seed+1));
        color = mix(color,rgba(236,239,254),star);
      }
    }
    if (moon) color=mix(color,rgba(224,233,255),moon(x,y,z,night*.86,.18)*horizonFade);
    if (hasClouds && z<.97) {
      const a = longitude*period, b = z*18/env.cloudScale;
      const field = .63*noise(a,b,period,env.seed) + .25*noise(a*3,b*2,period*3,env.seed+1)
        + .12*noise(a*9,b*5,period*9,env.seed+2);
      const cover = smooth(.5+(field-.94+env.clouds*.67)*2.8);
      const fade = smooth(z*14)*smooth((.97-z)*5);
      if(cover)color = mix(color,cloud,cover*fade*env.cloudOpacity);
    }
    return color;
  }
  return {direction:([x,y,z]:Vec3)=>sample(x,y,z),sample,gradient};
}

type SkyCamera = {elevation:number; perspective?:{yaw:number;pitch:number;fov:number}};

export function compositeSky(image: Image, camera: SkyCamera, light?: Lighting, ceiling?: (dir:Vec3)=>number, gradientOnly=false) {
  const env = light?.environment;
  const cam = camera.perspective;
  if (!light || (!env?.visible && !ceiling) || (!cam && camera.elevation===90)) return;
  const {width:w,height:h,pixels} = image;
  const pixel = cam ? 2*Math.tan(cam.fov*Math.PI/360)/h : 0;
  const sky = env?.visible ? skySampler(light,env,pixel) : undefined;
  const basis = cam && perspectiveBasis(cam.yaw,cam.pitch);
  for (let y=0;y<h;y++) {
    // Orthographic rays are parallel. Use a gentle illustration backdrop.
    const row = !basis && sky ? sky.gradient(.55*(1-(y+.5)/h)**2) : 0;
    // Perspective centre rays share the vertical offset across a scanline.
    // Avoid allocating a direction vector for every open-sky pixel.
    const v=(h/2-y-.5)*pixel;
    const rx=basis ? basis.forward[0]+v*basis.up[0] : 0;
    const ry=basis ? basis.forward[1]+v*basis.up[1] : 0;
    const rz=basis ? basis.forward[2]+v*basis.up[2] : 0;
    for (let x=0;x<w;x++) {
      const i = x+y*w;
      const coverage = alpha(pixels[i]);
      if (coverage===255) continue;
      let bg = row;
      if (basis) {
        const u=(x+.5-w/2)*pixel;
        const inv=1/Math.sqrt(1+u*u+v*v);
        const dx=(rx+u*basis.right[0])*inv,dy=(ry+u*basis.right[1])*inv,dz=rz*inv;
        bg = ceiling?.([dx,dy,dz]) || (gradientOnly ? sky?.gradient(dz) : sky?.sample(dx,dy,dz)) || 0;
      }
      if (!bg) continue;
      pixels[i] = coverage ? mix(bg,pixels[i],coverage/255) : bg;
    }
  }
}
