import http from 'node:http';
import {readFile} from 'node:fs/promises';
import pg from 'pg';
import {createRemoteJWKSet,jwtVerify} from 'jose';
import {api} from './api.js';

const {DATABASE_URL,NEON_AUTH_BASE_URL,NEON_AUTH_JWKS_URL}=process.env;
if(!DATABASE_URL||!NEON_AUTH_BASE_URL||!NEON_AUTH_JWKS_URL)throw Error('Configuração de banco e autenticação necessária.');
pg.types.setTypeParser(20,Number);
const pool=new pg.Pool({connectionString:DATABASE_URL,max:5,idleTimeoutMillis:10000});
const issuer=new URL(NEON_AUTH_BASE_URL).origin;
const jwks=createRemoteJWKSet(new URL(NEON_AUTH_JWKS_URL));
const sqlParams=q=>{let i=0;return q.replace(/\?/g,()=>'$'+(++i))};
function prepare(q){return {bind(...params){const query=sqlParams(q);return {query,params,async all(){return {results:(await pool.query(query,params)).rows}},async first(){return (await pool.query(query,params)).rows[0]??null},async run(){return pool.query(query,params)}}}}}
const db={prepare,async batch(items){const c=await pool.connect();try{await c.query('BEGIN');for(const i of items)await c.query(i.query,i.params);await c.query('COMMIT')}catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}}};
await pool.query(await readFile(new URL('./schema.sql',import.meta.url),'utf8'));
const html=await readFile(new URL('./client.html',import.meta.url));
const authJs=await readFile(new URL('./public/auth.js',import.meta.url));
const gifAssets=(await Promise.all([1,2,3,4].map(async n=>JSON.parse(await readFile(new URL('./gifs-'+n+'.json',import.meta.url),'utf8'))))).flat();
const gifMap=new Map(gifAssets.map(x=>[x.id,x]));
const json=(o,s=200)=>new Response(JSON.stringify(o),{status:s,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store'}});
const server=http.createServer(async(req,res)=>{
 try{
 const url=new URL(req.url,process.env.RENDER_EXTERNAL_URL||'http://localhost:'+ (process.env.PORT||3000));
 let result;
 if(url.pathname==='/healthz')result=json({ok:true});
 else if(url.pathname==='/config.json')result=json({authUrl:NEON_AUTH_BASE_URL});
 else if(url.pathname==='/gifs.json')result=json(gifAssets.map(({id,title,tags})=>({id,title,tags})));else if(url.pathname.startsWith('/gif/')){const asset=gifMap.get(url.pathname.slice(5));result=asset?new Response(Buffer.from(asset.data,'base64'),{headers:{'content-type':'image/gif','cache-control':'public, max-age=86400'}}):json({error:'GIF indisponível.'},404)}
 else if(url.pathname==='/auth.js')result=new Response(authJs,{headers:{'content-type':'application/javascript; charset=utf-8'}});
 else if(url.pathname==='/')result=new Response(html,{headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store'}});
 else if(url.pathname.startsWith('/api/')){
  let payload;
  try{const authorization=req.headers.authorization;if(!authorization?.startsWith('Bearer '))throw Error('invalid');({payload}=await jwtVerify(authorization.slice(7),jwks,{issuer,algorithms:['EdDSA'],requiredClaims:['sub','exp']}));if(typeof payload.sub!=='string'||!payload.sub)throw Error('invalid')}catch{result=json({error:'Entre com Google para continuar.'},401)}
  if(!result){const chunks=[];let size=0;for await(const c of req){size+=c.length;if(size>800*1024){result=json({error:'Solicitação muito grande.'},413);break}chunks.push(c)}if(!result){const headers=new Headers();for(const [key,v] of Object.entries(req.headers)){if(typeof v==='string')headers.set(key,v)}const method=req.method||'GET';const r=new Request(url,{method,headers,...(!['GET','HEAD'].includes(method)?{body:Buffer.concat(chunks)}:{})});result=await api(r,{DB:db},payload)}}
 }else result=json({error:'Não encontrado.'},404);
 res.writeHead(result.status,{'X-Content-Type-Options':'nosniff','Referrer-Policy':'strict-origin-when-cross-origin',...Object.fromEntries(result.headers)});res.end(Buffer.from(await result.arrayBuffer()));
 }catch(e){console.error('Request failure:',e.code||e.name);res.writeHead(500,{'content-type':'application/json'});res.end(JSON.stringify({error:'Não foi possível concluir.'}))}
});
server.listen(process.env.PORT||3000,'0.0.0.0',()=>console.log('Colab iniciado'));
