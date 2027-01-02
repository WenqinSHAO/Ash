// A world-direction background. Composite after sampling geometry so a sky
// never changes occupancy, edge detection, picks or voxel colour.
import { cameraBasis, perspectiveBasis, perspectiveRayDirection, type Vec3 } from "./camera.ts";
import { alpha, blue, green, parseColor, red, rgba } from "./color.ts";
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

// Value noise wraps around the full azimuth. Its long horizontal cells and
// quantised edges produce broken cloud stripes locked to the world.
function noise(x:number,y:number,period:number,seed:number) {
  const i = Math.floor(x), j = Math.floor(y);
  const u = x-i, v = y-j;
  const a = i%period, b = (i+1)%period;
  return (1-v)*((1-u)*hash(a,j,seed)+u*hash(b,j,seed)) +
    v*((1-u)*hash(a,j+1,seed)+u*hash(b,j+1,seed));
}

export function skySampler(light: Lighting, env: Environment) {
  const {horizon,zenith,cloud,night,warmth} = skyPalette(env);
  const sun = cameraBasis(light.azimuth,light.elevation).forward;
  const sunColor = mix(rgba(255,253,216),rgba(255,222,141),warmth);
  const period = Math.round(13/env.cloudScale);
  const ramp = Array.from({length:49},(_,i)=>mix(horizon,zenith,i/48));
  const gradient = (z:number) => ramp[Math.round(48*Math.sqrt(clamp(z)))];

  function direction([x,y,z]:Vec3) {
    if (z<=0) return horizon;
    let color = gradient(z);
    if (light.sun>0) {
      const distance = Math.max(0,1+x*sun[0]+y*sun[1]+z*sun[2]);
      const halo = .6/(1+distance*85);
      color = mix(color,sunColor,distance<.00065 ? 1 : halo*clamp(light.sun*2));
    }
    const longitude = Math.atan2(y,x)/(2*Math.PI)+.5;
    const u = Math.floor(longitude*1536)%1536;
    const v = Math.floor(z*256);
    if (night && env.stars && hash(u,v,env.seed+9)<env.stars*.006) {
      color = mix(color,rgba(236,239,254),night*clamp(z*7)*(.3+.7*hash(u,v,env.seed+1)));
    }
    if (env.clouds && env.cloudOpacity && z<.97) {
      const a = u*period/1536, b = v/256*18/env.cloudScale;
      const field = .63*noise(a,b,period,env.seed) + .25*noise(a*3,b*2,period*3,env.seed+1)
        + .12*noise(a*9,b*5,period*9,env.seed+2);
      const cover = clamp((field-.84+env.clouds*.67)*5);
      const fade = clamp(z*14)*clamp((.97-z)*5);
      color = mix(color,cloud,Math.round(cover*4)/4*fade*env.cloudOpacity);
    }
    return color;
  }
  return {direction,gradient};
}

type SkyCamera = {elevation:number; perspective?:{yaw:number;pitch:number;fov:number}};

export function compositeSky(image: Image, camera: SkyCamera, light?: Lighting, ceiling?: (dir:Vec3)=>number) {
  const env = light?.environment;
  const cam = camera.perspective;
  if (!light || (!env?.visible && !ceiling) || (!cam && camera.elevation===90)) return;
  const sky = env?.visible ? skySampler(light,env) : undefined;
  const {width:w,height:h,pixels} = image;
  const basis = cam && perspectiveBasis(cam.yaw,cam.pitch);
  for (let y=0;y<h;y++) {
    // Orthographic rays are parallel. Use a gentle illustration backdrop.
    const row = sky?.gradient(.55*(1-(y+.5)/h)**2) ?? 0;
    for (let x=0;x<w;x++) {
      const i = x+y*w;
      const coverage = alpha(pixels[i]);
      if (coverage===255) continue;
      let bg = row;
      if (basis && cam) {
        const dir = perspectiveRayDirection(basis,cam.fov,w/h,2*(x+.5)/w-1,1-2*(y+.5)/h);
        bg = ceiling?.(dir) || sky?.direction(dir) || 0;
      }
      if (!bg) continue;
      pixels[i] = coverage ? mix(bg,pixels[i],coverage/255) : bg;
    }
  }
}
