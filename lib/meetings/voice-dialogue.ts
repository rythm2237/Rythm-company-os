import { discussionContext, interpretChairUtterance } from './conversation-intent';
import { uncertainSpeechMarker, type VoiceAgent } from './voice-turn';

const plain = (s:string) => s.normalize('NFKC').toLowerCase().replace(/[’‘]/g,"'").trim().replace(/[.!?؟]+$/u,'');
export function socialTurn(input:string) {
  const q = plain(input);
  if (/^(?:hello|hi|hey|سلام|درود)$/.test(q)) return 'hello';
  if (/^(?:(?:hey|hello|hi)[, ]+)?(?:can you hear me(?: now)?|are you there|صدای من رو میشنوی|صدامو می‌شنوی|صدامو میشنوی)$/.test(q)) return 'audio';
  if (/^(?:so[, ]+)?(?:i think )?(?:the meeting can be over|we(?:'re| are) done|we can (?:end|close|wrap up) (?:the meeting|now)|جلسه میتونه تموم بشه|فکر کنم جلسه تمومه)$/.test(q)) return 'wrap';
  return null;
}

export function quickReply(kind:NonNullable<ReturnType<typeof socialTurn>>, language:string, typed:boolean, pending:boolean) {
  const fa = /persian|farsi|فارسی|^fa$/i.test(language);
  if (kind==='wrap') return fa ? 'بحث را متوقف کنیم؟ برای توقف بگو جلسه رو تموم کن، یا بگو ادامه بده.' :
    'Shall we stop here? Say end discussion to pause for review, or go on to continue.';
  if (kind==='hello') return fa ? 'سلام، در خدمتم.' : 'Hello, I’m here.';
  const ack = typed ? (fa ? 'پیامت را دریافت کردم.' : 'I received your message.') :
    (fa ? 'بله، صدایت را دریافت کردم.' : 'Yes, I can hear you.');
  return pending ? ack + (fa ? ' برای برگشت به سؤال قبلی بگو سؤال قبلی.' : ' Say previous question to return to your unanswered question.') : ack;
}

type Row = {speaker_type:string; message_type:string; content:string; round_no:number; turn_index:number};
export function topicMemory(rows:Row[], chair:Row, agents:readonly VoiceAgent[]) {
  let topic='', pending='', answered=false;
  let trackAnswer=false;
  for (const row of rows) {
    if (row.turn_index>=chair.turn_index || row.round_no!==chair.round_no) continue;
    if (row.speaker_type!=='human_ceo') {
      if (row.message_type==='voice_turn' && trackAnswer) answered=true;
      continue;
    }
    const q=row.content.replace(/^\[To [^\]]+\]\s*/,'').trim();
    if (socialTurn(q) || q.includes(uncertainSpeechMarker)) {trackAnswer=false;continue;}
    const cmd=interpretChairUtterance(q,agents).command;
    if (cmd) {
      trackAnswer=false;
      if (['advance','revisit','end_discussion','next_slide','previous_slide'].includes(cmd)) {
        topic='';pending='';answered=false;
      }
      continue;
    }
    if (isRecall(q)) {trackAnswer=Boolean(pending);continue;}
    if (!discussionContext(q,topic,agents).continuation || !topic) topic=q.slice(0,500);
    pending=q.slice(0,500);
    answered=false;
    trackAnswer=true;
  }
  return {topic, pending:answered?'':pending};
}
export function isRecall(q:string) {
  return /^(?:previous question|answer (?:my |the )?previous question|سؤال قبلی|سوال قبلی)$/.test(plain(q));
}

export function roleFocus(role:string) {
  if (/risk|safety/i.test(role)) return 'Identify one exposure and a practical safeguard or stop condition.';
  if (/operations|logistics/i.test(role)) return 'Identify an operational dependency, owner or handoff and a concrete action.';
  if (/research|analyst/i.test(role)) return 'Propose a measurement, comparison or test that distinguishes alternatives.';
  return 'Use your own remit to identify one missing action or trade-off.';
}

export function requestsRepetition(question:string) {
  return /\b(?:repeat|recap|summari[sz]e|say again)\b|تکرار|خلاصه/u.test(plain(question));
}

export function responseIssue(question:string, speech:string, previous:string[]) {
  const q=plain(question);
  const clean=(s:string)=>plain(s.split('\n[Sources:')[0]).replace(/^(?:my suggestion|پیشنهاد من):\s*/,'').replace(/\s+/gu,' ');
  if (!requestsRepetition(q)
      && previous.some(p=>clean(p)===clean(speech))) return 'duplicate';
  if (/\b(?:which|what) (?:teams?|departments?|functions?)\b/.test(q)
      && !/\b(?:team|department|operations|qa|it|engineering|safety|risk|finance|marketing|sales|legal|support|research|hr|design|product|logistics|readiness|security|quality|lead|owners?|management|staff|specialists?)\b/i.test(speech))
    return 'name a relevant team or function and its responsibility';
  if (/\b(?:start point|beginning point|where (?:do|should) we start|what do we need)\b/.test(q)
      && speech.length>230) return 'give just the first prerequisite and next action';
  return null;
}
