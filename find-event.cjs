const fs=require('fs');const s=fs.readFileSync('assets/index-BPE8RHuQ.js','utf8');
let idx=0,n=0; while((idx=s.indexOf('vdgo_data_changed',idx+1))>=0){ n++; const seg=s.slice(Math.max(0,idx-260), idx+260); if(seg.includes('addEventListener')){ console.log('\n#'+n+' @'+idx); console.log(seg); } if(n>40) break; }
console.log('total occurrences scanned', n);
