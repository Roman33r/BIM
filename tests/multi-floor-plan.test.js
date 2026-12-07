import {test} from 'node:test';
import assert from 'node:assert/strict';
import {angleValue} from '../annotations.js';
import {translateElement} from '../elements.js';
import {createEmptyProject,validateProject} from '../model.js';
import {planBounds,renderPlan,exportSVG} from '../plan.js';
import {alignWallDraft,snapWallPoint,snapWallTranslation} from '../snapping.js';
import {elementFrame,resizeElement,rotateElement,rotatePoint} from '../transforms.js';
import {hiddenWallEnds,wallCornerJoins,wallSegmentCorners} from '../wall-overlaps.js';
import {footprintsOverlap} from '../assembly.js';
import {projectedElements} from '../views.js';

const near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-8,`${actual} ≠ ${expected}`);
const wall=(id,a,b,thickness)=>({kind:'wall',id,name:id,a:{x:a[0],y:a[1]},b:{x:b[0],y:b[1]},thickness,height:3,material:'Кирпич',openings:[]});

test('drawing a wall near the side of another wall snaps to its centerline or its centerline endpoint',()=>{
 const existing=wall('existing',[0,0],[4,0],.3);
 assert.deepEqual(snapWallPoint({x:4.025,y:.13},[existing],.07).point,{x:4,y:0});
 assert.deepEqual(snapWallPoint({x:2,y:.13},[existing],.07).point,{x:2,y:0});
 assert.equal(snapWallPoint({x:4.025,y:.13},[existing],.07,{lock:{axis:'y',value:.13}}),null);
 existing.openings.push({position:2,width:1});
 assert.equal(snapWallPoint({x:2,y:.13},[existing],.07),null);
});

test('new walls square up from a connected endpoint without moving the endpoint',()=>{
 const existing=wall('existing',[0,0],[4,2],.3),point={x:2.9,y:4.7};
 const result=alignWallDraft(existing.b,{point},[existing],.1);
 assert.equal(result.label,'90°');
 near((result.point.x-4)*4+(result.point.y-2)*2,0);
 assert.deepEqual(existing.b,{x:4,y:2});
 const diagonal={point:{x:6,y:5}};
 assert.equal(alignWallDraft(existing.b,diagonal,[existing],.1),diagonal);
 const free=alignWallDraft({x:1,y:2},{point:{x:3.8,y:2.12}},[],.1);
 assert.deepEqual(free.point,{x:3.8,y:2});
});

test('drawing toward a wall squares a nearby T-junction and preserves exact corner snaps',()=>{
 const existing=wall('existing',[0,0],[4,0],.3),start={x:2,y:3};
 const face=snapWallPoint({x:2.06,y:.12},[existing],.08);
 assert.deepEqual(alignWallDraft(start,face,[existing],.08).point,{x:2,y:0});
 const end=snapWallPoint({x:4.04,y:.12},[existing],.08);
 assert.equal(alignWallDraft(start,end,[existing],.08),end);
});

test('the wall preview shows the same joined corner as the committed wall',()=>{
 const floor=createEmptyProject().floors[0];
 floor.walls.push(wall('existing',[0,0],[4,0],.3));
 const draft=wall('',[4,0],[4,3],.3);
 const preview=renderPlan(floor,{wallPreview:draft}).content;
 assert.match(preview,/class="wall-preview" pointer-events="none"><polygon points="-0.15,-0.15 3,-0.15 3,0.15 0.15,0.15"/);
 assert.match(preview,/<polygon points="0,-0.15 4.15,-0.15 3.85,0.15 0,0.15"/);
 assert.equal(floor.walls.length,1);
});

test('a corner covers its outer quadrant and shares an edge without changing either wall axis',()=>{
 const floor=createEmptyProject().floors[0];
 const first=wall('first',[0,0],[4,0],.3),second=wall('second',[4,4],[4,0],.4);
 floor.walls.push(first,second);
 const joins=wallCornerJoins(floor.walls),bounds=floor.walls.map(wall=>{
  const frame=elementFrame(wall);
  return wallSegmentCorners(frame,0,frame.w,joins.get(wall.id),true);
 });
 near(bounds[0][1].x,4.2);near(bounds[0][1].y,-.15);
 near(bounds[1][2].x,4.2);near(bounds[1][2].y,-.15);
 near(bounds[0][2].x,3.8);near(bounds[0][2].y,.15);
 near(bounds[1][1].x,3.8);near(bounds[1][1].y,.15);
 assert.equal(footprintsOverlap(...bounds),false);
 assert.deepEqual(first.b,{x:4,y:0});
 assert.deepEqual(second.b,{x:4,y:0});
 assert.doesNotMatch(renderPlan(floor).content,/class="hidden-wall-end"/);
 assert.ok(projectedElements(floor,'bottom').every(({parts})=>parts[0].some(p=>Math.abs(p.x-4.2)<1e-8)));
 second.openings.push({position:3.72,width:.35});
 assert.equal(wallCornerJoins(floor.walls).size,0);
});

test('wall dragging aligns a side and end at once with perpendicular wall faces',()=>{
 const moving=wall('moving',[0,0],[4,0],.3);
 const fixed=wall('fixed',[4.2,.17],[4.2,4],.4);
 const result=snapWallTranslation(moving,[fixed],.04,.03,.08);
 near(result.dx,0);near(result.dy,.02);
 assert.deepEqual(result.guides.map(guide=>guide.component),['x','y']);
 const rotate=p=>rotatePoint(p,{x:0,y:0},32);
 for(const w of [moving,fixed]){w.a=rotate(w.a);w.b=rotate(w.b);}
 const drag=rotate({x:.04,y:.03}),expected=rotate({x:0,y:.02});
 const rotated=snapWallTranslation(moving,[fixed],drag.x,drag.y,.08);
 near(rotated.dx,expected.x);near(rotated.dy,expected.y);
 assert.equal(rotated.guides.filter(guide=>guide.face).length,2);
});

test('hidden wall ends are dashed without a selection and skip flush joints and openings',()=>{
 const end=wall('end',[0,0],[4.12,0],.3),cover=wall('cover',[4.2,-2],[4.2,2],.4);
 const project=createEmptyProject(),floor=project.floors[0];
 floor.walls.push(end,cover);
 assert.equal(hiddenWallEnds(floor.walls)[0].strokes.length,3);
 assert.match(renderPlan(floor).content,/class="hidden-wall-end" data-hidden-wall="end".*stroke-dasharray=/);
 cover.openings.push({id:'door',kind:'door',name:'Door',position:2,width:.9,height:2.1,sill:0});
 assert.equal(hiddenWallEnds(floor.walls).length,0);
 cover.openings=[];
 end.b.x=4;
 assert.equal(hiddenWallEnds(floor.walls).length,0);
});

test('angular dimensions round-trip and preserve the measured angle when moved or rotated',()=>{
 const project=createEmptyProject(),floor=project.floors[0];
 const d={id:'angle',kind:'dimension',mode:'angle',name:'Угловой размер',vertex:{x:1,y:1},a:{x:3,y:1},b:{x:1,y:4},radius:1};
 floor.dimensions.push(d);
 translateElement(floor,d.id,2,1);
 assert.deepEqual(d.vertex,{x:3,y:2});
 rotateElement(floor,d.id,35);
 near(angleValue(d),90);
 const {x,y}=d.vertex;
 resizeElement(floor,d.id,'radius',{x:x+2,y});
 near(d.radius,2);
 const saved=validateProject(JSON.parse(JSON.stringify(project))).floors[0];
 assert.deepEqual(saved.dimensions[0],d);
 const svg=exportSVG(saved);
 assert.match(svg,/class="angle-label"[^>]*>90°<\/text>/);
 assert.doesNotMatch(svg,/data-handle/);
 d.a={...d.vertex};
 assert.throws(()=>validateProject(project));
});

test('all-floor plan fits noninteractive references and retains distinct material patterns',()=>{
 const floor=createEmptyProject().floors[0],upper=createEmptyProject().floors[0];
 upper.elevation=3;
 upper.walls.push(wall('upper-wall',[42,1],[44,1],.3));
 for(const [i,material] of ['Кирпич','Газобетон','Бетон','Дерево'].entries()){
  floor.walls.push({...wall('wall-'+i,[0,i],[2,i],.3),material});
 }
 const html=renderPlan(floor,{referenceFloors:[upper]}).content;
 assert.match(html,/class="reference-floor"[^>]*pointer-events="none"/);
 assert.doesNotMatch(html,/data-element="upper-wall"/);
 for(const pattern of ['brick','block','concrete','wood'])assert.ok(html.includes(`fill="url(#material-${pattern})"`));
 assert.ok(planBounds(floor,[upper]).w>45);
});
