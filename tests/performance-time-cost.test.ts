import test from'node:test';import assert from'node:assert/strict';import{requestOverlap}from'../evaluation/performance-pipeline/time-cost.js';
test('request union distinguishes overlapping capacity from whole-root wall time and ignores invalid intervals visibly',()=>{
 const report=requestOverlap([{startMs:10,endMs:50},{startMs:30,endMs:60},{startMs:40,endMs:45},{startMs:60,endMs:80},{startMs:90,endMs:85}],100);
 assert.equal(report.requestBusyUnionMs,70);assert.equal(report.simultaneousTwoOrMoreMs,20);assert.equal(report.additiveRequestMs,95);assert.equal(report.extraOverlappingRequestMs,25);assert.equal(report.peak,3);assert.equal(report.nonRequestWallMs,30);assert.equal(report.invalidIntervals,1);
 const serial=requestOverlap([{startMs:0,endMs:10},{startMs:10,endMs:20}],20);assert.equal(serial.peak,1);assert.equal(serial.simultaneousTwoOrMoreMs,0);assert.equal(serial.requestBusyUnionMs,20);
});
