const json=(x,s=200)=>new Response(JSON.stringify(x),{status:s,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store'}});
const uid=()=>crypto.randomUUID();
const clean=(x,n=150)=>String(x??'').trim().slice(0,n);
const all=async(db,q,...a)=>(await db.prepare(q).bind(...a).all()).results;
const one=async(db,q,...a)=>db.prepare(q).bind(...a).first();
const run=(db,q,...a)=>db.prepare(q).bind(...a).run();
export async function api(req,env,user){
 const id=user?.sub;if(!id)return json({error:'Entre com sua conta para continuar.'},401);
 const db=env.DB;const u=new URL(req.url);const parts=u.pathname.split('/').slice(2);const now=Date.now();
 if(req.method!=='GET' && req.headers.get('origin')!==u.origin)return json({error:'Origem inválida'},403);
 let me=await one(db,'SELECT * FROM profiles WHERE id=?',id);
 if(!me){let name=user.name||user.email?.split('@')[0]||'Minha conta';try{name=decodeURIComponent(name)}catch{};await run(db,'INSERT INTO profiles(id,name,username,seen) VALUES(?,?,?,?) ON CONFLICT DO NOTHING',id,name,'colab_'+uid().slice(0,8),now);me=await one(db,'SELECT * FROM profiles WHERE id=?',id)}
 await run(db,'UPDATE profiles SET seen=? WHERE id=?',now,id);
 const body=req.method==='GET'?{}:await req.json().catch(()=>({}));
 const member=async(cid)=>one(db,'SELECT * FROM members WHERE chat_id=? AND user_id=?',cid,id);
 if(parts[0]==='me'){
  if(req.method==='POST'){let name=clean(body.name,60),username=clean(body.username,30).toLowerCase(),bio=clean(body.bio,160);if(!name||!/^[-a-z0-9_.]{3,30}$/.test(username))return json({error:'Nome e usuário válido com 3–30 caracteres.'},400);if(await one(db,'SELECT id FROM profiles WHERE username=? AND id<>?',username,id))return json({error:'Este nome de usuário já está em uso.'},409);await run(db,'UPDATE profiles SET name=?,username=?,bio=? WHERE id=?',name,username,bio,id)}
  return json(await one(db,'SELECT * FROM profiles WHERE id=?',id));
 }
 if(parts[0]==='people'){let q=clean(u.searchParams.get('q'),60);if(q.length<2)return json([]);return json(await all(db,"SELECT id,name,username,bio,seen FROM profiles WHERE id<>? AND (name ILIKE ? OR username ILIKE ?) LIMIT 25",id,'%'+q+'%','%'+q.replace(/^@/,'')+'%'))}
 if(parts[0]==='chats'&&!parts[1]){
  if(req.method==='POST'){const kind=['private','group','community','self'].includes(body.kind)?body.kind:'group',title=clean(body.title,80);let people=Array.isArray(body.people)?[...new Set(body.people.map(x=>clean(x,150)))].filter(x=>x&&x!==id).slice(0,50):[];
   if(kind==='private'&&people.length!==1)return json({error:'Selecione um contato.'},400);
   if(kind==='private'){const old=await one(db,"SELECT c.id FROM chats c JOIN members a ON a.chat_id=c.id JOIN members b ON b.chat_id=c.id WHERE c.kind='private' AND a.user_id=? AND b.user_id=?",id,people[0]);if(old)return json(old)}
   if(kind==='self'){const old=await one(db,"SELECT id FROM chats WHERE kind='self' AND owner=?",id);if(old)return json(old)}
   if(!title&&kind!=='self'&&kind!=='private')return json({error:'Informe um nome.'},400);
   for(const p of people)if(!await one(db,'SELECT id FROM profiles WHERE id=?',p))return json({error:'Contato não encontrado.'},400);
   const cid=uid();await db.batch([db.prepare('INSERT INTO chats VALUES(?,?,?,?,?)').bind(cid,title||'Meu espaço',kind,id,now),...([id,...people].map(p=>db.prepare('INSERT INTO members(chat_id,user_id,role) VALUES(?,?,?)').bind(cid,p,p===id?'admin':'member')))]);return json({id:cid})
  }
  return json(await all(db,`SELECT c.*,m.role,m.pinned,m.archived,m.muted,m.last_read,(SELECT body FROM messages WHERE chat_id=c.id ORDER BY created DESC LIMIT 1) preview,(SELECT max(created) FROM messages WHERE chat_id=c.id) last,(SELECT COUNT(*) FROM messages WHERE chat_id=c.id AND created>m.last_read AND sender<>?) unread,(SELECT p.name FROM profiles p JOIN members k ON p.id=k.user_id WHERE k.chat_id=c.id AND p.id<>? LIMIT 1) other_name,(SELECT p.seen FROM profiles p JOIN members k ON p.id=k.user_id WHERE k.chat_id=c.id AND p.id<>? LIMIT 1) other_seen FROM chats c JOIN members m ON c.id=m.chat_id WHERE m.user_id=? ORDER BY m.pinned DESC,COALESCE((SELECT max(created) FROM messages WHERE chat_id=c.id),c.created) DESC`,id,id,id,id))
 }
 if(parts[0]==='chats'&&parts[1]){let cid=parts[1],m=await member(cid);if(!m)return json({error:'Sem acesso à conversa.'},403);
  if(parts[2]==='settings'&&req.method==='POST'){for(const key of ['pinned','archived','muted'])if(typeof body[key]==='boolean')await run(db,'UPDATE members SET '+key+'=? WHERE chat_id=? AND user_id=?',+body[key],cid,id);return json({ok:true})}
  if(parts[2]==='members'){if(req.method==='POST'){if(m.role!=='admin')return json({error:'Somente administradores.'},403);let chat=await one(db,'SELECT kind FROM chats WHERE id=?',cid);if(!['group','community'].includes(chat.kind))return json({error:'Apenas grupos e comunidades.'},400);let p=clean(body.user_id,150);if(!await one(db,'SELECT id FROM profiles WHERE id=?',p))return json({error:'Contato não encontrado.'},404);await run(db,'INSERT INTO members(chat_id,user_id) VALUES(?,?) ON CONFLICT DO NOTHING',cid,p)}return json(await all(db,'SELECT p.id,p.name,p.username,p.seen,m.role FROM profiles p JOIN members m ON p.id=m.user_id WHERE m.chat_id=?',cid))}
  if(parts[2]==='messages'){
   if(req.method==='POST'){let b=clean(body.body,20000);if(!b)return json({error:'Mensagem vazia.'},400);let reply=body.reply_to?await one(db,'SELECT id FROM messages WHERE chat_id=? AND id=?',cid,body.reply_to):null;const mid=uid();await run(db,'INSERT INTO messages(id,chat_id,sender,body,created,reply_to) VALUES(?,?,?,?,?,?)',mid,cid,id,b,now,reply?.id??null);return json({id:mid})}
   if(req.method==='PATCH'||req.method==='DELETE'){let msg=await one(db,'SELECT * FROM messages WHERE id=? AND chat_id=? AND sender=?',parts[3],cid,id);if(!msg)return json({error:'Mensagem não encontrada.'},404);if(req.method==='DELETE')await run(db,'DELETE FROM messages WHERE id=?',msg.id);else{let b=clean(body.body,20000);if(!b)return json({error:'Mensagem vazia.'},400);await run(db,'UPDATE messages SET body=?,edited=1 WHERE id=?',b,msg.id)}return json({ok:true})}
   let rows=await all(db,'SELECT * FROM (SELECT m.*,p.name sender_name FROM messages m JOIN profiles p ON p.id=m.sender WHERE m.chat_id=? ORDER BY m.created DESC LIMIT 150) recent ORDER BY created ASC',cid);await run(db,'UPDATE members SET last_read=? WHERE chat_id=? AND user_id=?',now,cid,id);return json(rows)
  }
 }
 return json({error:'Não encontrado'},404);
}
