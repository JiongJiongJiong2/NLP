/** Request intervals are overlap evidence, not additive root elapsed time. */
export function requestOverlap(intervals:{startMs:number;endMs:number}[],outerElapsedMs:number){
 if(!Number.isFinite(outerElapsedMs)||outerElapsedMs<0)throw Error('INVALID_OUTER_ELAPSED');
 const valid=intervals.filter(i=>Number.isFinite(i.startMs)&&Number.isFinite(i.endMs)&&i.startMs>=0&&i.endMs>=i.startMs&&i.endMs<=outerElapsedMs);
 const points=valid.flatMap(i=>[{time:i.startMs,delta:1},{time:i.endMs,delta:-1}]).sort((a,b)=>a.time-b.time||a.delta-b.delta);
 let active=0,previous=0,busyMs=0,twoOrMoreMs=0,peak=0;
 for(const point of points){const span=point.time-previous;if(active>0)busyMs+=span;if(active>=2)twoOrMoreMs+=span;active+=point.delta;peak=Math.max(peak,active);previous=point.time;}
 const additiveRequestMs=valid.reduce((s,i)=>s+i.endMs-i.startMs,0);
 return{validIntervals:valid.length,invalidIntervals:intervals.length-valid.length,requestBusyUnionMs:busyMs,simultaneousTwoOrMoreMs:twoOrMoreMs,
  additiveRequestMs,extraOverlappingRequestMs:additiveRequestMs-busyMs,peak,nonRequestWallMs:Math.max(0,outerElapsedMs-busyMs),
  limitation:'Non-request wall time includes tools, input/output persistence, scheduling and other work. It is not a measurement of avoidable idle or pure handoff. Request sums are not end-to-end latency.'};
}
