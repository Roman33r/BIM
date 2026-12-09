import test from 'node:test';
import assert from 'node:assert/strict';
import {buildingFloor,clone,createDemo,foundationFloor,newFloor,updateFloorSettings,validateProject} from '../model.js';
import {makeStair} from '../stairs.js';
import {slabRegions,withStairOpenings} from '../stair-openings.js';

test('updating the story resizes full-height geometry and moves upper levels with their stairs',()=>{
 const project=createDemo(),floor=buildingFloor(project),upper=project.floors[1],foundation=foundationFloor(project);
 const top=newFloor('3 этаж',6.25,2.7),basement=newFloor('Подвал',-2.7,2.7);
 project.floors.push(top,basement);
 const wall=floor.walls[0],custom=floor.walls[1],raised=floor.walls[2],opening=clone(wall.openings[0]);
 custom.height=2.7;
 raised.baseElevation=.2;raised.height=2.8;
 floor.slabs.push({...clone(floor.slabs[0]),id:'ceiling',baseElevation:3});
 const stair=makeStair('spiral','story-stair',[{x:3,y:3},{x:4,y:3}],{steps:17,diameter:1.8,turn:270,height:3,targetFloorId:upper.id});
 floor.stairs.push(stair);
 const change={name:floor.name,elevation:floor.elevation,height:3.6};
 updateFloorSettings(project,floor.id,change);
 validateProject(project);
 assert.equal(floor.height,3.6);
 assert.equal(wall.height,3.6);
 assert.equal(custom.height,2.7);
 assert.equal(raised.baseElevation+raised.height,3.6);
 assert.deepEqual(wall.openings[0],opening);
 assert.equal(floor.slabs.find(s=>s.id==='ceiling').baseElevation,3.6);
 assert.equal(floor.slabs[0].baseElevation??0,0);
 assert.equal(upper.elevation,3.6);
 assert.equal(top.elevation,6.85);
 assert.equal(basement.elevation,-2.7);
 assert.equal(foundation.elevation,-.3);
 assert.equal(stair.height,3.6);
 assert.equal(slabRegions(withStairOpenings(upper,project.floors).slabs[0])[0].length,2);
});

test('floor height can be lowered independently and cannot remove a hosted opening',()=>{
 const project=createDemo(),floor=buildingFloor(project),upper=project.floors[1];
 const settings={name:floor.name,elevation:floor.elevation,height:2.6};
 updateFloorSettings(project,floor.id,settings,{shiftUpper:false});
 assert.equal(upper.elevation,3);
 assert.ok(floor.walls.every(wall=>wall.height===2.6));
 validateProject(project);
 const before=clone(project);
 assert.throws(()=>updateFloorSettings(project,floor.id,{...settings,height:1.8}),/проём.*выше стены/);
 assert.deepEqual(project,before);
});
