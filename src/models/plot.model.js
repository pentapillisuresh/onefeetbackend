import {rows} from '../config/db.js';
export const Plot={
 forVenture:id=>rows('SELECT * FROM plots WHERE venture_id=? AND is_active=1 ORDER BY plot_number',[id]),
 find:id=>rows('SELECT * FROM plots WHERE id=?',[id]),
 counts:id=>rows('SELECT status,COUNT(*) total FROM plots WHERE venture_id=? AND is_active=1 GROUP BY status',[id])
};
