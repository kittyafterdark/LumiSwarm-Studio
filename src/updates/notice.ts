// Curated announcements have their own revision. Package hotfixes do not change it.
interface StudioUpdateNotice { revision:string;version:string;enabled:boolean;title:string;sections:Array<{title:string;body:string;lesson?:string}> }
const UPDATE_NOTICE:StudioUpdateNotice={
  revision:"studio-2.0-release-01",version:"2.0.0",enabled:true,
  title:"A little more creative freedom.",
  // Sources: alpha.20.0–.20.7 Academy, alpha.19.0–.19.3 Edit, alpha.20.9 references, alpha.20.1/.20.2/.20.8 lifecycle.
  sections:[
    {title:"Meet Studio Academy",body:"Four courses and sixteen guided workshops with Gabi. Explore the tools, practice safely, and pick up where you left off.",lesson:"overview"},
    {title:"A more powerful Edit",body:"Layers, canvas extension, Bézier paths and illustration tools. More ways to shape the image you had in mind.",lesson:"edit"},
    {title:"More ways to use a reference",body:"Anima IP-Adapter and Krea 2 Identity Edit, ReID and Reference V11 join Generate and Expression Studio. Choose a method and reuse its settings in your profiles.",lesson:"expressions"},
    {title:"Faster, smoother storytelling",body:"Smoother Cast display, clearer scene-generation Stop and retry controls, and improved inline image recovery."},
  ],
}
