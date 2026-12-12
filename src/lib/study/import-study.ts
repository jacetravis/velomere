import {inspectImport,type Card} from './study-core.ts';
export type ImportChoice='manual'|'vision'|'vision-and-web';
export function importStudyOffer(cards:readonly Card[],aiEnabled:boolean,editable:boolean){
  const counts=inspectImport(cards);
  return {...counts,show:counts.offer&&editable&&aiEnabled,choices:['manual','vision','vision-and-web'] as const};
}
/** The import transaction is independent of study. Adapter maps archive row identities to committed card IDs. */
export async function finishImport<T>(choice:ImportChoice,ports:{commit():Promise<{deckId:string;value:T}|null>;study(deckId:string,mode:'vision'|'vision-and-web'):Promise<void>}){
  const committed=await ports.commit();if(!committed)return {state:'not-imported' as const};
  if(choice==='manual')return {state:'imported' as const,...committed};
  try{await ports.study(committed.deckId,choice);return {state:'imported-study-finished' as const,...committed};}
  catch{return {state:'imported-study-interrupted' as const,...committed};}
}
