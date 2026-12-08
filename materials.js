const MATERIALS=[
 {name:'Кирпич',id:'brick',base:'#a27160',dark:'#805549',tile:1,roughness:.89,relief:.72},
 {name:'Газобетон',id:'block',base:'#c0bfb7',dark:'#727770',tile:1.81,roughness:.94,relief:.52},
 {name:'Бетон',id:'concrete',base:'#a2a3a2',dark:'#676d75',tile:2.5,roughness:.91,relief:.46},
 {name:'Дерево',id:'wood',base:'#b49a73',dark:'#8b7150',tile:.5,roughness:.72,relief:.48},
 {name:'Сталь',id:'steel',base:'#a0a9b5',dark:'#667181',tile:.8,roughness:.45,metalness:.48,relief:.22}
];
const fallback={id:'other',base:'#a49aa9',dark:'#736a7c',tile:1,roughness:.84};
const assetURL=(id,map)=>new URL(`./assets/materials/${id}-${map}.webp`,import.meta.url).href;
export const materialNames=MATERIALS.map(spec=>spec.name);
export function materialSpec(name){return MATERIALS.find(spec=>spec.name===name)||fallback;}

export function materialPatterns(dark,images){
 return [...MATERIALS,fallback].map(spec=>{
  const {id,tile}=spec,base=dark?spec.dark:spec.base;
  const image=images?images[id]:spec.relief&&assetURL(id,'color');
  return `<pattern id="material-${id}" width="${tile}" height="${tile}" patternUnits="userSpaceOnUse"><rect width="${tile}" height="${tile}" fill="${base}"/>${image?`<image href="${image}" width="${tile}" height="${tile}" opacity="${dark?.62:.87}"/>`:''}</pattern>`;
 }).join('');
}

const embeddedColors=new Map();
export async function embedMaterialImages(names){
 const specs=new Set(names.map(materialSpec).filter(spec=>spec.relief));
 const entries=await Promise.all([...specs].map(async ({id})=>{
  if(!embeddedColors.has(id)){
   const encoded=fetch(assetURL(id,'color')).then(response=>{
    if(!response.ok)throw new Error('Texture unavailable');
    return response.blob();
   }).then(blob=>new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result);
    reader.onerror=reject;
    reader.readAsDataURL(blob);
   })).catch(()=>{embeddedColors.delete(id);return '';});
   embeddedColors.set(id,encoded);
  }
  return [id,await embeddedColors.get(id)];
 }));
 return Object.fromEntries(entries);
}

export function createMaterialMaps(THREE,spec,anisotropy,onLoad){
 const loader=new THREE.ImageLoader();
 const makeMap=(kind,color)=>{
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=1;
  const context=canvas.getContext('2d');
  context.fillStyle=color;
  context.fillRect(0,0,1,1);
  const texture=new THREE.CanvasTexture(canvas);
  if(kind==='color')texture.colorSpace=THREE.SRGBColorSpace;
  texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
  texture.repeat.set(1/spec.tile,1/spec.tile);
  texture.anisotropy=anisotropy;
  loader.load(assetURL(spec.id,kind),image=>{
   texture.image=image;
   texture.needsUpdate=true;
   onLoad();
  });
  return texture;
 };
 return {map:makeMap('color',spec.base),normalMap:makeMap('normal','#8080ff')};
}
