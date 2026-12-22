export type VoiceBudgetSnapshot = { initial: number; cap: number; used: number; ceiling: number; requiredStart: number; requiredNext: number };
const centsDown=(d:number)=>Math.max(0,Math.floor(d*100+1e-7));
const centsUp=(d:number)=>Math.max(0,Math.ceil(d*100-1e-7));
export const voiceRemaining=(b:VoiceBudgetSnapshot)=>Math.max(0,Math.min(b.cap,b.ceiling)-b.used);
export const voiceHeadroomCents=(b:VoiceBudgetSnapshot)=>centsDown(b.ceiling-b.cap);
export const voiceStartAllowed=(b:VoiceBudgetSnapshot)=>voiceRemaining(b)+1e-9>=b.requiredStart;
export const voiceApprovalSufficient=(b:VoiceBudgetSnapshot,active:boolean)=>voiceRemaining(b)+1e-9>=(active?b.requiredNext:b.requiredStart);
export const voiceStartPossibleAtCeiling=(b:VoiceBudgetSnapshot)=>b.ceiling-b.used+1e-9>=b.requiredStart;
export function voiceIncreaseOptions(b:VoiceBudgetSnapshot,active:boolean):number[]{
  const max=voiceHeadroomCents(b); if(!max)return [];
  const needed=centsUp((active?b.requiredNext:b.requiredStart)-voiceRemaining(b));
  if(!active&&needed>0)return [...new Set([Math.min(needed,max),max])].sort((a,b)=>a-b);
  const standard=Math.max(1,Math.round(b.initial*50));
  return [...new Set([needed>0?Math.min(needed,max):0,Math.min(standard,max),max].filter(c=>c>0))].sort((a,b)=>a-b);
}
export function voicePlannedStartCost(index:number,count:number,connection:number,turn:number){
  return Math.round((connection+Math.max(1,(count-index)*3)*turn)*1000)/1000;
}
