export function mergeTranscript(previous,next){
  next=next.trim();if(!previous)return next;if(!next)return previous;
  const a=previous.trim().split(/\s+/),b=next.split(/\s+/),normalize=s=>s.toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
  for(let n=Math.min(35,a.length,b.length);n>=2;n--)if(a.slice(-n).map(normalize).join(' ')===b.slice(0,n).map(normalize).join(' '))return previous.trim()+' '+b.slice(n).join(' ');
  return previous.trim()+' '+next;
}
