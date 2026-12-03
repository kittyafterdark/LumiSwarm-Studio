// Curated announcements have their own revision. Package hotfixes do not change it.
interface StudioUpdateNotice { revision:string;version:string;enabled:boolean;title:string;sections:Array<{title:string;body:string;lesson?:string}> }
const UPDATE_NOTICE:StudioUpdateNotice={
  revision:"studio-2.1-release-01",version:"2.1.0",enabled:true,
  title:"A place for every setting.",
  sections:[
    {title:"Settings, reorganized",body:"Workspace switches, automation and storage now live in General. Inline Art has its own tab for parser, protocol and finishing configuration.",lesson:"settings"},
    {title:"One home for your tools",body:"Open Tool Settings from General or the gear in your workspace. Share renderer defaults by connection and model family, or override only the workspace you are using."},
    {title:"Choose the right components",body:"Select exact installed VAE, encoder and adapter filenames rather than guessing or deleting models. Inherit shared defaults, use automatic selection, or choose a specific file.",lesson:"expressions"},
    {title:"Academy keeps up",body:"Gabi's updated settings and workshop lessons guide you through the new layout and component controls.",lesson:"overview"},
  ],
}
