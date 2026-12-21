import {rows} from '../config/db.js';
import {assert} from '../utils/errors.js';
export async function byId(table,id){assert(['users','companies','ventures','plots','enquiries','bookings','site_visits','documents','layout_versions'].includes(table),500,'Unknown model');const [result]=await rows(`SELECT * FROM ${table} WHERE id=?`,[id]);return result;}
export async function audit(req,action,entityType,entityId,before=null,after=null){await rows('INSERT INTO audit_logs(actor_id,action,entity_type,entity_id,before_json,after_json,ip) VALUES(?,?,?,?,?,?,?)',[req.user?.id||null,action,entityType,entityId,before?JSON.stringify(before):null,after?JSON.stringify(after):null,req.ip]);}
export async function notify(userId,kind,title,body,relatedId=null){await rows('INSERT INTO notifications(user_id,kind,title,body,related_id) VALUES(?,?,?,?,?)',[userId,kind,title,body||null,relatedId]);}
