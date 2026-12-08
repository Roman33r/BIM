import {makeStructure,isRoundStructure} from './structures.js';
import {elementFootprint,sub,dot,length,add,mul} from './transforms.js';
import {footprintsOverlap} from './assembly.js';
import {verticalRange} from './vertical.js';

export const FOUNDATION_STANDARD={
 label:'СП 352.1325800.2017 с изменениями № 1 и 2',
 url:'https://protect.gost.ru/sp/details/9ba00c2e-9025-40c5-ae4d-b379cea8959d'
};
const EPS=1e-7;
const cross=(a,b)=>a.x*b.y-a.y*b.x;
const mm=value=>Math.round(value*1000);

export function foundationClearances(wallBottom,grade,finishBottom=null){
 const wallClearance=wallBottom-grade;
 const finishClearance=finishBottom===null?null:finishBottom-grade;
 if(wallClearance<.15-EPS)throw new Error(`П. 11.2.3: низ каркасных стен на ${mm(wallClearance)} мм выше земли. Требуется минимум 150 мм.`);
 if(finishClearance!==null&&finishClearance<.25-EPS)throw new Error(`П. 11.2.3: низ отделки на ${mm(finishClearance)} мм выше земли. Требуется минимум 250 мм.`);
 return {wallClearance,finishClearance};
}

function number(value,min,max,label){
 if(!Number.isFinite(value)||value<min-EPS||value>max+EPS)throw new Error(`${label}: допустимый диапазон ${mm(min)}–${mm(max)} мм.`);
 return value;
}

function sourceAxes(floor,settings){
 if(settings.source==='rectangle'){
  const {x,y,width,depth}=settings.rectangle;
  number(width,.05,100,'Ширина по осям');number(depth,.05,100,'Длина по осям');
  number(x,-1000,1000-width,'Начало X');number(y,-1000,1000-depth,'Начало Y');
  const points=[{x,y},{x:x+width,y},{x:x+width,y:y+depth},{x,y:y+depth}];
  return points.map((a,i)=>({a,b:points[(i+1)%points.length]}));
 }
 const ids=new Set(settings.wallIds||[]);
 const walls=floor.walls.filter(wall=>settings.source==='selected'?ids.has(wall.id):wall.loadBearing);
 if(!walls.length)throw new Error('Выберите стены, отметьте несущие стены или задайте прямоугольник.');
 if(walls.some(wall=>wall.tiltX||wall.tiltY))throw new Error('Автоматическая обвязка строится по осям вертикальных стен.');
 return walls;
}

function layoutAxes(axes){
 const spans=axes.map(({a,b})=>({a,b,vector:sub(b,a),nodes:[0,1],cuts:[0,1]}));
 for(let i=0;i<spans.length;i++)for(let j=i+1;j<spans.length;j++){
  const a=spans[i],b=spans[j],between=sub(b.a,a.a),det=cross(a.vector,b.vector);
  if(Math.abs(det)<=EPS*length(a.vector)*length(b.vector)){
   if(Math.abs(cross(between,a.vector))>EPS*length(a.vector))continue;
   const parameters=[b.a,b.b].map(p=>dot(sub(p,a.a),a.vector)/dot(a.vector,a.vector));
   if(Math.min(1,Math.max(...parameters))-Math.max(0,Math.min(...parameters))>EPS)throw new Error('Две оси лежат друг на друге. Уберите перекрывающиеся участки.');
   continue;
  }
  const t=cross(between,b.vector)/det,u=cross(between,a.vector)/det;
  if(Math.min(t,u)<-EPS||Math.max(t,u)>1+EPS)continue;
  if(Math.abs(dot(a.vector,b.vector))>EPS*length(a.vector)*length(b.vector))throw new Error('Для косых стыков задайте обвязку вручную. Генератор поддерживает прямые углы.');
  const inside=value=>value>EPS&&value<1-EPS;
  if(inside(t))a.nodes.push(t);
  if(inside(u))b.nodes.push(u);
  if(inside(t)&&inside(u))b.cuts.push(u);
 }
 return spans;
}

function pointsAlong(span,parameters){
 return [...parameters].sort((a,b)=>a-b).filter((t,i,all)=>!i||t-all[i-1]>EPS).map(t=>add(span.a,mul(span.vector,t)));
}

function stripSegments(spans,width){
 const segments=spans.flatMap(span=>{
  const points=pointsAlong(span,span.cuts);
  return points.slice(1).map((b,i)=>{
   const a=points[i],vector=sub(b,a),distance=length(vector);
   return {a,b,distance,direction:mul(vector,1/distance)};
  });
 });
 // Let a continuous run pass through the joint and end the other run at its face.
 return segments.map((segment,index)=>{
  const shiftAt=point=>{
   const parallel=[],perpendicular=[];
   segments.forEach((neighbor,i)=>{
    if(index===i)return;
    const delta=sub(point,neighbor.a),along=dot(delta,neighbor.direction);
    if(along<-EPS||along>neighbor.distance+EPS||Math.abs(cross(delta,neighbor.direction))>EPS)return;
    if(Math.abs(dot(segment.direction,neighbor.direction))>1-EPS)parallel.push(i);
    else perpendicular.push({i,containsPoint:along>EPS&&along<neighbor.distance-EPS});
   });
   if(!perpendicular.length)return 0;
   if(perpendicular.some(n=>n.containsPoint))return width/2;
   const crossRunsThrough=perpendicular.length>1;
   if(parallel.length&&crossRunsThrough)return Math.min(index,...parallel)<Math.min(...perpendicular.map(n=>n.i))?0:width/2;
   if(parallel.length)return 0;
   if(crossRunsThrough)return width/2;
   return index<perpendicular[0].i?-width/2:width/2;
  };
  const start=shiftAt(segment.a),end=shiftAt(segment.b);
  if(segment.distance-start-end<.05-EPS)throw new Error('Лента слишком широкая для одного из участков между стыками. Уточните узел в проекте.');
  return [add(segment.a,mul(segment.direction,start)),add(segment.b,mul(segment.direction,-end))];
 });
}

function supportsAlong(spans,minSpacing,maxSpacing,limit){
 const centers=[];
 const addCenter=point=>{
  if(centers.some(center=>length(sub(center,point))<=EPS))return;
  if(centers.length>=limit)throw new Error('Схема превышает вместимость этажа. Уменьшите область или проверьте шаг.');
  if(centers.some(center=>length(sub(center,point))<minSpacing-EPS))throw new Error('Между некоторыми осями свай меньше заданного минимального расстояния. Проверьте узлы и шаг.');
  centers.push(point);
 };
 let maxSpan=0;
 for(const span of spans){
  const nodes=pointsAlong(span,span.nodes);
  addCenter(nodes[0]);
  for(let i=1;i<nodes.length;i++){
   const delta=sub(nodes[i],nodes[i-1]),distance=length(delta);
   const count=Math.max(1,Math.ceil((distance-EPS)/maxSpacing));
   if(distance/count<minSpacing-EPS)throw new Error('На одном из участков нельзя выдержать одновременно минимальный и максимальный шаг свай.');
   if(count>limit)throw new Error('Для выбранного шага требуется слишком много свай.');
   maxSpan=Math.max(maxSpan,distance/count);
   for(let j=1;j<=count;j++)addCenter(add(nodes[i-1],mul(delta,j/count)));
  }
 }
 return {centers,maxSpan};
}

export function foundationLayout(floor,settings,makeId,target=floor){
 const {type,grade,bearingTop,facade,finishBottom,reference}=settings;
 if(!['screwPile','pile','strip'].includes(type))throw new Error('Выберите тип фундамента.');
 if(!['bearing','selected','rectangle'].includes(settings.source))throw new Error('Выберите источник осей.');
 if(!settings.inScope||!Number.isInteger(settings.storeys)||settings.storeys<1||settings.storeys>3)throw new Error('Режим предназначен для отдельно стоящего одноквартирного дома с деревянным каркасом до трёх этажей.');
 if(typeof reference!=='string'||!reference.trim()||reference.trim().length>160||!settings.timber)throw new Error('Укажите расчёт или рабочий проект и подтвердите данные о древесине.');
 if(!['other','wood'].includes(facade))throw new Error('Укажите вид отделки для проверки отметок.');
 number(grade,-100,100,'Планировочная отметка земли');
 number(bearingTop,-100,100,'Отметка опирания обвязки');
 const rimWidth=number(settings.rimWidth,.02,10,'Ширина обвязки');
 const rimHeight=number(settings.rimHeight,.02,30,'Высота обвязки');
 const rimTop=number(bearingTop+rimHeight,-100,100,'Отметка верха обвязки');
 const axes=sourceAxes(floor,settings);
 const wallBottom=settings.source==='rectangle'?number(settings.wallBottom,-100,100,'Отметка низа каркасных стен')
  :Math.min(...axes.map(wall=>wall.baseElevation??0));
 const {wallClearance,finishClearance}=foundationClearances(wallBottom,grade,facade==='wood'?number(finishBottom,-100,100,'Отметка низа отделки'):null);
 if(rimTop>wallBottom+EPS)throw new Error('Верх обвязки выше низа каркасных стен. Уточните отметку опирания и высоту обвязки.');
 return {...buildFoundation(floor,target,makeId,settings,{axes,bearingTop,rimTop,rimWidth,rimHeight,grade,reference:reference.trim()}),wallClearance,finishClearance};
}

export function bearingWallFoundationLayout(floor,settings,makeId,target=floor){
 if(!['screwPile','pile'].includes(settings.type))throw new Error('Выберите тип свай.');
 if(!['rim','beam'].includes(settings.member))throw new Error('Выберите тип обвязки.');
 if(!floor.walls.some(wall=>wall.loadBearing))throw new Error('На первом этаже отметьте стены как несущие в их свойствах.');
 const axes=sourceAxes(floor,{source:'bearing'});
 const rimTop=axes[0].baseElevation??0;
 if(axes.some(wall=>Math.abs((wall.baseElevation??0)-rimTop)>EPS))throw new Error('Для общей обвязки отметки низа несущих стен должны совпадать.');
 const rimWidth=number(settings.rimWidth,.02,10,'Ширина обвязки');
 const rimHeight=number(settings.rimHeight,.02,30,'Высота обвязки');
 return buildFoundation(floor,target,makeId,settings,{axes,bearingTop:rimTop-rimHeight,rimTop,rimWidth,rimHeight});
}

function buildFoundation(floor,target,makeId,settings,{axes,bearingTop,rimTop,rimWidth,rimHeight,grade,reference}){
 const {type}=settings,spans=layoutAxes(axes),simple=grade===undefined;
 const elements=[],offset=floor.elevation-target.elevation;
 const create=(kind,points,properties)=>{
  const element={...makeStructure(kind,makeId(kind),points),...properties,elevation:properties.elevation+offset};
  if(reference)element.designReference=reference;
  elements.push(element);
  return element;
 };
 let maxSpan=null;
 if(type==='strip'){
  const height=number(settings.foundationHeight,.02,30,'Высота ленты');
  const thickness=number(settings.stripWidth,.02,10,'Ширина ленты');
  if(bearingTop-height>=grade-EPS)throw new Error('Подошва ленты должна быть ниже указанной отметки земли. Проверьте проектные размеры.');
  for(const points of stripSegments(spans,thickness))create('strip',points,{height,thickness,elevation:bearingTop});
 }else{
  const height=number(settings.foundationHeight,.02,30,'Длина сваи');
  const diameter=number(settings.diameter,.05,type==='screwPile'?9.99:10,'Диаметр ствола');
  const cap=(simple?settings.withCaps:type==='screwPile')?{
   w:number(settings.capWidth,.05,30,'Ширина оголовка'),d:number(settings.capDepth,.05,30,'Длина оголовка'),
   height:number(settings.capHeight,.005,30,'Толщина оголовка'),holeCount:simple?settings.holeCount:0,
   ...(simple&&settings.holeCount?{holeDiameter:settings.holeDiameter,holeInset:settings.holeInset}:{})
  }:null;
  const pileTop=number(bearingTop-(cap?.height??0),-100,100,'Отметка верха сваи');
  if(!simple&&pileTop-height>=grade-EPS)throw new Error('Низ сваи должен быть ниже указанной отметки земли. Проверьте проектную длину.');
  const blade=type==='screwPile'?{
   bladeDiameter:number(settings.bladeDiameter,diameter+.01,10,'Диаметр лопасти'),
   bladeThickness:number(settings.bladeThickness,.002,.06,'Толщина лопасти'),
   bladePitch:number(settings.bladePitch,.01,height*.7-settings.bladeThickness,'Шаг витка лопасти')
  }:{};
  const pileWidth=blade.bladeDiameter??diameter;
  const min=simple?pileWidth:number(settings.minSpacing,pileWidth,100,'Минимальный шаг свай');
  const max=number(settings.maxSpacing,min,100,'Максимальный шаг свай');
  const limit=Math.floor((2000-target.structures.length-spans.length)/(cap?2:1));
  const supports=supportsAlong(spans,min,max,limit);maxSpan=supports.maxSpan;
  if(cap&&supports.centers.some((a,i,centers)=>centers.some((b,j)=>j>i&&Math.abs(a.x-b.x)<cap.w-EPS&&Math.abs(a.y-b.y)<cap.d-EPS)))throw new Error('При заданных размерах соседние оголовки пересекаются. Сверьте габариты и шаг с проектом.');
  for(const center of supports.centers){
   const pile=create(type,[center],{height,diameter,...blade,elevation:pileTop});
   if(cap)create('pileCap',[center],{...cap,elevation:bearingTop,pileId:pile.id});
  }
 }
 const member=simple?settings.member:'rim',rimProperties={height:rimHeight,thickness:rimWidth,elevation:rimTop};
 if(member==='beam')for(const points of stripSegments(spans,rimWidth))create(member,points,rimProperties);
 else for(const span of spans){
  const vertices=pointsAlong(span,span.cuts);
  for(let i=1;i<vertices.length;i++){
   if(length(sub(vertices[i],vertices[i-1]))<.05-EPS)throw new Error('Слишком короткий участок обвязки в зоне пересечения осей.');
   create(member,[vertices[i-1],vertices[i]],rimProperties);
  }
 }
 if(target.structures.length+elements.length>2000)throw new Error('Схема превышает вместимость этажа.');
 const existing=(target===floor?[target]:[target,floor]).flatMap(level=>
  level.structures.filter(e=>e.kind==='foundation'||e.kind==='framing').map(e=>({
   range:verticalRange(e).map(z=>z+(level.elevation-target.elevation)),outline:elementFootprint(e)
  })));
 for(const element of elements){
  const [low,high]=verticalRange(element),outline=elementFootprint(element);
  if(existing.some(({range,outline:other})=>low<range[1]-EPS&&high>range[0]+EPS&&footprintsOverlap(outline,other)))throw new Error('Схема пересекается с существующим фундаментом или каркасом. Проверьте элементы на рабочем этаже.');
 }
 return {elements,maxSpan,axes:axes.length,
  piles:elements.filter(isRoundStructure).length,caps:elements.filter(e=>e.type==='pileCap').length,
  strips:elements.filter(e=>e.type==='strip').length,beams:elements.filter(e=>e.type===member).length};
}
