import test from 'node:test';
import assert from 'node:assert/strict';
import {bearingWallFoundationLayout,foundationLayout} from '../foundation-layout.js';
import {buildingFloor,createEmptyProject,foundationFloor,validateProject} from '../model.js';
import {verticalRange} from '../vertical.js';
import {elementFootprint} from '../transforms.js';
import {footprintsOverlap} from '../assembly.js';

const point=(x,y)=>({x,y});
const projectSettings={
 type:'screwPile',source:'rectangle',rectangle:{x:0,y:0,width:6,depth:4},
 grade:-.35,bearingTop:-.2,rimWidth:.15,rimHeight:.2,wallBottom:0,facade:'wood',finishBottom:-.1,
 foundationHeight:2.5,diameter:.108,bladeDiameter:.3,bladeThickness:.006,bladePitch:.1,
 capWidth:.25,capDepth:.25,capHeight:.02,minSpacing:.8,maxSpacing:2,
 storeys:1,inScope:true,timber:true,reference:'Ф-1'
};
const wall=(id,a,b)=>({id,kind:'wall',name:'Каркасная стена',a,b,thickness:.15,height:3,material:'Дерево',loadBearing:true,openings:[]});
function layout(floor,overrides={}){
 let id=0;
 return foundationLayout(floor,{...projectSettings,...overrides},type=>`${type}-${++id}`);
}

test('lays out screw piles on perimeter axes with linked caps and supported rim beams',()=>{
 const project=createEmptyProject(),floor=project.floors[0];
 const result=layout(floor);
 assert.deepEqual([result.piles,result.caps,result.beams,result.maxSpan],[10,10,4,2]);
 const piles=result.elements.filter(e=>e.type==='screwPile');
 assert.equal(new Set(piles.map(e=>`${e.x},${e.y}`)).size,10);
 for(const cap of result.elements.filter(e=>e.type==='pileCap')){
  const pile=piles.find(p=>p.id===cap.pileId);
  assert.ok(pile);
  assert.deepEqual([cap.x,cap.y],[pile.x,pile.y]);
  assert.equal(verticalRange(cap)[0],pile.elevation);
  assert.equal(cap.elevation,projectSettings.bearingTop);
 }
 for(const beam of result.elements.filter(e=>e.type==='rim')){
  assert.deepEqual(verticalRange(beam),[-.2,0]);
 }
 floor.structures.push(...result.elements);
 const saved=JSON.parse(JSON.stringify(project));
 validateProject(saved);
 assert.ok(saved.floors[0].structures.every(e=>e.designReference==='Ф-1'));
 assert.throws(()=>layout(floor),/пересекается с существующим/);
});

test('lays out strip footing under the rim without adding piles',()=>{
 const project=createEmptyProject(),floor=project.floors[0];
 const result=layout(floor,{type:'strip',foundationHeight:.6,stripWidth:.45,facade:'other'});
 assert.deepEqual([result.strips,result.beams,result.piles,result.caps,result.finishClearance],[4,4,0,0,null]);
 const strips=result.elements.filter(e=>e.type==='strip');
 for(const [i,strip] of strips.entries()){
  assert.deepEqual(verticalRange(strip),[-.8,-.2]);
  assert.equal(strip.thickness,.45);
  assert.ok(strips.slice(i+1).every(other=>!footprintsOverlap(elementFootprint(strip),elementFootprint(other))));
 }
 assert.deepEqual(strips[0].a,point(-.225,0));
 assert.deepEqual(strips[0].b,point(6.225,0));
 floor.structures.push(...result.elements);
 validateProject(project);
});

test('uses first-floor wall axes and writes project elevations in the foundation datum',()=>{
 const project=createEmptyProject(),floor=buildingFloor(project),target=foundationFloor(project);
 floor.elevation=1.2;target.elevation=-.8;
 floor.walls.push(wall('bearing-wall',point(0,0),point(4,0)));
 let id=0;
 const generate=()=>foundationLayout(floor,{...projectSettings,source:'bearing'},type=>`${type}-${++id}`,target);
 const result=generate();
 assert.equal(result.wallClearance,.35);
 assert.equal(result.piles,3);
 assert.ok(result.elements.filter(e=>e.type==='rim').every(beam=>Math.abs(beam.elevation+target.elevation-floor.elevation)<1e-8));
 target.structures.push(...result.elements);
 validateProject(project);
 assert.equal(floor.structures.length,0);
 assert.throws(generate,/пересекается с существующим/);
});

test('includes interior bearing axes and creates one concrete pile at a four-way crossing',()=>{
 const project=createEmptyProject(),floor=project.floors[0];
 floor.walls.push(wall('wall-a',point(-3,0),point(3,0)),wall('wall-b',point(0,-2),point(0,2)));
 floor.walls.push({...wall('wall-c',point(5,0),point(5,5)),loadBearing:false});
 const result=layout(floor,{type:'pile',source:'bearing'});
 assert.deepEqual([result.axes,result.piles,result.caps,result.beams],[2,7,0,3]);
 assert.equal(result.elements.filter(e=>e.type==='pile'&&e.x===0&&e.y===0).length,1);
 assert.ok(result.elements.filter(e=>e.type==='pile').every(e=>e.elevation===-.2));
 const stripResult=layout(floor,{type:'strip',source:'bearing',foundationHeight:.6,stripWidth:.45});
 const strips=stripResult.elements.filter(e=>e.type==='strip');
 assert.equal(strips.length,3);
 assert.deepEqual(strips[1].b,point(0,-.225));
 assert.deepEqual(strips[2].a,point(0,.225));
 floor.structures.push(...result.elements);
 validateProject(project);
 assert.throws(()=>layout({...floor,structures:[]},{source:'selected',wallIds:['wall-b'],grade:-.149}),/минимум 150 мм/);
});

test('rejects inadequate ground clearance, incompatible spacing and missing design inputs',()=>{
 const floor=createEmptyProject().floors[0];
 assert.throws(()=>layout(floor,{grade:-.149}),/минимум 150 мм/);
 assert.throws(()=>layout(floor,{finishBottom:-.101}),/минимум 250 мм/);
 assert.doesNotThrow(()=>layout(floor,{grade:-.15,finishBottom:.1}));
 assert.throws(()=>layout(floor,{bearingTop:-.19}),/Верх обвязки выше/);
 assert.throws(()=>layout(floor,{minSpacing:1.9,maxSpacing:1.99}),/минимальный и максимальный шаг/);
 assert.throws(()=>layout(floor,{capWidth:2.1}),/оголовки пересекаются/);
 assert.throws(()=>layout(floor,{storeys:4}),/до трёх этажей/);
 assert.throws(()=>layout(floor,{reference:' '}),/Укажите расчёт/);
});

test('quick layout uses the wall base and creates linked caps without ground inputs',()=>{
 const project=createEmptyProject(),floor=buildingFloor(project),target=foundationFloor(project);
 floor.elevation=1;target.elevation=-1;
 floor.walls.push({...wall('bearing',point(0,0),point(4,0)),baseElevation:.4},
  {...wall('partition',point(0,1),point(4,1)),loadBearing:false});
 const settings={type:'screwPile',member:'rim',withCaps:true,maxSpacing:1.5,foundationHeight:2,
  diameter:.108,bladeDiameter:.3,bladeThickness:.006,bladePitch:.1,
  capWidth:.25,capDepth:.26,capHeight:.02,holeCount:4,holeDiameter:.012,holeInset:.04,rimWidth:.16,rimHeight:.21};
 let next=0;
 const create=overrides=>bearingWallFoundationLayout(floor,{...settings,...overrides},type=>`${type}-${++next}`,target);
 const result=create({});
 assert.deepEqual([result.axes,result.piles,result.caps,result.beams],[1,4,4,1]);
 assert.ok(result.maxSpan<=1.5);
 const rim=result.elements.find(e=>e.type==='rim');
 assert.equal(rim.elevation+target.elevation,floor.elevation+.4);
 for(const cap of result.elements.filter(e=>e.type==='pileCap')){
  assert.equal(cap.holeDiameter,.012);
  assert.equal(cap.d,.26);
  assert.equal(cap.elevation,verticalRange(rim)[0]);
  assert.equal(verticalRange(cap)[0],result.elements.find(e=>e.id===cap.pileId).elevation);
 }
 const concrete=create({type:'pile',member:'beam',withCaps:false,diameter:.3});
 assert.equal(concrete.caps,0);
 assert.ok(concrete.elements.every(e=>e.type==='beam'||e.type==='pile'));
 target.structures.push(...result.elements);
 validateProject(project);
 assert.throws(()=>create({}),/пересекается с существующим/);
});
