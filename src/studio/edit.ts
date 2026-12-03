// Studio Edit: native-resolution RGBA document. GPU actions are adapters over
// existing Studio services; never mutate the source image or Cast packet.
const EDIT_MAX_PIXELS = 16_777_216
const EDIT_MAX_SIDE = 8192
const EDIT_DATA_LIMIT = 7_500_000

type EditDeliveryFormat="png"|"webp"
async function encodeEditBlob(canvas:HTMLCanvasElement,format:EditDeliveryFormat,quality=95):Promise<Blob>{
  const mime=`image/${format}`,label=format==="webp"?"WebP":"PNG"
  const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error(`Could not encode ${label}`)),mime,quality/100))
  if(blob.type!==mime)throw new Error(`${label} encoding is unavailable in this browser.`)
  return blob
}
async function encodeEditData(blob:Blob):Promise<string>{
  if(24+Math.ceil(blob.size/3)*4>EDIT_DATA_LIMIT)throw new Error(`${blob.type==="image/webp"?"WebP":"PNG"} exceeds the current Studio upload limit. Download the full-resolution image instead.`)
  return await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=reader.onabort=()=>reject(new Error("Could not read encoded image"));reader.readAsDataURL(blob)})
}
// Working images and intermediate processing stay PNG.
async function encodeLocalPNG(canvas:HTMLCanvasElement):Promise<string>{return encodeEditData(await encodeEditBlob(canvas,"png"))}
async function encodeEditDelivery(canvas:HTMLCanvasElement,quality:number):Promise<{blob:Blob;originalBytes:number}>{
  const png=await encodeEditBlob(canvas,"png")
  try{const webp=await encodeEditBlob(canvas,"webp",quality);return {blob:webp.size<png.size?webp:png,originalBytes:png.size}}catch{return {blob:png,originalBytes:png.size}}
}

const EDIT_MAX_LAYERS = 8
const EDIT_LAYER_BYTES = 128 * 1024 * 1024
interface EditLayerMeta { id:string; name:string; visible:boolean; locked:boolean; opacity:number }
interface EditLayer extends EditLayerMeta { canvas:HTMLCanvasElement }
interface EditLayerFrame extends EditLayerMeta { pixels:ImageData }
interface EditFrame { layers:EditLayerFrame[]; activeId:string; width:number; height:number; mask:Uint8Array|null; extension?:Uint8Array|null }
function editCanvasFits(w:number,h:number,count:number):boolean {
  return Number.isInteger(w)&&Number.isInteger(h)&&w>0&&h>0&&w<=EDIT_MAX_SIDE&&h<=EDIT_MAX_SIDE&&w*h<=EDIT_MAX_PIXELS&&count>=1&&count<=EDIT_MAX_LAYERS&&w*h*4*count<=EDIT_LAYER_BYTES
}
function editCanvasOffset(w:number,h:number,nw:number,nh:number,anchor:number):{x:number;y:number}{
  return {x:Math.floor((nw-w)*(anchor%3)/2),y:Math.floor((nh-h)*Math.floor(anchor/3)/2)}
}
function editTransformMask(mask:Uint8Array,w:number,h:number,nw:number,nh:number,op:string,dx=0,dy=0):Uint8Array {
  const next=new Uint8Array(nw*nh)
  if(!mask.some(v=>v>0))return next
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const nx=op==="rotate"?h-1-y:op==="flip"?w-1-x:x+dx,ny=op==="rotate"?x:op==="flip"?y:y+dy
    if(nx>=0&&ny>=0&&nx<nw&&ny<nh)next[ny*nw+nx]=mask[y*w+x]
  }
  return next
}

type EditSelectionMode = "replace" | "add" | "subtract"
interface EditPenNode {x:number;y:number;dx:number;dy:number;ix?:number;iy?:number}
type EditPoint={x:number;y:number}
const editPenIn=(n:EditPenNode):EditPoint=>({x:n.x+(n.ix??-n.dx),y:n.y+(n.iy??-n.dy)})
const editPenOut=(n:EditPenNode):EditPoint=>({x:n.x+n.dx,y:n.y+n.dy})
function editPenPath(nodes:EditPenNode[],closed:boolean):string {
  if(!nodes.length)return "";const segment=(a:EditPenNode,b:EditPenNode)=>{const out=editPenOut(a),inc=editPenIn(b);return `C ${out.x} ${out.y} ${inc.x} ${inc.y} ${b.x} ${b.y}`};let d=`M ${nodes[0].x} ${nodes[0].y}`;for(let i=1;i<nodes.length;i++)d+=` ${segment(nodes[i-1],nodes[i])}`;if(closed&&nodes.length>1)d+=` ${segment(nodes[nodes.length-1],nodes[0])} Z`;return d
}
function editPenLerp(a:EditPoint,b:EditPoint,t:number):EditPoint{return{x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t}}
// De Casteljau subdivision: preserve the exact curve on insertion, including a closing segment.
function editPenSplit(a:EditPenNode,b:EditPenNode,t:number):[EditPenNode,EditPenNode,EditPenNode]{
  const p=editPenLerp(a,editPenOut(a),t),q=editPenLerp(editPenOut(a),editPenIn(b),t),r=editPenLerp(editPenIn(b),b,t),u=editPenLerp(p,q,t),v=editPenLerp(q,r,t),m=editPenLerp(u,v,t)
  const inc=editPenIn(a)
  return [{...a,dx:p.x-a.x,dy:p.y-a.y,ix:inc.x-a.x,iy:inc.y-a.y},{...m,dx:v.x-m.x,dy:v.y-m.y,ix:u.x-m.x,iy:u.y-m.y},{...b,ix:r.x-b.x,iy:r.y-b.y}]
}
function editPenNearest(nodes:EditPenNode[],closed:boolean,p:EditPoint):{index:number;t:number;distance:number}|null{
  let best:{index:number;t:number;distance:number}|null=null
  const count=closed?nodes.length:nodes.length-1
  for(let i=0;i<count;i++){const a=nodes[i],b=nodes[(i+1)%nodes.length],c=editPenOut(a),d=editPenIn(b);for(let n=1;n<64;n++){const t=n/64,u=1-t,x=u*u*u*a.x+3*u*u*t*c.x+3*u*t*t*d.x+t*t*t*b.x,y=u*u*u*a.y+3*u*u*t*c.y+3*u*t*t*d.y+t*t*t*b.y,dist=Math.hypot(x-p.x,y-p.y);if(!best||dist<best.distance)best={index:i,t,distance:dist}}}return best
}
type EditTool = "clone" | "outpaint" | "gradient" | "smudge" | "pen" | "move" | "hand" | "smart" | "wand" | "lasso" | "rectangle" | "brush" | "picker" | "bucket" | "erase" | "liquify" | "crop" | "despill" | "inpaint" | "upscale" | "background"
interface EditImageTarget { label: string; memberId?: string; expression?: string; groupId?: string; backgroundKey?: string; sourceId: string; replace: (id: string, expectedId:string) => Promise<void> }
interface EditServices {
  toolSettings?:(model?:string)=>void
  pick: (choose: (image: StudioExpressionImage) => void) => void
  finalize?: (image:CurrentImage)=>void
  smartOptions?:()=>Promise<FinalizeCapabilities>
  smart?:(image:CurrentImage,point:{x:number;y:number},model:string,device:string,signal:AbortSignal,progress:(message:string)=>void)=>Promise<CurrentImage>
  delivery?:()=>{enabled:boolean;quality:number}
  save: (png: string, sourceId: string, label: string, progress:(message:string)=>void) => Promise<{id:string;url:string;record?:GenerationDetails}>
  background: (image: CurrentImage, progress: (message:string) => void, signal: AbortSignal) => Promise<CurrentImage>
  upscale: (image: CurrentImage, accept: (image: CurrentImage) => Promise<void>) => void
  inpaint: (image: CurrentImage, accept: (image: CurrentImage,submitted?:{width:number;height:number;mask:Uint8Array}) => Promise<void>, selection?:{width:number;height:number;mask:Uint8Array}) => void
}

function editWand(pixels: Uint8ClampedArray, w: number, h: number, x: number, y: number, tolerance: number, contiguous: boolean, allowTransparent=false, restrict?:Uint8Array): Uint8Array {
  const n=w*h, mask=new Uint8Array(n), start=y*w+x
  if(x<0||x>=w||y<0||y>=h||(!allowTransparent&&!pixels[start*4+3])||(restrict&&!restrict[start])) return mask
  const r=pixels[start*4],g=pixels[start*4+1],b=pixels[start*4+2],a=pixels[start*4+3]
  const threshold=Math.pow(Math.max(0,Math.min(100,tolerance))*2.55,2)*3
  const match=(i:number)=>{const k=i*4;return (!restrict||restrict[i]>0) && (allowTransparent&&a===0 ? pixels[k+3]===0 : pixels[k+3]>0 && Math.pow(pixels[k]-r,2)+Math.pow(pixels[k+1]-g,2)+Math.pow(pixels[k+2]-b,2)<=threshold && Math.abs(pixels[k+3]-a)<=Math.max(allowTransparent?0:32,tolerance*2.55))}
  if(!contiguous){for(let i=0;i<n;i++)if(match(i))mask[i]=255;return mask}
  const queue=new Int32Array(n);let read=0,write=0
  const visit=(i:number)=>{if(!mask[i]&&match(i)){mask[i]=255;queue[write++]=i}}
  visit(start)
  while(read<write){const i=queue[read++],col=i%w;if(col>0)visit(i-1);if(col<w-1)visit(i+1);if(i>=w)visit(i-w);if(i<n-w)visit(i+w)}
  return mask
}
// Straight-alpha compositing; lock alpha recolors existing coverage without
// extending a sprite into its transparent surroundings.
function editPaintPixel(out:Uint8ClampedArray,k:number,src:Uint8ClampedArray,i:number,color:readonly number[],amount:number,erase:boolean,lockAlpha:boolean):void {
  const a=src[i+3]/255,t=Math.max(0,Math.min(1,amount));let result=a
  if(erase)result=a*(1-t)
  else if(!lockAlpha)result=t+a*(1-t)
  out[k+3]=Math.round(result*255)
  for(let c=0;c<3;c++)out[k+c]=!out[k+3]?0:erase?src[i+c]:lockAlpha?src[i+c]*(1-t)+color[c]*t:(src[i+c]*a*(1-t)+color[c]*t)/result
}
function editClonePixel(out:Uint8ClampedArray,base:Uint8ClampedArray,dest:number,source:Uint8ClampedArray,src:number,amount:number,lockAlpha:boolean):void{
  if(src<0||src+3>=source.length||!source[src+3]){out.set(base.subarray(dest,dest+4));return}
  editPaintPixel(out,0,base,dest,[source[src],source[src+1],source[src+2]],amount*source[src+3]/255,false,lockAlpha)
}
function editExtensionMask(previous:Uint8Array|null,w:number,h:number,nw:number,nh:number,op:string,dx=0,dy=0):Uint8Array|null{
  if(op!=="resize"&&!previous)return null
  const next=previous?editTransformMask(previous,w,h,nw,nh,op,dx,dy):new Uint8Array(nw*nh)
  if(op==="resize")for(let y=0;y<nh;y++)for(let x=0;x<nw;x++)if(x<dx||y<dy||x>=dx+w||y>=dy+h)next[y*nw+x]=255
  return next.some(Boolean)?next:null
}
// Expand the repair mask by a bounded overlap using two sliding maximum passes.
function editOutpaintMask(mask:Uint8Array,w:number,h:number,overlap:number):Uint8Array{
  const r=Math.max(0,Math.min(64,Math.round(overlap)));if(!r)return mask.slice()
  const temp=new Uint8Array(mask.length),out=new Uint8Array(mask.length),queue=new Int32Array(Math.max(w,h))
  const pass=(src:Uint8Array,dst:Uint8Array,lines:number,length:number,stride:number,lineStride:number)=>{for(let line=0;line<lines;line++){const start=line*lineStride;let head=0,tail=0,added=0;for(let i=0;i<length;i++){const end=Math.min(length-1,i+r);while(added<=end){const v=src[start+added*stride];while(tail>head&&src[start+queue[tail-1]*stride]<=v)tail--;queue[tail++]=added++}while(tail>head&&queue[head]<i-r)head++;dst[start+i*stride]=tail>head?src[start+queue[head]*stride]:0}}}
  pass(mask,temp,h,w,1,w);pass(temp,out,w,h,w,1);return out
}
function editBrushCoverage(x:number,y:number,ax:number,ay:number,bx:number,by:number,r:number,hardness:number):number {
  const dx=bx-ax,dy=by-ay,l=dx*dx+dy*dy,t=l?Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/l)):0
  const distance=Math.hypot(x-ax-t*dx,y-ay-t*dy),inner=Math.max(0,r*hardness-.5),outer=r+.5
  return Math.max(0,Math.min(1,(outer-distance)/(outer-inner)))
}
type EditBrushTip="round"|"soft"|"ellipse"|"chisel"|"tapered"|"grain"
const EDIT_BRUSH_TIPS: {id:EditBrushTip;label:string;preview:string}[]=[
  {id:"round",label:"Round",preview:'<circle cx="24" cy="16" r="12"/>'},
  {id:"soft",label:"Soft",preview:'<circle cx="24" cy="16" r="13" opacity=".16"/><circle cx="24" cy="16" r="10" opacity=".3"/><circle cx="24" cy="16" r="7" opacity=".6"/>'},
  {id:"ellipse",label:"Ellipse",preview:'<ellipse cx="24" cy="16" rx="16" ry="7" transform="rotate(-25 24 16)"/>'},
  {id:"chisel",label:"Chisel",preview:'<rect x="8" y="11" width="32" height="10" rx="1" transform="rotate(-25 24 16)"/>'},
  {id:"tapered",label:"Tapered",preview:'<path d="M4 23Q24 2 44 9Q31 24 4 23Z"/>'},
  {id:"grain",label:"Grain",preview:Array.from({length:30},(_,i)=>`<circle cx="${24+Math.cos(i*2.4)*Math.sqrt(i)*2.4}" cy="${16+Math.sin(i*2.4)*Math.sqrt(i)*2.1}" r="${1+i%3*.5}" opacity="${.3+i%4*.2}"/>`).join("")}
]
function editTipCoverage(x:number,y:number,cx:number,cy:number,r:number,aspect:number,cos:number,sin:number,hardness:number,tip:EditBrushTip):number{
  if(r<=0)return 0;const dx=x-cx,dy=y-cy,rx=r,ry=Math.max(.25,r*aspect),u=(dx*cos+dy*sin)/rx,v=(-dx*sin+dy*cos)/ry,dist=tip==="chisel"?Math.max(Math.abs(u),Math.abs(v)):Math.hypot(u,v),edge=.5/Math.max(.5,Math.min(rx,ry)),inner=Math.max(0,hardness-edge),outer=1+edge
  let coverage=Math.max(0,Math.min(1,(outer-dist)/(outer-inner)))
  if(tip==="grain"){const hash=Math.imul(x|0,73856093)^Math.imul(y|0,19349663);coverage*=.15+.85*((Math.imul(hash^(hash>>>13),1274126177)>>>0)%256)/255}
  return coverage
}
function editGradientFraction(x:number,y:number,a:EditPoint,b:EditPoint,radial:boolean):number{const dx=b.x-a.x,dy=b.y-a.y,l=dx*dx+dy*dy;if(!l)return 0;return Math.max(0,Math.min(1,radial?Math.hypot(x-a.x,y-a.y)/Math.sqrt(l):((x-a.x)*dx+(y-a.y)*dy)/l))}
// Advect pigment from the previous stamp position; interpolate premultiplied
// samples so invisible RGB cannot leak into the edge. Only the destination is
// modified and the optional selection is expressed in document coordinates.
function editSmudgeRegion(pixels:Uint8ClampedArray,w:number,h:number,cx:number,cy:number,dx:number,dy:number,r:number,hardness:number,strength:number,lockAlpha:boolean,mask:Uint8Array|null,fullWidth:number,left:number,top:number):boolean{
  if(!dx&&!dy||strength<=0)return false;const src=pixels.slice();let changed=false
  for(let y=Math.max(0,Math.floor(cy-r-1));y<Math.min(h,Math.ceil(cy+r+1));y++)for(let x=Math.max(0,Math.floor(cx-r-1));x<Math.min(w,Math.ceil(cx+r+1));x++){
    const k=(y*w+x)*4,coverage=editBrushCoverage(x,y,cx,cy,cx,cy,r,hardness),weight=coverage*strength*(mask?mask[(y+top)*fullWidth+x+left]/255:1),oldA=src[k+3]/255
    if(!weight||lockAlpha&&!oldA)continue
    const sx=x-dx,sy=y-dy,x0=Math.floor(sx),y0=Math.floor(sy),fx=sx-x0,fy=sy-y0;let a=0,rr=0,g=0,b=0
    for(let j=0;j<2;j++)for(let i=0;i<2;i++){const xx=x0+i,yy=y0+j;if(xx<0||yy<0||xx>=w||yy>=h)continue;const q=(yy*w+xx)*4,av=src[q+3]/255*(i?fx:1-fx)*(j?fy:1-fy);a+=av;rr+=src[q]*av;g+=src[q+1]*av;b+=src[q+2]*av}
    if(a<=0)continue;const t=weight*(lockAlpha?a:1),outA=lockAlpha?oldA:oldA*(1-t)+a*t,alpha=Math.round(outA*255)
    const colors=[rr,g,b];for(let c=0;c<3;c++){const value=alpha?Math.round(lockAlpha?src[k+c]*(1-t)+colors[c]/a*t:(src[k+c]*oldA*(1-t)+colors[c]*t)/outA):0;if(value!==pixels[k+c]){pixels[k+c]=value;changed=true}}
    if(alpha!==pixels[k+3]){pixels[k+3]=alpha;changed=true}
  }return changed
}
function editCombineSelection(current: Uint8Array, next: Uint8Array, mode: EditSelectionMode): Uint8Array {
  if(mode==="replace")return next
  const out=new Uint8Array(current.length)
  for(let i=0;i<out.length;i++)out[i]=mode==="add"?Math.max(current[i],next[i]):Math.max(0,current[i]-next[i])
  return out
}
function editMorph(mask: Uint8Array,w:number,h:number,grow:boolean):Uint8Array {
  const out=new Uint8Array(mask.length)
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=y*w+x;let v=mask[i]
    for(const q of [x?i-1:-1,x<w-1?i+1:-1,y?i-w:-1,y<h-1?i+w:-1])v=grow?Math.max(v,q<0?0:mask[q]):Math.min(v,q<0?0:mask[q])
    out[i]=v
  }return out
}
function editFeather(mask: Uint8Array,w:number,h:number,radius:number):Uint8Array {
  const r=Math.max(0,Math.min(12,Math.round(radius)));if(!r)return mask.slice()
  const tmp=new Float32Array(mask.length),out=new Uint8Array(mask.length),span=2*r+1
  for(let y=0;y<h;y++){let sum=0;for(let x=0;x<=Math.min(r,w-1);x++)sum+=mask[y*w+x];for(let x=0;x<w;x++){tmp[y*w+x]=sum/span;if(x-r>=0)sum-=mask[y*w+x-r];if(x+r+1<w)sum+=mask[y*w+x+r+1]}}
  for(let x=0;x<w;x++){let sum=0;for(let y=0;y<=Math.min(r,h-1);y++)sum+=tmp[y*w+x];for(let y=0;y<h;y++){out[y*w+x]=Math.round(sum/span);if(y-r>=0)sum-=tmp[(y-r)*w+x];if(y+r+1<h)sum+=tmp[(y+r+1)*w+x]}}
  return out
}
function editClearPixels(pixels:Uint8ClampedArray,mask:Uint8Array):void {for(let i=0;i<mask.length;i++)pixels[i*4+3]=Math.round(pixels[i*4+3]*(255-mask[i])/255)}
function editDespill(pixels:Uint8ClampedArray,w:number,h:number,mask:Uint8Array,channel:"green"|"blue",strength:number):number {
  let changed=0
  const selected=mask.some(v=>v>0),c=channel==="green"?1:2,other=channel==="green"?2:1
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=y*w+x,k=i*4;if(!pixels[k+3]||(selected&&!mask[i]))continue
    // Without selection, restrict to the alpha boundary (including internal holes).
    if(!selected&&pixels[k+3]===255){let edge=false;for(let dy=-2;dy<=2&&!edge;dy++)for(let dx=-2;dx<=2;dx++){const xx=x+dx,yy=y+dy;if(xx<0||xx>=w||yy<0||yy>=h||pixels[(yy*w+xx)*4+3]<240){edge=true;break}}if(!edge)continue}
    const excess=Math.max(0,pixels[k+c]-Math.max(pixels[k],pixels[k+other]));const amount=Math.round(excess*strength*(selected?mask[i]/255:1));if(amount){pixels[k+c]-=amount;changed++}
  }
  return changed
}

// Bounded inverse warp with premultiplied bilinear sampling. Alpha is warped
// together with color, preventing dark halos at transparent edges.
function editPushPixels(pixels:Uint8ClampedArray,w:number,h:number,cx:number,cy:number,dx:number,dy:number,r:number,strength:number):void {
  if(r<=0||strength<=0||(!dx&&!dy))return
  const src=pixels.slice(),d=Math.hypot(dx,dy),factor=Math.min(1,r/3/d)*Math.min(1,strength)
  for(let y=Math.max(0,Math.floor(cy-r));y<Math.min(h,Math.ceil(cy+r+1));y++)for(let x=Math.max(0,Math.floor(cx-r));x<Math.min(w,Math.ceil(cx+r+1));x++){
    const q=Math.hypot(x-cx,y-cy)/r;if(q>=1)continue
    const weight=(1-q*q)**2*factor,sx=Math.max(0,Math.min(w-1,x-dx*weight)),sy=Math.max(0,Math.min(h-1,y-dy*weight))
    const x0=Math.floor(sx),y0=Math.floor(sy),x1=Math.min(w-1,x0+1),y1=Math.min(h-1,y0+1),fx=sx-x0,fy=sy-y0
    const taps=[[(y0*w+x0)*4,(1-fx)*(1-fy)],[(y0*w+x1)*4,fx*(1-fy)],[(y1*w+x0)*4,(1-fx)*fy],[(y1*w+x1)*4,fx*fy]]
    const k=(y*w+x)*4;let a=0,rr=0,g=0,b=0
    for(const [i,v] of taps){const av=src[i+3]*v;a+=av;rr+=src[i]*av;g+=src[i+1]*av;b+=src[i+2]*av}
    pixels[k+3]=a;if(a){pixels[k]=rr/a;pixels[k+1]=g/a;pixels[k+2]=b/a}else{pixels[k]=pixels[k+1]=pixels[k+2]=0}
  }
}

const EDIT_ICONS:Record<string,string>={
  "layer-eye":'<path d="M2 12s3-6 10-6 10 6 10 6-3 6-10 6-10-6-10-6Z"/><circle cx="12" cy="12" r="2.5"/>',
  "layer-eye-off":'<path d="m3 3 18 18M10 6c7-1 12 6 12 6a17 17 0 0 1-3 3M6 7a18 18 0 0 0-4 5s3 6 10 6c1 0 2 0 3-1"/>',
  "layer-locked":'<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  "layer-unlocked":'<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0"/>',
  "layer-plus":'<path d="M12 5v14M5 12h14"/>',"layer-up":'<path d="m6 10 6-6 6 6M12 4v16"/>',"layer-down":'<path d="m6 14 6 6 6-6M12 20V4"/>',
  "layer-more":'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  pen:'<path d="m12 3 9 9-5 5-9 2-2-2 2-9 5-5ZM5 19l6-6"/><circle cx="12" cy="12" r="1.5"/>',
  properties:'<path d="M4 6h16M4 12h16M4 18h16"/><circle cx="8" cy="6" r="2" fill="currentColor"/><circle cx="16" cy="12" r="2" fill="currentColor"/><circle cx="10" cy="18" r="2" fill="currentColor"/>',
  layers:'<path d="m12 3 10 5-10 5L2 8l10-5ZM2 12l10 5 10-5M2 16l10 5 10-5"/>',
  move:'<path d="M12 2v20M2 12h20M9 5l3-3 3 3M9 19l3 3 3-3M5 9l-3 3 3 3M19 9l3 3-3 3"/>',
  hand:'<path d="M8 13V5a2 2 0 0 1 4 0v6-8a2 2 0 0 1 4 0v8-5a2 2 0 0 1 4 0v9c0 5-4 7-8 7-3 0-5-2-7-5l-2-4a2 2 0 0 1 3-2l2 2Z"/>',
  smart:'<path d="M3 8V3h5m8 0h5v5m0 8v5h-5m-8 0H3v-5M12 7l2 3 3 2-3 2-2 3-2-3-3-2 3-2Z"/>',
  wand:'<path d="m3 21 14-14 4 4L7 25M15 9l4 4M5 3v6M2 6h6M17 2v4M15 4h4M21 17v4M19 19h4"/>',
  lasso:'<path d="M7 17C0 14 2 4 11 3s12 7 8 12c-3 4-11 5-13 2-2-3 3-4 4-1s-2 7-5 5"/>',
  rectangle:'<rect x="4" y="4" width="16" height="16" stroke-dasharray="3 2"/>',
  picker:'<path d="m15 3 6 6-3 3-2-2-9 9H4v-3l9-9-2-2 3-3 1 1ZM13 7l3 3"/>',
  bucket:'<path d="m3 12 9-9 9 9-8 8a2 2 0 0 1-3 0l-7-7a1 1 0 0 1 0-1ZM3 12h18m0 3c-2 3-3 4-3 5a3 3 0 0 0 6 0c0-1-1-2-3-5Z"/>',
  erase:'<path d="m3 13 10-10 8 8-10 10H7l-4-4a3 3 0 0 1 0-4ZM8 8l9 9M11 21h11"/>',
  brush:'<path d="m14 6 4 4M9 15l-2-2L17 3l4 4-10 10m-2-2c-4-1-3 5-6 6 5 0 7-2 6-6Z"/>',
  gradient:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 5v14M11 5v14M15 5v14M19 5v14" stroke-width="2" stroke-opacity=".4"/><path d="M4 5h3v14H4Z" fill="currentColor"/>',
  smudge:'<path d="M10 19c-3 1-6-1-6-4 0-2 2-3 4-2l4 1V5a2 2 0 0 1 4 0v7l3 2c3 3 0 7-4 7h-5Z"/><path d="M3 7h5M2 10h5"/>',
  clone:'<path d="M7 15h10l2 3H5l2-3ZM9 15v-3c0-2-2-3-2-6a5 5 0 0 1 10 0c0 3-2 4-2 6v3M5 21h14"/>',
  outpaint:'<rect x="6" y="6" width="12" height="12" rx="1"/><path d="M6 2H2v4M18 2h4v4M2 18v4h4M22 18v4h-4M9 12h6m-3-3v6"/>',
  liquify:'<path d="M3 5c6-5 12 5 18 0M3 12c6-5 12 5 18 0M3 19c6-5 12 5 18 0"/>',
  crop:'<path d="M6 2v16h16M2 6h16v16"/>',
  despill:'<path d="M12 3C8 9 5 12 5 16a7 7 0 0 0 14 0c0-4-3-7-7-13Z M9 17l6-6"/>',
  inpaint:'<path d="m3 21 4-1L21 6l-3-3L4 17l-1 4ZM14 7l3 3"/>',
  upscale:'<path d="M14 3h7v7M21 3l-8 8M10 21H3v-7m0 7 8-8"/>',
  background:'<path d="M6 6a3 3 0 1 0 0 .1L20 20M6 18a3 3 0 1 0 0 .1L20 4M12 12l2-2"/>',
  undo:'<path d="M4 10h10a6 6 0 0 1 0 12M4 10l5-5m-5 5 5 5"/>',redo:'<path d="M20 10H10a6 6 0 0 0 0 12m10-12-5-5m5 5-5 5"/>',
  "select-all":'<rect x="4" y="4" width="16" height="16" rx="2" stroke-dasharray="3 2"/><path d="M8 12h8m-4-4v8"/>',
  invert:'<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M5 19 19 5v14Z" fill="currentColor" stroke="none"/>',
  deselect:'<rect x="4" y="4" width="16" height="16" rx="2" stroke-dasharray="3 2"/><path d="m9 9 6 6m0-6-6 6"/>',
  grow:'<rect x="8" y="8" width="8" height="8" rx="1" stroke-dasharray="2 2"/><path d="M3 8V3h5m8 0h5v5m0 8v5h-5m-8 0H3v-5"/>',
  shrink:'<rect x="9" y="9" width="6" height="6" rx="1"/><path d="M3 3l5 5m-5 0h5V3m13 0-5 5m0-5v5h5M3 21l5-5m-5 0h5v5m13 0-5-5m0 5v-5h5"/>',
  rotate:'<path d="M4 11a8 8 0 1 1 4 8M4 11V3m0 8h8"/>',flip:'<path d="M12 2v20M8 6 2 18h6Zm8 0 6 12h-6Z"/>',
}
function editIcon(name:string):string{return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${EDIT_ICONS[name]||EDIT_ICONS.rectangle}</svg>`}
const EDIT_TOOLS: [EditTool,string][]=[["hand","Pan"],["move","Move layer"],["wand","Magic wand"],["smart","Smart selection"],["lasso","Lasso"],["rectangle","Rectangle"],["brush","Brush"],["pen","Bézier pen"],["picker","Eyedropper"],["bucket","Paint bucket"],["gradient","Gradient"],["erase","Eraser"],["smudge","Smudge"],["clone","Clone stamp"],["liquify","Liquify · Push"],["crop","Crop & transform"],["despill","Despill"],["inpaint","Inpaint"],["outpaint","Outpaint"],["upscale","AI Upscale"],["background","Remove background"]]

class StudioEditWorkspace {
  private smartModels:string[]=[]
  private smartModel=""
  private smartDevice="cuda"
  private smartLoading=false
  private smartStatus="Discover compatible SAM2 nodes."
  private root:HTMLElement
  private services:EditServices
  private overlay:HTMLCanvasElement
  private viewport:HTMLElement
  private surface:HTMLElement
  private controls:HTMLElement
  private status:HTMLElement
  private title:HTMLElement
  private meta:HTMLElement
  private mask:Uint8Array=new Uint8Array(0)
  private selectionPast:Uint8Array[]=[]
  private selectionFuture:Uint8Array[]=[]
  private cursor:HTMLElement
  private cursorTimer:number|undefined
  private paintColor="#ffffff"
  private opacity=100
  private hardness=100
  private lockAlpha=false
  private strokeCoverage:Uint8Array|null=null
  private strokeBase:ImageData|null=null
  private strokeSelection=false
  private colorRGB(){return [1,3,5].map(i=>parseInt(this.paintColor.slice(i,i+2),16))}
  private setColor(color:string){if(!/^#[0-9a-f]{6}$/i.test(color))return;this.paintColor=color.toLowerCase();this.controls.querySelectorAll<HTMLInputElement>('[data-setting="paintColor"],[data-setting="paintHex"]').forEach(el=>el.value=this.paintColor)}
  private colorControls(){return `<label>Paint color</label><div class="ss-edit-color-row"><input type="color" data-setting="paintColor" aria-label="Paint color" value="${this.paintColor}"><input type="text" data-setting="paintHex" aria-label="Hex color" maxlength="7" value="${this.paintColor}" spellcheck="false"><button class="ss-icon-button" data-edit="sample" title="Sample image color" aria-label="Sample image color">${editIcon("picker")}</button></div>`}
  private paintControls(){return this.colorControls()+this.range("Opacity %","opacity",this.opacity,1,100)+`<label class="ss-edit-check"><input type="checkbox" data-setting="lockAlpha" ${this.lockAlpha?"checked":""}> Lock transparency</label>`}
  private sample(p:{x:number;y:number}){const temp=document.createElement("canvas");temp.width=temp.height=1;const c=temp.getContext("2d")!;for(const layer of this.layers)if(layer.visible){c.globalAlpha=layer.opacity/100;c.drawImage(layer.canvas,p.x,p.y,1,1,0,0,1,1)}const rgba=c.getImageData(0,0,1,1).data;if(!rgba[3]){this.say("Choose a visible pixel to sample.");return}this.setColor("#"+Array.from(rgba.slice(0,3),v=>v.toString(16).padStart(2,"0")).join(""));this.tool=this.sampleReturn;this.renderControls();this.say(`Sampled ${this.paintColor}`)}
  private sampleReturn:EditTool="brush"
  private fill(p?:{x:number;y:number}){if(!this.canPaint())return;const im=this.read(),selected=this.mask.some(v=>v>0),w=im.width,h=im.height;if(!p&&!selected)return;const region=p?editWand(im.data,w,h,p.x,p.y,this.tolerance,this.contiguous,true,selected?this.mask:undefined):this.mask;if(!region.some(v=>v>0))return;const color=this.colorRGB();let changed=false;const out=new Uint8ClampedArray(4);for(let i=0;i<region.length;i++){if(!region[i])continue;const k=i*4,amount=(p&&selected?this.mask[i]:region[i])/255*this.opacity/100;if(this.lockAlpha&&!im.data[k+3])continue;editPaintPixel(out,0,im.data,k,color,amount,false,this.lockAlpha);if(out.some((v,c)=>v!==im.data[k+c])){if(!changed){this.snapshot();changed=true}im.data.set(out,k)}}if(changed){this.activeCtx().putImageData(im,0,0);this.changed();this.say("Color fill applied")}else this.say("No pixels changed · check transparency lock and selection")}

  private warpStrength=45
  private brushTools(){return ["brush","erase","liquify","smudge","clone"].includes(this.tool)}
  private hideCursor=()=>{window.clearTimeout(this.cursorTimer);this.cursor.hidden=true}
  private showCursor(p:{x:number;y:number}){
    if(!this.source||this.busy||!this.brushTools()||!this.canPaint(false))return
    window.clearTimeout(this.cursorTimer)
    this.cursor.style.left=`${(p.x+.5)/this.overlay.width*100}%`;this.cursor.style.top=`${(p.y+.5)/this.overlay.height*100}%`
    this.cursor.style.width=`${this.brush/this.overlay.width*100}%`;
    const shaped=this.tool==="brush"||this.tool==="erase",aspect=shaped?this.tipAspect():1;this.cursor.style.aspectRatio=String(1/aspect);this.cursor.style.borderRadius=shaped&&this.brushTip==="chisel"?"2px":"50%";this.cursor.style.transform=`translate(-50%,-50%) rotate(${shaped?this.tipAngle:0}deg)`;this.cursor.hidden=false
  }
  private previewBrush(){
    const a=this.overlay.getBoundingClientRect(),b=this.viewport.getBoundingClientRect()
    if(!a.width||!a.height)return
    const x=(Math.max(a.left,b.left)+Math.min(a.right,b.right))/2,y=(Math.max(a.top,b.top)+Math.min(a.bottom,b.bottom))/2
    this.showCursor({x:(x-a.left)*this.overlay.width/a.width,y:(y-a.top)*this.overlay.height/a.height})
    this.cursorTimer=window.setTimeout(this.hideCursor,850)
  }
  private resetSelectionHistory(){this.selectionPast=[];this.selectionFuture=[]}
  private trimSelections(stack:Uint8Array[]){let bytes=stack.reduce((n,m)=>n+m.byteLength,0);while(stack.length>1&&(bytes>32*1024*1024||stack.length>12))bytes-=stack.shift()!.byteLength}
  private select(next:Uint8Array){if(next.every((v,i)=>v===this.mask[i]))return;this.selectionPast.push(this.mask);this.trimSelections(this.selectionPast);this.selectionFuture=[];this.mask=next}
  private selectionHistory(redo:boolean){const from=redo?this.selectionFuture:this.selectionPast,to=redo?this.selectionPast:this.selectionFuture;const mask=from.pop();if(!mask)return;to.push(this.mask);this.trimSelections(to);this.mask=mask;this.drawSelection();this.sync();this.say(redo?"Selection redone":"Selection undone")}

  private past:EditFrame[]=[]
  private future:EditFrame[]=[]
  private layers:EditLayer[]=[] // bottom to top
  // Immutable snapshots of unchanged layers are shared across history frames.
  private layerPixels=new WeakMap<EditLayer,ImageData>()
  private activeId="artwork"
  private layerCounter=0
  private resizeAnchor=4
  private drawer:"tool"|"layers"|"none"="tool"
  private penNodes:EditPenNode[]=[]
  private penPending:EditPenNode|null=null
  private penClosed=false
  private penSelected=-1
  private penInsert=false
  private penDrag:{index:number;kind:"node"|"in"|"out";original:EditPenNode}|null=null
  private layerMenuOpen=false
  private source:CurrentImage|null=null
  private target:EditImageTarget|null=null
  private tool:EditTool="wand"
  private mode:EditSelectionMode="replace"
  private tolerance=24
  private contiguous=true
  private feather=0
  private brush=24
  private brushTip:EditBrushTip="round"
  private tipAngle=0
  private tipRoundness=100
  private tipSpacing=15
  private tipTaper=0
  private tipFollow=false
  private strokeDistance=0
  private strokeNext=0
  private strokePoints:EditPoint[]=[]
  private strokeFinalLength:number|null=null
  private clonePoint:EditPoint|null=null
  private clonePick=false
  private cloneComposite=true
  private cloneSnapshot:ImageData|null=null
  private cloneOffset:EditPoint={x:0,y:0}
  private extensionMask:Uint8Array|null=null
  private outpaintOverlap=12
  private deliverySaved:{revision:number;quality:number;image:CurrentImage;summary:string}|null=null
  private smudgeStrength=45
  private gradientMode:"linear"|"radial"="linear"
  private gradientEnd:"color"|"transparent"="transparent"
  private gradientColor="#000000"
  private zoom=1
  private fit=true
  private dirty=false
  private saved:CurrentImage|null=null
  private openedWebp:Blob|null=null
  private busy=false
  private saving=false
  private abort:AbortController|null=null
  private epoch=0
  private revision=0
  private disposed=false
  private observer:ResizeObserver
  private pointer:{id:number;start:{x:number;y:number};last:{x:number;y:number};points:{x:number;y:number}[];scrollX:number;scrollY:number;clientX:number;clientY:number;mutated:boolean}|null=null
  constructor(root:HTMLElement,services:EditServices){
    this.root=root;this.services=services
    root.classList.add("ss-edit-workspace")
    root.innerHTML=`<header class="ss-edit-header">${this.services.toolSettings?`<button type="button" class="ss-icon-button" data-edit="tool-settings" aria-label="Edit tool settings" title="Edit tool settings">${SETTINGS_ICON}</button>`:""}<span class="ss-edit-mark">${editIcon("wand")}</span><div class="ss-edit-heading"><div class="ss-academy-title-row"><strong data-edit="title">Image atelier</strong>${academyGuideMarkup("edit")}</div><small data-edit="meta">Local pixel tools · No GPU required</small></div><div class="ss-edit-header-actions"><button class="ss-button" data-edit="pick" aria-label="Choose library image" title="Library">${LIBRARY_ICON}<span>Library</span></button><button class="ss-button" data-edit="upload" aria-label="Upload image" title="Upload">${IMPORT_ICON}<span>Upload</span></button><input type="file" accept="image/png,image/jpeg,image/webp" data-edit="file" hidden><button class="ss-icon-button" data-edit="undo" title="Undo" aria-label="Undo">${editIcon("undo")}</button><button class="ss-icon-button" data-edit="redo" title="Redo" aria-label="Redo">${editIcon("redo")}</button></div></header><div class="ss-edit-body"><nav class="ss-edit-rail" aria-label="Editing tools">${EDIT_TOOLS.map(([key,label],i)=>`${key==="inpaint"?'<span class="ss-edit-separator"></span>':''}<button type="button" class="ss-icon-button" data-tool="${key}" title="${label}" aria-label="${label}" aria-pressed="${key===this.tool}">${editIcon(key)}</button>`).join("")}</nav><section class="ss-edit-center"><div class="ss-edit-viewport" data-background="checker"><div class="ss-edit-empty"><span>${editIcon("wand")}</span><h2>A little finishing touch.</h2><p>Open artwork from the library, upload an image, or edit an expression directly from Cast.</p><button class="ss-button ss-button-primary" data-edit="pick">${LIBRARY_ICON} Choose image</button></div><div class="ss-edit-surface" hidden><canvas data-edit="overlay" aria-label="Image selection and editing canvas" tabindex="0"></canvas><svg class="ss-edit-pen-preview" aria-hidden="true" hidden></svg><span class="ss-edit-brush-cursor" data-edit="brush-cursor" aria-hidden="true" hidden></span></div></div><div class="ss-edit-canvasbar"><button class="ss-button" data-edit="fit">Fit</button><button class="ss-icon-button" data-edit="zoom-out" aria-label="Zoom out">−</button><span data-edit="zoom">100%</span><button class="ss-icon-button" data-edit="zoom-in" aria-label="Zoom in">+</button><span class="ss-edit-spacer"></span><span class="ss-edit-swatch-label">Preview</span>${["checker","black","white"].map(key=>`<button class="ss-edit-swatch" data-bg="${key}" aria-label="${key} preview" aria-pressed="${key==="checker"}"></button>`).join("")}<input type="color" value="#805aaf" data-edit="custom-bg" aria-label="Custom preview background"></div></section><aside class="ss-edit-controls" aria-label="Edit inspector"></aside><nav class="ss-edit-inspector-rail" aria-label="Inspector drawers">${[["tool","Tool properties","properties"],["layers","Layers","layers"]].map(([key,label,icon])=>`<button type="button" class="ss-icon-button" data-drawer="${key}" title="${label}" aria-label="${label}" aria-expanded="${key===this.drawer}">${editIcon(icon)}</button>`).join("")}</nav></div><footer class="ss-edit-footer"><div class="ss-edit-foot-text"><strong data-edit="status" role="status">Choose an image to begin.</strong><small data-edit="target">Original artwork stays untouched.</small></div><div class="ss-edit-footer-actions"><button class="ss-icon-button" data-edit="finalize" title="Send to Finalize" aria-label="Send to Finalize">${editIcon("wand")}</button><button class="ss-button" data-edit="download" title="Download PNG">${DOWNLOAD_ICON}<span>PNG</span></button><button class="ss-icon-button" data-edit="download-webp" title="Download WebP" aria-label="Download WebP"><span style="font-size:10px;font-weight:600">W</span></button><button class="ss-button ss-button-danger" data-edit="stop" hidden>Stop</button><button class="ss-button" data-edit="save">Save copy</button><button class="ss-button ss-button-primary" data-edit="replace" hidden>Replace</button></div></footer>`
    const get=<T extends HTMLElement>(key:string)=>root.querySelector<T>(`[data-edit="${key}"]`)!
    this.cursor=get<HTMLElement>("brush-cursor");this.overlay=get<HTMLCanvasElement>("overlay");this.viewport=root.querySelector(".ss-edit-viewport")!;this.surface=root.querySelector(".ss-edit-surface")!;this.controls=root.querySelector(".ss-edit-controls")!;this.status=get("status");this.title=get("title");this.meta=get("meta")
    this.observer=new ResizeObserver(()=>this.layout());this.observer.observe(this.viewport)
    root.addEventListener("click",this.click)
    root.addEventListener("change",this.change)
    root.addEventListener("input",this.input)
    this.overlay.addEventListener("pointerdown",this.down);this.overlay.addEventListener("pointermove",this.move);this.overlay.addEventListener("pointerup",this.up);this.overlay.addEventListener("pointercancel",this.cancelPointer);this.overlay.addEventListener("lostpointercapture",this.cancelPointer)
    this.overlay.addEventListener("pointerleave",this.hideCursor);this.viewport.addEventListener("scroll",this.hideCursor,{passive:true});
    root.addEventListener("keydown",this.keydown)
    this.renderControls();this.sync()
  }
  hasDocument():boolean{return Boolean(this.source)}
  canLeave():boolean{return this.pointer?false:this.busy?window.confirm("An edit operation is in progress. Leave this workspace? The result may still be saved in Library."):(!this.dirty&&this.layers.length<=1&&!this.penNodes.length)||window.confirm(this.dirty||this.penNodes.length?"Discard unsaved pixel edits, layers or draft path?":"Close this editing session? Saved PNGs are retained, but editable layers are not.")}
  private activeLayer(){return this.layers.find(l=>l.id===this.activeId)!}
  private activeCtx(){return this.activeLayer().canvas.getContext("2d",{willReadFrequently:true})!}
  private read(){return this.activeCtx().getImageData(0,0,this.overlay.width,this.overlay.height)}
  private canPaint(report=true){const l=this.activeLayer();const ok=Boolean(l&&l.visible&&!l.locked);if(!ok&&report)this.say("Select a visible, unlocked layer to edit.",true);return ok}
  private makeLayer(meta:EditLayerMeta,w=this.overlay.width,h=this.overlay.height):EditLayer{
    const canvas=document.createElement("canvas");canvas.width=w;canvas.height=h;canvas.dataset.layerId=meta.id;canvas.setAttribute("aria-hidden","true");if(!canvas.getContext("2d",{willReadFrequently:true}))throw new Error("Could not allocate a raster layer.")
    if(meta.id==="artwork")canvas.dataset.edit="canvas";if(meta.id==="underpaint")canvas.dataset.edit="underpaint"
    return {...meta,canvas}
  }
  private blankLayer(id:string,name:string){return this.makeLayer({id,name,visible:true,locked:false,opacity:100})}
  private dropLayer(l:EditLayer){this.layerPixels.delete(l);l.canvas.remove();l.canvas.width=l.canvas.height=1}
  private clearLayers(){for(const l of this.layers)this.dropLayer(l);this.layers=[]}
  private syncLayers(){for(const l of this.layers){l.canvas.style.visibility=l.visible?"visible":"hidden";l.canvas.style.opacity=String(l.opacity/100);this.surface.insertBefore(l.canvas,this.overlay)}}
  private resetArtwork(bitmap:HTMLImageElement){const l=this.makeLayer({id:"artwork",name:"Artwork",visible:true,locked:false,opacity:100},bitmap.naturalWidth,bitmap.naturalHeight);l.canvas.getContext("2d")!.drawImage(bitmap,0,0);this.clearLayers();this.overlay.width=bitmap.naturalWidth;this.overlay.height=bitmap.naturalHeight;this.layers=[l];this.activeId=l.id;this.syncLayers()}
  private canAddLayer(){return editCanvasFits(this.overlay.width,this.overlay.height,this.layers.length+1)}
  private addLayer(under=false,duplicate=false){
    if(!this.canAddLayer()){this.say("Layer limit reached · up to 8 layers and 128 MiB of raster pixels.",true);return}
    const active=this.activeLayer();
    const l=this.blankLayer(under?"underpaint":`layer-${++this.layerCounter}`,under?"Underpaint":duplicate?`${active.name} copy`.slice(0,80):`Layer ${this.layerCounter}`)
    if(duplicate){l.canvas.getContext("2d")!.drawImage(active.canvas,0,0);l.opacity=active.opacity;l.visible=active.visible}
    this.snapshot(undefined,true);this.layers.splice(under?0:this.layers.indexOf(active)+1,0,l);this.activeId=l.id;this.layerChanged(under?"Underpaint · paint behind the artwork":"Layer added")
  }
  private activateLayer(id:string){if(id==="underpaint"&&!this.layers.some(l=>l.id===id)){this.addLayer(true);return}if(!this.layers.some(l=>l.id===id))return;if(this.activeId!==id)this.clearPen();this.activeId=id;this.layerMenuOpen=false;this.hideCursor();this.renderControls();this.say(`${this.activeLayer().name} · active layer`)}
  private composite():HTMLCanvasElement{
    // Always return an independent snapshot so encoding cannot race document edits.
    const temp=document.createElement("canvas");temp.width=this.overlay.width;temp.height=this.overlay.height;const c=temp.getContext("2d")!;for(const l of this.layers)if(l.visible){c.globalAlpha=l.opacity/100;c.drawImage(l.canvas,0,0)}return temp
  }
  private capture(active?:ImageData,preserveSelection=false):EditFrame{
    const layers=this.layers.map(l=>{const {canvas,...meta}=l;let pixels=active&&l.id===this.activeId?active:this.layerPixels.get(l);if(!pixels){pixels=canvas.getContext("2d")!.getImageData(0,0,canvas.width,canvas.height);this.layerPixels.set(l,pixels)}return {...meta,pixels}})
    return {layers,activeId:this.activeId,width:this.overlay.width,height:this.overlay.height,mask:preserveSelection?(this.mask.some(v=>v>0)?this.mask.slice():new Uint8Array(0)):null,extension:this.extensionMask}
  }
  private trimFrames(stack:EditFrame[]){
    const bytes=()=>{const seen=new Set<ImageData>();let size=0;for(const frame of stack){size+=(frame.mask?.byteLength||0)+(frame.extension?.byteLength||0);for(const l of frame.layers)if(!seen.has(l.pixels)){seen.add(l.pixels);size+=l.pixels.data.byteLength}}return size}
    while(stack.length>1&&(stack.length>16||bytes()>96*1024*1024))stack.shift()
  }
  private layerChanged(message:string){this.clearPen();this.layerMenuOpen=false;this.syncLayers();this.changed(false);this.renderControls();this.say(message)}
  private mergeLayers(flatten:boolean){
    const active=this.activeLayer(),index=this.layers.indexOf(active),below=this.layers[index-1]
    if(this.layers.length<2&&!flatten)return
    if(!flatten&&(!below||!active.visible||!below.visible||active.locked||below.locked)){this.say("Merge down requires two visible, unlocked layers.",true);return}
    if(flatten&&(this.layers.some(l=>!l.visible||l.locked))&&!window.confirm("Flatten visible artwork? Hidden layers will be discarded and locks removed. Undo can restore them."))return
    this.snapshot(undefined,true)
    if(flatten){const temp=this.composite();this.clearLayers();const l=this.blankLayer("artwork","Artwork");l.canvas.getContext("2d")!.drawImage(temp,0,0);temp.width=temp.height=1;this.layers=[l];this.activeId=l.id}
    else{const c=document.createElement("canvas");c.width=this.overlay.width;c.height=this.overlay.height;const ctx=c.getContext("2d")!;ctx.globalAlpha=below.opacity/100;ctx.drawImage(below.canvas,0,0);ctx.globalAlpha=active.opacity/100;ctx.drawImage(active.canvas,0,0);const b=below.canvas.getContext("2d")!;b.clearRect(0,0,c.width,c.height);b.drawImage(c,0,0);c.width=c.height=1;below.opacity=100;this.layerPixels.delete(below);this.dropLayer(active);this.layers.splice(index,1);this.activeId=below.id}
    this.layerChanged(flatten?"Visible layers flattened · Undo restores the stack":"Merged down · Undo restores both layers")
  }
  private layerOperation(op:string){
    if(op==="layer-menu"){this.layerMenuOpen=!this.layerMenuOpen;this.renderControls();this.controls.querySelector<HTMLButtonElement>('[data-op="layer-menu"]')?.focus({preventScroll:true});return}
    if(op.startsWith("layer-visible:")||op.startsWith("layer-lock:")){const [action,id]=op.split(":");const layer=this.layers.find(l=>l.id===id);if(!layer)return;this.snapshot(undefined,true);if(action==="layer-visible")layer.visible=!layer.visible;else layer.locked=!layer.locked;this.layerChanged("Layer updated");this.controls.querySelector<HTMLButtonElement>(`[data-op="${op}"]`)?.focus({preventScroll:true});return}
    if(op==="layer-panel"||op==="layer-jump"){this.setDrawer(op==="layer-jump"?"layers":"none");return}
    if(op==="layer-add"||op==="layer-duplicate"){this.addLayer(false,op==="layer-duplicate");return}
    if(op==="layer-merge"||op==="layer-merge-down"){this.mergeLayers(op==="layer-merge");return}
    if(op.startsWith("layer-select:")){this.activateLayer(op.slice(13));return}
    if(op==="layer-artwork"||op==="layer-underpaint"){this.activateLayer(op.slice(6));return}
    const l=this.activeLayer(),i=this.layers.indexOf(l)
    if(op==="layer-delete"&&(this.layers.length===1||l.locked))return
    if(op==="layer-up"&&i===this.layers.length-1||op==="layer-down"&&i===0)return
    if(op==="layer-rename"){const name=this.controls.querySelector<HTMLInputElement>('[data-setting="layer-name"]')?.value.trim().slice(0,80);if(!name||name===l.name)return;this.snapshot(undefined,true);l.name=name}
    else if(op==="layer-visible"||op==="layer-lock"){this.snapshot(undefined,true);if(op==="layer-visible")l.visible=!l.visible;else l.locked=!l.locked}
    else if(op==="layer-delete"){this.snapshot(undefined,true);this.dropLayer(l);this.layers.splice(i,1);this.activeId=this.layers[Math.max(0,i-1)].id}
    else if(op==="layer-up"||op==="layer-down"){this.snapshot(undefined,true);this.layers.splice(i,1);this.layers.splice(i+(op==="layer-up"?1:-1),0,l)}
    else return
    this.layerChanged("Layer updated");this.controls.querySelector<HTMLButtonElement>(`[data-op="${["layer-rename","layer-delete"].includes(op)?"layer-menu":op}"]`)?.focus({preventScroll:true})
  }
  private layerControls(){
    const l=this.activeLayer(),under=this.layers.some(v=>v.id==="underpaint")
    const row=(layer:EditLayer)=>{
      const active=layer.id===this.activeId,select=layer.id==="artwork"||layer.id==="underpaint"?`layer-${layer.id}`:`layer-select:${layer.id}`
      const toggle=(action:string,label:string,icon:string,pressed:boolean)=>`<button type="button" class="ss-icon-button ss-edit-layer-icon" data-op="${action}${active?"":":"+layer.id}" title="${label} ${finalizeEscape(layer.name)}" aria-label="${label} ${finalizeEscape(layer.name)}" aria-pressed="${pressed}">${editIcon(icon)}</button>`
      return `<div class="ss-edit-layer-row" data-active="${active}">${toggle("layer-visible",layer.visible?"Hide":"Show",layer.visible?"layer-eye":"layer-eye-off",layer.visible)}<button type="button" class="ss-button ss-edit-layer-select" data-op="${select}" aria-pressed="${active}" title="${finalizeEscape(layer.name)}"><canvas class="ss-edit-layer-thumb" data-thumb="${layer.id}" width="28" height="28" aria-hidden="true"></canvas><span>${finalizeEscape(layer.name)}</span><small>${layer.opacity}%</small></button>${toggle("layer-lock",layer.locked?"Unlock":"Lock",layer.locked?"layer-locked":"layer-unlocked",layer.locked)}</div>`
    }
    return `<section class="ss-edit-layers" aria-label="Paint layers"><div class="ss-edit-section-head"><strong>Layers</strong><small>${this.layers.length}/${EDIT_MAX_LAYERS} · Local</small></div>${l?`<label class="ss-edit-layer-opacity"><span>Opacity</span><input type="range" min="0" max="100" value="${l.opacity}" data-setting="layer-opacity" aria-label="Layer opacity"><output data-value="layer-opacity">${l.opacity}</output></label>`:""}<div class="ss-edit-layer-list">${[...this.layers].reverse().map(row).join("")}</div><div class="ss-edit-layer-toolbar">${this.iconOp("layer-add","Add layer","layer-plus")}${under?"":this.iconOp("layer-underpaint","Add underpaint","layers")}${this.iconOp("layer-up","Move layer up","layer-up")}${this.iconOp("layer-down","Move layer down","layer-down")}<span></span><button type="button" class="ss-icon-button ss-edit-action-icon" data-op="layer-menu" title="More layer actions" aria-label="More layer actions" aria-expanded="${this.layerMenuOpen}" aria-controls="ss-edit-layer-actions">${editIcon("layer-more")}</button></div>${l?`<div class="ss-edit-layer-actions" id="ss-edit-layer-actions" ${this.layerMenuOpen?"":"hidden"}><div class="ss-edit-pair"><input class="ss-input" data-setting="layer-name" aria-label="Layer name" maxlength="80" value="${finalizeEscape(l.name)}">${this.op("layer-rename","Rename")}</div>${this.op("layer-duplicate","Duplicate layer")}${this.op("layer-merge-down","Merge down")}${this.op("layer-merge","Flatten visible")}${this.op("layer-delete","Delete layer")}</div>`:""}<small>Paint on active layer · Export visible</small></section>`
  }
  private refreshLayerThumbs(activeOnly=false){
    for(const thumb of this.controls.querySelectorAll<HTMLCanvasElement>("canvas[data-thumb]")){
      const l=this.layers.find(v=>v.id===thumb.dataset.thumb);if(!l||(activeOnly&&l.id!==this.activeId))continue
      const ctx=thumb.getContext("2d");if(!ctx)continue
      const scale=Math.min(thumb.width/l.canvas.width,thumb.height/l.canvas.height),w=l.canvas.width*scale,h=l.canvas.height*scale
      ctx.clearRect(0,0,thumb.width,thumb.height);ctx.drawImage(l.canvas,(thumb.width-w)/2,(thumb.height-h)/2,w,h)
    }
  }
  private resizeControls(){return `<div class="ss-edit-divider"></div><strong>Canvas size</strong><small>Resize without scaling pixels.</small><div class="ss-edit-pair"><label>Width (px)<input class="ss-input" type="number" min="1" max="${EDIT_MAX_SIDE}" step="1" data-setting="canvas-width" value="${this.overlay.width}"></label><label>Height (px)<input class="ss-input" type="number" min="1" max="${EDIT_MAX_SIDE}" step="1" data-setting="canvas-height" value="${this.overlay.height}"></label></div><div class="ss-edit-anchor-row"><div class="ss-edit-anchor" role="group" aria-label="Canvas anchor">${["Top left","Top","Top right","Left","Center","Right","Bottom left","Bottom","Bottom right"].map((name,i)=>`<button type="button" class="ss-icon-button" data-op="anchor-${i}" title="${name}" aria-label="${name} anchor" aria-pressed="${i===this.resizeAnchor}"><span></span></button>`).join("")}</div><svg class="ss-edit-anchor-preview" viewBox="0 0 100 76" aria-label="Original and resized canvas"></svg></div><small data-resize-caption></small>${this.op("canvas-resize","Apply canvas size")}`}
  private updateResizePreview(){const svg=this.controls.querySelector<SVGElement>(".ss-edit-anchor-preview"),caption=this.controls.querySelector<HTMLElement>("[data-resize-caption]");if(!svg||!caption)return;const w=this.overlay.width,h=this.overlay.height,nw=Number(this.controls.querySelector<HTMLInputElement>('[data-setting="canvas-width"]')?.value),nh=Number(this.controls.querySelector<HTMLInputElement>('[data-setting="canvas-height"]')?.value);if(!editCanvasFits(nw,nh,Math.max(1,this.layers.length))){svg.innerHTML="";caption.textContent="Invalid canvas dimensions or memory limit.";return}const {x,y}=editCanvasOffset(w,h,nw,nh,this.resizeAnchor),left=Math.min(0,x),top=Math.min(0,y),right=Math.max(nw,x+w),bottom=Math.max(nh,y+h),scale=Math.min(88/(right-left),64/(bottom-top)),ox=50-(left+right)*scale/2,oy=38-(top+bottom)*scale/2;svg.innerHTML=`<rect x="${ox}" y="${oy}" width="${nw*scale}" height="${nh*scale}" fill="var(--ss-accent-soft)" stroke="var(--ss-accent)"/><rect x="${ox+x*scale}" y="${oy+y*scale}" width="${w*scale}" height="${h*scale}" fill="var(--ss-muted)" fill-opacity=".18" stroke="var(--ss-muted)" stroke-dasharray="3 2"/>`;const sides=[['left',x],['right',nw-w-x],['top',y],['bottom',nh-h-y]] as const;caption.textContent=sides.filter(([,n])=>n!==0).map(([name,n])=>`${name}: ${n>0?'+':''}${n}px`).join(' · ')||'No size change';}
  private transformCanvas(op:string,nw:number,nh:number,dx=0,dy=0){
    const w=this.overlay.width,h=this.overlay.height;if(!editCanvasFits(nw,nh,this.layers.length)){this.say("Canvas exceeds the dimension or layer memory limit.",true);return}
    // Stage all replacement canvases before swapping the live document. An
    // allocation failure must not leave some layers at the old dimensions.
    const next:EditLayer[]=[]
    try{
      for(const {canvas,...meta} of this.layers){const l=this.makeLayer(meta,nw,nh);next.push(l);const c=l.canvas.getContext("2d")!;if(op==="rotate"){c.translate(h,0);c.rotate(Math.PI/2)}else if(op==="flip"){c.translate(w,0);c.scale(-1,1)}c.drawImage(canvas,dx,dy);c.resetTransform()}
      const mask=editTransformMask(this.mask,w,h,nw,nh,op,dx,dy),extension=editExtensionMask(this.extensionMask,w,h,nw,nh,op,dx,dy);this.snapshot(undefined,true);this.extensionMask=extension;this.clonePoint=null;this.clonePick=false;this.clearLayers();this.layers=next;this.mask=mask;this.overlay.width=nw;this.overlay.height=nh;this.hideCursor();this.layout();this.layerChanged("Canvas transformed · layers preserved")
    }catch(error){for(const l of next)if(!this.layers.includes(l))this.dropLayer(l);throw error}
  }
  private moveLayer(dx:number,dy:number){
    if(!dx&&!dy||!this.canPaint())return
    const l=this.activeLayer(),{canvas,...meta}=l,next=this.makeLayer(meta);next.canvas.getContext("2d")!.drawImage(canvas,dx,dy);this.snapshot(undefined,true);this.layers[this.layers.indexOf(l)]=next;this.dropLayer(l);this.layerChanged("Layer moved · Undo restores clipped pixels")
  }

  showSourceStatus(message:string,error=false):void{if(!this.disposed)this.say(message,error)}
  private say(message:string,error=false){this.status.textContent=message;this.status.dataset.error=String(error)}
  private report=(error:unknown)=>{if(!this.disposed)this.say(error instanceof Error?error.message:String(error),true)}
  private sync(){
    const loaded=Boolean(this.source),selected=this.mask.some(v=>v>0)
    this.root.querySelectorAll<HTMLButtonElement>("button[data-drawer],button[data-tool], [data-edit='undo'],[data-edit='redo'],[data-edit='download'],[data-edit='download-webp'],[data-edit='finalize'],[data-edit='save'],[data-edit='replace'],[data-edit='sample'],[data-edit='fit'],[data-edit='zoom-in'],[data-edit='zoom-out'],[data-op]").forEach(b=>{const k=b.dataset.edit,op=b.dataset.op;b.disabled=!loaded||(this.busy&&!(this.saving&&(k==="download"||k==="download-webp")))||Boolean(this.pointer)||(b.dataset.tool==="smart"&&!this.services.smart)||(k==="finalize"&&!this.services.finalize)||(op==="layer-merge"&&this.layers.length===1&&this.activeLayer()?.visible&&this.activeLayer()?.opacity===100&&!this.activeLayer()?.locked)||(op==="layer-add"||op==="layer-duplicate"||op==="layer-underpaint"&&!this.layers.some(l=>l.id==="underpaint"))&&!this.canAddLayer()||(op==="layer-delete"&&(this.layers.length===1||this.activeLayer()?.locked))||(op==="layer-up"&&this.layers.indexOf(this.activeLayer())===this.layers.length-1)||(op==="layer-down"&&this.layers.indexOf(this.activeLayer())===0)||(op==="layer-merge-down"&&(!this.canPaint(false)||!this.layers[this.layers.indexOf(this.activeLayer())-1]?.visible||this.layers[this.layers.indexOf(this.activeLayer())-1]?.locked))||(op!==undefined&&["clear","despill","fill-selection","move-layer"].includes(op)&&!this.canPaint(false))||(op?.startsWith("pen-")&&((op==="pen-fill"&&(this.penNodes.length<3||!this.canPaint(false)))||(op==="pen-stroke"&&(this.penNodes.length<2||!this.canPaint(false)))||(op==="pen-close"&&(this.penNodes.length<3))||(["pen-pop","pen-clear"].includes(op)&&!this.penNodes.length)||(op==="pen-insert"&&(this.penNodes.length<2||this.penNodes.length>=256))||(["pen-delete","pen-corner","pen-smooth"].includes(op)&&(this.penSelected<0||this.penSelected>=this.penNodes.length))))||(op==="selection-undo"&&!this.selectionPast.length)||(op==="selection-redo"&&!this.selectionFuture.length)||(k==="undo"&&!this.past.length)||(k==="redo"&&!this.future.length)||(op!==undefined&&["clear","invert","grow","shrink","feather","deselect","crop","fill-selection"].includes(op)&&!selected)})
    const selectionState=this.controls.querySelector<HTMLElement>("[data-selection-state]");if(selectionState)selectionState.textContent=selected?"Active":"None"
    this.root.querySelectorAll<HTMLButtonElement>('[data-edit="pick"],[data-edit="upload"]').forEach(b=>b.disabled=this.busy||Boolean(this.pointer))
    this.controls.querySelectorAll<HTMLInputElement|HTMLSelectElement>("input,select").forEach(el=>el.disabled=this.busy||Boolean(this.pointer)||!loaded)
    this.root.querySelectorAll<HTMLElement>("button[data-tool]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.tool===this.tool)))
    const replace=this.root.querySelector<HTMLButtonElement>('[data-edit="replace"]')!;replace.hidden=!this.target;replace.textContent=this.target?.label||"Replace"
    this.root.querySelector<HTMLElement>('[data-edit="target"]')!.textContent=this.target?`${this.target.label} · original retained`:"Original artwork stays untouched."
    this.root.querySelector<HTMLButtonElement>('[data-edit="stop"]')!.hidden=!this.abort;this.root.dataset.editBusy=String(this.busy);this.root.dataset.editDirty=String(this.dirty)
    this.root.querySelector<HTMLElement>('[data-edit="zoom"]')!.textContent=`${Math.round(this.zoom*100)}%`
    if(loaded)this.meta.textContent=`${this.overlay.width} × ${this.overlay.height} · PNG · ${this.dirty?"Unsaved changes":"Alpha"}`
  }
  private async decode(image:CurrentImage,captureSource=false):Promise<HTMLImageElement>{
    const src=image.id?`/api/v1/images/${encodeURIComponent(image.id)}`:image.url||image.src
    let url=src,object="",original:Blob|null=null
    if(!/^(blob:|data:image\/)/.test(src)||captureSource&&/^(blob:|data:image\/webp)/.test(src)){const response=await fetch(src,{credentials:"same-origin",redirect:"error"});if(!response.ok)throw new Error("Could not read original artwork.");const blob=await response.blob();if(blob.size>50*1024*1024)throw new Error("Choose an image below 50 MB.");url=object=URL.createObjectURL(blob);if(blob.type==="image/webp")original=blob}
    try{const bitmap=new Image();bitmap.src=url;await bitmap.decode();const w=bitmap.naturalWidth,h=bitmap.naturalHeight;if(!w||!h||w*h>EDIT_MAX_PIXELS||Math.max(w,h)>EDIT_MAX_SIDE)throw new Error("Local editor supports up to 16 megapixels and 8192px per side. The original was not resized.");if(captureSource)this.openedWebp=original;return bitmap}finally{if(object)URL.revokeObjectURL(object)}
  }
  private setPixels(frame:EditFrame){
    this.clearPen();
    const next:EditLayer[]=[]
    try{for(const {pixels,...meta} of frame.layers){const l=this.makeLayer(meta,frame.width,frame.height);next.push(l);l.canvas.getContext("2d")!.putImageData(pixels,0,0);this.layerPixels.set(l,pixels)}}catch(error){for(const l of next)this.dropLayer(l);throw error}
    this.clearLayers();this.layers=next;this.overlay.width=frame.width;this.overlay.height=frame.height;this.activeId=frame.activeId;this.extensionMask=frame.extension??null;this.clonePoint=null;this.clonePick=false;this.mask=frame.mask?.length===frame.width*frame.height?frame.mask:new Uint8Array(frame.width*frame.height);this.resetSelectionHistory();this.syncLayers();this.layout();this.drawSelection();this.renderControls()
  }
  async open(image:CurrentImage,target:EditImageTarget|null=null):Promise<void>{
    if(this.busy||this.pointer){this.say("An edit operation is in progress. Wait for it to finish and reopen the illustration.",true);return}
    if((this.dirty||this.layers.length>1||this.penNodes.length)&&!window.confirm(this.dirty||this.penNodes.length?"Discard unsaved pixel edits or draft path and open another image?":"Open another image? Saved PNGs are retained, but editable layers are not.")){this.say("Kept the current artwork.");return}
    const epoch=++this.epoch;this.busy=true;this.say("Reading original artwork…");this.sync()
    try{const bitmap=await this.decode(image,true);if(this.disposed||epoch!==this.epoch)return;this.clearPen();this.resetArtwork(bitmap);this.layerMenuOpen=false;this.source=image;this.saved=image.id?image:null;this.deliverySaved=null;this.extensionMask=null;this.clonePoint=null;this.clonePick=false;this.target=target;this.mask=new Uint8Array(this.overlay.width*this.overlay.height);this.past=[];this.future=[];this.resetSelectionHistory();this.hideCursor();this.dirty=false;this.title.textContent=image.label;this.surface.hidden=false;this.root.querySelector<HTMLElement>(".ss-edit-empty")!.hidden=true;this.fit=true;this.layout();this.drawSelection();this.say("Ready · select a tool")}
    catch(error){this.report(error)}finally{if(!this.disposed&&epoch===this.epoch){this.busy=false;this.renderControls()}}
  }
  private layout(){if(!this.source)return;const w=this.overlay.width,h=this.overlay.height;if(this.fit){const vw=this.viewport.clientWidth,vh=this.viewport.clientHeight;if(vw>0&&vh>0)this.zoom=Math.min(1,Math.max(.02,Math.min((vw-28)/w,(vh-28)/h)))}this.surface.style.width=`${w*this.zoom}px`;this.surface.style.height=`${h*this.zoom}px`;this.root.querySelector<HTMLElement>('[data-edit="zoom"]')!.textContent=`${Math.round(this.zoom*100)}%`;this.drawPen()}
  private snapshot(image?:ImageData,preserveSelection=false){this.past.push(this.capture(image,preserveSelection));this.future=[];this.trimFrames(this.past)}
  private changed(pixels=true){if(pixels){this.layerPixels.delete(this.activeLayer());this.refreshLayerThumbs(true)}this.resetSelectionHistory();this.revision++;this.dirty=true;this.openedWebp=null;this.saved=null;this.deliverySaved=null;this.drawSelection();this.sync()}
  private drawSelection(){const ctx=this.overlay.getContext("2d")!;ctx.clearRect(0,0,this.overlay.width,this.overlay.height);if(!this.mask.some(v=>v>0))return;const w=this.overlay.width,h=this.overlay.height,im=ctx.createImageData(w,h);for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*w+x;if(!this.mask[i])continue;const p=i*4,edge=x===0||y===0||x===w-1||y===h-1||!this.mask[i-1]||!this.mask[i+1]||!this.mask[i-w]||!this.mask[i+w];if(edge){const c=(Math.floor((x+y)/4)%2)*255;im.data[p]=im.data[p+1]=im.data[p+2]=c;im.data[p+3]=255}else{im.data[p]=154;im.data[p+1]=145;im.data[p+2]=255;im.data[p+3]=Math.round(this.mask[i]*.16)}}ctx.putImageData(im,0,0)}
  private xy(e:PointerEvent){const r=this.overlay.getBoundingClientRect();return{x:Math.min(this.overlay.width-1,Math.max(0,Math.floor((e.clientX-r.left)*this.overlay.width/r.width))),y:Math.min(this.overlay.height-1,Math.max(0,Math.floor((e.clientY-r.top)*this.overlay.height/r.height)))}}
  private down=(e:PointerEvent)=>{if(!this.source||this.busy||this.pointer||e.button!==0||!["move","hand","wand","smart","lasso","rectangle","brush","pen","picker","bucket","gradient","erase","smudge","clone","liquify","crop"].includes(this.tool))return;e.preventDefault();const p=this.xy(e);if(this.tool==="clone"&&(e.altKey||this.clonePick||!this.clonePoint)){this.clonePoint=p;this.clonePick=false;this.renderControls();this.say(`Clone source · ${p.x}, ${p.y}`);return}if(this.tool==="picker"||(this.tool==="brush"&&e.altKey)){if(this.tool==="brush")this.sampleReturn="brush";this.sample(p);return}if((this.brushTools()||this.tool==="move"||this.tool==="pen"||this.tool==="bucket"||this.tool==="gradient")&&!this.canPaint())return;if(this.tool==="pen"&&this.penInsert){this.insertPenNode(p);return}if(this.tool==="bucket"){this.fill(p);return}if(this.tool==="smart"){void this.smartSelect(p,e.shiftKey?"add":e.altKey?"subtract":this.mode);return}if(this.tool==="wand"){this.select(editCombineSelection(this.mask,editWand(this.read().data,this.overlay.width,this.overlay.height,p.x,p.y,this.tolerance,this.contiguous,true),e.shiftKey?"add":e.altKey?"subtract":this.mode));this.drawSelection();this.sync();this.say("Selection ready · clear, refine or crop");return}this.pointer={id:e.pointerId,start:p,last:p,points:[p],scrollX:this.viewport.scrollLeft,scrollY:this.viewport.scrollTop,clientX:e.clientX,clientY:e.clientY,mutated:false};this.overlay.setPointerCapture(e.pointerId);if(this.tool==="pen"){
      const hit=this.penHit(p);if(hit){this.penSelected=hit.index;this.penDrag={...hit,original:{...this.penNodes[hit.index]}}}
      else if(this.penClosed||this.penNodes.length>=256){this.pointer=null;this.say("Open or apply the current path before adding more points.");this.sync();return}
      else{this.penPending={...p,dx:0,dy:0};this.penSelected=this.penNodes.length}
      this.drawPen()
    }if(this.brushTools()){this.showCursor(p);if(this.tool!=="liquify"){this.strokeBase=this.read();this.strokeSelection=this.mask.some(v=>v>0);if(this.tool==="clone"){this.cloneOffset={x:this.clonePoint!.x-p.x,y:this.clonePoint!.y-p.y};if(this.cloneComposite){const temp=this.composite();this.cloneSnapshot=temp.getContext("2d")!.getImageData(0,0,temp.width,temp.height);temp.width=temp.height=1}else this.cloneSnapshot=this.strokeBase}if(this.tool!=="smudge"){this.strokeCoverage=new Uint8Array(this.mask.length);this.strokeDistance=this.strokeNext=0;this.strokeFinalLength=null;this.strokePoints=[p];this.pointer.mutated=this.stroke(p,p)}}}this.sync() }
  private stroke(a:{x:number;y:number},b:{x:number;y:number}){
    const base=this.strokeBase,coverage=this.strokeCoverage;if(!base||!coverage)return false
    if(this.tool!=="clone"&&this.customTip())return this.stampSegment(a,b)
    const ctx=this.activeCtx(),w=base.width,h=base.height,r=this.brush/2,margin=Math.ceil(r+1),left=Math.max(0,Math.min(a.x,b.x)-margin),top=Math.max(0,Math.min(a.y,b.y)-margin),right=Math.min(w,Math.max(a.x,b.x)+margin+1),bottom=Math.min(h,Math.max(a.y,b.y)+margin+1)
    const im=ctx.getImageData(left,top,right-left,bottom-top),color=this.colorRGB(),erase=this.tool==="erase",out=new Uint8ClampedArray(4);let changed=false
    for(let y=top;y<bottom;y++)for(let x=left;x<right;x++){
      const i=y*w+x,k=i*4,j=((y-top)*im.width+x-left)*4
      if(!erase&&this.lockAlpha&&!base.data[k+3])continue
      const strength=Math.round(255*editBrushCoverage(x,y,a.x,a.y,b.x,b.y,r,this.hardness/100));if(strength<=coverage[i])continue;coverage[i]=strength
      const amount=strength/255*this.opacity/100*(this.strokeSelection?this.mask[i]/255:1);if(!amount)continue
      if(this.tool==="clone"&&this.cloneSnapshot){const sx=x+this.cloneOffset.x,sy=y+this.cloneOffset.y;if(sx<0||sx>=w||sy<0||sy>=h)continue;editClonePixel(out,base.data,k,this.cloneSnapshot.data,(sy*w+sx)*4,amount,this.lockAlpha)}
      else editPaintPixel(out,0,base.data,k,color,amount,erase,this.lockAlpha)
      if(out.some((v,c)=>v!==im.data[j+c])){im.data.set(out,j);changed=true}
    }
    if(changed)ctx.putImageData(im,left,top);return changed
  }
  private tipAspect(){return Math.max(.08,this.tipRoundness/100*(this.brushTip==="ellipse"?.48:this.brushTip==="chisel"?.32:1))}
  private taperLength(){return this.brush*(this.tipTaper/100*4+(this.brushTip==="tapered"?2:0))}
  private customTip(){return this.brushTip!=="round"||this.tipRoundness!==100||this.tipSpacing!==15||this.tipTaper!==0||this.tipFollow}
  private stampSegment(a:EditPoint,b:EditPoint){
    const d=Math.hypot(b.x-a.x,b.y-a.y),start=this.strokeDistance,end=start+d,spacing=Math.max(1,this.brush*this.tipSpacing/100),angle=(this.tipAngle*Math.PI/180)+(this.tipFollow&&d?Math.atan2(b.y-a.y,b.x-a.x):0),cos=Math.cos(angle),sin=Math.sin(angle);let changed=false
    while(this.strokeNext<=end+1e-6){const t=d?Math.max(0,Math.min(1,(this.strokeNext-start)/d)):0,x=a.x+(b.x-a.x)*t,y=a.y+(b.y-a.y)*t;changed=this.stampTip(x,y,cos,sin,this.strokeNext)||changed;this.strokeNext+=spacing}
    this.strokeDistance=end;return changed
  }
  private stampTip(cx:number,cy:number,cos:number,sin:number,distance:number){
    const base=this.strokeBase,coverage=this.strokeCoverage;if(!base||!coverage)return false
    const taper=this.taperLength(),total=this.strokeFinalLength,scale=taper&&total!==0?Math.max(.08,Math.min(1,distance/taper,total===null?1:(total-distance)/taper)):1,r=Math.max(.25,this.brush/2*scale),aspect=this.tipAspect(),margin=Math.ceil(r*(this.brushTip==="chisel"?Math.hypot(1,aspect):1)+1),w=base.width,h=base.height,left=Math.max(0,Math.floor(cx-margin)),right=Math.min(w,Math.ceil(cx+margin+1)),top=Math.max(0,Math.floor(cy-margin)),bottom=Math.min(h,Math.ceil(cy+margin+1));if(right<=left||bottom<=top)return false
    const ctx=this.activeCtx(),im=ctx.getImageData(left,top,right-left,bottom-top),color=this.colorRGB(),erase=this.tool==="erase",out=new Uint8ClampedArray(4),hardness=this.brushTip==="soft"?Math.min(.25,this.hardness/100):this.hardness/100;let changed=false
    for(let y=top;y<bottom;y++)for(let x=left;x<right;x++){const i=y*w+x,k=i*4,j=((y-top)*im.width+x-left)*4;if(!erase&&this.lockAlpha&&!base.data[k+3])continue;const strength=Math.round(255*editTipCoverage(x,y,cx,cy,r,aspect,cos,sin,hardness,this.brushTip));if(strength<=coverage[i])continue;coverage[i]=strength;const amount=strength/255*this.opacity/100*(this.strokeSelection?this.mask[i]/255:1);if(!amount)continue;editPaintPixel(out,0,base.data,k,color,amount,erase,this.lockAlpha);if(out.some((v,c)=>v!==im.data[j+c])){im.data.set(out,j);changed=true}}
    if(changed)ctx.putImageData(im,left,top);return changed
  }
  private finishTipStroke(mutated:boolean){
    if(!this.customTip()||!this.strokeBase||!this.strokeCoverage)return mutated
    const length=this.strokeDistance,taper=this.taperLength(),points=this.strokePoints
    if(taper){this.activeCtx().putImageData(this.strokeBase,0,0);this.strokeCoverage.fill(0);this.strokeDistance=this.strokeNext=0;this.strokeFinalLength=length;mutated=false;for(let i=0;i<points.length;i++)mutated=this.stampSegment(points[Math.max(0,i-1)],points[i])||mutated}
    const last=points.at(-1),prev=points.at(-2);if(last){const angle=this.tipAngle*Math.PI/180+(this.tipFollow&&prev?Math.atan2(last.y-prev.y,last.x-prev.x):0);mutated=this.stampTip(last.x,last.y,Math.cos(angle),Math.sin(angle),length)||mutated}return mutated
  }
  private smudge(a:EditPoint,b:EditPoint){
    const dx=b.x-a.x,dy=b.y-a.y,d=Math.hypot(dx,dy),r=Math.max(.5,this.brush/2);if(!d)return false;const steps=Math.min(128,Math.max(1,Math.ceil(d/Math.max(1,r/4)))),sx=dx/steps,sy=dy/steps,ctx=this.activeCtx(),w=this.overlay.width,h=this.overlay.height;let changed=false
    for(let i=1;i<=steps;i++){const x=a.x+sx*i,y=a.y+sy*i,margin=Math.ceil(r+Math.hypot(sx,sy)+2),left=Math.max(0,Math.floor(x-margin)),top=Math.max(0,Math.floor(y-margin)),right=Math.min(w,Math.ceil(x+margin+1)),bottom=Math.min(h,Math.ceil(y+margin+1));if(right<=left||bottom<=top)continue;const im=ctx.getImageData(left,top,right-left,bottom-top);if(editSmudgeRegion(im.data,im.width,im.height,x-left,y-top,sx,sy,r,this.hardness/100,this.smudgeStrength/100,this.lockAlpha,this.strokeSelection?this.mask:null,w,left,top)){ctx.putImageData(im,left,top);changed=true}}
    return changed
  }
  private gradientGuide(a:EditPoint,b:EditPoint){this.drawSelection();const ctx=this.overlay.getContext("2d")!,scale=1/Math.max(.02,this.zoom);ctx.save();ctx.strokeStyle="#fff";ctx.lineWidth=1.5*scale;ctx.setLineDash([4*scale,3*scale]);ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);if(this.gradientMode==="radial"){ctx.moveTo(a.x+Math.hypot(b.x-a.x,b.y-a.y),a.y);ctx.arc(a.x,a.y,Math.hypot(b.x-a.x,b.y-a.y),0,Math.PI*2)}ctx.stroke();ctx.restore()}
  private applyGradient(a:EditPoint,b:EditPoint){
    if(!this.canPaint()||a.x===b.x&&a.y===b.y){this.drawSelection();this.sync();return}const im=this.read(),from=this.colorRGB(),to=[1,3,5].map(i=>parseInt(this.gradientColor.slice(i,i+2),16)),out=new Uint8ClampedArray(4),color=[0,0,0],selected=this.mask.some(Boolean),radial=this.gradientMode==="radial",transparent=this.gradientEnd==="transparent";let changed=false
    for(let y=0;y<im.height;y++)for(let x=0;x<im.width;x++){const i=y*im.width+x,k=i*4;if(selected&&!this.mask[i]||this.lockAlpha&&!im.data[k+3])continue;const t=editGradientFraction(x,y,a,b,radial),amount=this.opacity/100*(selected?this.mask[i]/255:1)*(transparent?1-t:1);if(!amount)continue;for(let c=0;c<3;c++)color[c]=transparent?from[c]:from[c]+(to[c]-from[c])*t;editPaintPixel(out,0,im.data,k,color,amount,false,this.lockAlpha);if(out.some((v,c)=>v!==im.data[k+c])){if(!changed){this.snapshot(undefined,true);changed=true}im.data.set(out,k)}}
    if(changed){this.activeCtx().putImageData(im,0,0);this.changed();this.say("Gradient applied to active layer")}else{this.drawSelection();this.sync();this.say("No pixels changed · check selection and transparency lock")}
  }
  private warp(a:{x:number;y:number},b:{x:number;y:number}){
    const r=Math.max(1,this.brush/2),dx=b.x-a.x,dy=b.y-a.y,d=Math.hypot(dx,dy);if(!d)return
    // Limit each stamp and subdivide long pointer moves; local reads only.
    const steps=Math.min(64,Math.max(1,Math.ceil(d/Math.max(1,r/3))))
    const ctx=this.activeCtx(),w=this.overlay.width,h=this.overlay.height
    for(let i=1;i<=steps;i++){
      const x=a.x+dx*i/steps,y=a.y+dy*i/steps,margin=Math.ceil(r*1.5)+2
      const left=Math.max(0,Math.floor(x-margin)),top=Math.max(0,Math.floor(y-margin)),right=Math.min(w,Math.ceil(x+margin)),bottom=Math.min(h,Math.ceil(y+margin))
      if(right<=left||bottom<=top)continue
      const im=ctx.getImageData(left,top,right-left,bottom-top)
      editPushPixels(im.data,im.width,im.height,x-left,y-top,dx/steps,dy/steps,r,this.warpStrength/100)
      ctx.putImageData(im,left,top)
    }
  }
  private move=(e:PointerEvent)=>{if(!this.source||this.busy)return;const next=this.xy(e);if(this.brushTools())this.showCursor(next);const p=this.pointer;if(!p||p.id!==e.pointerId)return;if(this.tool==="pen"){this.updatePenHandle(e,p);return}if(this.tool==="gradient"){p.last=next;this.gradientGuide(p.start,next);return}if(this.tool==="hand"){this.viewport.scrollLeft=p.scrollX+p.clientX-e.clientX;this.viewport.scrollTop=p.scrollY+p.clientY-e.clientY;return}if(this.tool==="move"){const dx=Math.round((e.clientX-p.clientX)/this.zoom),dy=Math.round((e.clientY-p.clientY)/this.zoom);this.activeLayer().canvas.style.transform=`translate(${dx*this.zoom}px,${dy*this.zoom}px)`;return}if(this.brushTools()){if(this.tool==="liquify"){if(next.x!==p.last.x||next.y!==p.last.y){if(!p.mutated){this.snapshot();p.mutated=true}this.warp(p.last,next)}}else if(this.tool==="smudge")p.mutated=this.smudge(p.last,next)||p.mutated;else{if(this.customTip()&&(next.x!==p.last.x||next.y!==p.last.y))this.strokePoints.push(next);p.mutated=this.stroke(p.last,next)||p.mutated}p.last=next;return}p.points.push(next);p.last=next;this.drawSelection();const ctx=this.overlay.getContext("2d")!;ctx.save();ctx.strokeStyle="#fff";ctx.lineWidth=Math.max(1,1/this.zoom);ctx.setLineDash([5/this.zoom,4/this.zoom]);ctx.beginPath();if(this.tool==="lasso"){ctx.moveTo(p.start.x,p.start.y);for(const v of p.points)ctx.lineTo(v.x,v.y)}else ctx.rect(p.start.x,p.start.y,next.x-p.start.x,next.y-p.start.y);ctx.stroke();ctx.restore()}
  private up=(e:PointerEvent)=>{const p=this.pointer;if(!p||p.id!==e.pointerId)return;this.pointer=null;const end=this.xy(e);if(this.tool==="pen"){this.updatePenHandle(e,p);if(this.penPending)this.penNodes.push(this.penPending);this.penPending=null;this.penDrag=null;this.drawPen();this.sync();return}if(this.tool==="move"){this.activeLayer().canvas.style.transform="";try{this.moveLayer(Math.round((e.clientX-p.clientX)/this.zoom),Math.round((e.clientY-p.clientY)/this.zoom))}catch(error){this.report(error)}this.sync();return}if(this.tool==="gradient"){this.applyGradient(p.start,end);return}if(this.brushTools()){if(end.x!==p.last.x||end.y!==p.last.y){if(this.tool==="smudge")p.mutated=this.smudge(p.last,end)||p.mutated;else if(this.tool!=="liquify"){if(this.customTip())this.strokePoints.push(end);p.mutated=this.stroke(p.last,end)||p.mutated}}if(this.tool==="brush"||this.tool==="erase")p.mutated=this.finishTipStroke(p.mutated);this.finishStroke(p.mutated);if(p.mutated)this.changed();else this.sync();if(e.pointerType==="touch")this.hideCursor();return}if(this.tool==="hand"){this.sync();return}const tmp=document.createElement("canvas");tmp.width=this.overlay.width;tmp.height=this.overlay.height;const c=tmp.getContext("2d")!;c.fillStyle="#fff";if(this.tool==="lasso"){c.beginPath();c.moveTo(p.start.x,p.start.y);for(const v of p.points)c.lineTo(v.x,v.y);c.lineTo(end.x,end.y);c.closePath();c.fill()}else c.fillRect(Math.min(p.start.x,end.x),Math.min(p.start.y,end.y),Math.abs(end.x-p.start.x)+1,Math.abs(end.y-p.start.y)+1);const data=c.getImageData(0,0,tmp.width,tmp.height).data,next=new Uint8Array(tmp.width*tmp.height);for(let i=0;i<next.length;i++)next[i]=data[i*4+3];this.select(editCombineSelection(this.mask,next,e.shiftKey?"add":e.altKey?"subtract":this.mode));tmp.width=tmp.height=1;this.drawSelection();this.sync()}
  private finishStroke(mutated:boolean){if(mutated&&this.strokeBase)this.snapshot(this.strokeBase);this.strokeBase=null;this.strokeCoverage=null;this.cloneSnapshot=null;this.strokePoints=[];this.strokeFinalLength=null}
  private cancelPointer=(e:PointerEvent)=>{if(this.pointer?.id!==e.pointerId)return;const mutated=this.pointer.mutated;this.pointer=null;if(this.tool==="pen"){if(this.penDrag)this.penNodes[this.penDrag.index]=this.penDrag.original;this.penDrag=null;this.penPending=null;this.penSelected=Math.min(this.penSelected,this.penNodes.length-1);this.drawPen();this.sync();return}if(this.tool==="move")this.activeLayer().canvas.style.transform="";this.finishStroke(mutated);if(this.brushTools()&&mutated)this.changed();else{this.drawSelection();this.sync()}this.hideCursor()}
  private penHit(p:EditPoint):{index:number;kind:"node"|"in"|"out"}|null{
    const radius=7/Math.max(.02,this.zoom),n=this.penNodes[this.penSelected]
    if(n){const inc=editPenIn(n),out=editPenOut(n);for(const [kind,h] of [["in",inc],["out",out]] as const)if(Math.hypot(h.x-n.x,h.y-n.y)>radius&&Math.hypot(h.x-p.x,h.y-p.y)<=radius)return{index:this.penSelected,kind}}
    let best=-1,distance=radius;this.penNodes.forEach((v,i)=>{const d=Math.hypot(v.x-p.x,v.y-p.y);if(d<=distance){best=i;distance=d}});return best<0?null:{index:best,kind:"node"}
  }
  private insertPenNode(p:EditPoint){const hit=editPenNearest(this.penNodes,this.penClosed,p);if(!hit||hit.distance>10/Math.max(.02,this.zoom)||this.penNodes.length>=256){this.say("Click near a path segment to insert a point.");return}const i=hit.index,j=(i+1)%this.penNodes.length,[a,m,b]=editPenSplit(this.penNodes[i],this.penNodes[j],hit.t);this.penNodes[i]=a;this.penNodes[j]=b;this.penNodes.splice(i+1,0,m);this.penSelected=i+1;this.penInsert=false;this.drawPen();this.sync()}
  private updatePenHandle(e:PointerEvent,p:{start:EditPoint;clientX:number;clientY:number}){
    const bound=(v:number)=>Math.max(-EDIT_MAX_SIDE,Math.min(EDIT_MAX_SIDE,v)),dx=bound(Math.round((e.clientX-p.clientX)/this.zoom)),dy=bound(Math.round((e.clientY-p.clientY)/this.zoom)),drag=Math.hypot(e.clientX-p.clientX,e.clientY-p.clientY)>=3
    if(this.penDrag){const {original:n,index,kind}=this.penDrag,inc=editPenIn(n);const next={...n,ix:inc.x-n.x,iy:inc.y-n.y};if(drag){if(kind==="node"){next.x=Math.max(0,Math.min(this.overlay.width-1,n.x+dx));next.y=Math.max(0,Math.min(this.overlay.height-1,n.y+dy))}else if(kind==="in"){next.ix=bound(next.ix+dx);next.iy=bound(next.iy+dy)}else{next.dx=bound(n.dx+dx);next.dy=bound(n.dy+dy)}}this.penNodes[index]=next}
    else this.penPending={...p.start,dx:drag?dx:0,dy:drag?dy:0};this.drawPen()
  }
  private drawPen(){const svg=this.root.querySelector<SVGElement>(".ss-edit-pen-preview");if(!svg)return;const nodes=this.penPending?[...this.penNodes,this.penPending]:this.penNodes;this.root.dataset.editPen=String(this.tool==="pen"&&nodes.length>0);svg.toggleAttribute("hidden",this.tool!=="pen"||!nodes.length);svg.setAttribute("viewBox",`0 0 ${this.overlay.width} ${this.overlay.height}`);const r=3/Math.max(.02,this.zoom);svg.innerHTML=`<path d="${editPenPath(nodes,this.penClosed)}" fill="none" stroke="#18151f" stroke-width="3" vector-effect="non-scaling-stroke"/><path d="${editPenPath(nodes,this.penClosed)}" fill="none" stroke="#c1b2ff" stroke-width="1.5" vector-effect="non-scaling-stroke"/>${nodes.map((n,i)=>{const inc=editPenIn(n),out=editPenOut(n),active=i===this.penSelected;return `${active?`<path d="M ${inc.x} ${inc.y} L ${n.x} ${n.y} L ${out.x} ${out.y}" stroke="#c1b2ff" stroke-width="1" fill="none" vector-effect="non-scaling-stroke"/>${(n.dx||n.dy||n.ix||n.iy)?`<circle cx="${inc.x}" cy="${inc.y}" r="${r}" fill="#c1b2ff"/><circle cx="${out.x}" cy="${out.y}" r="${r}" fill="#c1b2ff"/>`:''}`:''}<rect x="${n.x-r}" y="${n.y-r}" width="${2*r}" height="${2*r}" fill="${active?'#c1b2ff':'#fff'}" stroke="#282334" vector-effect="non-scaling-stroke"/>`}).join("")}`;const count=this.controls.querySelector<HTMLElement>("[data-pen-count]");if(count)count.textContent=`${this.penNodes.length} points${this.penClosed?' · closed':''}`;const close=this.controls.querySelector<HTMLButtonElement>('[data-op="pen-close"]');if(close)close.textContent=this.penClosed?'Open path':'Close path';const insert=this.controls.querySelector<HTMLButtonElement>('[data-op="pen-insert"]');if(insert)insert.setAttribute("aria-pressed",String(this.penInsert))}
  private clearPen(){this.penNodes=[];this.penPending=null;this.penClosed=false;this.penSelected=-1;this.penInsert=false;this.penDrag=null;this.drawPen()}
  private penOperation(op:string){if(op==="pen-clear")this.clearPen();else if(op==="pen-pop"){this.penNodes.pop();this.penClosed=false;this.penSelected=Math.min(this.penSelected,this.penNodes.length-1)}else if(op==="pen-insert"){this.penInsert=!this.penInsert;this.say(this.penInsert?"Click a curve to insert a point.":"Insert mode off.")}else if(op==="pen-delete"){if(this.penSelected>=0&&this.penSelected<this.penNodes.length){this.penNodes.splice(this.penSelected,1);this.penSelected=Math.min(this.penSelected,this.penNodes.length-1);if(this.penNodes.length<3)this.penClosed=false}}else if(op==="pen-corner"||op==="pen-smooth"){const n=this.penNodes[this.penSelected];if(n){if(op==="pen-corner"){n.dx=n.dy=n.ix=n.iy=0}else{const i=this.penSelected,prev=this.penNodes[i-1]??(this.penClosed?this.penNodes.at(-1):undefined)??n,next=this.penNodes[i+1]??(this.penClosed?this.penNodes[0]:undefined)??n;const dx=(next.x-prev.x)/6,dy=(next.y-prev.y)/6;n.dx=dx;n.dy=dy;n.ix=-dx;n.iy=-dy}}}else if(op==="pen-close"&&this.penNodes.length>=3)this.penClosed=!this.penClosed;else if(op==="pen-fill"||op==="pen-stroke"){const fill=op==="pen-fill";if(this.penNodes.length<(fill?3:2)||!this.canPaint())return;const temp=document.createElement("canvas");temp.width=this.overlay.width;temp.height=this.overlay.height;try{const ctx=temp.getContext("2d",{willReadFrequently:true})!,path=new Path2D(editPenPath(this.penNodes,this.penClosed||fill));ctx.fillStyle=ctx.strokeStyle="#fff";ctx.lineWidth=this.brush;ctx.lineJoin="round";ctx.lineCap="round";if(fill)ctx.fill(path);else ctx.stroke(path);const coverage=ctx.getImageData(0,0,temp.width,temp.height).data,im=this.read(),selected=this.mask.some(Boolean),color=this.colorRGB(),out=new Uint8ClampedArray(4);let changed=false;for(let i=0;i<this.mask.length;i++){const k=i*4,amount=coverage[k+3]/255*this.opacity/100*(selected?this.mask[i]/255:1);if(!amount||(this.lockAlpha&&!im.data[k+3]))continue;editPaintPixel(out,0,im.data,k,color,amount,false,this.lockAlpha);if(out.some((v,c)=>v!==im.data[k+c])){if(!changed){this.snapshot(undefined,true);changed=true}im.data.set(out,k)}}if(changed){this.activeCtx().putImageData(im,0,0);this.clearPen();this.changed();this.say("Path rasterized onto active layer")}else this.say("No pixels changed · check selection and transparency lock")}finally{temp.width=temp.height=1}}this.drawPen();this.sync()}
  private setDrawer(drawer:"tool"|"layers"|"none"){const switching=this.root.dataset.editDrawer!==drawer;if(switching){this.drawer=drawer;this.layerMenuOpen=false;const menu=this.controls.querySelector<HTMLElement>(".ss-edit-layer-actions");if(menu)menu.hidden=true;this.controls.querySelector('[data-op="layer-menu"]')?.setAttribute("aria-expanded","false")}this.root.dataset.editDrawer=drawer;this.controls.hidden=drawer==="none";for(const panel of this.controls.querySelectorAll<HTMLElement>("[data-inspector-panel]"))panel.hidden=panel.dataset.inspectorPanel!==drawer;for(const button of this.root.querySelectorAll<HTMLButtonElement>("[data-drawer]"))button.setAttribute("aria-expanded",String(button.dataset.drawer===drawer));if(switching)this.controls.scrollTop=0;this.layout()}
  private brushTipControls(){return `<label>Brush tip</label><div class="ss-edit-tips">${EDIT_BRUSH_TIPS.map(t=>`<button type="button" class="ss-button" data-op="tip-${t.id}" aria-pressed="${this.brushTip===t.id}" title="${t.label}" aria-label="${t.label} tip"><svg viewBox="0 0 48 32" fill="currentColor" aria-hidden="true">${t.preview}</svg><small>${t.label}</small></button>`).join("")}</div><details class="ss-edit-tip-settings" ${this.customTip()?"open":""}><summary>Tip dynamics</summary>${this.range("Angle °","tip-angle",this.tipAngle,0,180)}${this.range("Roundness %","tip-roundness",this.tipRoundness,10,100)}${this.range("Spacing %","tip-spacing",this.tipSpacing,5,100)}${this.range("Taper %","tip-taper",this.tipTaper,0,100)}<label class="ss-edit-check"><input type="checkbox" data-setting="tip-follow" ${this.tipFollow?"checked":""}> Follow stroke direction</label><small>Taper ends are resolved when the stroke finishes.</small></details>`}
  private range(label:string,key:string,value:number,min:number,max:number){return `<label class="ss-edit-range"><span>${label}<output data-value="${key}">${value}</output></span><input type="range" min="${min}" max="${max}" value="${value}" data-setting="${key}"></label>`}
  private op(key:string,label:string){return `<button type="button" class="ss-button" data-op="${key}">${label}</button>`}
  private iconOp(key:string,label:string,icon=key){return `<button type="button" class="ss-icon-button ss-edit-action-icon" data-op="${key}" title="${label}" aria-label="${label}">${editIcon(icon)}</button>`}
  private selectionControls(){return `<div class="ss-edit-divider"></div><section class="ss-edit-selection-tools" aria-label="Selection actions"><div class="ss-edit-section-head"><strong>Selection</strong><small data-selection-state>None</small></div><div class="ss-edit-selection-row">${this.iconOp("selection-undo","Undo selection","undo")}${this.iconOp("selection-redo","Redo selection","redo")}${this.iconOp("select-all","Select all")}${this.iconOp("invert","Invert selection")}${this.iconOp("deselect","Deselect")}</div><div class="ss-edit-edge-row"><span>Adjust edges</span>${this.iconOp("grow","Grow selection 1px")}${this.iconOp("shrink","Shrink selection 1px")}</div><div class="ss-edit-feather-row">${this.range("Feather (px)","feather",this.feather,0,12)}<button type="button" class="ss-button ss-edit-quiet-action" data-op="feather" aria-label="Apply feather" title="Apply feather">Apply</button></div><button type="button" class="ss-button ss-edit-clear-action" data-op="clear" title="Clear selected pixels to transparency (Delete)" aria-label="Clear to transparency">${editIcon("erase")}<span>Clear selected pixels</span><kbd>Del</kbd></button></section>`}
  private async refreshSmart(){if(!this.services.smartOptions||this.smartLoading)return;this.smartLoading=true;this.smartStatus="Discovering SAM2…";this.renderControls();try{const caps=await this.services.smartOptions();if(this.disposed)return;this.smartModels=caps.samModels;this.smartModel=this.smartModels.includes(this.smartModel)?this.smartModel:this.smartModels.find(v=>v.includes("2.1_hiera_small"))||this.smartModels[0]||"";this.smartStatus=this.smartModels.length?"Click an object to select it. First use may download model weights on Swarm's backend.":"Kijai SAM2 nodes unavailable. Install the node pack or use manual selection."}catch(e){this.smartModels=[];this.smartModel="";this.smartStatus=e instanceof Error?e.message:String(e)}finally{this.smartLoading=false;if(!this.disposed&&this.tool==="smart")this.renderControls()}}
  private async smartSelect(point:{x:number;y:number},mode:EditSelectionMode){if(!this.services.smart||!this.smartModel){this.say("Discover SAM2 and choose a model first.",true);return}const epoch=this.epoch,revision=this.revision,w=this.overlay.width,h=this.overlay.height;this.busy=true;const controller=this.abort=new AbortController();this.sync();try{const image=await this.ensureSaved();controller.signal.throwIfAborted();const result=await this.services.smart(image,point,this.smartModel,this.smartDevice,controller.signal,m=>this.say(m));controller.signal.throwIfAborted();const bitmap=await this.decode(result);if(this.disposed||epoch!==this.epoch||revision!==this.revision||controller.signal.aborted)return;if(bitmap.naturalWidth!==w||bitmap.naturalHeight!==h)throw new Error("SAM2 returned a mask with unexpected dimensions. Selection was not changed.");const temp=document.createElement("canvas");temp.width=w;temp.height=h;const ctx=temp.getContext("2d")!;ctx.drawImage(bitmap,0,0);const rgba=ctx.getImageData(0,0,w,h).data,mask=new Uint8Array(w*h);for(let i=0;i<mask.length;i++)mask[i]=Math.round((rgba[i*4]+rgba[i*4+1]+rgba[i*4+2])/3*rgba[i*4+3]/255);temp.width=temp.height=1;this.select(editCombineSelection(this.mask,mask,mode));this.drawSelection();this.say("Smart selection ready · refine, clear, crop or inpaint") }catch(e){this.report(controller.signal.aborted?"Selection stopped":e)}finally{this.busy=false;this.abort=null;if(!this.disposed)this.sync()}}
  private async sendFinalize(){if(!this.source||!this.services.finalize||this.busy)return;this.busy=true;this.sync();try{const image=await this.ensureSaved();if(!this.disposed)this.services.finalize(image)}catch(e){this.report(e)}finally{this.busy=false;if(!this.disposed)this.sync()}}
  private renderControls(){const name=EDIT_TOOLS.find(t=>t[0]===this.tool)?.[1]||"Edit";let html=`<div class="ss-edit-tool-head"><span class="ss-edit-mark">${editIcon(this.tool)}</span><div><small>TOOL PROPERTIES</small><h3>${name}</h3></div></div>`
    if(this.tool==="smart"){html+=`<p>${finalizeEscape(this.smartStatus)}</p><button class="ss-button" data-op="smart-discover" ${this.smartLoading?"disabled":""}>${editIcon("rotate")} Discover SAM2</button><label>Model<select class="ss-select" data-setting="smart-model"><option value="">Choose model</option>${this.smartModels.map(v=>`<option value="${finalizeEscape(v)}" ${v===this.smartModel?"selected":""}>${finalizeEscape(v)}</option>`).join("")}</select></label><label>Device<select class="ss-select" data-setting="smart-device"><option value="cuda" ${this.smartDevice==="cuda"?"selected":""}>CUDA</option><option value="cpu" ${this.smartDevice==="cpu"?"selected":""}>CPU</option></select></label><label>Selection mode<select data-setting="mode" class="ss-select">${["replace","add","subtract"].map(m=>`<option value="${m}" ${m===this.mode?"selected":""}>${m[0].toUpperCase()+m.slice(1)}</option>`).join("")}</select></label><small>Shift adds · Alt subtracts · selection undo available</small>`}
    else if(["wand","lasso","rectangle"].includes(this.tool)){html+=`<p>${this.tool==="wand"?"Click a color or transparent pixel to select matching pixels on the active layer.":"Draw around the area to select."}</p><label>Selection mode<select data-setting="mode" class="ss-select">${["replace","add","subtract"].map(m=>`<option value="${m}" ${m===this.mode?"selected":""}>${m[0].toUpperCase()+m.slice(1)}</option>`).join("")}</select></label>${this.tool==="wand"?this.range("Tolerance","tolerance",this.tolerance,0,100)+`<label class="ss-edit-check"><input type="checkbox" data-setting="contiguous" ${this.contiguous?"checked":""}> Connected pixels only</label>`:""}<small>Shift adds · Alt subtracts</small>`}
    else if(this.tool==="pen")html+=`<p>Click to add; drag to curve. Select and drag existing points or their handles. Insert splits the current curve without changing its shape.</p><small data-pen-count></small>${this.paintControls()}${this.range("Stroke width (px)","brush",this.brush,1,200)}<div class="ss-edit-pair">${this.op("pen-fill","Fill path")}${this.op("pen-stroke","Stroke path")}</div><div class="ss-edit-pair">${this.op("pen-close","Close path")}${this.op("pen-pop","Undo point")}</div><div class="ss-edit-pair">${this.op("pen-insert","Insert point")}${this.op("pen-delete","Delete point")}</div><div class="ss-edit-pair">${this.op("pen-corner","Corner")}${this.op("pen-smooth","Smooth")}</div>${this.op("pen-clear","Discard path")}`
    else if(this.tool==="picker")html+=`<p>Click a visible pixel to sample its exact color, then return to painting.</p>${this.colorControls()}`
    else if(this.tool==="bucket")html+=`<p>Click a matching color region, or fill your existing selection. Unlock transparency to fill empty pixels.</p>${this.paintControls()}${this.range("Tolerance","tolerance",this.tolerance,0,100)}<label class="ss-edit-check"><input type="checkbox" data-setting="contiguous" ${this.contiguous?"checked":""}> Connected pixels only</label>${this.op("fill-selection","Fill selection")}`
    else if(this.tool==="gradient")html+=`<p>Drag from the starting color to the end of the gradient. The line or circle shows its extent. Release to apply.</p>${this.paintControls()}<div class="ss-edit-pair"><label>Shape<select class="ss-select" data-setting="gradient-mode"><option value="linear" ${this.gradientMode==="linear"?"selected":""}>Linear</option><option value="radial" ${this.gradientMode==="radial"?"selected":""}>Radial</option></select></label><label>End<select class="ss-select" data-setting="gradient-end"><option value="transparent" ${this.gradientEnd==="transparent"?"selected":""}>Transparent</option><option value="color" ${this.gradientEnd==="color"?"selected":""}>Color</option></select></label></div><label data-gradient-end-color ${this.gradientEnd==="color"?"":"hidden"}>End color<input type="color" data-setting="gradient-color" aria-label="Gradient end color" value="${this.gradientColor}"></label>`
    else if(this.tool==="clone")html+=`<p>Sample a source, then paint a copy on the active layer. Alt-click or use the source button; every stroke starts at that source.</p><small>${this.clonePoint?`Source: ${this.clonePoint.x}, ${this.clonePoint.y}`:"No source selected"}</small>${this.op("clone-pick",this.clonePick?"Click the canvas to sample…":"Pick clone source")}<label class="ss-edit-check"><input type="checkbox" data-setting="clone-composite" ${this.cloneComposite?"checked":""}>Sample visible layers</label>${this.range("Brush size (px)","brush",this.brush,1,200)}${this.range("Hardness %","hardness",this.hardness,0,100)}${this.range("Opacity %","opacity",this.opacity,0,100)}<label class="ss-edit-check"><input type="checkbox" data-setting="lockAlpha" ${this.lockAlpha?"checked":""}>Lock transparency</label>`
    else if(this.tool==="outpaint")html+=`<p>Reconstruct a selected region or newly extended canvas using Inpaint. The accepted result is clipped to the repair area on a new layer; existing layers stay intact.</p><small>${this.extensionMask?"Canvas extension detected":"Extend the canvas or select a repair area first."}</small>${this.range("Context overlap (px)","outpaint-overlap",this.outpaintOverlap,0,64)}${this.op("outpaint-select","Select extended area")}${this.op("outpaint-run","Open outpaint")}<small>Provider works at up to 2048px. Returned patch is resampled to the working canvas, not the original layers. Inspect transparency and seams before saving.</small>`
    else if(this.tool==="smudge")html+=`<p>Drag pigment from nearby pixels on the active layer. Transparent pixels do not contribute hidden color.</p>${this.range("Brush size (px)","brush",this.brush,1,200)}${this.range("Hardness %","hardness",this.hardness,0,100)}${this.range("Strength %","smudge",this.smudgeStrength,1,100)}<label class="ss-edit-check"><input type="checkbox" data-setting="lockAlpha" ${this.lockAlpha?"checked":""}> Lock transparency</label>`
    else if(this.tool==="erase"||this.tool==="brush"||this.tool==="liquify")html+=`<p>${this.tool==="erase"?"Brush away unwanted pixels to transparency.":this.tool==="brush"?"Paint directly on the working artwork.":"Drag gently to push pixels. Small strokes give the best control."} Undo restores your previous image.</p>${this.range("Brush size (px)","brush",this.brush,1,200)}${this.tool==="liquify"?this.range("Strength %","warp",this.warpStrength,1,100):this.range("Hardness %","hardness",this.hardness,0,100)+this.brushTipControls()+(this.tool==="brush"?this.paintControls()+`<small>Alt-click to sample a color · selection clips paint</small>${this.op("fill-selection","Fill selection")}`:this.range("Opacity %","opacity",this.opacity,1,100))}`
    else if(this.tool==="crop")html+=`<p>Drag a rectangle on the artwork, then crop to the selected bounds.</p>${this.op("crop","Crop to selection")}<div class="ss-edit-pair">${this.op("rotate","Rotate 90°")}${this.op("flip","Flip horizontal")}</div>${this.resizeControls()}`
    else if(this.tool==="despill")html+=`<p>Reduce green or blue color spill without deleting hair edges. A selection limits the repair; otherwise only alpha edges are affected.</p><label>Spill color<select class="ss-select" data-setting="channel"><option value="green">Green</option><option value="blue">Blue</option></select></label>${this.range("Strength %","spill",70,0,100)}${this.op("despill","Apply despill")}`
    else if(this.tool==="move")html+=`<p>Drag the active layer to reposition it. Pixels outside the canvas are clipped; Undo restores them. Selections stay in canvas coordinates.</p><div class="ss-edit-pair"><label>Horizontal (px)<input class="ss-input" type="number" step="1" data-setting="move-x" value="0"></label><label>Vertical (px)<input class="ss-input" type="number" step="1" data-setting="move-y" value="0"></label></div>${this.op("move-layer","Apply offset")}`
    else if(this.tool==="hand")html+="<p>Drag to pan the canvas when zoomed. Fit brings the entire artwork back into view.</p>"
    else html+=`<p>${this.tool==="inpaint"?"Open the existing region mask and generation controls.":this.tool==="upscale"?"Use your existing AI enhancement workflow.":"Run the built-in BiRefNet background-removal graph."} The current artwork is saved if necessary. Results return as editable copies.</p>${this.op("gpu",this.tool==="inpaint"?"Open region editor":this.tool==="upscale"?"Configure upscale":"Remove background")}`
    if(["smart","wand","lasso","rectangle","crop","erase","brush","pen","bucket","despill","gradient","smudge","clone","outpaint"].includes(this.tool))html+=this.selectionControls()
    this.controls.innerHTML=`<section class="ss-edit-inspector-page" data-inspector-panel="tool">${html}</section><section class="ss-edit-inspector-page" data-inspector-panel="layers">${this.layerControls()}</section>`;this.refreshLayerThumbs();this.overlay.dataset.tool=this.tool;this.setDrawer(this.drawer);this.updateResizePreview();this.drawPen();this.sync()
  }
  private input=(e:Event)=>{const el=e.target as HTMLInputElement,key=el.dataset.setting;if(key){const output=this.controls.querySelector<HTMLOutputElement>(`[data-value="${key}"]`);if(output)output.value=el.value;if(key==="outpaint-overlap")this.outpaintOverlap=Number(el.value);if(key==="tolerance")this.tolerance=Number(el.value);if(key==="brush"){this.brush=Number(el.value);this.previewBrush()}if(key==="paintColor")this.setColor(el.value);if(key==="opacity")this.opacity=Number(el.value);if(key==="hardness")this.hardness=Number(el.value);if(key==="warp")this.warpStrength=Number(el.value);if(key==="smudge")this.smudgeStrength=Number(el.value);if(key==="tip-angle"){this.tipAngle=Number(el.value);this.previewBrush()}if(key==="tip-roundness"){this.tipRoundness=Number(el.value);this.previewBrush()}if(key==="tip-spacing")this.tipSpacing=Number(el.value);if(key==="tip-taper")this.tipTaper=Number(el.value);if(key==="gradient-color"&&/^#[0-9a-f]{6}$/i.test(el.value))this.gradientColor=el.value;if(key==="feather")this.feather=Number(el.value);if(key==="canvas-width"||key==="canvas-height")this.updateResizePreview()}if(el.dataset.edit==="custom-bg"){this.viewport.dataset.background="custom";this.viewport.style.setProperty("--ss-edit-custom",el.value);this.root.querySelectorAll("[data-bg]").forEach(b=>b.setAttribute("aria-pressed","false"))}}
  private change=(e:Event)=>{const el=e.target as HTMLInputElement;if(el.dataset.setting==="layer-opacity"&&this.source&&!this.busy&&!this.pointer){const l=this.activeLayer(),value=Math.max(0,Math.min(100,Number(el.value)));if(Number.isFinite(value)&&value!==l.opacity){this.snapshot(undefined,true);l.opacity=value;this.syncLayers();this.changed(false);const row=this.controls.querySelector<HTMLElement>('.ss-edit-layer-select[aria-pressed="true"] small');if(row)row.textContent=`${l.opacity}%`;this.say("Layer opacity updated")}}if(el.dataset.setting==="paintHex"){this.setColor(el.value.startsWith("#")?el.value:"#"+el.value);el.value=this.paintColor}if(el.dataset.setting==="lockAlpha")this.lockAlpha=el.checked;if(el.dataset.setting==="clone-composite")this.cloneComposite=el.checked;if(el.dataset.setting==="tip-follow")this.tipFollow=el.checked;if(el.dataset.setting==="gradient-mode")this.gradientMode=el.value==="radial"?"radial":"linear";if(el.dataset.setting==="gradient-end"){this.gradientEnd=el.value==="color"?"color":"transparent";this.controls.querySelector<HTMLElement>("[data-gradient-end-color]")?.toggleAttribute("hidden",this.gradientEnd!=="color")}if(el.dataset.setting==="mode")this.mode=el.value as EditSelectionMode;if(el.dataset.setting==="smart-model")this.smartModel=el.value;if(el.dataset.setting==="smart-device")this.smartDevice=el.value;if(el.dataset.setting==="contiguous")this.contiguous=el.checked;if(el.dataset.edit==="file"){const file=el.files?.[0];el.value="";if(!file)return;if(!/^image\/(png|jpeg|webp)$/.test(file.type)||file.size>50*1024*1024){this.say("Choose PNG, JPEG or WebP below 50 MB.",true);return}const src=URL.createObjectURL(file);void this.open({src,label:file.name}).finally(()=>URL.revokeObjectURL(src))}}
  private click=(e:Event)=>{const b=(e.target as HTMLElement).closest<HTMLButtonElement>("button");if(!b||b.disabled||this.pointer)return;if(b.dataset.edit==="tool-settings"){this.services.toolSettings?.(this.source?.details?.model);return}if(b.dataset.drawer){const drawer=b.dataset.drawer as "tool"|"layers";this.setDrawer(this.drawer===drawer?"none":drawer);return}const tool=b.dataset.tool as EditTool;if(tool){if(this.pointer)return;this.hideCursor();if(tool==="picker"&&this.tool!=="picker")this.sampleReturn=this.tool==="pen"?"pen":this.tool==="gradient"?"gradient":this.tool==="bucket"?"bucket":"brush";else if(tool!==this.tool)this.clearPen();this.tool=tool;this.drawer="tool";this.layerMenuOpen=false;this.renderControls();if(tool==="smart"&&!this.smartModels.length)void this.refreshSmart();return}if(b.dataset.bg){this.viewport.dataset.background=b.dataset.bg;this.root.querySelectorAll("[data-bg]").forEach(el=>el.setAttribute("aria-pressed",String(el===b)));return}if(b.dataset.op){void this.operation(b.dataset.op).catch(this.report);return}switch(b.dataset.edit){case"sample":this.sampleReturn=this.tool==="pen"?"pen":this.tool==="gradient"?"gradient":this.tool==="bucket"?"bucket":"brush";this.tool="picker";this.renderControls();break;case"pick":this.services.pick(image=>void this.open({id:image.id,src:image.url,label:"Library artwork"}));break;case"upload":this.root.querySelector<HTMLInputElement>('[data-edit="file"]')!.click();break;case"fit":this.fit=true;this.layout();break;case"zoom-in":case"zoom-out":this.fit=false;this.zoom=Math.max(.02,Math.min(8,this.zoom*(b.dataset.edit==="zoom-in"?1.25:.8)));this.layout();break;case"undo":case"redo":this.history(b.dataset.edit);break;case"stop":this.abort?.abort();break;case"download":void this.download().catch(this.report);break;case"download-webp":void this.download("webp").catch(this.report);break;case"finalize":void this.sendFinalize();break;case"save":void this.save(false);break;case"replace":void this.save(true);break}}
  private keydown=(e:KeyboardEvent)=>{if(e.key==="Escape"&&this.layerMenuOpen&&this.drawer==="layers"){e.preventDefault();e.stopPropagation();this.layerOperation("layer-menu");return}if(e.key==="Escape"&&this.tool==="pen"&&this.penNodes.length&&!this.pointer){e.preventDefault();e.stopPropagation();this.clearPen();this.sync();return}if(e.key==="Enter"&&e.target instanceof HTMLInputElement&&e.target.dataset.setting==="layer-name"&&!this.busy&&!this.pointer){e.preventDefault();this.layerOperation("layer-rename");return}if(!this.source||this.busy||this.pointer||e.target instanceof HTMLInputElement||e.target instanceof HTMLSelectElement||e.target instanceof HTMLTextAreaElement)return;if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="z"){e.preventDefault();this.history(e.shiftKey?"redo":"undo")}else if(e.key==="Delete"||e.key==="Backspace"){if(this.mask.some(v=>v>0)){e.preventDefault();void this.operation("clear").catch(this.report)}}else if(e.key==="Escape"&&this.mask.some(v=>v>0)){e.stopPropagation();e.preventDefault();void this.operation("deselect")}}
  private history(which:string){const from=which==="undo"?this.past:this.future,to=which==="undo"?this.future:this.past,im=from.at(-1);if(!im)return;try{const current=this.capture(undefined,im.mask!==null);this.setPixels(im);from.pop();to.push(current);this.trimFrames(to);this.changed(false);this.say(which==="undo"?"Undone":"Redone")}catch(error){this.report(error)}}
  private async operation(op:string){if(!this.source||this.busy)return;const w=this.overlay.width,h=this.overlay.height
    if(op==="clone-pick"){this.clonePick=true;this.renderControls();this.say("Click the canvas to pick the clone source.");return}
    if(op==="outpaint-select"){if(!this.extensionMask){this.say("Extend the canvas first, or use a selection.",true);return}this.select(this.extensionMask.slice());this.drawSelection();this.sync();return}
    if(op==="outpaint-run"){await this.outpaint();return}
    if(op.startsWith("layer-")){this.layerOperation(op);return}
    if(op.startsWith("tip-")){const tip=EDIT_BRUSH_TIPS.find(t=>t.id===op.slice(4));if(tip){this.brushTip=tip.id;this.renderControls();this.previewBrush()}return}if(op.startsWith("pen-")){this.penOperation(op);return}
    if(op.startsWith("anchor-")){this.resizeAnchor=Number(op.slice(7));this.controls.querySelectorAll<HTMLButtonElement>('[data-op^="anchor-"]').forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.op===op)));this.updateResizePreview();return}
    if(op==="canvas-resize"){const nw=Number(this.controls.querySelector<HTMLInputElement>('[data-setting="canvas-width"]')?.value),nh=Number(this.controls.querySelector<HTMLInputElement>('[data-setting="canvas-height"]')?.value);if(!editCanvasFits(nw,nh,this.layers.length)){this.say("Canvas exceeds the dimension or layer memory limit.",true);return}if(nw===w&&nh===h)return;if((nw<w||nh<h)&&!window.confirm("Shrink canvas? Pixels outside the new bounds will be clipped. Undo restores them."))return;const {x,y}=editCanvasOffset(w,h,nw,nh,this.resizeAnchor);this.transformCanvas("resize",nw,nh,x,y);return}
    if(op==="move-layer"){const dx=Number(this.controls.querySelector<HTMLInputElement>('[data-setting="move-x"]')?.value),dy=Number(this.controls.querySelector<HTMLInputElement>('[data-setting="move-y"]')?.value);if(!Number.isSafeInteger(dx)||!Number.isSafeInteger(dy)||Math.abs(dx)>EDIT_MAX_SIDE||Math.abs(dy)>EDIT_MAX_SIDE){this.say("Enter whole-pixel offsets within 8192 pixels.",true);return}this.moveLayer(dx,dy);return}
    if(["clear","despill","fill-selection"].includes(op)&&!this.canPaint())return
    if(op==="smart-discover"){await this.refreshSmart();return}
    if(op==="gpu"){await this.gpu();return}
    if(op==="fill-selection"){this.fill();return}
    if(op==="selection-undo"||op==="selection-redo"){this.selectionHistory(op==="selection-redo");return}
    if(op==="select-all")this.select(new Uint8Array(this.mask.length).fill(255))
    else if(op==="deselect")this.select(new Uint8Array(this.mask.length))
    else if(op==="invert")this.select(this.mask.map(v=>255-v))
    else if(op==="grow"||op==="shrink")this.select(editMorph(this.mask,w,h,op==="grow"))
    else if(op==="feather")this.select(editFeather(this.mask,w,h,this.feather))
    else if(op==="clear"){if(!this.mask.some(v=>v>0))return;this.snapshot();const im=this.read();editClearPixels(im.data,this.mask);this.activeCtx().putImageData(im,0,0);this.mask.fill(0);this.changed();this.say("Selected pixels cleared to transparency")}
    else if(op==="despill"){this.snapshot();const im=this.read(),channel=this.controls.querySelector<HTMLSelectElement>('[data-setting="channel"]')?.value==="blue"?"blue":"green",strength=Number(this.controls.querySelector<HTMLInputElement>('[data-setting="spill"]')?.value||70)/100;editDespill(im.data,w,h,this.mask,channel,strength);this.activeCtx().putImageData(im,0,0);this.changed();this.say("Color spill reduced")}
    else if(op==="crop"||op==="rotate"||op==="flip"){let x0=w,y0=h,x1=-1,y1=-1;if(op==="crop"){for(let i=0;i<this.mask.length;i++)if(this.mask[i]){const x=i%w,y=Math.floor(i/w);x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y)}if(x1<0)return}this.transformCanvas(op,op==="crop"?x1-x0+1:op==="rotate"?h:w,op==="crop"?y1-y0+1:op==="rotate"?w:h,op==="crop"?-x0:0,op==="crop"?-y0:0);return}

    this.drawSelection();this.sync()
  }
  private async download(format:EditDeliveryFormat="png"){const blob=format==="webp"&&!this.dirty&&this.openedWebp?this.openedWebp:await (async()=>{const temp=this.composite();try{return await encodeEditBlob(temp,format,this.services.delivery?.().quality??95)}finally{temp.width=temp.height=1}})();const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=`studio-edit.${format}`;a.click();window.setTimeout(()=>URL.revokeObjectURL(url),1000)}
  private async ensureDeliverySaved(forceCopy=false):Promise<CurrentImage>{
    const settings=this.services.delivery?.();if(!settings?.enabled)return this.ensureSaved(forceCopy)
    const quality=settings.quality;if(this.deliverySaved?.revision===this.revision&&this.deliverySaved.quality===quality&&!forceCopy)return this.deliverySaved.image
    // Unchanged imported or stored WebP is already a delivery asset. A copy
    // keeps the original encoded bytes, not another lossy canvas encoding.
    const existingWebp=!this.dirty&&this.openedWebp&&(this.saved?.id===this.source?.id)?this.openedWebp:null
    if(existingWebp&&this.saved?.id&&!forceCopy)return this.saved
    this.say("Optimizing delivery image…")
    const encoded=existingWebp?{blob:existingWebp,originalBytes:existingWebp.size}:await (async()=>{const temp=this.composite();try{return await encodeEditDelivery(temp,quality)}finally{temp.width=temp.height=1}})()
    if(encoded.blob.type==="image/png"&&this.saved?.id&&!forceCopy)return this.saved
    const data=await encodeEditData(encoded.blob);if(this.disposed)throw new Error("Editor closed.")
    const result=await this.services.save(data,this.saved?.id||this.source?.id||"",this.source?.label||"Artwork",message=>{if(!this.disposed)this.say(message)})
    if(this.disposed)throw new Error("Editor closed. The image may be saved in Library.")
    const image={id:result.id,src:result.url,url:result.url,label:this.source?.label||"Edited artwork",details:result.record};const summary=encoded.blob.type==="image/webp"?`WebP · ${(encoded.originalBytes/1024).toFixed(1)} → ${(encoded.blob.size/1024).toFixed(1)} KiB` : "PNG retained · no smaller WebP"
    this.deliverySaved={revision:this.revision,quality,image,summary};if(encoded.blob.type==="image/png")this.saved=image;this.dirty=false
    this.say(summary);return image
  }
  private async ensureSaved(forceCopy=false):Promise<CurrentImage>{
    if(this.saved?.id&&!forceCopy)return this.saved
    this.say("Encoding original-resolution PNG…")
    const temp=this.composite();const png=await encodeLocalPNG(temp).finally(()=>{temp.width=temp.height=1})
    if(this.disposed)throw new Error("Editor closed.")
    const result=await this.services.save(png,this.saved?.id||this.source?.id||"",this.source?.label||"Artwork",message=>{if(!this.disposed)this.say(message)})
    if(this.disposed)throw new Error("Editor closed. The PNG may be saved in Library.")
    this.saved={id:result.id,src:result.url,url:result.url,label:this.source?.label||"Edited artwork",details:result.record};this.dirty=false;return this.saved
  }
  private async save(replace:boolean){if(!this.source||this.busy)return;this.busy=this.saving=true;this.sync();this.say("Preparing original-resolution PNG…");try{const image=await this.ensureDeliverySaved(!replace&&this.saved?.id===this.source?.id&&!this.dirty);if(replace&&this.target){if(image.id===this.target.sourceId){this.say("No image changes to replace.");return}this.say("Image saved · updating reference…");await this.target.replace(image.id!,this.target.sourceId);this.target.sourceId=image.id!;this.say(`Replacement saved · original retained${this.deliverySaved?.image.id===image.id?` · ${this.deliverySaved?.summary||""}`:""}`)}else this.say(`Saved in Output Library${this.deliverySaved?.image.id===image.id?` · ${this.deliverySaved?.summary||""}`:""}`)}catch(error){this.report(error)}finally{this.busy=this.saving=false;if(!this.disposed)this.sync()}}
  private async outpaint(){
    if(!this.source||this.busy)return
    const w=this.overlay.width,h=this.overlay.height,selected=this.mask.some(Boolean),baseMask=selected?this.mask:this.extensionMask
    if(!baseMask?.some(Boolean)){this.say("Extend the canvas or select a repair area first.",true);return}
    if(!this.canAddLayer()){this.say("Outpaint needs one additional layer within the raster memory limit.",true);return}
    const mask=editOutpaintMask(baseMask,w,h,this.outpaintOverlap),epoch=this.epoch,revision=this.revision
    this.busy=true;this.sync();try{
      const image=await this.ensureSaved()
      this.services.inpaint(image,async (result,submitted)=>{
        if(this.disposed||epoch!==this.epoch||revision!==this.revision)throw new Error("The editing document changed. The outpaint result remains in Library.")
        if(!this.canAddLayer())throw new Error("Outpaint needs another raster layer. The generated copy remains in Library.")
        this.busy=true;this.sync();let layer:EditLayer|null=null
        try{
          const bitmap=await this.decode(result);if(this.disposed||epoch!==this.epoch||revision!==this.revision)throw new Error("The editing document changed.")
          layer=this.blankLayer(`layer-${++this.layerCounter}`,"Outpaint repair");const ctx=layer.canvas.getContext("2d")!;ctx.drawImage(bitmap,0,0,w,h)
          const pixels=ctx.getImageData(0,0,w,h);for(let i=0;i<mask.length;i++){pixels.data[i*4+3]=Math.round(pixels.data[i*4+3]*(submitted?submitted.mask[Math.min(submitted.height-1,Math.floor(Math.floor(i/w)*submitted.height/h))*submitted.width+Math.min(submitted.width-1,Math.floor((i%w)*submitted.width/w))]:mask[i])/255);if(!pixels.data[i*4+3])pixels.data.fill(0,i*4,i*4+3)}ctx.putImageData(pixels,0,0)
          this.snapshot(undefined,true);this.layers.push(layer);this.activeId=layer.id;this.layerChanged("Outpaint repair added · original layers preserved");layer=null
        }finally{if(layer&&!this.layers.includes(layer))this.dropLayer(layer);this.busy=false;if(!this.disposed)this.sync()}
      },{width:w,height:h,mask:mask.slice()})
      this.say("Outpaint · review the generated repair before applying")
    }catch(error){this.report(error)}finally{this.busy=false;this.sync()}
  }
  private async accept(image:CurrentImage){this.openedWebp=null;const bitmap=await this.decode(image);if(this.disposed)return;this.clearPen();this.snapshot(undefined,true);this.resetArtwork(bitmap);this.extensionMask=null;this.clonePoint=null;this.clonePick=false;this.deliverySaved=null;this.mask=new Uint8Array(this.overlay.width*this.overlay.height);this.resetSelectionHistory();this.saved=image;this.revision++;this.dirty=false;this.layout();this.drawSelection();this.renderControls();this.say("Processed copy ready · Undo restores previous artwork and layers")}
  private async gpu(){if(!this.source||this.busy)return;this.busy=true;this.sync();try{const image=await this.ensureSaved();if(this.tool==="background"){this.abort=new AbortController();this.sync();this.say("Removing background…");const result=await this.services.background(image,message=>this.say(message),this.abort.signal);await this.accept(result)}else{const epoch=this.epoch,revision=this.revision;const accept=async(result:CurrentImage)=>{if(this.disposed||epoch!==this.epoch||revision!==this.revision)throw new Error("The editing document changed. The processed image is saved in Library.");this.busy=true;this.sync();try{await this.accept(result)}finally{this.busy=false;this.sync()}};if(this.tool==="inpaint")this.services.inpaint(image,accept,this.mask.some(v=>v>0)?{width:this.overlay.width,height:this.overlay.height,mask:this.mask.slice()}:undefined);else this.services.upscale(image,accept)}}catch(error){this.report(error)}finally{this.busy=false;this.abort=null;this.sync()}}
  dispose(){this.hideCursor();this.resetSelectionHistory();this.disposed=true;this.epoch++;this.abort?.abort();this.observer.disconnect();this.root.removeEventListener("click",this.click);this.root.removeEventListener("change",this.change);this.root.removeEventListener("input",this.input);this.root.removeEventListener("keydown",this.keydown);this.past=[];this.future=[];this.openedWebp=null;this.strokeCoverage=null;this.strokeBase=null;this.mask=new Uint8Array(0);this.clearLayers();this.overlay.width=this.overlay.height=1;this.root.replaceChildren()}
}
