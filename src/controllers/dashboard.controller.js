import {rows} from '../config/db.js';
export async function dashboard(req,res){const scoped=req.user.role!=='super_admin';const cid=req.user.company_id;const param=scoped?[cid]:[];const ventureWhere=scoped?'WHERE company_id=?':'';const plotWhere=scoped?'JOIN ventures v ON v.id=p.venture_id WHERE v.company_id=?':'';
const [vc]=await rows(`SELECT COUNT(*) total,SUM(publication_status='published') published,SUM(submission_status='submitted') pending_review FROM ventures ${ventureWhere}`,param);
const [pc]=await rows(`SELECT COUNT(*) total,SUM(p.status='available') available,SUM(p.status='sold') sold,SUM(p.status='booked') booked,SUM(p.status='blocked') blocked FROM plots p ${plotWhere}`,param);
const leadSql=scoped?'SELECT COUNT(*) total FROM enquiries e JOIN ventures v ON v.id=e.venture_id WHERE v.company_id=?':'SELECT COUNT(*) total FROM enquiries';const [leads]=await rows(leadSql,param);
let companies=null;if(!scoped){[companies]=await rows("SELECT COUNT(*) total,SUM(status='pending') pending,SUM(status='approved') approved FROM companies");}
const recent=await rows(`SELECT id,name,submission_status,publication_status,created_at FROM ventures ${ventureWhere} ORDER BY created_at DESC LIMIT 8`,param);
res.json({ventures:vc,plots:pc,enquiries:leads,companies,recentVentures:recent});}
export async function reports(req,res){const scoped=req.user.role!=='super_admin';const where=scoped?' WHERE v.company_id=?':'';const params=scoped?[req.user.company_id]:[];const data=await rows(`SELECT v.id,v.name,v.publication_status,COUNT(p.id) total_plots,SUM(p.status='available') available,SUM(p.status='sold') sold,SUM(p.status='booked') booked,SUM(p.status='blocked') blocked FROM ventures v LEFT JOIN plots p ON p.venture_id=v.id AND p.is_active=1${where} GROUP BY v.id ORDER BY v.name`,params);res.json({data});}
export async function auditLogs(req,res){const data=await rows('SELECT a.*,u.name actor_name FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_id ORDER BY a.created_at DESC LIMIT 200');res.json({data});}
export async function notifications(req,res){res.json({data:await rows('SELECT * FROM notifications WHERE user_id=? ORDER BY created_at DESC LIMIT 100',[req.user.id])});}
export async function readNotification(req,res){await rows('UPDATE notifications SET is_read=1 WHERE id=? AND user_id=?',[req.params.id,req.user.id]);res.json({message:'Read'});}
