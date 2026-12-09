import polygons from './vendor/polygon-clipping.js';
import {stairCircle,stairOutline} from './stairs.js';

const epsilon=1e-6;
const ring=points=>points.map(({x,y})=>[x,y]);
const range=points=>({
 x1:Math.min(...points.map(p=>p.x)),y1:Math.min(...points.map(p=>p.y)),
 x2:Math.max(...points.map(p=>p.x)),y2:Math.max(...points.map(p=>p.y))
});
const overlap=(a,b)=>a.x1<b.x2&&a.x2>b.x1&&a.y1<b.y2&&a.y2>b.y1;
const cutCache=new WeakMap();

export function withStairOpenings(floor,floors){
 const landings=new Map(floors.map(f=>[f.id,f.elevation]));
 const cuts=floors.flatMap(level=>(level.stairs||[]).flatMap(stair=>{
  const high=landings.get(stair.targetFloorId);
  if(!(high>level.elevation)||!floor.slabs.some(s=>{
   const z=floor.elevation+(s.baseElevation??0);
   return z>level.elevation+epsilon&&z-s.thickness<high+epsilon;
  }))return [];
  const points=stair.type==='spiral'?stairCircle(stair,stair.diameter/2+.012):stairOutline(stair);
  return [{points,bounds:range(points),low:level.elevation,high}];
 }));
 if(!cuts.length)return floor;
 const slabs=floor.slabs.map(slab=>{
  const z=floor.elevation+(slab.baseElevation??0),bounds=range(slab.points);
  const openings=cuts.filter(({low,high,bounds:cut})=>z>low+epsilon&&z-slab.thickness<high+epsilon&&overlap(bounds,cut)).map(cut=>cut.points);
  return openings.length?{...slab,stairCuts:openings}:slab;
 });
 return {...floor,slabs};
}

export function slabRegions(slab,bores=[]){
 const key=JSON.stringify([slab.points,slab.stairCuts,bores]);
 const stored=cutCache.get(slab.points);
 if(stored?.key===key)return stored.regions;
 const subject=[ring(slab.points)],clips=[...slab.stairCuts,...bores.map(h=>stairCircle(h,h.radius,40))];
 const regions=polygons.difference(subject,...clips.map(points=>[ring(points)]))
  .map(region=>region.map(loop=>loop.slice(0,-1).map(([x,y])=>({x,y}))));
 cutCache.set(slab.points,{key,regions});
 return regions;
}

export function regionPath(regions,project=p=>p){
 return regions.flatMap(region=>region.map(loop=>'M'+loop.map(p=>{
  const {x,y}=project(p);return `${x} ${y}`;
 }).join('L')+'Z')).join('');
}
