// Photos have already passed validatePhotos. Measure the JPEG payload without
// decoding a second copy in memory or counting the data URL and Base64 padding.
const prefix='data:image/jpeg;base64,';
function jpegBytes(url){
 const padding=url.endsWith('==')?2:url.endsWith('=')?1:0;
 return (url.length-prefix.length)*3/4-padding;
}

export function photoUsage(places){
 const rows=[],unique=new Set();
 let count=0,bytes=0,visitCount=0,uniqueBytes=0;
 // IndexedDB reuses one entry for every identical JPEG across all records.
 function measure(photo){
  const size=jpegBytes(photo);
  if(!unique.has(photo)){unique.add(photo);uniqueBytes+=size;}
  return size;
 }
 for(const place of places){
  const photos=place.photos||[];
  let visits=0,size=0;
  for(const photo of photos)size+=measure(photo);
  for(const report of place.visitReports||[]){
   for(const photo of report.photos||[]){
    visits++;
    size+=measure(photo);
   }
  }
  if(!photos.length&&!visits)continue;
  rows.push({id:place.id,name:place.name,placeCount:photos.length,visitCount:visits,bytes:size});
  count+=photos.length+visits;
  visitCount+=visits;
  bytes+=size;
 }
 rows.sort((a,b)=>b.bytes-a.bytes);
 return {rows,count,placeCount:count-visitCount,visitCount,bytes,uniqueCount:unique.size,uniqueBytes};
}

export function formatPhotoBytes(bytes){
 const units=['B','KB','MB','GB','TB'];
 let unit=0;
 while(bytes>=1000&&unit<units.length-1){bytes/=1000;unit++;}
 return Number(bytes.toFixed(1))+' '+units[unit];
}

export function availableSiteBytes(estimate){
 const {quota,usage}=estimate||{};
 if(!Number.isFinite(quota)||quota<=0||!Number.isFinite(usage)||usage<0)return null;
 return Math.max(0,quota-usage);
}

export function backupStatus(lastBackupAt,now=Date.now()){
 const timestamp=typeof lastBackupAt==='string'&&/^\d+$/.test(lastBackupAt)?Number(lastBackupAt):lastBackupAt;
 const date=new Date(timestamp);
 if(!timestamp||!Number.isFinite(date.valueOf()))return {date:null,due:true};
 return {date,due:now-date.valueOf()>=30*24*60*60*1000};
}
