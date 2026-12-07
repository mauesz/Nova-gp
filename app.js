let token = sessionStorage.getItem('nova_admin_token') || '';
const $ = id => document.getElementById(id);
const api = async (path, options={}) => {
  const response = await fetch('/api/v1/admin'+path, {
    ...options, headers:{'Content-Type':'application/json', ...(token?{Authorization:'Bearer '+token}:{}), ...(options.headers||{})}
  });
  const data = await response.json().catch(()=>({}));
  if(!response.ok) throw new Error(data.error || data.message || 'Falha na solicitação.');
  return data;
};
function showDashboard(on){$('login').hidden=on;$('dashboard').hidden=!on;}
function date(v){return v?new Date(v).toLocaleDateString('pt-BR'):'—';}
function dateTime(v){return v?new Date(v).toLocaleString('pt-BR'):'—';}
async function load(){
  try{
    const [s,licenses]=await Promise.all([api('/summary'),api('/licenses')]);
    $('totalLicenses').textContent=s.licenses;$('activeLicenses').textContent=s.active_licenses;$('activeDevices').textContent=s.active_devices;
    $('licenses').innerHTML='';
    for(const l of licenses){
      const tr=document.createElement('tr');
      const values=[l.label||'—',l.code_hint,l.status,l.devices+' / '+l.max_devices,date(l.expires_at)];
      values.forEach(v=>{const td=document.createElement('td');td.textContent=v;tr.appendChild(td);});
      const actions=document.createElement('td');
      const dev=document.createElement('button');dev.textContent='Dispositivos';dev.onclick=()=>loadDevices(l.id);actions.appendChild(dev);
      const toggle=document.createElement('button');toggle.textContent=l.status==='active'?'Bloquear':'Ativar';toggle.className='secondary';
      toggle.onclick=async()=>{await api('/licenses/'+l.id,{method:'PATCH',body:JSON.stringify({status:l.status==='active'?'blocked':'active'})});load();};
      actions.appendChild(toggle);tr.appendChild(actions);$('licenses').appendChild(tr);
    }
  }catch(e){$('notice').textContent=e.message;if(e.message.includes('autorizado'))logout();}
}
async function loadDevices(id){
  const devices=await api('/licenses/'+id+'/devices');$('devices').innerHTML='';
  for(const d of devices){
    const tr=document.createElement('tr');
    [d.device_name,d.device_id,d.status,date(d.last_seen)].forEach(v=>{const td=document.createElement('td');td.textContent=v;tr.appendChild(td);});
    const td=document.createElement('td');const b=document.createElement('button');b.textContent=d.status==='active'?'Bloquear':'Desbloquear';b.className='secondary';
    b.onclick=async()=>{await api('/devices/'+d.id,{method:'PATCH',body:JSON.stringify({status:d.status==='active'?'blocked':'active'})});loadDevices(id);load();};
    const del=document.createElement('button');del.textContent='Remover';del.onclick=async()=>{if(confirm('Remover este dispositivo?')){await api('/devices/'+d.id,{method:'DELETE'});loadDevices(id);load();}};
    td.append(b,del);tr.appendChild(td);$('devices').appendChild(tr);
  }
}
function logout(){token='';sessionStorage.removeItem('nova_admin_token');showDashboard(false);}
$('loginForm').addEventListener('submit',async e=>{
  e.preventDefault();$('loginError').textContent='';
  try{const r=await fetch('/api/v1/admin/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:$('username').value,password:$('password').value})});const d=await r.json();if(!r.ok)throw new Error(d.error);token=d.token;sessionStorage.setItem('nova_admin_token',token);showDashboard(true);load();}
  catch(err){$('loginError').textContent=err.message;}
});
$('createForm').addEventListener('submit',async e=>{
  e.preventDefault();
  try{
    const r=await api('/licenses',{method:'POST',body:JSON.stringify({label:$('label').value,max_devices:Number($('maxDevices').value),validity_days:Number($('days').value)})});
    $('newCode').hidden=false;$('newCode').innerHTML='';
    const p=document.createElement('p');p.textContent='Código criado. Copie e entregue ao cliente — ele não será exibido novamente:';
    const strong=document.createElement('strong');strong.textContent=r.activation_code;
    const copy=document.createElement('button');copy.textContent='Copiar código';copy.className='secondary';copy.onclick=()=>navigator.clipboard.writeText(r.activation_code);
    $('newCode').append(p,strong,document.createElement('br'),copy);$('createForm').reset();$('days').value=30;load();
  }catch(err){$('notice').textContent=err.message;}
});
$('refresh').onclick=load;$('logout').onclick=logout;
if(token){showDashboard(true);load();}


async function loadResellers(){
  try{
    const rows=await api('/resellers');$('resellers').innerHTML='';
    for(const r of rows){
      const tr=document.createElement('tr');
      [r.display_name,r.username,String(r.credits),r.max_devices_per_license+' aparelho(s) / '+r.license_validity_days+' dias',r.status].forEach(v=>{
        const td=document.createElement('td');td.textContent=v;tr.appendChild(td);
      });
      const td=document.createElement('td');
      const history=document.createElement('button');history.textContent='Extrato';history.className='secondary';history.onclick=()=>loadCreditHistory(r.id);
      const add=document.createElement('button');add.textContent='+ Créditos';
      add.onclick=async()=>{
        const amount=Number(prompt('Quantos créditos deseja adicionar?'));
        if(!Number.isInteger(amount)||amount<1)return;
        const reason=prompt('Motivo da recarga:','Recarga manual')||'Recarga manual';
        try{await api('/resellers/'+r.id+'/credits',{method:'POST',body:JSON.stringify({amount,reason})});loadResellers();}
        catch(e){$('notice').textContent=e.message;}
      };
      const toggle=document.createElement('button');toggle.className='secondary';toggle.textContent=r.status==='active'?'Bloquear':'Liberar';
      toggle.onclick=async()=>{await api('/resellers/'+r.id,{method:'PATCH',body:JSON.stringify({status:r.status==='active'?'blocked':'active'})});loadResellers();};
      td.append(history,add,toggle);tr.appendChild(td);$('resellers').appendChild(tr);
    }
  }catch(e){$('notice').textContent=e.message;}
}
$('resellerForm')?.addEventListener('submit',async e=>{
  e.preventDefault();
  try{
    await api('/resellers',{method:'POST',body:JSON.stringify({
      display_name:$('resellerName').value,username:$('resellerUser').value,
      password:$('resellerPass').value,credits:Number($('resellerCredits').value),
      max_devices_per_license:Number($('resellerDevices').value),
      license_validity_days:Number($('resellerValidity').value)
    })});
    $('resellerForm').reset();$('resellerCredits').value=0;$('resellerDevices').value=1;$('resellerValidity').value=30;
    $('notice').textContent='Revendedor cadastrado com sucesso.';loadResellers();
  }catch(err){$('notice').textContent=err.message;}
});
$('refreshResellers')?.addEventListener('click',loadResellers);
const oldLoad = load;
load = async function(){await oldLoad();await loadResellers();};

async function loadCreditHistory(id){
  try{
    const data=await api('/resellers/'+id+'/credits');
    $('creditHistoryPanel').hidden=false;
    $('creditHistoryTitle').textContent=data.reseller.display_name+' (@'+data.reseller.username+')';
    $('ledgerBalance').textContent=String(data.reseller.credits);
    $('ledgerRecharged').textContent=String(data.totals.recharged);
    $('ledgerConsumed').textContent=String(data.totals.consumed);
    const body=$('creditHistory');body.innerHTML='';
    $('creditHistoryEmpty').hidden=data.entries.length!==0;
    for(const item of data.entries){
      const tr=document.createElement('tr');
      const operation=document.createElement('span');
      operation.textContent=item.type==='recarga'?'Recarga':'Consumo';
      operation.className=item.type==='recarga'?'ledger-positive':'ledger-negative';
      const cells=[dateTime(item.created_at),operation,item.type==='recarga'?`+${item.amount}`:`-${item.amount}`,String(item.balance_after),item.reason,item.created_by];
      cells.forEach(value=>{const td=document.createElement('td');if(value instanceof Node)td.appendChild(value);else td.textContent=value;tr.appendChild(td);});
      body.appendChild(tr);
    }
    $('creditHistoryPanel').scrollIntoView({behavior:'smooth',block:'start'});
  }catch(e){$('notice').textContent=e.message;}
}
$('closeCreditHistory')?.addEventListener('click',()=>{$('creditHistoryPanel').hidden=true;});
