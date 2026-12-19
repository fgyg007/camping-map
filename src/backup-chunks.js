// Each part is valid text. Avoid splitting a UTF-16 pair when chunks are
// independently encoded by Blob or the Capacitor filesystem bridge.
export function* textChunks(parts){
 const limit=1024*1024;
 let buffer='';
 for(const part of parts){
  let start=0;
  while(buffer.length+part.length-start>=limit){
   let end=start+limit-buffer.length;
   if(end<part.length&&/[\uD800-\uDBFF]/.test(part[end-1]))end--;
   yield buffer+part.slice(start,end);
   buffer='';
   start=end;
  }
  buffer+=part.slice(start);
 }
 if(buffer)yield buffer;
}
