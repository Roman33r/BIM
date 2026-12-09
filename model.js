import {migrateElements,FURNITURE_TYPES,listElements} from './elements.js';
import {isSimplePolygon} from './transforms.js';
import {angleValue} from './annotations.js';
import {STRUCTURE_TYPES,isPileCap,isRoundStructure,syncPileCaps} from './structures.js';
import {isFastener,validateCapHoles} from './hardware.js';
import {canTiltElement,tiltFields} from './spatial.js';
import {GUIDE_STYLES} from './construction-guides.js';
import {syncPartFixings} from './assembly.js';
import {validateVisibility} from './visibility.js';
import {syncBoardMounts} from './board-mounts.js';
import {STAIR_LIMITS,STAIR_NAMES,stairOutline} from './stairs.js';
export const clone = value => structuredClone(value);
export const wallLength = wall => Math.hypot(wall.b.x-wall.a.x,wall.b.y-wall.a.y);
export const uid = prefix => `${prefix}-${globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2)}`;
export function projectPoint(point,wall){
  const dx=wall.b.x-wall.a.x,dy=wall.b.y-wall.a.y,length=wallLength(wall);
  const distance=length ? Math.max(0,Math.min(length,((point.x-wall.a.x)*dx+(point.y-wall.a.y)*dy)/length)) : 0;
  const x=wall.a.x+dx*(distance/(length||1)),y=wall.a.y+dy*(distance/(length||1));
  return {x,y,distance,offset:Math.hypot(point.x-x,point.y-y)};
}
export function polygonArea(points){return Math.abs(points.reduce((sum,p,i)=>{const q=points[(i+1)%points.length];return sum+p.x*q.y-q.x*p.y},0))/2;}
export function canPlaceOpening(wall,opening,exceptId=null){
  const length=wallLength(wall),start=opening.position-opening.width/2,end=opening.position+opening.width/2;
  const margin=.08,tolerance=1e-9;
  return opening.width>=0.3&&opening.height>=0.3&&opening.sill>=0&&opening.sill+opening.height<=wall.height+0.0001
   &&start>=margin-tolerance&&end<=length-margin+tolerance
   &&wall.openings.every(other=>other.id===exceptId||end+margin<=other.position-other.width/2+tolerance||start-margin>=other.position+other.width/2-tolerance);
}
export function openingSpan({position,width}){return [position-width/2,position+width/2];}
export const DOOR_SWINGS={
 'left-inward':'Петли слева · внутрь',
 'right-inward':'Петли справа · внутрь',
 'left-outward':'Петли слева · наружу',
 'right-outward':'Петли справа · наружу'
};
export function doorSwing(opening){
 const swing=opening.swing??'left-inward';
 return {hingeAtEnd:swing.startsWith('right'),side:swing.endsWith('inward')?1:-1};
}
export function wallSegments(wall){
  const length=wallLength(wall);let cursor=0;const result=[];
  for(const opening of [...wall.openings].sort((a,b)=>a.position-b.position)){
    const [left,right]=openingSpan(opening),start=Math.max(0,left),end=Math.min(length,right);
    if(start>cursor)result.push([cursor,start]);cursor=Math.max(cursor,end);
  }
  if(cursor<length)result.push([cursor,length]);return result;
}
export function wallBlocks(wall,height=wall.height){
 const blocks=wallSegments(wall).map(([start,end])=>({start,end,bottom:0,top:height}));
 for(const opening of wall.openings){
  const [start,end]=openingSpan(opening),lintel=opening.sill+opening.height;
  if(opening.sill>0)blocks.push({start,end,bottom:0,top:Math.min(opening.sill,height)});
  if(lintel<height)blocks.push({start,end,bottom:lintel,top:height});
 }
 return blocks;
}
function makeWall(id,a,b,openings=[],outer=false){return {id,kind:'wall',name:outer?'Наружная стена':'Внутренняя стена',a:{x:a[0],y:a[1]},b:{x:b[0],y:b[1]},thickness:outer?0.3:0.15,height:3,material:outer?'Кирпич':'Газобетон',loadBearing:outer,openings};}
const windowAt=(id,position,width=1.8)=>({id,kind:'window',name:'Окно',position,width,height:1.5,sill:0.9});
const doorAt=(id,position,width=0.9)=>({id,kind:'door',name:'Дверь',position,width,height:2.1,sill:0});
export const isFoundationFloor=floor=>floor.role==='foundation';
export const foundationFloor=project=>project.floors.find(isFoundationFloor);
export const buildingFloor=project=>project.floors.find(floor=>!isFoundationFloor(floor))??project.floors[0];
export function newFloor(name,elevation,height){
 return {id:uid('floor'),name,elevation,height,walls:[],slabs:[],rooms:[],dimensions:[],furniture:[],stairs:[],structures:[],construction:[]};
}
export function updateFloorSettings(project,floorId,settings,{shiftUpper=true}={}){
 const floor=project.floors.find(level=>level.id===floorId);
 if(!floor)throw new Error('Этаж не найден.');
 const {name,elevation,height}=settings;
 if(!Number.isFinite(height)||height<1||height>15)throw new Error('Высота этажа должна быть от 1 до 15 м.');
 if(!Number.isFinite(elevation)||elevation< -100||elevation>200)throw new Error('Отметка этажа должна быть от −100 до 200 м.');
 const delta=height-floor.height,tolerance=1e-6;
 const walls=[],slabs=[],upper=[];
 if(delta&&!isFoundationFloor(floor)){
  for(const wall of floor.walls){
   const base=wall.baseElevation??0;
   if(wall.tiltX||wall.tiltY||Math.abs(base+wall.height-floor.height)>tolerance)continue;
   const next=height-base;
   if(next<1||next>15)throw new Error(`При этой высоте этажа стена «${wall.name}» выйдет за допустимый диапазон высот.`);
   const opening=wall.openings.find(item=>item.sill+item.height>next+.0001);
   if(opening)throw new Error(`В стене «${wall.name}» проём «${opening.name}» окажется выше стены. Уменьшите проём или задайте другую высоту этажа.`);
   walls.push([wall,next]);
  }
  for(const slab of floor.slabs){
   if(!slab.tiltX&&!slab.tiltY&&Math.abs((slab.baseElevation??0)-floor.height)<=tolerance)slabs.push(slab);
  }
  if(shiftUpper)for(const level of project.floors){
   if(isFoundationFloor(level)||level.elevation<=floor.elevation+tolerance)continue;
   const next=Number((level.elevation+delta).toFixed(12));
   if(next<=elevation+tolerance||next< -100||next>200)throw new Error(`Новая отметка этажа «${level.name}» вне допустимого диапазона. Проверьте высоту и отметку пола.`);
   upper.push([level,next]);
  }
 }
 for(const [wall,next] of walls)wall.height=next;
 for(const slab of slabs)slab.baseElevation=height;
 for(const [level,next] of upper)level.elevation=next;
 Object.assign(floor,{name,elevation,height});
}
function ensureFoundationFloor(project){
 if(foundationFloor(project))return project;
 const existing=project.floors.find(floor=>floor.name.trim().toLowerCase()==='фундамент');
 if(existing)existing.role='foundation';
 else{
  const lowest=Math.min(...project.floors.map(floor=>floor.elevation));
  const elevation=Math.max(-100,Math.round((lowest-.3)*1000)/1000);
  project.floors.push({...newFloor('Фундамент',elevation,1),role:'foundation'});
 }
 return project;
}
export function createDemo(){
 const walls=[makeWall('СТ-001',[0,0],[12,0],[windowAt('ОК-001',2.1),doorAt('ДВ-001',6,1.2),windowAt('ОК-002',10.1)],true),makeWall('СТ-014',[12,0],[12,9],[windowAt('ОК-003',1.9,1.6),windowAt('ОК-004',6.7,2.4)],true),makeWall('СТ-003',[12,9],[0,9],[windowAt('ОК-005',2.2,2),doorAt('ДВ-002',6,1.8),windowAt('ОК-006',9.8,2)],true),makeWall('СТ-004',[0,9],[0,0],[windowAt('ОК-007',2.1,1.8),windowAt('ОК-008',7.2,1.6)],true),makeWall('СТ-005',[4.2,0],[4.2,3.5],[doorAt('ДВ-003',2.65)]),makeWall('СТ-006',[8,0],[8,4.5],[doorAt('ДВ-004',3.55,1)]),makeWall('СТ-007',[0,3.5],[4.2,3.5]),makeWall('СТ-008',[2.5,3.5],[2.5,5.5],[doorAt('ДВ-005',1,0.75)]),makeWall('СТ-009',[0,5.5],[4.2,5.5],[doorAt('ДВ-006',3.2,0.8)]),makeWall('СТ-010',[4.2,3.5],[4.2,5.5],[doorAt('ДВ-007',1,0.8)])];
 const floor={id:'floor-1',name:'1 этаж',elevation:0,height:3,walls,slabs:[{id:'ПЛ-001',kind:'slab',name:'Перекрытие',thickness:0.2,material:'Бетон',points:[{x:0,y:0},{x:12,y:0},{x:12,y:9},{x:0,y:9}]}],dimensions:[],rooms:[{name:'Кабинет',x:0.15,y:0.15,w:3.97,h:3.27},{name:'Холл',x:4.28,y:0.15,w:3.64,h:5.27},{name:'Кухня',x:8.08,y:0.15,w:3.77,h:4.27},{name:'Санузел',x:0.15,y:3.58,w:2.27,h:1.84},{name:'Постирочная',x:2.58,y:3.58,w:1.54,h:1.84},{name:'Гостиная',x:0.15,y:5.58,w:11.7,h:3.27}]};
 const upper=clone(floor);upper.id='floor-2';upper.name='2 этаж';upper.elevation=3;upper.rooms[0].name='Спальня';upper.rooms[2].name='Детская';upper.rooms[5].name='Спальня';upper.walls.forEach(w=>{w.id+='-2';w.openings.forEach(o=>o.id+='-2')});upper.slabs[0].id='ПЛ-002';
 return ensureFoundationFloor(migrateElements({schemaVersion:1,name:'Дом в сосновом бору',updatedAt:new Date().toISOString(),floors:[floor,upper]}));
}
export function createEmptyProject(name='Новый проект'){
 return ensureFoundationFloor({schemaVersion:1,contentVersion:2,id:uid('project'),name:name.trim()||'Новый проект',updatedAt:new Date().toISOString(),floors:[newFloor('1 этаж',0,3)]});
}
export function validateProject(value){
 const fail=()=>{throw new Error('Файл не соответствует формату проекта версии 1.');};
 const num=(n,min=-1000,max=1000)=>typeof n==='number'&&Number.isFinite(n)&&n>=min&&n<=max;
 const str=(s,max=100)=>typeof s==='string'&&s.length>0&&s.length<=max;
 const point=p=>p&&num(p.x)&&num(p.y);
 if(!value||value.schemaVersion!==1||!str(value.name)||!Array.isArray(value.floors)||!value.floors.length||value.floors.length>21)fail();
 if(value.contentVersion!==undefined&&value.contentVersion!==2)fail();
 for(const f of value.floors)if(!f||!Array.isArray(f.walls)||!Array.isArray(f.slabs)||!Array.isArray(f.rooms)||!Array.isArray(f.dimensions)||f.rooms.some(r=>!r||typeof r!=='object')||f.dimensions.some(d=>!d||typeof d!=='object'))fail();
 migrateElements(value);
 const ids=new Set();const id=s=>{if(!str(s)||ids.has(s))fail();ids.add(s)};
 if(!str(value.id))fail();
 for(const f of value.floors){
  id(f.id);if(!str(f.name)||!num(f.elevation,-100,200)||!num(f.height,1,15)||!Array.isArray(f.walls)||f.walls.length>2000||!Array.isArray(f.slabs)||f.slabs.length>200||!Array.isArray(f.rooms)||f.rooms.length>500||!Array.isArray(f.dimensions)||f.dimensions.length>1000)fail();
  for(const w of f.walls){id(w.id);if(w.kind!=='wall'||!str(w.name)||!str(w.material)||!point(w.a)||!point(w.b)||!num(wallLength(w),0.2,100)||!num(w.thickness,0.05,1.5)||!num(w.height,1,15)||!Array.isArray(w.openings)||w.openings.length>100)fail();
   for(const o of w.openings){id(o.id);if(!['door','doorway','window'].includes(o.kind)||!str(o.name)||!num(o.position,0,100)||!num(o.width,0.3,10)||!num(o.height,0.3,15)||!num(o.sill,0,15)||!canPlaceOpening(w,o,o.id)
    ||o.swing!==undefined&&!Object.hasOwn(DOOR_SWINGS,o.swing)||o.openAngle!==undefined&&!num(o.openAngle,0,90))fail();}
  }
  for(const s of f.slabs){id(s.id);if(s.kind!=='slab'||!str(s.name)||!str(s.material)||!num(s.thickness,0.05,1.5)||!Array.isArray(s.points)||s.points.length<3||s.points.length>200||!s.points.every(point)||polygonArea(s.points)<0.1||!isSimplePolygon(s.points)||!num(s.rotation??0,-360,360))fail();delete s.stairCuts;}
  for(const r of f.rooms){id(r.id);if(r.kind!=='room'||!str(r.name)||!num(r.x)||!num(r.y)||!num(r.w,0.1,100)||!num(r.h,0.1,100)||!num(r.rotation??0,-360,360))fail();}
  for(const d of f.dimensions){
   id(d.id);if(d.kind!=='dimension'||!str(d.name)||!point(d.a)||!point(d.b))fail();
   if(d.mode==='angle'){
    if(!point(d.vertex)||!num(d.radius,.05,100)
     ||Math.hypot(d.a.x-d.vertex.x,d.a.y-d.vertex.y)<.01
     ||Math.hypot(d.b.x-d.vertex.x,d.b.y-d.vertex.y)<.01||angleValue(d)<.01)fail();
   }else if(d.mode!==undefined||!num(d.offset,-100,100)||!num(wallLength(d),.01,3000))fail();
  }
  if(!Array.isArray(f.furniture)||f.furniture.length>2000)fail();
  for(const e of f.furniture){id(e.id);if(e.kind!=='furniture'||!Object.hasOwn(FURNITURE_TYPES,e.type)||!str(e.name)||!num(e.x)||!num(e.y)||!num(e.w,.05,30)||!num(e.d,.05,30)||!num(e.height,.005,15)||!num(e.rotation,-360,360))fail();}
  if(!Array.isArray(f.stairs)||f.stairs.length>200)fail();
  for(const e of f.stairs){
   const limits=STAIR_LIMITS;
   if(!e||e.kind!=='stair'||!Object.hasOwn(STAIR_NAMES,e.type)||!point(e)||!num(e.rotation,-360,360)
    ||!str(e.name)||!str(e.material)||!Number.isInteger(e.steps)||!num(e.steps,3,limits.steps)||isFoundationFloor(f))fail();
   id(e.id);
   const upper=value.floors.find(level=>level.id===e.targetFloorId);
   if(!upper||isFoundationFloor(upper)||!num(upper.elevation-f.elevation,.05,300))throw new Error('Верхний этаж лестницы должен быть выше её начального этажа.');
   e.height=upper.elevation-f.elevation;
   if(e.type==='spiral'){
    if(!num(e.diameter,limits.minDiameter,limits.maxDiameter)||!num(Math.abs(e.turn),limits.minTurn,limits.maxTurn)||typeof e.turn!=='number')fail();
   }else{
    if(!num(e.width,limits.minWidth,limits.maxWidth)||!Array.isArray(e.route)||e.route.length<2||e.route.length>limits.points||e.route.length>e.steps+1||!e.route.every(point))fail();
    if(!isSimplePolygon(stairOutline(e)))throw new Error('Марши лестницы пересекаются. Измените точки или уменьшите ширину.');
   }
  }
  if(!Array.isArray(f.structures)||f.structures.length>2000)fail();
  for(const e of f.structures){
   if(!e||typeof e!=='object'||!Object.hasOwn(STRUCTURE_TYPES,e.type))fail();
   const spec=STRUCTURE_TYPES[e.type];
   if(e.designReference!==undefined&&!str(e.designReference,160))fail();
   id(e.id);
   if(e.kind!==spec.kind||!str(e.name)||!str(e.material)||!num(e.elevation,-100,isPileCap(e)?130:100)
    ||!num(e.height,isFastener(e)?.0005:isPileCap(e)?.005:.02,isFastener(e)?2:30))fail();
   if(spec.shape==='line'){
    if(!point(e.a)||!point(e.b)||!num(wallLength(e),.05,100)||!num(e.thickness,.02,10))fail();
    if(spec.sizes.gauge!==undefined&&!num(e.gauge,.001,Math.min(e.thickness*.9,e.height*.45)))fail();
   }else if(spec.shape==='contour'){
    if(!Array.isArray(e.points)||e.points.length<3||e.points.length>200||!e.points.every(point)
     ||polygonArea(e.points)<.1||!isSimplePolygon(e.points)||!num(e.rotation??0,-360,360))fail();
   }else if(!point(e))fail();
   else if(spec.shape==='fastener'){
    if(!num(e.diameter,.001,.2)||!num(e.headDiameter,e.diameter/(e.type==='nut'?Math.cos(Math.PI/6):1)+.001,.4)||!num(e.rotation,-360,360))fail();
    if(spec.sizes.headHeight!==undefined&&!num(e.headHeight,.0005,.1))fail();
    if(spec.sizes.threadPitch!==undefined&&!num(e.threadPitch,.0005,Math.min(.02,e.height/2)))fail();
    if(spec.sizes.ringPitch!==undefined&&!num(e.ringPitch,.0005,Math.min(.02,e.height/2)))fail();
   }else if(spec.shape==='round'){
    if(!num(e.diameter,.05,e.type==='screwPile'?9.99:10))fail();
    if(e.type==='screwPile'&&(!num(e.bladeDiameter,e.diameter+.01-1e-9,10)||!num(e.bladeThickness,.002,.06)
     ||!num(e.bladePitch,.01,e.height*.7-e.bladeThickness)))fail();
   }
   else if(!num(e.w,.05,30)||!num(e.d,.05,30)||!num(e.rotation,-360,360))fail();
   if(isPileCap(e))validateCapHoles(e);
  }
  const piles=new Set(f.structures.filter(isRoundStructure).map(e=>e.id)),capped=new Set();
  for(const e of f.structures){
   if(!isPileCap(e)||e.pileId===undefined)continue;
   if(!piles.has(e.pileId)||capped.has(e.pileId))fail();
   capped.add(e.pileId);
  }
  syncPileCaps(f);
  syncBoardMounts(f);
  syncPartFixings(f);
  if(!Array.isArray(f.construction)||f.construction.length>2000)fail();
  for(const e of f.construction){
   if(!e||e.kind!=='guide'||!str(e.name))fail();
   id(e.id);
   if(e.type==='point'){if(!point(e))fail();}
   else if(e.type!=='line'||!point(e.a)||!point(e.b)||!num(wallLength(e),.01,3000)
    ||!Object.hasOwn(GUIDE_STYLES,e.style)||!Number.isInteger(e.divisions)||!num(e.divisions,1,100))fail();
  }
  validateVisibility(f);
  for(const e of listElements(f)){
   if(e.transparency!==undefined&&!num(e.transparency,0,100))fail();
   if(e.baseElevation!==undefined&&!num(e.baseElevation,-100,100))fail();
   if(e.showAxes!==undefined&&typeof e.showAxes!=='boolean')fail();
   for(const key of tiltFields)if(e[key]!==undefined&&(!canTiltElement(e)||!num(e[key],-180,180)))fail();
  }
 }
 if(value.estimatePrices!==undefined&&(!value.estimatePrices||typeof value.estimatePrices!=='object'||Array.isArray(value.estimatePrices)||Object.keys(value.estimatePrices).length>10000||Object.values(value.estimatePrices).some(v=>typeof v!=='number'||!Number.isFinite(v)||v<0||v>1e9)))throw new Error('Некорректные цены сметы.');
 ensureFoundationFloor(value);
 const foundations=value.floors.filter(isFoundationFloor).length;
 if(foundations!==1||value.floors.length-foundations>20)fail();
 return value;
}
