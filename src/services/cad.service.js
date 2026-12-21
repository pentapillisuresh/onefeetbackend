import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {existsSync} from 'node:fs';
import path from 'node:path';
const run=promisify(execFile);
export async function extractCad(file,layer,extraLayers=''){
 const local=path.resolve('.venv',process.platform==='win32'?'Scripts/python.exe':'bin/python');
 const python=process.env.CAD_PYTHON|| (existsSync(local)?local:'python');
 const {stdout}=await run(python,[fileURLToPath(new URL('../../cad-engine/extract.py',import.meta.url)),file,layer,extraLayers],{timeout:120000,maxBuffer:32*1024*1024,windowsHide:true});
 return JSON.parse(stdout);
}
// Uniform demo scale; not a survey transformation. Coordinates in local CAD units.
export function demoTransform(bounds,lat,lng,rotation=0,span=500){
 const [x0,y0,x1,y1]=bounds, cx=(x0+x1)/2,cy=(y0+y1)/2;
 const scale=span/Math.max(x1-x0,y1-y0),r=rotation*Math.PI/180;
 return ([x,y])=>{const e=(x-cx)*scale,n=(y-cy)*scale;return [lng+(e*Math.cos(r)-n*Math.sin(r))/(111320*Math.cos(lat*Math.PI/180)),lat+(e*Math.sin(r)+n*Math.cos(r))/111320]};
}
