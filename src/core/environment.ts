// Shared by the studio and agent. Time is an artistic 24-hour cycle, with
// sunrise in the east and sunset in the west, independent of date and site.
import type { Lighting } from "./lighting.ts";

export interface Environment {
  hour: number;
  visible: boolean;
  clouds: number;
  cloudOpacity: number;
  cloudScale: number;
  seed: number;
  stars: number;
  zenith?: string;
  horizon?: string;
}

export const clearDay: Environment = {
  hour:12, visible:true, clouds:.38, cloudOpacity:.78, cloudScale:1, seed:37, stars:.55,
};

export function environmentSettings(value: unknown): Environment {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw Error("Expected sky settings");
  const {hour,visible,clouds,cloudOpacity,cloudScale,seed,stars,zenith,horizon} = value as Environment;
  const valid = (n: number, min=0, max=1) => Number.isFinite(n) && n>=min && n<=max;
  if (!valid(hour,0,24) || typeof visible !== "boolean" || !valid(clouds) || !valid(cloudOpacity) ||
      !valid(cloudScale,.25,4) || !valid(stars) || !Number.isInteger(seed) || !valid(seed,0,65535)) {
    throw Error("Invalid time, sky visibility, cloud settings, stars or seed");
  }
  for (const color of [zenith,horizon]) {
    if (color !== undefined && (typeof color !== "string" || !/^#[a-f0-9]{6}$/i.test(color))) {
      throw Error("Sky colours must be #RRGGBB");
    }
  }
  return {hour,visible,clouds,cloudOpacity,cloudScale,seed,stars,...(zenith ? {zenith} : {}),...(horizon ? {horizon} : {})};
}

// Hour, fill, direct light, sun elevation and distance haze. The clock
// sets a starting look. Manual adjustments persist until the clock moves.
const cycle = [
  [0,.22,0,5,.23], [4.5,.22,0,5,.23], [5.5,.35,0,5,.32],
  [6,.49,.43,5,.34], [7.5,.68,.62,20,.29], [12,.78,.52,62,.21],
  [16,.72,.60,28,.23], [17.5,.55,.68,10,.27], [18,.47,.47,5,.29],
  [18.5,.33,0,5,.28], [19.5,.23,0,5,.24], [24,.22,0,5,.23],
];

export function adjustEnvironment(light: Lighting, patch: Partial<Environment>): Lighting {
  const environment = environmentSettings({...clearDay,...light.environment,...patch});
  if (patch.hour === undefined) return {...light,environment};
  const {hour} = environment;
  const i = cycle.findIndex((key,i)=>i>0 && key[0]>=hour);
  const a = cycle[i-1], b = cycle[i];
  const t = (hour-a[0])/(b[0]-a[0]);
  const mix = (k:number) => a[k]+(b[k]-a[k])*t;
  return {...light,environment, sky:mix(1),sun:mix(2), elevation:mix(3),haze:mix(4),
    azimuth:(540-hour*15)%360};
}
