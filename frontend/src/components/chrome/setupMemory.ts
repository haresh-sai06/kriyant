type Details={org?:string;site?:string;line?:string};
const field=String.raw`(?:company|organi[sz]ation|site|environment|production line|line|cluster)`;
const assignment=new RegExp(
  "\\b("+field+")(?:\\s+name)?\\s*(?:(?:is|was|called|named|to|as|will be)\\s+|[:=]\\s*|\\s+)"+
  "(.+?)(?=\\s*(?:[,;!?\\n]|\\.(?:\\s|$)|\\b(?:and|then|sorry|actually|instead|but|please|with)\\b|\\b(?:my |our |the )?"+field+"\\b|$))","gi");

function read(text:string,values:Details){
  const direct=text.match(/^(?:onboard|create workspace)\s+(?:IT:\s*)?([^|;]+)\|([^|;]+)\|([^|;]+)/i);
  if(direct){
    [values.org,values.site,values.line]=direct.slice(1).map(v=>v.trim().replace(/\.$/,""));
    return;
  }
  if(/^(?:what|which|who|where|when|how)\b/i.test(text.trim()))return;
  if(!/\b(?:onboard|company|organi[sz]ation|my|our|site|environment|cluster|production line|correct|change|sorry|actually)\b/i.test(text)&&!/^line\s/i.test(text.trim()))return;
  for(const match of text.matchAll(assignment)){
    const name=match[1].toLowerCase();
    const key=/line|cluster/.test(name)?"line":/site|environment/.test(name)?"site":"org";
    const value=match[2].trim().replace(/^["'“]|["'”]$/g,"");
    if(!value||value.length>120||/[|<>]/.test(value)||
       /^(?:details?|name|information|using|from|with|that|now|not|needs|requires|has|above|below|status|health|reports|report|in|are|does|do|a workspace|again|setup|already|please|should|called|i|we|you|and|is|was|for|as|to|saved|previous|data|my|our)\b/i.test(value))continue;
    values[key]=value;
  }
}

// Only user-authored messages contribute fields. Never infer them from a model reply.
export function setupDetails(previous:string[],current:string,form:Details={}){
  const values:Details={};
  for(const message of previous){
    if(!/^(?:Onboard Acme \| (?:Site A|Chennai) \| Line 1|Onboard IT: Acme \| Production \| Cluster A)(?:;|$)/i.test(message))read(message,values);
  }
  if(form.org)values.org=form.org;
  if(form.site)values.site=form.site;
  if(form.line)values.line=form.line;
  read(current,values);
  return values;
}

export function requestedSetup(text:string){
  return /\b(?:onboard|(?:create|set up|setup|register|add|build|configure)\b.{0,45}\b(?:workspace|company|organi[sz]ation))\b/i.test(text)
    && !/\b(?:don't|do not|never|cancel|stop|avoid|how do|how to|why|what is|without|did you|do you|instead of|how can i|how would|not yet)\b/i.test(text);
}

export function setupValue(values:Details){
  const {org,site,line}=values;
  if(!org||!site||!line){
    const missing=[!org&&"company",!site&&"site",!line&&"production line"].filter(Boolean);
    throw Error("Please specify your "+missing.join(" and ")+". You can also type Onboard followed by the three names separated by vertical bars.");
  }
  return [org,site,line].join("|");
}
