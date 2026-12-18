import { createAuthClient } from '@neon/auth';
let client, token, expiry=0, pending;
async function initialize(){
 const conf=await fetch('/config.json',{cache:'no-store'}).then(r=>r.json());
 client=createAuthClient(conf.authUrl);
 const {data,error}=await client.getSession();
 if(error&&error.status!==401)throw Error(error.message||'Falha na autenticação.');
 return data?.user??null;
}
async function getToken(){
 if(token&&Date.now()<expiry)return token;
 if(pending)return pending;
 pending=(async()=>{const {data,error}=await client.token();if(error||!data?.token)return null;token=data.token;expiry=Date.now()+10*60*1000;return token})().finally(()=>pending=null);
 return pending;
}
async function signIn(){
 const {error}=await client.signIn.social({provider:'google',callbackURL:location.origin+'/'});
 if(error)throw Error(error.message||'Não foi possível acessar com Google.');
}
async function signOut(){await client.signOut();token=null;expiry=0;location.reload()}
window.colabAuth={initialize,getToken,signIn,signOut};
