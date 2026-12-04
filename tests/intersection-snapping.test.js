import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createEmptyProject} from '../model.js';
import {makeStructure} from '../structures.js';
import {INTERSECTION_ROLE,snapPoint,snapTargets,snapTranslation} from '../snapping.js';
import {viewSnapTargets} from '../view-snapping.js';

const guide=(id,a,b)=>({id,kind:'guide',type:'line',style:'dashed',name:id,a,b,divisions:1});
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);

test('drawing and dragging snap to a real off-center crossing of two guides',()=>{
 const floor=createEmptyProject().floors[0];
 floor.construction.push(guide('horizontal',{x:0,y:1},{x:6,y:1}),guide('vertical',{x:2,y:0},{x:2,y:5}));
 const moving=makeStructure('pile','moving',[{x:-1,y:-1}]);
 floor.structures.push(moving);
 const targets=snapTargets(floor,moving.id,false);
 const result=snapPoint({x:2.03,y:1.04},targets,.1,{axes:false});
 assert.equal(result.label,INTERSECTION_ROLE);
 assert.deepEqual(result.point,{x:2,y:1});
 const drag=snapTranslation(floor,moving.id,3.03,2.04,.1,{axes:false,targets});
 assert.equal(drag.label,INTERSECTION_ROLE);
 near(drag.dx,3);near(drag.dy,2);
 assert.notEqual(snapPoint({x:2.03,y:1.04},snapTargets(floor,'vertical',false),.1).label,INTERSECTION_ROLE);
 floor.construction[1].hidden=true;
 assert.notEqual(snapPoint({x:2.03,y:1.04},snapTargets(floor,null,false),.1).label,INTERSECTION_ROLE);
});

test('overlapping or merely extended segments do not create an intersection',()=>{
 const targets={points:[],lines:[],segments:[guide('a',{x:0,y:0},{x:4,y:0})]};
 for(const b of [guide('b',{x:1,y:0},{x:3,y:0}),guide('b',{x:2,y:.02},{x:2,y:2})]){
  assert.notEqual(snapPoint({x:2,y:.01},{...targets,segments:[...targets.segments,b]},.1).label,INTERSECTION_ROLE);
 }
});

test('guide and edge crossings survive a mirrored view and axes obey the axes switch',()=>{
 const floor=createEmptyProject().floors[0];
 const beam=makeStructure('beam','beam',[{x:0,y:0},{x:5,y:0}]);
 beam.thickness=.4;floor.structures.push(beam);
 floor.construction.push(guide('guide',{x:2,y:-1},{x:2,y:3}));
 const bottom=snapPoint({x:2.01,y:-.19},viewSnapTargets(floor,'bottom',[],{axes:false}),.05,{axes:false});
 assert.equal(bottom.label,INTERSECTION_ROLE);
 near(bottom.point.x,2);near(bottom.point.y,-.2);
 const source=snapTargets(floor,null,true);
 assert.equal(snapPoint({x:2.01,y:.01},source,.05).label,INTERSECTION_ROLE);
 assert.notEqual(snapPoint({x:2.01,y:.01},source,.05,{axes:false}).label,INTERSECTION_ROLE);
});

test('side projections snap to crossing edges across different elements',()=>{
 const floor=createEmptyProject().floors[0];
 const a=makeStructure('beam','a',[{x:0,y:0},{x:5,y:0}]);a.elevation=1;a.height=.1;
 const b=makeStructure('beam','b',[{x:2,y:2},{x:3,y:2}]);b.elevation=1.2;b.height=.5;
 floor.structures.push(a,b);
 const result=snapPoint({x:2.01,y:-1.01},viewSnapTargets(floor,'front',[],{axes:false}),.05,{axes:false});
 assert.equal(result.label,INTERSECTION_ROLE);
 near(result.point.x,2);near(result.point.y,-1);
});
