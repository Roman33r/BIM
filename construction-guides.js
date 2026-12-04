export const GUIDE_STYLES={solid:'Сплошная',dashed:'Пунктирная',center:'Штрихпунктирная',infinite:'Бесконечная прямая'};
export const guideDash=style=>({dashed:'7 5',center:'12 4 2 4'}[style]||'');

export function clipInfiniteLine(a,b,{x,y,w,h}){
 const dx=b.x-a.x,dy=b.y-a.y,length=Math.hypot(dx,dy);
 if(length<1e-8)return [];
 const direction={x:dx/length,y:dy/length};
 let start=-Infinity,end=Infinity;
 for(const [axis,min,max] of [['x',x,x+w],['y',y,y+h]]){
  if(Math.abs(direction[axis])<1e-12){
   if(a[axis]<min||a[axis]>max)return [];
   continue;
  }
  const first=(min-a[axis])/direction[axis],last=(max-a[axis])/direction[axis];
  start=Math.max(start,Math.min(first,last));end=Math.min(end,Math.max(first,last));
 }
 if(end<=start)return [];
 return [start,end].map(t=>({x:a.x+direction.x*t,y:a.y+direction.y*t}));
}

export function guideStrokeSegments(guide){
 const dx=guide.b.x-guide.a.x,dy=guide.b.y-guide.a.y,length=Math.hypot(dx,dy);
 if(!guideDash(guide.style))return [guide.a,guide.b];
 const pattern=guide.style==='center'?[.35,.12,.035,.12]:[.2,.14],vertices=[];
 const at=distance=>({x:guide.a.x+dx*distance/length,y:guide.a.y+dy*distance/length});
 for(let distance=0,index=0;distance<length;index++){
  const next=Math.min(length,distance+pattern[index%pattern.length]);
  if(index%2===0)vertices.push(at(distance),at(next));
  distance=next;
 }
 return vertices;
}
export function guidePoints(guide){
 if(guide.type==='point')return [{x:guide.x,y:guide.y,role:'Опорная точка'}];
 const divisions=guide.divisions||1;
 return Array.from({length:divisions+1},(_,i)=>({
  x:guide.a.x+(guide.b.x-guide.a.x)*i/divisions,
  y:guide.a.y+(guide.b.y-guide.a.y)*i/divisions,
  role:i===0||i===divisions?(guide.style==='infinite'?'Опорная точка прямой':'Конец вспомогательной линии'):'Точка деления'
 }));
}
