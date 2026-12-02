'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {enabled,pinLookup,newTerminalCredential,verifyTerminal}=require('../../utils/posSecurity');
const fixture={POS_FOUNDATION_ENABLED:'true',NODE_ENV:'test',ALLOW_TEST_DATABASE_RESET:'yes',DB_HOST:'localhost',DB_NAME_TEST:'coffee_ci_test',DB_NAME:'coffee_unused',POS_PIN_PEPPER:'fixture-only-pepper-never-used-in-prod'};
test('operational routes are disabled outside disposable local QA',()=>{assert.equal(enabled(fixture),true);for(const changes of [{NODE_ENV:'production'},{VERCEL:'1'},{DB_HOST:'remote.example.invalid'},{DB_NAME:'coffee_ci_test'},{POS_PIN_PEPPER:'short'},{POS_FOUNDATION_ENABLED:'false'}])assert.equal(enabled({...fixture,...changes}),false);});
test('PIN lookup is branch-bound and preserves leading zeroes',()=>{assert.notEqual(pinLookup('branch-a','001234',fixture.POS_PIN_PEPPER),pinLookup('branch-b','001234',fixture.POS_PIN_PEPPER));assert.throws(()=>pinLookup('branch-a',1234,fixture.POS_PIN_PEPPER));});
test('terminal credentials are random and only their hash verifies',()=>{const a=newTerminalCredential(),b=newTerminalCredential();assert.notEqual(a.token,b.token);assert.notEqual(a.token,a.hash);assert.equal(verifyTerminal(a.token,a.hash),true);assert.equal(verifyTerminal(b.token,a.hash),false);assert.equal(verifyTerminal(a.hash,a.hash),false);});
