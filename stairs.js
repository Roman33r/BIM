export const STAIR_NAMES={angled:'Маршевая лестница',spiral:'Винтовая лестница'};
export const STAIR_LIMITS={points:12,steps:96,minWidth:.35,maxWidth:5,minDiameter:.7,maxDiameter:8,minTurn:90,maxTurn:720};
const radians=degrees=>degrees*Math.PI/180;
const add=(a,b,k=1)=>({x:a.x+b.x*k,y:a.y+b.y*k});
const distance=(a,b)=>Math.hypot(b.x-a.x,b.y-a.y);
const polar=(r,a)=>({x:r*Math.cos(a),y:r*Math.sin(a)});

export function stairWorld(stair,p){
 const a=radians(stair.rotation),c=Math.cos(a),s=Math.sin(a);
 return {x:stair.x+p.x*c-p.y*s,y:stair.y+p.x*s+p.y*c};
}

function flights(stair){
 const {route,width}=stair,half=width/2;
 const runs=route.slice(1).map((b,i)=>{
  const a=route[i],length=distance(a,b);
  if(length<.1)throw new Error('Точки лестницы должны быть на расстоянии не менее 100 мм.');
  const u={x:(b.x-a.x)/length,y:(b.y-a.y)/length};
  return {a,b,length,u,n:{x:-u.y,y:u.x}};
 });
 const turns=runs.slice(1).map(({u,n},i)=>{
  const from=runs[i],dot=u.x*from.u.x+u.y*from.u.y;
  if(dot<-.75)throw new Error('Для разворота лестницы задайте два поворота с промежуточным маршем.');
  const m=add(from.n,n);
  return {cut:Math.max(half,half*Math.sqrt(Math.max(0,1-dot)/(1+dot))+.025),
   left:add(from.b,m,half/(1+dot)),right:add(from.b,m,-half/(1+dot))};
 });
 const lengths=runs.map((run,i)=>run.length-(turns[i-1]?.cut??0)-(turns[i]?.cut??0));
 if(lengths.some(l=>l<.12))throw new Error('Удлините марши или уменьшите ширину лестницы, чтобы поместились площадки.');
 return {runs,turns,lengths,half};
}

function angledGeometry(stair,withTreads=true){
 const {runs,turns,lengths,half}=flights(stair);
 const left=[],right=[],treads=[],line=[];
 const total=lengths.reduce((sum,length)=>sum+length,0),extra=stair.steps-runs.length;
 let lengthSoFar=0,stepsSoFar=0,slots=0;
 const rise=stair.height/stair.steps;
 for(const [i,run] of runs.entries()){
  const start=add(run.a,run.u,turns[i-1]?.cut??0);
  const station=t=>add(start,run.u,lengths[i]*t);
  const edge=(t,side)=>add(station(t),run.n,side*half);
  left.push(edge(0,1),edge(1,1));right.push(edge(0,-1),edge(1,-1));
  lengthSoFar+=lengths[i];
  const next=i===runs.length-1?extra:Math.round(extra*lengthSoFar/total);
  const count=1+next-slots;
  slots=next;
  for(let j=0;withTreads&&j<count;j++){
   treads.push({points:[edge(j/count,1),edge((j+1)/count,1),edge((j+1)/count,-1),edge(j/count,-1)],top:rise*++stepsSoFar});
  }
  if(turns[i]){
   const {left:l,right:r,cut}=turns[i],out=runs[i+1],entry=add(out.a,out.u,cut);
   if(withTreads)treads.push({points:[edge(1,1),l,add(entry,out.n,half),add(entry,out.n,-half),r,edge(1,-1)],top:rise*stepsSoFar,landing:true});
   left.push(l);right.push(r);
  }
  line.push(station(0),station(1));
 }
 return {outline:[...left,...right.reverse()],treads,line};
}

export function stairCircle(center,r,count=64){
 return Array.from({length:count},(_,i)=>add(center,polar(r,2*Math.PI*i/count)));
}

function spiralGeometry(stair){
 const r=stair.diameter/2,inner=.055,turn=radians(stair.turn);
 const treads=[],line=[];
 for(let i=0;i<stair.steps;i++){
  const start=turn*i/stair.steps,end=turn*(i+1)/stair.steps;
  const samples=Math.max(2,Math.ceil(Math.abs(end-start)*24)+1);
  const angles=Array.from({length:samples},(_,j)=>start+(end-start)*j/(samples-1));
  treads.push({points:[polar(inner,start),...angles.map(a=>polar(r,a)),polar(inner,end)],top:stair.height*(i+1)/stair.steps});
  line.push(polar(r*.72,(start+end)/2));
 }
 return {outline:stairCircle({x:0,y:0},r),treads,line};
}

export function stairGeometry(stair){
 const geometry=stair.type==='spiral'?spiralGeometry(stair):angledGeometry(stair);
 const world=p=>stairWorld(stair,p);
 return {outline:geometry.outline.map(world),line:geometry.line.map(world),
  treads:geometry.treads.map(tread=>({...tread,points:tread.points.map(world)}))};
}

export function stairOutline(stair){
 if(stair.type==='spiral')return stairCircle(stair,stair.diameter/2);
 return angledGeometry(stair,false).outline.map(p=>stairWorld(stair,p));
}

export function makeStair(type,id,points,settings){
 const [origin,aim]=points;
 const stair={id,type,kind:'stair',name:STAIR_NAMES[type],x:origin.x,y:origin.y,
  rotation:0,material:'Дерево',targetFloorId:settings.targetFloorId,steps:settings.steps,height:settings.height};
 if(type==='spiral'){
  stair.diameter=settings.diameter;
  stair.turn=settings.turn;
  stair.rotation=Math.atan2(aim.y-origin.y,aim.x-origin.x)*180/Math.PI;
 }else{
  stair.width=settings.width;
  stair.route=points.map(p=>({x:p.x-origin.x,y:p.y-origin.y}));
 }
 return stair;
}

export function upperStairFloors(floors,level){
 return floors.filter(f=>f.role!=='foundation'&&f.elevation>level.elevation+.05).sort((a,b)=>a.elevation-b.elevation);
}
