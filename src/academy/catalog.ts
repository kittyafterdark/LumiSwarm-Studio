// Stable semantic lesson IDs, shared by the worker and UI. No account content.
const ACADEMY_LESSONS = [
  {id:"overview",title:"Studio at a glance",description:"Discover the creative pipeline, from visual identity to a finished story.",kind:"studio"},
  {id:"menus",title:"Hidden in plain sight",description:"Context menus, chat tools, shortcuts and diagnostics.",kind:"studio"},
  {id:"styles",title:"Build a visual style",description:"Combine prompt additions, rendering settings and LoRA stacks.",kind:"studio"},
  {id:"visuals",title:"Give a character a visual identity",description:"Character and persona profiles, looks, and narrative illustration settings.",kind:"studio"},
  {id:"cast",title:"Meet the Cast",description:"Albums, members, shared identities and expression wardrobes.",kind:"studio"},
  {id:"expressions",title:"Finish an expression set",description:"Generate, enhance, remove backgrounds and publish expressions.",kind:"studio"},
  {id:"backgrounds",title:"Set the stage",description:"Reusable locations, review, weather and lighting variants.",kind:"studio"},
  {id:"lore",title:"Give your world a visual identity",description:"Connect visual prompts and references to native lore entries.",kind:"studio"},
  {id:"edit",title:"The restoration workshop",description:"Layers, canvas extension, retouching and repair.",kind:"studio"},
  {id:"finalize",title:"The finishing touches",description:"Assemble a reusable processing recipe.",kind:"studio"},
  {id:"library",title:"Tidy your collection",description:"Folders, expression usage, inspection and safe cleanup.",kind:"studio"},
  {id:"widgets",title:"Your creative shortcuts",description:"The sidebar, floating toolkit, Quick Create and recent artwork.",kind:"studio"},
  {id:"genesis",title:"Let the Cast grow",description:"Genesis, design approval, production recipes and new outfits.",kind:"studio"},
  {id:"settings",title:"Make Studio yours",description:"General automation, Inline Art, renderer tools, Stage Direction, theme, metadata and diagnostics.",kind:"studio"},
  {id:"theater-controls",title:"Direct the Theater",description:"Playback, scene direction, the full Atelier and saved presentations.",kind:"theater"},
  {id:"theater",title:"A little café rehearsal",description:"Watch a Cast scene, dialogue and a live expression change.",kind:"theater"},
] as const

type AcademyLessonId = typeof ACADEMY_LESSONS[number]["id"]
interface AcademyPreferences { dismissed:boolean; completed:AcademyLessonId[] }
function academyLessonId(value:unknown):value is AcademyLessonId{return ACADEMY_LESSONS.some(lesson=>lesson.id===value)}
function cleanAcademyPreferences(value:unknown):AcademyPreferences{
  const row=value&&typeof value==="object"?value as Record<string,unknown>:{}
  return {dismissed:row.dismissed===true,completed:Array.isArray(row.completed)?[...new Set(row.completed.filter(academyLessonId))]:[]}
}
