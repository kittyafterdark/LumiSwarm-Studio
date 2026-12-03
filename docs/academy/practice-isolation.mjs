// This script is installed ONLY inside the opaque-origin host sandbox. It has
// no access to the live extension context or credentials. Keep even demo storage
// ephemeral and allow only the packaged image fixture bytes to be read.
const academyStorage = new Map();
Object.defineProperty(window,'localStorage',{configurable:true,value:{getItem:k=>academyStorage.get(k)??null,setItem:(k,v)=>academyStorage.set(k,String(v)),removeItem:k=>academyStorage.delete(k),clear:()=>academyStorage.clear()}});
function academyImageSource(url){
  const match=String(url).match(/^\/api\/v1\/images\/academy-([a-z0-9-]+)(?:[/?#].*)?$/);
  return match&&Object.hasOwn(ACADEMY_ART,match[1])?ACADEMY_ART[match[1]]:null;
}
window.fetch=async function(input){
  const src=String(input instanceof Request?input.url:input);
  if(src==='/api/v1/image-gen/export')return new Response(JSON.stringify({presets:[{id:'academy-character-preset',kind:'character',name:'Lior · existing Lumiverse preset',prompt:'1boy, extremely long black hair, red eyes',negativePrompt:'short hair'},{id:'academy-persona-preset',kind:'persona',name:'Café visitor · persona preset',prompt:'1girl, short pink hair',negativePrompt:''},{id:'academy-main-preset',kind:'main',name:'Café art direction',prompt:'warm sunlight, anime linework',negativePrompt:'blurry'}]}),{headers:{'Content-Type':'application/json'}});
  const data=academyImageSource(src)||(src.startsWith('data:image/webp;base64,')&&Object.values(ACADEMY_ART).includes(src)?src:null);
  if(!data)return new Response(null,{status:404,statusText:'No live network in Academy'});
  const bytes=Uint8Array.from(atob(data.split(',')[1]),ch=>ch.charCodeAt(0));return new Response(bytes,{headers:{'Content-Type':'image/webp'}});
};
// The production markup uses native image IDs in some views. Resolve those fixed
// practice IDs to data URLs locally; do not add a network route or alter host code.
function academyResolveImages(root){
  if(root instanceof HTMLImageElement){const src=academyImageSource(root.getAttribute('src'));if(src)root.src=src;}
  if(root instanceof Element||root instanceof Document||root instanceof ShadowRoot){
    for(const img of root.querySelectorAll('img[src]')){const src=academyImageSource(img.getAttribute('src'));if(src)img.src=src;}
  }
}
const academyImageObserver=new MutationObserver(rows=>{for(const row of rows){if(row.type==='attributes')academyResolveImages(row.target);else for(const node of row.addedNodes)academyResolveImages(node);}});
academyImageObserver.observe(document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['src']});
