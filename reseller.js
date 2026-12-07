let token=sessionStorage.getItem('nova_reseller_token')||'';
const $=id=>document.getElementById(id);
const api=async(path,options={})=>{
 const r=await fetch('/api/v1/reseller'+path,{...options,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{}),...(options.headers||{})}});
 const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||d.message||'Falha na solicitação.');return d;
};
function show(on){$('login').hidden=on;$('dashboard').hidden=!on;}
function date(v){return v?new Date(v).toLocaleDateString('pt-BR'):'—';}
async function load(){
 try{
  const [s,me,rows]=await Promise.all([api('/summary'),api('/me'),api('/licenses')]);
  $('credits').textContent=s.credits;$('licenses').textContent=s.licenses;$('active').textContent=s.active_licenses;
  $('welcome').textContent='Bem-vindo, '+me.display_name+'. Cada código emitido utiliza 1 crédito.';
  $('myLicenses').innerHTML='';
  rows.forEach(l=>{const tr=document.createElement('tr');[l.label||'—',l.code_hint,l.status,l.devices+' / '+l.max_devices,date(l.expires_at)].forEach(v=>{const td=document.createElement('td');td.textContent=v;tr.appendChild(td);});$('myLicenses').appendChild(tr);});
 }catch(e){$('notice').textContent=e.message;if(e.message.includes('Não autorizado')||e.message.includes('bloqueada'))logout();}
}
function logout(){token='';sessionStorage.removeItem('nova_reseller_token');show(false);}
$('loginForm').addEventListener('submit',async e=>{
 e.preventDefault();$('loginError').textContent='';
 try{const r=await fetch('/api/v1/reseller/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:$('username').value,password:$('password').value})});const d=await r.json();if(!r.ok)throw new Error(d.error);token=d.token;sessionStorage.setItem('nova_reseller_token',token);show(true);load();}
 catch(err){$('loginError').textContent=err.message;}
});
$('createForm').addEventListener('submit',async e=>{
 e.preventDefault();
 try{
  const r=await api('/licenses',{method:'POST',body:JSON.stringify({label:$('label').value})});
  $('newCode').hidden=false;$('newCode').innerHTML='';
  const p=document.createElement('p');p.textContent='Código criado. Copie e entregue ao cliente:';
  const strong=document.createElement('strong');strong.textContent=r.activation_code;
  const copy=document.createElement('button');copy.textContent='Copiar código';copy.className='secondary';copy.onclick=()=>navigator.clipboard.writeText(r.activation_code);
  $('newCode').append(p,strong,document.createElement('br'),copy);
  $('label').value='';$('notice').textContent='1 crédito utilizado. Saldo: '+r.credits_remaining;load();
 }catch(err){$('notice').textContent=err.message;}
});
$('logout').onclick=logout;
if(token){show(true);load();}
