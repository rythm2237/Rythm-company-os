import assert from 'node:assert/strict';
import {test} from 'node:test';
import {interpretChairUtterance,resolveParticipant,silenceForUtterance,uncertainTranscription,repeatedClarification,repeatsProposal} from '../lib/meetings/conversation-intent';
import {parseVoiceReply,type VoiceAgent} from '../lib/meetings/voice-turn';
const roster:VoiceAgent[]=[['e','Elias','Data Analyst'],['n','Noah','Operations Lead'],['m','Mira','Risk Lead']].map(([id,name,role_title])=>({id,name,role_title,display_name:name,agent_code:id.toUpperCase()+'-001',session_role:'advisor',purpose:null,work_style:null}));
for(const [utterance,expected] of [
 ['Elias, how should we collect this data?','e'],['Okay, tell me, Elias, what do you think?','e'],["I'd like to hear Noah's opinion.",'n'],['What does our Risk Lead think about this?','m'],['Mira, do you agree with Noah?','m'],['Can someone from operations explain this?','n'],['الیاس، نظرت چیه؟','e'],['Noah was mentioned in the previous answer. What are the risks?',undefined],
])test('recipient '+utterance,()=>assert.equal(resolveParticipant(utterance!,roster).agent?.id,expected));
for(const [utterance,expected] of [
 ['And continue the meeting.','resume'],['We can go to the next slide to continue.','next_slide'],["Let's move on.",'advance'],['Go to the next agenda item.','advance'],['Pause the meeting.','pause'],["Let's return to the previous topic.",'revisit'],['Could you please speak slowly.','slow'],['Please be brief.','brief'],['End the discussion.','end_discussion'],['بریم موضوع بعدی','advance'],['Noah, should we go to the next agenda item?',null],['What will happen if we move on?',null],['Do not pause the meeting.',null],
])test('command '+utterance,()=>assert.equal(interpretChairUtterance(utterance!,roster).command,expected));
test('low confidence cannot authorize navigation',()=>assert.equal(interpretChairUtterance('Go to the next agenda item.',roster,true).command,null));
for(const [utterance,expected] of [['I disagree with Noah.','disagreement'],['Actually I meant the other option','correction'],['How would you collect those data?','follow_up'],['Can you explain that?','clarification'],['Give me a summary','summary'],["I'd like the whole team to discuss this.",'team_discussion']])test('intent '+utterance,()=>assert.equal(interpretChairUtterance(utterance,roster).kind,expected));
test('slow speaker threshold exceeds incident 420ms and unfinished pause is longer',()=>{assert(silenceForUtterance('',500)>420);assert(silenceForUtterance('we can...',2000)>silenceForUtterance('what is the plan?',2000));});
test('one low confidence token does not invalidate complete sentence',()=>{assert.equal(uncertainTranscription('How can we collect those data?',false,[{logprob:-2},{logprob:-0.1},{logprob:-0.2},{logprob:-0.3}]),false);assert.equal(uncertainTranscription('garbled',false,[{logprob:-3},{logprob:-4}]),true);});
test('same clarification recognized despite punctuation',()=>assert(repeatedClarification(['Which detail should I check?'],'Which detail should I check.')));
test('non-factual proposal allowed; unreferenced factual response denied',()=>{const answer={speech:'Start by defining a baseline.',references:[],evidence_claims:[]};assert.equal(parseVoiceReply(JSON.stringify({...answer,kind:'proposal'}),new Set()).kind,'proposal');assert.throws(()=>parseVoiceReply(JSON.stringify({...answer,kind:'response'}),new Set()));assert.throws(()=>parseVoiceReply(JSON.stringify({...answer,kind:'proposal',speech:'We have 400 pallets.'}),new Set()));});

import {assessVoiceAnswer,resolveVoiceAnswer,requestsVoiceIntroduction,voiceIntroduction,voiceEvidenceLimitation,voiceProposalInstruction} from '../lib/meetings/voice-answer';
import {voiceReplySchema} from '../lib/meetings/voice-turn';
const asReply = (kind:string,speech:string,references:string[]=[],evidence_claims:unknown[]=[])=>JSON.stringify({kind,speech,references,evidence_claims});
test('regression: first autonomous agenda is context, not a permissible evidence source',async()=>{
  const invalid=asReply('response','We have validated the data.',['A1'],[{claim:'We have validated the data.',source_document_id:'A1',source_excerpt:'Review how to collect and validate the synthetic project data'}]);
  const schema=voiceReplySchema([]).schema.properties;
  assert.ok(!('enum' in schema.references.items));assert.ok(!schema.kind.enum.includes('response'));
  assert.match(voiceProposalInstruction,/not evidence/);
  let repairs=0;
  const result=await resolveVoiceAnswer(invalid,[],async feedback=>{repairs++;assert.match(feedback,/kind=proposal/);return asReply('proposal','I suggest defining a sample and checking the missing fields before collecting more data.');},true);
  assert.equal(repairs,1);assert.equal(result.answer?.kind,'proposal');assert.equal(result.rejected.length,1);
});
test('regression: a prose prefix or unverifiable suffix remains forbidden; repaired concise suggestion is eligible',async()=>{
  const docs=[{id:'D1',summary:'The rollout date is March 18.'}];
  const claim={claim:'The rollout date is March 18.',source_document_id:'D1',source_excerpt:'The rollout date is March 18.'};
  assert.equal(assessVoiceAnswer(asReply('response',claim.claim,['D1'],[claim]),docs).answer?.kind,'response');
  const invalid=asReply('response','Yes. The rollout date is March 18. Everything is approved.',['D1'],[claim]);
  assert.deepEqual(assessVoiceAnswer(invalid,docs).reasons,['speech_claim_mismatch_or_missing_claims']);
  const result=await resolveVoiceAnswer(invalid,docs,async feedback=>{assert.match(feedback,/exactly the claim strings/);return asReply('proposal','I suggest confirming the rollout details against the source before deciding.');});
  assert.equal(result.answer?.kind,'proposal');
  assert.ok(!assessVoiceAnswer(asReply('response','The rollout date is March 19.',['D1'],[{...claim,claim:'The rollout date is March 19.'}]),docs).answer);
});
test('regression: chair asks Mira to start; no silent pass on required reply',async()=>{
  const utterance='You can start the meeting, Mira.';
  assert.equal(interpretChairUtterance(utterance,roster).recipientId,'m');
  assert.ok(!requestsVoiceIntroduction(utterance,true));
  const result=await resolveVoiceAnswer(asReply('pass',''),[{id:'T1',summary:utterance}],async feedback=>{assert.match(feedback,/do not pass/i);return asReply('proposal','Let us start by agreeing on the collection method and what makes the data trustworthy.');},true);
  assert.equal(result.answer?.kind,'proposal');
});
test('regression: exact team introduction request is handled from each authorized role, not the evidence model',()=>{
  const text='All of you can start and introduce yourself shortly in two sentences.';
  assert.equal(interpretChairUtterance(text,roster).kind,'team_discussion');
  assert.equal(requestsVoiceIntroduction(text,false),true);
  const replies=roster.map(a=>voiceIntroduction('English',a));
  assert.equal(new Set(replies).size,3);
  for(const [i,a] of roster.entries()){assert.ok(replies[i].includes(a.name));assert.ok(replies[i].includes(a.role_title));}
  assert.equal(requestsVoiceIntroduction('How should I introduce myself to customers?',false),false);
  assert.equal(requestsVoiceIntroduction('Mira, introduce yourself briefly.',true),true);
});
test('double rejection remains bounded, never speaks rejected facts; fallback is fixed, not a verified answer',async()=>{
  const bad=asReply('proposal','We have 400 pallets.');let calls=0;
  const result=await resolveVoiceAnswer(bad,[],async()=>{calls++;return bad;},true);
  assert.equal(result.answer,null);assert.equal(calls,1);assert.equal(result.rejected.length,2);
  assert.match(voiceEvidenceLimitation('English'),/couldn't verify/);assert.doesNotMatch(voiceEvidenceLimitation('English'),/400|pallets/);
});
test('repair is not allowed after a stale or cancelled turn; failure is propagated',async()=>{
  await assert.rejects(resolveVoiceAnswer('bad json',[],async()=>{throw new Error('Voice turn expired or changed.');}),/expired or changed/);
});

import {discussionContext} from '../lib/meetings/conversation-intent';
test('address fragment carries an opinion request without persisting an unrelated recipient',()=>{
  const question="Mira, what is your opinion?";
  assert.equal(interpretChairUtterance(question,roster,false).recipientId,'m');
  assert.equal(discussionContext(question,'',roster).mode,'proposal');
  assert.equal(interpretChairUtterance('And Elias?',roster,false).recipientId,'e');
  assert.equal(discussionContext('What do you think?','And Elias?',roster).inherited,'e');
  assert.equal(discussionContext('What did we approve?','And Elias?',roster).inherited,undefined);
  assert.equal(discussionContext('What did we approve?','And Elias?',roster).mode,'evidence');
  assert.equal(resolveParticipant('And Elias said yes.',roster).agent,undefined);
});
test('mixed speech independently verifies facts and checks suggestion',()=>{
  const claim={claim:'The rollout date is March 18.',source_document_id:'D1',source_excerpt:'The rollout date is March 18.'};
  const check=(speech:string)=>assessVoiceAnswer(asReply('response',speech,['D1'],[claim]),[{id:'D1',summary:claim.claim}]).answer;
  assert.ok(check(claim.claim+' || I suggest a rehearsal.'));
  assert.equal(check('The rollout date is March 19. || I suggest a rehearsal.'),null);
  assert.equal(check(claim.claim+' || We have 400 pallets.'),null);
});

import {suggestionSchema,suggestionWireReply} from '../lib/meetings/voice-answer';
test('conversational schema cannot choose factual response on either attempt',async()=>{
  assert.deepEqual(suggestionSchema.schema.properties.kind.enum,['proposal']);
  const bad=asReply('response','We sold more than expected.',['T1'],[]);
  const docs=[{id:'T1',summary:'Discuss a pilot.'}];
  const baseline=await resolveVoiceAnswer(bad,docs,async()=>bad,true);
  assert.deepEqual(baseline.rejected,[['speech_claim_mismatch_or_missing_claims'],['speech_claim_mismatch_or_missing_claims']]);
  assert.equal(suggestionWireReply(bad),'');
  assert.equal(suggestionWireReply(JSON.stringify({kind:'proposal',speech:'We sold more than expected.'})),'');
  const fixed=await resolveVoiceAnswer(suggestionWireReply(bad),docs,async()=>suggestionWireReply(JSON.stringify({kind:'proposal',speech:'I suggest comparing a sample against source records.'})),true);
  assert.equal(fixed.answer?.kind,'proposal');
  assert.deepEqual(fixed.answer?.claims,[]);
});

import {usesProposalContract} from '../lib/meetings/conversation-intent';
import {composeClaimSpeech,inspectSuggestion} from '../lib/meetings/voice-answer';

test('advice contract is stable for the whole round, including group follow-ups',()=>{
  const question='Which teams should take part in the pilot?';
  for(const [text,automatic] of [['Discuss the collection plan',true],[question,false],['Do you all have any ideas about that?',false]] as const) {
    const context=discussionContext(text,question,roster,automatic);
    const intent=interpretChairUtterance(text,roster,false);
    assert.ok(usesProposalContract(context.mode,intent.kind));
    if(text.includes('you all')){
      assert.equal(intent.kind,'team_discussion');
      assert.equal(context.subject,question);
    }
  }
  for(const text of ['Which departments are involved?','What did we approve?','Which teams should we ask about actual costs?']){
    assert.equal(discussionContext(text,'',roster).mode,'evidence');
  }
  assert.equal(discussionContext('Any ideas?','What did we approve?',roster).mode,'evidence');
  assert.equal(usesProposalContract('proposal','summary'),false);
});
test('attribute proposal rejection without logging speech or allowing unsafe repair',async()=>{
  const wire=(speech:string)=>JSON.stringify({kind:'proposal',speech});
  for(const [speech,reason] of [['','proposal_empty'],['a'.repeat(381),'proposal_length'],['Schedule 3 tests','proposal_digits'],['We have capacity','proposal_guard'],['We sold stock','proposal_company_statement']]){
    assert.deepEqual(inspectSuggestion(wire(speech)),{reason,wire:''});
  }
  assert.equal(inspectSuggestion('{').reason,'proposal_json');
  assert.equal(inspectSuggestion(asReply('response','Unverified')).reason,'proposal_shape');
  let repairs=0;
  const answer=await resolveVoiceAnswer(suggestionWireReply(wire('We have capacity')),[],async()=>{
    repairs++;
    return suggestionWireReply(wire('I suggest inviting Operations to check handoffs.'));
  },true);
  assert.equal(repairs,1);
  assert.equal(answer.answer?.kind,'proposal');
});
test('server composes only covered claims, never discards unverified spoken content',()=>{
  const docs=[{id:'D1',summary:'The pilot includes 12 stores.'}];
  const claim={claim:docs[0].summary,source_document_id:'D1',source_excerpt:docs[0].summary};
  const check=(c:typeof claim,speech='')=>assessVoiceAnswer(composeClaimSpeech(asReply('response',speech,['D1'],[c])),docs).answer;
  assert.equal(check(claim)?.speech,claim.claim);
  assert.equal(check({...claim,claim:'The pilot includes 20 stores.'}),null);
  assert.equal(check({...claim,source_document_id:'OTHER'}),null);
  assert.equal(check(claim,claim.claim+' The budget is approved.'),null);
  assert.equal(check({...claim,source_excerpt:'unrelated'}),null);
});


const first = "My suggestion: Let's involve Design for layout oversight, Editors for copy review, and Support to track reader feedback and engagement real time during launch.";
const restatement = "Include Design for layout management, Editors for copy assessment, and Support for real-time reader feedback and engagement monitoring to ensure content quality.";
test('skip a paraphrased list from the next speaker', () => assert(repeatsProposal([first], restatement)));
test('keep a new shared dashboard recommendation', () => assert(!repeatsProposal([first],
  'Build a shared dashboard for Design, Editors and Support to compare reader feedback across editions.')));
test('keep dissent and independent answers', () => {
  assert(!repeatsProposal([first], 'Do not ' + restatement));
  assert(!repeatsProposal([], restatement));
  assert(!repeatsProposal(['My suggestion: Review the checklist every 3 days with operations and safety leads'], 'Review the checklist every 5 days with operations and safety leads'));
});
test('strip only the proposal prefix and source trailer', () => {
  assert(repeatsProposal(['پیشنهاد من: بررسی نمونه‌ها\n[Sources: x]'], 'بررسی نمونه‌ها'));
});
test('keep changed responsibilities even when the words match', () => {
  assert(!repeatsProposal(['Design reviews images and Operations reviews reports for the next release'],
    'Operations reviews images and Design reviews reports for the next release'));
});
test('recognize a second paraphrase outside the meeting fixture', () => {
  assert(repeatsProposal(['My suggestion: Include design leads in weekly accessibility review sessions with product owners.'],
    'Involve product designers in accessibility reviews.') === false);
  assert(repeatsProposal(['My suggestion: Include design leads in weekly accessibility review sessions with product owners.'],
    'Involve design leads in weekly accessibility assessment sessions with product owners.'));
});
