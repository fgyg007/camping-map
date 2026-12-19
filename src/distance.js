const radians=Math.PI/180,earthRadiusMeters=6371000;
export const isWgsPoint=p=>Number.isFinite(p?.lat)&&Math.abs(p.lat)<=90&&Number.isFinite(p.lng)&&Math.abs(p.lng)<=180;

// Great-circle distance, not driving distance. Both inputs must already be WGS-84.
export function distanceMeters(a,b){
 if(!isWgsPoint(a)||!isWgsPoint(b))return NaN;
 const dlat=(b.lat-a.lat)*radians,dlng=(b.lng-a.lng)*radians;
 const h=Math.sin(dlat/2)**2+Math.cos(a.lat*radians)*Math.cos(b.lat*radians)*Math.sin(dlng/2)**2;
 return 2*earthRadiusMeters*Math.asin(Math.sqrt(Math.min(1,Math.max(0,h))));
}

export function formatDistance(meters){
 if(!Number.isFinite(meters)||meters<0)return '—';
 return Math.round(meters)<1000?Math.round(meters)+' 米':Math.round(meters/100)/10+' 公里';
}

export function nearbyPlaces(places,point,radiusKm){
 if(!Array.isArray(places)||!isWgsPoint(point)||!Number.isFinite(radiusKm)||radiusKm<0)return [];
 return places.map(place=>({place,meters:distanceMeters(point,place)}))
  .filter(item=>item.meters<=radiusKm*1000)
  .sort((a,b)=>a.meters-b.meters)
  .map(item=>item.place);
}
