import {test} from "node:test";
import assert from "node:assert/strict";
import {requestedSetup,setupDetails,setupValue} from "./setupMemory.ts";

test("setup uses corrections across turns and ignores the old sample",()=>{
 const history=["My company name was Jio and my site was A and my production line was EZ.",
   "Sorry, my site was B and my production line was Z.", "Onboard Acme | Site A | Line 1"];
 const request="Create a workspace using my saved details";
 assert.equal(requestedSetup(request),true);
 assert.equal(setupValue(setupDetails(history,request)),"Jio|B|Z");
 assert.equal(setupValue(setupDetails(history,"Onboard Other | C | Y")),"Other|C|Y");
 assert.equal(setupValue(setupDetails(history,request,{site:"D"})),"Jio|D|Z");
 assert.equal(setupValue(setupDetails(history,"Create a workspace with site C",{site:"D"})),"Jio|C|Z");
});
test("no default setup or execution from a correction",()=>{
 assert.equal(requestedSetup("Sorry, site B, line Z"),false);
 assert.equal(requestedSetup("Do not onboard"),false);
 assert.throws(()=>setupValue(setupDetails([],"Create a workspace")),/company/);
 assert.throws(()=>setupValue(setupDetails(["Company Jio, site B"],"Onboard now")),/production line/);
});
