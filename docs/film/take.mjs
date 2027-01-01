// Render the camera cut from saved revisions. All writes stay in out/film.
import fs from 'node:fs';
import {Worker,isMainThread,workerData} from 'node:worker_threads';
import {ProjectStore} from '../../src/store/project.ts';
import {rendererForStudio} from '../../src/app/viewport.ts';
import {verticalFov, ILLUSTRATED_FAR_M} from '../../src/core/camera.ts';
import {adjustEnvironment} from '../../src/core/environment.ts';
import {daylight} from '../../src/core/fixtures.ts';
import {encodePng} from '../../src/core/png.ts';
import {shots,projects,pose} from './shots.mjs';

const dir='out/film/cut01/negatives';
if(isMainThread){
  fs.mkdirSync(dir,{recursive:true});
  // Group by world to share the voxel grids and avoid loading all revisions at once.
  const selected=process.argv.slice(2).filter(x=>/^\d+$/.test(x)).map(Number);
  const jobs=[[11],[3,4,5,8,9],[12,10],[1,2,6,7]].map(ids=>ids.filter(id=>!selected.length||selected.includes(id)));
  await Promise.all(jobs.filter(ids=>ids.length).map(ids=>new Promise((resolve,reject)=>{
    const worker=new Worker(new URL(import.meta.url),{workerData:ids,argv:process.argv.slice(2)});
    worker.on('error',reject);
    worker.on('exit',code=>code ? reject(new Error('Stopped '+ids)) : resolve());
  })));
}else{
  let last;
  for(const id of workerData){
    const shot=shots[id-1], length=shots[id].start-shot.start;
    const project=projects[shot.scene][0],store=ProjectStore.readOnly('projects/'+project);
    const base=store.loadSceneLight().lighting??daylight;
    let prev,buffer;
    for(let i=0;i<length;i++){
      const frame=shot.start+i,p=pose(shot,i/(length-1));
      const file=dir+'/'+String(frame).padStart(4,'0')+'.png';
      if(process.argv.includes('--resume') && fs.existsSync(file)) continue;
      if(last?.project!==project || p.rev!==last.rev){
        const world=store.loadWorldAtRevision(p.rev);
        last={project,rev:p.rev,render:rendererForStudio(world),unit:world.metersPerUnit};
      }
      const key=JSON.stringify(p);
      if(key!==prev){
        const {unit,render}=last;
        const lighting={...adjustEnvironment(base,{hour:p.hour}),illustrated:true};
        if(lighting.lamps) lighting.lamps=lighting.lamps.map(l=>({...l,on:p.on && l.instanceId==='floor-lamp-shade#1'}));
        const image=render({size:[480,270],lighting,perspective:{
          eye:p.eye.map(x=>x/unit),yaw:p.yaw,pitch:p.pitch,fov:verticalFov(p.mm,16/9),
          near:.03/unit,far:ILLUSTRATED_FAR_M/unit}});
        if(!image.meta.opaquePixels)throw Error('Empty frame '+frame);
        buffer=encodePng(image);
        prev=key;
      }
      fs.writeFileSync(file+'.part',buffer);
      fs.renameSync(file+'.part',file);
      if((i+1)%30===0)console.log('Shot',id,'frame',i+1,'of',length);
    }
  }
}
