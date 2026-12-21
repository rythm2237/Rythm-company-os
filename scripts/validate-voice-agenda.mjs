import assert from "node:assert/strict";
import { currentVoiceAgenda, selectAutonomousAgent, spokenTurnInstructions, voiceSpeechThreshold } from "../lib/meetings/voice-agenda.ts";
const agents=[
 {id:"fac",session_role:"facilitator",role_title:"Executive facilitator"},
 {id:"risk",session_role:"advisor",role_title:"Risk management"},
 {id:"ops",session_role:"advisor",role_title:"Operations"},
];
assert.deepEqual(currentVoiceAgenda(["Review risk","Agree success metrics"],"fallback"),["Review risk","Agree success metrics"]);
assert.deepEqual(currentVoiceAgenda([],"Objective"),["Objective"]);
assert.deepEqual(currentVoiceAgenda(["",null],"Objective"),["Agenda item 1","Agenda item 2"]);
assert.equal(selectAutonomousAgent(agents,[],"Review risk","")?.id,"risk");
assert.equal(selectAutonomousAgent(agents,["risk"],"Review risk","")?.id,"ops");
assert.equal(selectAutonomousAgent(agents,["risk","ops"],"Review risk","")?.id,"fac");
assert.equal(selectAutonomousAgent(agents,["risk","ops","fac"],"Review risk",""),undefined);
assert(voiceSpeechThreshold(true).frames>voiceSpeechThreshold(false).frames);
assert(voiceSpeechThreshold(true).level>voiceSpeechThreshold(false).level);
assert(spokenTurnInstructions(true,false).includes("prior speaker"));
assert(spokenTurnInstructions(false,true).includes("chair directly"));
console.log("VOICE AGENDA: 11 deterministic assertions passed");
