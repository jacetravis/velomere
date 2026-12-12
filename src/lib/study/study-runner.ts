import {applyUnfinished,validateResult,type Card,type Evidence,type Change,type Candidate} from './study-core.ts';
export type Scope={accountId:string;deckId:string;jobId:string;consentRevision:number};
export type Outcome={cardId:string;status:'applied'|'partial'|'unresolved'|'failed'|'stale';changes:Change[];review:Candidate[];reason?:string};
export type Ports={
  // Must consult authenticated current account, consent, editable deck and job generation.
  authorized(scope:Scope):Promise<boolean>;
  current(id:string):Card|null;
  // Performs actual scoped image analysis + optional research; server validates ownership, limits and consent again before each provider dispatch.
  analyze(card:Card,scope:Scope,signal:AbortSignal):Promise<{raw:unknown;sources:Evidence[]}>;
  // Synchronous compare-and-apply to edit draft only. Reject if card or scope changed.
  apply(scope:Scope,expected:Card,next:Card,changes:Change[]):boolean;
  checkpoint(outcome:Outcome):void;
};
export async function studyCards(cards:readonly Card[],scope:Scope,ports:Ports,signal:AbortSignal,options:{maxCards?:number;timeoutMs?:number;completed?:ReadonlySet<string>}={}){
  const results:Outcome[]=[];const seen=new Set<string>();
  const max=Math.min(200,Math.max(0,options.maxCards??200));
  const timeout=Math.max(1,Math.min(120000,options.timeoutMs??45000));
  let attempted=0;let interrupted=false;
  for(const original of cards){
    if(seen.has(original.id)||options.completed?.has(original.id))continue;seen.add(original.id);
    if(!original.hasArtwork)continue;
    if(attempted>=max||signal.aborted||!await ports.authorized(scope)||signal.aborted){interrupted=true;break;}
    const now=ports.current(original.id);if(!now||now.artworkKey!==original.artworkKey)continue;
    const snapshot=structuredClone(now);attempted++;
    const local=new AbortController();const abort=()=>local.abort();signal.addEventListener('abort',abort,{once:true});if(signal.aborted)local.abort();
    let timer:ReturnType<typeof setTimeout>|undefined;
    let outcome:Outcome;
    try{
      const answer=await Promise.race([ports.analyze(snapshot,scope,local.signal),new Promise<never>((_,reject)=>{timer=setTimeout(()=>{local.abort();reject(new Error('timeout'));},timeout);local.signal.addEventListener('abort',()=>reject(new Error('cancelled')),{once:true});})]);
      if(signal.aborted||local.signal.aborted||!await ports.authorized(scope)||signal.aborted){interrupted=true;break;}
      const current=ports.current(snapshot.id);
      if(!current||current.artworkKey!==snapshot.artworkKey){outcome={cardId:snapshot.id,status:'stale',changes:[],review:[]};}
      else{
        const verified=validateResult(answer.raw,snapshot,answer.sources);
        const next=applyUnfinished(snapshot,current,verified);
        const applied=next.changes.length>0&&ports.apply(scope,current,next.card,next.changes);
        outcome={cardId:snapshot.id,status:next.changes.length&&!applied?'stale':applied?(next.review.length?'partial':'applied'):next.review.length?'partial':'unresolved',changes:applied?next.changes:[],review:next.review};
      }
    }catch{if(signal.aborted||!await ports.authorized(scope)||signal.aborted){interrupted=true;break;}outcome={cardId:snapshot.id,status:'failed',changes:[],review:[],reason:local.signal.aborted?'timeout':'analysis-failed'};}
    finally{if(timer!==undefined)clearTimeout(timer);signal.removeEventListener('abort',abort);}
    results.push(outcome);ports.checkpoint(outcome);
  }
  return {results,attempted,interrupted};
}
