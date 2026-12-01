import assert from 'node:assert/strict'
import {cleanCastLibrary,castLocationImage,castLocationImageIds,renderCastTags,castLibraryForChat,castAtmosphereVisual,theaterCueParse} from '../dist/frontend.js'
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const raw={activeGroupId:'crew',chatGroups:{chat:'crew',other:'other'},groups:[{id:'crew',defaultPresentation:'vn-hero',defaultBackground:'room',atmosphere:{enabled:true},backgrounds:[{key:'room',id:'base',aliases:['old'],variants:{daylight:'day',moonlight:'night',rain:'rainy',dawn:'base',fog:'https://evil.test',unknown:'ignore'}}]},{id:'other',backgrounds:[{key:'room',id:'otherbase',variants:{moonlight:'othernight'}}]}],members:[{id:'actor',groupId:'crew',name:'Actor',prefix:'actor',images:{neutral:{id:'sprite'}}}]}
const lib=cleanCastLibrary(raw),bg=lib.groups[0].backgrounds[0]
assert.deepEqual(bg.variants,{daylight:'day',moonlight:'night',rain:'rainy'})
assert.deepEqual(cleanCastLibrary(lib),lib)
assert.deepEqual(castLocationImageIds(bg),['base','day','night','rainy'])
assert.deepEqual(castLocationImage(bg,'moonlight','rain'),{id:'rainy',nativeLighting:false,condition:'rain'})
assert.deepEqual(castLocationImage(bg,'moonlight','none'),{id:'night',nativeLighting:true,condition:'moonlight'})
assert.deepEqual(castLocationImage(bg,'none','none'),{id:'base',nativeLighting:false})
assert.equal(castLocationImage(bg,'dawn','snow').id,'base')
assert.equal(castLocationImage(undefined,'moonlight','rain'),undefined)
assert.equal(theaterCueParse('[[lighting: daylight]]').effect,'daylight')
const packet=(bg='old',light='moonlight')=>`<swarm-cast=actor-neutral background=${bg} atmosphere=${light}>Hello.</swarm-cast>`
assert.match(renderCastTags(packet(),lib,esc),/--cast-world:url\(\/api\/v1\/images\/night\)/)
assert.match(renderCastTags(packet(),lib,esc),/--cast-atmosphere-scene:brightness\(1\);/)
assert.match(renderCastTags(packet(),lib,esc,'rain'),/--cast-world:url\(\/api\/v1\/images\/rainy\)/)
assert.doesNotMatch(renderCastTags(packet(),lib,esc,'rain'),/--cast-atmosphere-scene:brightness\(1\);/)
assert.match(renderCastTags(packet('room','daylight'),lib,esc),/images\/day\)/)
assert.match(renderCastTags(packet('room','none'),lib,esc),/images\/base\)/)
assert.match(renderCastTags(packet('room','dawn'),lib,esc),/images\/base\)/)
assert.doesNotMatch(renderCastTags(packet('none'),lib,esc,'rain'),/--cast-world:url/)
const disabled=cleanCastLibrary({...raw,groups:raw.groups.map(g=>({...g,atmosphere:{enabled:false}}))})
assert.match(renderCastTags(packet(),disabled,esc),/images\/base\)/)
assert.equal(castAtmosphereVisual('none',{enabled:true}),null)
assert.equal(castLibraryForChat(lib,'other').activeGroupId,'other')
console.log('Location variants contract PASS: migration, exact cue selection, weather precedence, base fallback, scope, neutral daylight and double-grading suppression')
