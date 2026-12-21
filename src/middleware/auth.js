import jwt from 'jsonwebtoken';
import {rows} from '../config/db.js';
import {HttpError,assert} from '../utils/errors.js';
export async function requireAuth(req,res,next){try{
 const raw=req.headers.authorization||'';const token=raw.startsWith('Bearer ')?raw.slice(7):null;
 assert(token,401,'Authentication required');const payload=jwt.verify(token,process.env.JWT_SECRET,{algorithms:['HS256']});
 assert(!payload.demo||(process.env.NODE_ENV==='development'&&process.env.DEMO_OTP_ENABLED==='true'),401,'Demo session disabled');const [user]=await rows('SELECT id,company_id,role,name,email,status FROM users WHERE id=?',[payload.sub]);
 assert(user&&user.status==='active',401,'Account not active');req.user=user;next();
}catch(e){next(e.name==='JsonWebTokenError'||e.name==='TokenExpiredError'?new HttpError(401,'Invalid or expired token'):e)}}
export const permit=(...roles)=>(req,res,next)=>roles.includes(req.user?.role)?next():next(new HttpError(403,'Not permitted'));
export async function ventureAccess(req,ventureId,write=false){
 const [v]=await rows('SELECT * FROM ventures WHERE id=?',[ventureId]);
 assert(v,404,'Venture not found');
 if(req.user?.role==='super_admin')return v;
 assert(req.user && ['company_admin','company_staff'].includes(req.user.role)&&String(req.user.company_id)===String(v.company_id),403,'No access to venture');
 if(write)assert(req.user.role==='company_admin',403,'Company administrator required');return v;
}
export function adminScope(req){return req.user.role==='super_admin'?{sql:'',params:[]}:{sql:' WHERE company_id=?',params:[req.user.company_id]};}
