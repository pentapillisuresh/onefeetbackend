import {rows} from '../config/db.js';
export const Company={
 list:()=>rows('SELECT c.*, (SELECT COUNT(*) FROM ventures v WHERE v.company_id=c.id) AS venture_count FROM companies c ORDER BY c.created_at DESC'),
 find:id=>rows('SELECT * FROM companies WHERE id=?',[id]),
 ventures:id=>rows('SELECT * FROM ventures WHERE company_id=? ORDER BY created_at DESC',[id]),
};
