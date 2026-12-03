// Shared eligibility grammar for streaming, saved-source verification and parser mode.
// Source offsets remain exact; quoted examples and hidden reasoning are never requests.
function swarmRequestPackets(source: string): Array<{fullMatch:string;attrs:Record<string,string>;content:string}> {
  const protectedRanges = [...source.matchAll(/(?:^|\n)[ \t]{0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:\n[ \t]{0,3}\1[ \t]*(?=\n|$)|$)|<!--(?:[\s\S]*?-->|[\s\S]*$)|<(think|thinking|reasoning|code|pre)\b[^>]*>[\s\S]*?(?:<\/\2\s*>|$)|(`+)[^\n]*?\3/gi)]
    .map(match => [match.index!,match.index!+match[0].length])
  const packets: Array<{fullMatch:string;attrs:Record<string,string>;content:string}> = []
  for(const match of source.matchAll(/<swarm-image\b([^>]*)>((?:(?!<swarm-image\b)[\s\S])*?)<\/swarm-image\s*>/gi)) {
    if(protectedRanges.some(([start,end])=>match.index!>=start!&&match.index!<end!))continue
    const attrs:Record<string,string>={}
    for(const attr of match[1].matchAll(/([:\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g))attrs[attr[1].toLowerCase()]=attr[2]??attr[3]??attr[4]??""
    packets.push({fullMatch:match[0],attrs,content:match[2]})
  }
  return packets
}
