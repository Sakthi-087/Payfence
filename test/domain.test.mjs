import test from 'node:test';
import assert from 'node:assert/strict';
import {validateSubscription,monthlyCost,validDate,nextRenewal,reviewReason} from '../domain.mjs';
const valid={name:'Cloud',amount:1200,currency:'INR',cycle:'yearly',category:'Software',nextDate:'2027-01-31',status:'active',review:false,notes:''};
test('validation rejects bad amount, dates, unsupported currency and status',()=>{assert.deepEqual(validateSubscription(valid),valid);for(const change of [{amount:-2},{amount:'NaN'},{amount:1.123},{nextDate:'2027-02-30'},{currency:'XYZ'},{status:'fraud'}])assert.throws(()=>validateSubscription({...valid,...change}));assert.equal(validDate('2024-02-29'),true);});
test('monthly normalization and calendar dates',()=>{assert.equal(monthlyCost(valid),100);assert.equal(monthlyCost({...valid,amount:12,cycle:'weekly'}),52);assert.equal(nextRenewal('2027-01-31','monthly'),'2027-02-28');assert.equal(nextRenewal('2024-02-29','yearly'),'2025-02-28');assert.equal(nextRenewal('2027-01-31','weekly'),'2027-02-07');});
test('review reasons reflect actual entered facts only',()=>{assert.match(reviewReason(valid,'2027-01-25'),/6 days/);assert.match(reviewReason(valid,'2027-02-01'),/passed/);assert.equal(reviewReason(valid,'2027-01-01'),null);assert.equal(reviewReason({...valid,status:'paused',review:true},'2027-01-31'),null);});
