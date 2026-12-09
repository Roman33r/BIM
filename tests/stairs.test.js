import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import {componentGeometries} from '../assembly.js';
import {createEmptyProject,buildingFloor,newFloor,validateProject,polygonArea} from '../model.js';
import {translateElement} from '../elements.js';
import {rotateElement} from '../transforms.js';
import {makeStair,stairGeometry} from '../stairs.js';
import {slabRegions,withStairOpenings} from '../stair-openings.js';
import {renderPlan,exportSVG} from '../plan.js';
import {renderOrthographic} from '../views.js';

const point=(x,y)=>({x,y});
const near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-6,`${actual} ≠ ${expected}`);
const plate=id=>({id,kind:'slab',name:'Перекрытие',material:'Бетон',thickness:.2,points:[point(0,0),point(10,0),point(10,10),point(0,10)]});
function fixture(){
 const project=createEmptyProject(),low=buildingFloor(project),middle=newFloor('2 этаж',3,3),high=newFloor('3 этаж',6,3),roof=newFloor('Крыша',9,3);
 project.floors.push(middle,high,roof);
 for(const [i,level] of [low,middle,high,roof].entries())level.slabs.push(plate(`plate-${i}`));
 return {project,low,middle,high,roof};
}

test('multi-point stairs place level landings between flights and reach the selected floor',()=>{
 const {project,low,high}=fixture();
 const stair=makeStair('angled','angled',[point(1,1),point(4,1),point(4,4),point(7,4)],
  {width:1,steps:24,height:2,targetFloorId:high.id});
 low.stairs.push(stair);
 validateProject(project);
 const {treads}=stairGeometry(stair);
 assert.equal(treads.filter(t=>t.landing).length,2);
 assert.equal(treads.length,26);
 near(treads.at(-1).top,6);
 for(const [i,t] of treads.entries())if(t.landing)near(t.top,treads[i-1].top);
 near(treads.reduce((area,tread)=>area+polygonArea(tread.points),0),polygonArea(stairGeometry(stair).outline));
 const plan=renderPlan(low).content;
 assert.match(plan,/data-stair-type="angled"/);
 high.elevation=6.4;
 assert.equal(validateProject(JSON.parse(JSON.stringify(project))).floors.find(f=>f.id===low.id).stairs[0].height,6.4);
 stair.route[1]=point(.1,0);
 assert.throws(()=>validateProject(project),/Удлините марши/);
});

test('stair openings cut crossing slabs and move or disappear without mutating the slab',()=>{
 const {project,low,middle,high,roof}=fixture(),floors=project.floors;
 low.stairs.push(makeStair('angled','angled',[point(1,1),point(5,1),point(5,4)],
  {width:1,steps:21,height:6,targetFloorId:high.id}));
 validateProject(project);
 const before=JSON.stringify(middle.slabs[0]);
 assert.strictEqual(withStairOpenings(low,floors),low);
 assert.strictEqual(withStairOpenings(roof,floors),roof);
 const cut=level=>withStairOpenings(level,floors).slabs[0];
 assert.equal(slabRegions(cut(middle))[0].length,2);
 assert.equal(slabRegions(cut(high))[0].length,2);
 const first=cut(middle).stairCuts[0][0];
 translateElement(low,'angled',2,3);
 near(cut(middle).stairCuts[0][0].x,first.x+2);
 near(cut(middle).stairCuts[0][0].y,first.y+3);
 rotateElement(low,'angled',90);
 assert.notDeepEqual(cut(middle).stairCuts[0][0],point(first.x+2,first.y+3));
 assert.match(exportSVG(withStairOpenings(middle,floors)),/data-stair-cutout="" fill-rule="evenodd"/);
 assert.match(renderOrthographic([withStairOpenings(high,floors)],'bottom'),/data-stair-cutout=""/);
 assert.equal(JSON.stringify(middle.slabs[0]),before);
 low.stairs=[];
 assert.strictEqual(withStairOpenings(high,floors),high);
});

test('spiral handedness mirrors the treads and yields a real hole in the slab mesh',()=>{
 const {project,low,middle}=fixture();
 const make=turn=>makeStair('spiral','spiral',[point(5,5),point(6,5)],{diameter:2,turn,steps:15,height:3,targetFloorId:middle.id});
 const stair=make(270);
 low.stairs.push(stair);
 validateProject(project);
 near(stairGeometry(stair).treads.at(-1).top,3);
 near(stairGeometry(stair).treads[1].points[2].y+stairGeometry(make(-270)).treads[1].points[2].y,10);
 const slab=withStairOpenings(middle,project.floors).slabs[0];
 const [solid]=componentGeometries(THREE,slab,middle.structures);
 solid.geometry.rotateX(Math.PI/2);
 const mesh=new THREE.Mesh(solid.geometry,new THREE.MeshBasicMaterial({side:THREE.DoubleSide}));
 const cast=(x,z)=>new THREE.Raycaster(new THREE.Vector3(x,1,z),new THREE.Vector3(0,-1,0)).intersectObject(mesh);
 assert.equal(cast(5,5).length,0);
 assert.ok(cast(5,7).length>0);
 stair.x=0;
 assert.equal(slabRegions(withStairOpenings(middle,project.floors).slabs[0])[0].length,1);
});

test('overlapping stair openings subtract their union and retain a neighboring mounting bore',()=>{
 const {project,low,middle}=fixture();
 for(const x of [4,5])low.stairs.push(makeStair('spiral',`stair-${x}`,[point(x,5),point(x+1,5)],
  {diameter:2,turn:360,steps:16,height:3,targetFloorId:middle.id}));
 validateProject(project);
 const slab=withStairOpenings(middle,project.floors).slabs[0];
 assert.equal(slabRegions(slab)[0].length,2);
 assert.equal(slabRegions(slab,[{x:8,y:5,radius:.05}])[0].length,3);
});
