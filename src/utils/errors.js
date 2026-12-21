export class HttpError extends Error { constructor(status,message){ super(message);this.status=status; } }
export const assert=(condition,status,message)=>{ if(!condition)throw new HttpError(status,message); };
export const wrap=fn=>(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next);
export function pageParams(query){const page=Math.max(1,Math.min(100000,Number(query.page)||1)),limit=Math.max(1,Math.min(100,Number(query.limit)||20));return {page,limit,offset:(page-1)*limit};}
export const toJSON=(v)=>{if(!v)return null;if(typeof v==='object')return v;try{return JSON.parse(v)}catch{return null}};
export function slugify(v){return String(v).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,120)||'venture';}
export function finite(v){return v===null||v===undefined||v===''?null:Number(v);}
export function validPolygon(geo){return geo && geo.type==='Polygon' && Array.isArray(geo.coordinates) && geo.coordinates.length>=1 && geo.coordinates.every(r=>Array.isArray(r)&&r.length>=4&&r.every(p=>Array.isArray(p)&&p.length>=2&&p.slice(0,2).every(Number.isFinite)&&p[0]>=-180&&p[0]<=180&&p[1]>=-90&&p[1]<=90)&&r[0][0]===r.at(-1)[0]&&r[0][1]===r.at(-1)[1]);}
