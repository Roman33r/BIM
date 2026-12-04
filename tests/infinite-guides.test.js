import {test} from 'node:test';
import assert from 'node:assert/strict';
import {clipInfiniteLine} from '../construction-guides.js';
import {createEmptyProject,validateProject} from '../model.js';
import {planBounds,renderPlan} from '../plan.js';
import {selectInPlan} from '../selection.js';
import {snapPoint,snapTargets,INTERSECTION_ROLE} from '../snapping.js';
import {renderOrthographic} from '../views.js';
import {viewSnapTargets} from '../view-snapping.js';

const guide=(id,a,b,style='infinite')=>({id,kind:'guide',type:'line',style,name:id,a,b,divisions:1});

test('a straight guide spans a distant viewport and camera fitting uses only its defining points',()=>{
 const project=createEmptyProject(),floor=project.floors[0];
 const line=guide('line',{x:0,y:1},{x:1,y:1});floor.construction.push(line);
 const bounds={x:90,y:0,w:8,h:4};
 assert.deepEqual(clipInfiniteLine(line.a,line.b,bounds),[{x:90,y:1},{x:98,y:1}]);
 assert.deepEqual(clipInfiniteLine(line.a,line.b,{...bounds,y:2}),[]);
 assert.match(renderPlan(floor,{bounds}).content,/points="90,1 98,1" stroke-dasharray=""/);
 assert.match(renderOrthographic([floor],'front',{bounds:{...bounds,y:-2}}),/points="90,0 98,0" stroke-dasharray=""/);
 const box={left:90,right:98,top:0,bottom:4,crossing:true};
 assert.deepEqual(selectInPlan(floor,box),[line.id]);
 line.style='solid';
 assert.doesNotMatch(renderPlan(floor,{bounds}).content,/points="90,1 98,1"/);
 assert.deepEqual(selectInPlan(floor,box),[]);
 const finiteBounds=planBounds(floor);line.style='infinite';assert.deepEqual(planBounds(floor),finiteBounds);
 assert.equal(validateProject(JSON.parse(JSON.stringify(project))).floors[0].construction[0].style,'infinite');
});

test('direct snapping and intersection snapping work beyond both ends of a straight guide',()=>{
 const floor=createEmptyProject().floors[0];
 floor.construction.push(guide('horizontal',{x:0,y:1},{x:1,y:1}),guide('vertical',{x:-10,y:2},{x:-10,y:3}));
 const options={axes:false};
 const targets=snapTargets(floor,null,false);
 const crossing=snapPoint({x:-10.03,y:1.04},targets,.1,options);
 assert.equal(crossing.label,INTERSECTION_ROLE);
 assert.deepEqual(crossing.point,{x:-10,y:1});
 assert.deepEqual(snapPoint({x:12,y:1.04},targets,.1,options).point,{x:12,y:1});
 const front=viewSnapTargets(floor,'front',[],options);
 assert.deepEqual(snapPoint({x:12,y:.04},front,.1,options).point,{x:12,y:0});
 floor.construction[0].style='solid';
 assert.notEqual(snapPoint({x:-10.03,y:1.04},snapTargets(floor,null,false),.1,options).label,INTERSECTION_ROLE);
});
