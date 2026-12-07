import {findElement} from './elements.js';
import {elementAnchors,elementAxes,elementFrame,elementFootprint,framePoint,add,sub,mul,dot,length} from './transforms.js';
import {floorElements,elementVisible} from './selection.js';
import {wallSegments} from './model.js';
import {wallCornerJoins,wallSegmentCorners} from './wall-overlaps.js';
import {isElementShown} from './visibility.js';
import {rimBoardSegments,isRoundStructure} from './structures.js';

export const INTERSECTION_ROLE='Пересечение';

export function outlineEdges(points,id){
 return points.map((a,index)=>({a,b:points[(index+1)%points.length],id}));
}

function planEdges(element,floor,joins){
 if(element.kind==='wall'){
  const frame=elementFrame(element);
  return wallSegments(element).flatMap(([start,end])=>outlineEdges(
   wallSegmentCorners(frame,start,end,joins.get(element.id),true),element.id));
 }
 if(element.type==='rim'){
  return rimBoardSegments(element,floor.sourceStructures||floor.structures).flatMap(board=>
   outlineEdges(elementFootprint({...element,...board}),element.id));
 }
 if(['slab','framing','foundation','furniture'].includes(element.kind)&&!isRoundStructure(element)){
  return outlineEdges(elementFootprint(element),element.id);
 }
 return [];
}

export function snapTargets(floor,excludedId,axes=true,options={}){
 const excluded=new Set(Array.isArray(excludedId)?excludedId:[excludedId]), points=[], lines=[],segments=[],edges=[];
 const joins=wallCornerJoins(floor.walls.filter(wall=>isElementShown(floor,wall)));
 for(const {element,host} of floorElements(floor)){
  if(excluded.has(element.id) || excluded.has(host?.id) || !elementVisible(element,options)) continue;
  const anchors=elementAnchors(element,host),join=element.kind==='wall'&&joins.get(element.id);
  if(join){
   const frame=elementFrame(element);
   points.push(...anchors.filter(p=>p.role!=='Угол').map(p=>({...p,id:element.id})));
   points.push(...wallSegmentCorners(frame,0,frame.w,join,true).map(p=>({...p,role:'Угол',id:element.id})));
  }else points.push(...anchors.map(p=>({...p,id:element.id})));
  if(element.kind==='guide'&&element.type==='line')segments.push(element);
  edges.push(...planEdges(element,floor,joins));
  if(axes && options.axisTypes?.[element.kind]!==false) lines.push(...elementAxes(element,host).map(a=>({...a,id:element.id})));
 }
 return {points,lines,segments,edges};
}

const cross=(a,b)=>a.x*b.y-a.y*b.x;
const lineParameter=(t,segment)=>segment.style==='infinite'?t:Math.max(0,Math.min(1,t));

export function snapWallPoint(point,walls,tolerance,{alignment=true,lock}={}){
 let best=null,endpoint=null;
 const usable=location=>!lock||Math.abs(location[lock.axis]-lock.value)<1e-7;
 for(const wall of walls){
  if(wall.tiltX||wall.tiltY)continue;
  const vector=sub(wall.b,wall.a),size=length(vector),unit=mul(vector,1/size);
  const delta=sub(point,wall.a),along=dot(delta,unit),across=Math.abs(cross(delta,unit));
  if(across>wall.thickness/2+tolerance)continue;
  for(const [location,distanceAlong] of [[wall.a,Math.abs(along)],[wall.b,Math.abs(along-size)]]){
   if(distanceAlong>tolerance||!usable(location))continue;
   const distance=length(sub(point,location));
   if(!endpoint||distance<endpoint.distance)endpoint={point:location,distance,label:'Конец оси стены',wall};
  }
  if(along<=0||along>=size||!wallSegments(wall).some(([start,end])=>along>=start&&along<=end))continue;
  const location=add(wall.a,mul(unit,along));
  if(usable(location)&&(!best||across<best.distance))best={point:location,distance:across,label:'Ось стены',wall};
 }
 const result=endpoint||best;
 if(!result)return null;
 const target={...result.point};
 return {...result,point:target,marker:{...target,role:result.label},
  guides:alignment?['x','y'].map(component=>({a:target,b:point,component})):[]};
}

export function alignWallDraft(start,snap,walls,tolerance,alignment=true){
 const end=snap.point,delta=sub(end,start);
 const feedback=(point,label)=>({...snap,point,label,marker:{...point,role:label},
  guides:alignment?[{a:start,b:point,axis:true}]:[]});
 if(snap.wall){
  if(snap.label==='Конец оси стены')return snap;
  const {a,b}=snap.wall,vector=sub(b,a),axis=mul(vector,1/length(vector));
  const along=dot(sub(start,a),axis),perpendicular=add(a,mul(axis,along));
  // Keep the connection under the pointer and on the solid part of the wall.
  if(length(sub(perpendicular,end))<=tolerance&&Math.abs(dot(delta,axis))<=Math.abs(cross(delta,axis))*.1763
   &&wallSegments(snap.wall).some(([low,high])=>along>=low&&along<=high))return feedback(perpendicular,'90°');
  return snap;
 }
 if(snap.marker)return snap;
 const originSnap=snapWallPoint(start,walls,1e-7,{alignment:false});
 const originWall=originSnap?.distance<1e-7?originSnap.wall:null;
 const reference=originWall?elementFrame(originWall).u:{x:1,y:0};
 const crossAxis={x:-reference.y,y:reference.x};
 const along=dot(delta,reference),across=dot(delta,crossAxis);
 // Capture directions within ten degrees; diagonal placement stays available.
 if(Math.abs(along)<=Math.abs(across)*.1763&&across!==0)return feedback(add(start,mul(crossAxis,across)),originWall?'90°':'Вертикаль');
 if(Math.abs(across)<=Math.abs(along)*.1763&&along!==0)return feedback(add(start,mul(reference,along)),originWall?'Вдоль оси стены':'Горизонталь');
 return snap;
}

export function nearestIntersection(point,targets,tolerance,{axes=true,onlyAxis}={}){
 if(!targets.segments?.length&&!targets.edges?.length&&(!axes||!targets.lines?.length))return null;
 const segments=[...(targets.segments||[]),...(targets.edges||[])];
 if(axes)for(const axis of targets.lines||[]){
  const reach=mul(axis.direction,axis.extent);
  segments.push({a:sub(axis.center,reach),b:add(axis.center,reach),id:axis.id});
 }
 // Only lines that pass within the cursor's snap radius can meet inside it.
 const nearby=[];
 const limit=tolerance*tolerance;
 for(const segment of segments){
  const {a,b}=segment,direction=sub(b,a),square=dot(direction,direction);
  if(square<1e-16)continue;
  const offset=sub(point,a),t=lineParameter(dot(offset,direction)/square,segment);
  const gap=sub(offset,mul(direction,t));
  if(dot(gap,gap)<=limit)nearby.push({segment,direction,square});
 }
 let best=null,bestSquare=limit;
 for(let i=0;i<nearby.length;i++)for(let j=i+1;j<nearby.length;j++){
  const {segment:first,direction:u,square:uSquare}=nearby[i];
  const {segment:second,direction:v,square:vSquare}=nearby[j];
  if(first.id!==undefined&&first.id===second.id)continue;
  const determinant=cross(u,v);
  if(determinant*determinant<=1e-20*uSquare*vSquare)continue;
  const offset=sub(second.a,first.a),t=cross(offset,v)/determinant,s=cross(offset,u)/determinant;
  if(Math.abs(t-lineParameter(t,first))>1e-9||Math.abs(s-lineParameter(s,second))>1e-9)continue;
  const intersection=add(first.a,mul(u,t)),gap=sub(point,intersection),square=dot(gap,gap);
  if(onlyAxis&&Math.abs(gap[onlyAxis==='x'?'y':'x'])>1e-7)continue;
  if(square<=bestSquare){
   bestSquare=square;
   best={point:intersection,distance:Math.sqrt(square),marker:{...intersection,role:INTERSECTION_ROLE},label:INTERSECTION_ROLE,guides:[]};
  }
 }
 return best;
}

export function snapWallTranslation(wall, otherWalls, dx, dy, tolerance) {
 const frame=elementFrame(wall), shift={x:dx,y:dy};
 const sides=f=>[[0,0],[f.w,0],[f.w,f.h],[0,f.h]].map(([x,y])=>framePoint(f,x,y));
 const moved=sides(frame).map(point=>add(point,shift));
 const best=[null,null], axes=[frame.u,frame.v];
 for(const other of otherWalls){
  const target=elementFrame(other);
  if(Math.max(Math.abs(dot(frame.u,target.u)),Math.abs(dot(frame.u,target.v)))<1-1e-8)continue;
  const points=sides(target);
  const limits=axes.map(axis=>{
   const coords=points.map(point=>dot(point,axis));
   return [Math.min(...coords),Math.max(...coords)];
  });
  for(const point of moved){
   axes.forEach((axis,index)=>{
    const across=dot(point,axes[1-index]);
    const [low,high]=limits[1-index];
    const distanceAlongFace=Math.max(0,low-across,across-high);
    if(distanceAlongFace>Math.max(.65,tolerance*5))return;
    for(const fixed of limits[index]){
     const correction=fixed-dot(point,axis);
     const score=Math.abs(correction)+distanceAlongFace*.02;
     if(Math.abs(correction)<=tolerance&&(!best[index]||score<best[index].score)){
      best[index]={correction,score,point:add(point,mul(axis,correction))};
     }
    }
   });
  }
 }
 if(best.every(match=>!match))return null;
 let aligned=shift;
 const guides=[];
 best.forEach((match,index)=>{
  if(!match)return;
  const normal=axes[index], along=axes[1-index];
  aligned=add(aligned,mul(normal,match.correction));
  if(Math.abs(normal.y)<1e-8)guides.push({a:match.point,b:match.point,component:'x'});
  else if(Math.abs(normal.x)<1e-8)guides.push({a:match.point,b:match.point,component:'y'});
  else guides.push({a:add(match.point,mul(along,-15)),b:add(match.point,mul(along,15)),face:true});
 });
 return {dx:aligned.x,dy:aligned.y,guides,label:guides.length===2?'Две грани':'Грань стены'};
}
export function snapPoint(point,targets,tolerance,{alignment=true,axes=true}={}){
 let best=null;for(const target of targets.points){const distance=length(sub(point,target));if(distance<=tolerance&&(!best||distance<best.distance))best={point:{x:target.x,y:target.y},distance,marker:target,label:target.role,guides:[]};}
 const intersection=nearestIntersection(point,targets,tolerance,{axes});
 if(intersection&&(!best||intersection.distance<=best.distance+1e-8))best=intersection;
 if(best)return {...best,guides:alignment?[{a:best.point,b:point,component:'x'},{a:best.point,b:point,component:'y'}]:[]};
 for(const segment of targets.segments||[]){
  const vector=sub(segment.b,segment.a),square=dot(vector,vector);
  if(square<1e-16)continue;
  const t=lineParameter(dot(sub(point,segment.a),vector)/square,segment);
  const projected=add(segment.a,mul(vector,t)),distance=length(sub(point,projected));
  if(distance<=tolerance&&(!best||distance<best.distance))best={
   point:projected,distance,marker:{...projected,role:'Вспомогательная линия'},label:'Вспомогательная линия',
   guides:alignment?[{a:segment.a,b:segment.b,face:true}]:[]
  };
 }
 if(best)return best;
 if(axes)for(const axis of targets.lines){const along=dot(sub(point,axis.center),axis.direction);if(Math.abs(along)>axis.extent+tolerance*4)continue;const projected=add(axis.center,mul(axis.direction,along)),distance=length(sub(point,projected));if(distance<=tolerance&&(!best||distance<best.distance))best={point:projected,distance,marker:{...projected,role:'Ось симметрии'},label:'Ось симметрии',guides:[{a:add(axis.center,mul(axis.direction,-axis.extent)),b:add(axis.center,mul(axis.direction,axis.extent)),axis:true}]};}
 if(best)return best;
 const guides=[],snapped={...point};if(alignment){for(const component of ['x','y']){let target=null,gap=tolerance;for(const p of targets.points){const distance=Math.abs(point[component]-p[component]);if(distance<gap){gap=distance;target=p;}}if(target){snapped[component]=target[component];guides.push({a:{...target},b:{...snapped},component});}}}
 return {point:snapped,distance:length(sub(point,snapped)),guides,label:guides.length?'Выравнивание':'',marker:null};
}
export function snapTranslation(floor,id,dx,dy,tolerance,options={}){
 const ids=Array.isArray(id)?id:[id];
 const anchors=options.anchors??ids.flatMap(id=>{
  const item=findElement(floor,id);
  return item?elementAnchors(item.element,item.host):[];
 });
 const targets=options.targets??snapTargets(floor,ids,options.axes,options);
 let pointBest=null,guideBest=null,axisBest=null;const align={};
 for(const anchor of anchors){const moved={x:anchor.x+dx,y:anchor.y+dy},result=snapPoint(moved,targets,tolerance,options),correction=sub(result.point,moved);
  if(result.marker){
   const record={...result,correction,anchor:moved};
   if(result.label==='Ось симметрии'){
    if(!axisBest||result.distance<axisBest.distance)axisBest=record;
   }else if(result.label==='Вспомогательная линия'){
    if(!guideBest||result.distance<guideBest.distance)guideBest=record;
   }else if(!pointBest||result.distance<pointBest.distance||result.label===INTERSECTION_ROLE&&Math.abs(result.distance-pointBest.distance)<1e-8){
    pointBest=record;
   }
  }
  else for(const guide of result.guides){const key=guide.component;if(!align[key]||Math.abs(correction[key])<Math.abs(align[key].correction[key]))align[key]={guide,correction};}
 }
 const best=pointBest||guideBest||axisBest;if(best)return {dx:dx+best.correction.x,dy:dy+best.correction.y,guides:best.guides.concat(options.alignment===false?[]:[{a:best.anchor,b:best.point}]),marker:best.marker,label:best.label};
 const guides=[];for(const key of ['x','y'])if(align[key]){if(key==='x')dx+=align[key].correction.x;else dy+=align[key].correction.y;guides.push(align[key].guide);}return {dx,dy,guides,marker:null,label:guides.length?'Выравнивание':''};
}
