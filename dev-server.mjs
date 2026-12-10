// Small dependency-free static server for the native ES modules in this demo.
import {createServer} from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import {resolve,sep,extname} from 'node:path';

const root=resolve(process.cwd());
const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.svg':'image/svg+xml','.json':'application/json'};
const server=createServer(async(req,res)=>{
  try{
    const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
    const target=resolve(root,`.${pathname}`);
    if(target!==root&&!target.startsWith(root+sep)){res.writeHead(403).end('Forbidden');return;}
    const file=await stat(target).then(x=>x.isDirectory()?resolve(target,'index.html'):target);
    const body=await readFile(file);
    res.writeHead(200,{'Content-Type':types[extname(file)]||'application/octet-stream','Cache-Control':'no-store'});
    res.end(body);
  }catch{res.writeHead(404,{'Content-Type':'text/plain; charset=utf-8'}).end('Not found');}
});
const port=Number(process.env.PORT||8000);
server.listen(port,'127.0.0.1',()=>console.log(`FlexiTime is running at http://localhost:${port}`));
