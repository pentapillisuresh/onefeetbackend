import path from 'node:path';
import {open,unlink} from 'node:fs/promises';
import {rows,transaction} from '../config/db.js';
import {assert,toJSON} from '../utils/errors.js';
import {ventureAccess} from '../middleware/auth.js';
export function imageBounds(b){
 const keys=['north','south','east','west'];assert(keys.every(k=>b?.[k]!==''&&b?.[k]!=null),400,'Enter all four image bounds');
 const n=Object.fromEntries(keys.map(k=>[k,Number(b[k])]));
 assert(keys.every(k=>Number.isFinite(n[k]))&&n.north>n.south&&n.east>n.west&&n.north<=85&&n.south>=-85&&n.east<=180&&n.west>=-180&&n.north-n.south<=1&&n.east-n.west<=1,400,'Invalid image bounds');return n;
}
export async function createImageLayout(req,res){
 let saved=false;
 try{
  const v=await ventureAccess(req,req.params.ventureId,true);assert(req.file,400,'Choose a layout image');
  const b=imageBounds(req.body);const ext=path.extname(req.file.originalname).toLowerCase();const fh=await open(req.file.path,'r');const bytes=Buffer.alloc(12);try{await fh.read(bytes,0,12,0)}finally{await fh.close()}
  const mime=ext==='.png'&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))?'image/png':['.jpg','.jpeg'].includes(ext)&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255?'image/jpeg':ext==='.webp'&&bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP'?'image/webp':null;
  assert(mime,400,'Upload a valid PNG, JPEG or WebP image');
  const id=await transaction(async c=>{
   await c.execute('SELECT id FROM ventures WHERE id=? FOR UPDATE',[v.id]);
   const [d]=await c.execute("INSERT INTO documents(company_id,venture_id,kind,original_name,storage_name,mime_type,size_bytes,visibility,uploaded_by) VALUES(?,?,'photo',?,?,?,?,'private',?)",[v.company_id,v.id,req.file.originalname,req.file.filename,mime,req.file.size,req.user.id]);
   const [[counter]]=await c.execute('SELECT COALESCE(MAX(version_no),0)+1 n FROM layout_versions WHERE venture_id=?',[v.id]);
   const [l]=await c.execute('INSERT INTO layout_versions(venture_id,version_no,source_file_id,alignment_metadata,notes,created_by) VALUES(?,?,?,?,?,?)',[v.id,counter.n,d.insertId,JSON.stringify({imageBounds:b}),'North-up image layout; verify alignment before publishing',req.user.id]);return l.insertId;
  });saved=true;res.status(201).json({id});
 }finally{if(!saved&&req.file)await unlink(req.file.path).catch(()=>{});}
}
export async function publishedImage(req,res){
 const [l]=await rows("SELECT l.source_file_id,l.alignment_metadata FROM layout_versions l JOIN ventures v ON v.id=l.venture_id JOIN companies c ON c.id=v.company_id WHERE l.venture_id=? AND l.status='published' AND v.publication_status='published' AND v.submission_status='approved' AND c.status='approved' ORDER BY l.version_no DESC LIMIT 1",[req.params.ventureId]);
 assert(l&&toJSON(l.alignment_metadata)?.imageBounds,404,'Image layout unavailable');
 const [d]=await rows("SELECT * FROM documents WHERE id=? AND venture_id=? AND kind='photo' AND visibility='private'",[l.source_file_id,req.params.ventureId]);assert(d&&['image/png','image/jpeg','image/webp'].includes(d.mime_type),404,'Image unavailable');
 res.set({'Content-Type':d.mime_type,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});res.sendFile(path.resolve(process.env.UPLOAD_DIR||'./uploads',d.storage_name));
}
