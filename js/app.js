/* 快跑家教 FastRunTutor
   分層：Config → Store(資料層) → Validate → Views → Router。
   未來接 Supabase 時，只需改寫 Store 內的方法。 */
(function(){
'use strict';
const $=(s,r=document)=>r.querySelector(s), $$=(s,r=document)=>[...r.querySelectorAll(s)];
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const CITY=REGIONS[CONFIG.activeCity], DISTRICTS=CITY.districts;
// 科目依階段分類：存的值是「階段＋科目」（例如 國中數學、高中數學A）；畫面在已選階段下只顯示科目名稱
const SBL=CONFIG.subjectsByLevel;
CONFIG.subjects=CONFIG.levels.flatMap(l=>SBL[l].map(n=>l+n));
const subjLabel=v=>String(v==null?'':v).replace(/^(國小|國中|高中)(?=.)/,'');
// 科目選項：指定階段只列該階段；未指定階段時依階段分組（optgroup），值仍是「階段＋科目」
const subjOpts=(level,first)=>(first!==undefined?`<option value="">${first}</option>`:'')+(level&&SBL[level]
  ?SBL[level].map(n=>`<option value="${esc(level+n)}">${esc(n)}</option>`).join('')
  :CONFIG.levels.map(l=>`<optgroup label="${esc(l)}">${SBL[l].map(n=>`<option value="${esc(l+n)}">${esc(n)}</option>`).join('')}</optgroup>`).join(''));
// 讓「科目」下拉跟著「階段」變動；原本選的科目若不屬於新階段就清掉
// 找老師「教學科目」：國／英／數用按鈕（對應各階段的國語・國文／英文／數學・數學A・B），其餘科目放下拉選單
const CORE=[['國','國文'],['英','英文'],['數','數學']],CORE_HS=[['國','國文'],['英','英文'],['數A','數學A'],['數B','數學B']];  // 選了高中：數學拆成 A／B
const subjCore=n=>n==='數學A'?'數A':n==='數學B'?'數B':coreOf(n);
const TPE_MAP=[['',1,1,1],['北投區',1,2,2],['士林區',1,4,2],['大同區',2,1,1],['中山區',2,2,1],['松山區',2,3,1],['內湖區',2,4,2],['萬華區',3,1,1],['中正區',3,2,1],['大安區',3,3,1],['信義區',3,4,1],['南港區',3,5,1],['文山區',4,3,2]];   // 台北市方塊地圖（5 欄）：第一格「全部」＝不限
const distMapHTML=id=>`<div id="${id}" class="distmap" role="group" aria-label="台北市行政區地圖">${TPE_MAP.map(([d,r,c,w])=>`<button type="button" data-val="${d}" aria-pressed="false" class="${d?'':'all'}" style="grid-row:${r};grid-column:${c}/span ${w}"><span class="dn">${d?d.replace(/區$/,''):'全部'}</span><small class="dc"></small></button>`).join('')}</div>`;
const capRank=c=>({'5A 以上':2,'4A 以上':1})[c]||0;   // 會考成績篩選：選「4A 以上」時，5A 以上也算
const coreMatch=(core,n)=>core==='數A'||core==='數B'?n.startsWith('數學'+core.slice(1)):coreOf(n)===core;
const coreOf=n=>/^(國語|國文)/.test(n)?'國':/^英文/.test(n)?'英':/^數學/.test(n)?'數':'';
const nameOf=v=>subjLabel(v);
const otherOpts=(level,first)=>{const keep=n=>!coreOf(n),o=n=>`<option value="${esc(n[0])}">${esc(n[1])}</option>`;
  return `<option value="">${first}</option>`+(level&&SBL[level]?SBL[level].filter(keep).map(n=>o([level+n,n])).join('')
    :CONFIG.levels.map(l=>`<optgroup label="${esc(l)}">${SBL[l].filter(keep).map(n=>o([l+n,n])).join('')}</optgroup>`).join(''));};
const syncOther=(levelVal,el,first)=>{const cur=el.value;el.innerHTML=otherOpts(levelVal,first);if([...el.options].some(x=>x.value===cur))el.value=cur;else el.value='';};
const syncSubject=(levelVal,subjEl,first)=>{const cur=subjEl.value;subjEl.innerHTML=subjOpts(levelVal,first);if([...subjEl.options].some(o=>o.value===cur))subjEl.value=cur;else subjEl.value='';};
const ID_LABEL={'現役學生':'大學生','社會人士':'社會人士'};const idLabel=g=>ID_LABEL[g]||g;   // 資料庫存「現役學生／社會人士」，畫面上顯示「大學生／社會人士」
const idTag=g=>g?`<small class="idtag ${g==='現役學生'?'idstu':'idpro'}">${esc(idLabel(g))}</small>`:'';
const opts=(arr,first)=>(first!==undefined?`<option value="">${first}</option>`:'')+arr.map(v=>`<option value="${esc(v)}">${esc(v)}</option>`).join('');

/* ---------- 資料層（Supabase） ---------- */
// 只使用 Publishable Key（見 js/supabase-config.js）；資料權限由資料庫 RLS 控管
const DB=(function(){
  try{
    const c=window.SUPABASE_CONFIG;
    if(!window.supabase||!c||!c.publishableKey||String(c.publishableKey).includes('PASTE_'))return null;
    return window.supabase.createClient(c.url,c.publishableKey,{auth:{flowType:'pkce',persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
  }catch(e){return null;}
})();
const arr=v=>Array.isArray(v)?v:[];
/* 營運數字：全部放在資料庫 app_settings，網站用 public_settings() 讀，不要寫死在這裡。
   文字裡要用到數字：cfgT('…{key}…','還沒讀到時的說法')，讀到後 fillCfg() 會自動換上 */
let CFG={},cfgP=null;
const cfgText=t=>t.replace(/\{(\w+)\}/g,(m,k)=>CFG[k]);
const cfgOk=t=>(t.match(/\{(\w+)\}/g)||[]).every(k=>CFG[k.slice(1,-1)]!==undefined);
const fillCfg=()=>document.querySelectorAll('[data-cfgt]').forEach(e=>{if(cfgOk(e.dataset.cfgt))e.textContent=cfgText(e.dataset.cfgt);});
const cfgT=(t,alt)=>`<span data-cfgt="${t}">${cfgOk(t)?cfgText(t):alt}</span>`;
function loadCfg(){
  if(!cfgP){cfgP=(async()=>{if(!DB)throw new Error('Supabase 尚未設定');const {data,error}=await DB.rpc('public_settings');if(error)throw error;CFG=data||{};fillCfg();})();cfgP.catch(()=>{cfgP=null;});}
  return cfgP;
}
// 資料庫欄位 → 畫面使用的格式（teachers_public 的 reviews 已是 {from,scores,overall,text}）
const normalizeTeacher=r=>({
  id:Number(r.id),name:r.name||'',gender:r.gender||'',university:r.university||'',dept:r.dept||'',grade:r.grade||'',
  exp:r.exp||'',intro:r.intro||'',philosophy:r.philosophy||'',rate:Number(r.rate)||0,rates:r.rates||{},photo_url:r.photo_url||null,avatar_url:r.avatar_url||null,
  high_school:r.high_school||'',cap_score:r.cap_score||'',gsat:r.gsat||'',scores:r.scores||'',awards:r.awards||'',features:r.features||'',slots:arr(r.slots),trial:r.trial||'',
  levels:arr(r.levels),subjects:arr(r.subjects),districts:arr(r.districts),is_demo:!!r.is_demo,searchable:r.searchable!==false,match_count:Number(r.match_count)||0,is_founder:!!r.is_founder,
  photos:arr(r.photos).slice(0,3),
  reviews:arr(r.reviews).map(x=>({from:x.from||'家長／學生',scores:x.scores||{},overall:Number(x.overall)||0,text:x.text||''}))
});
// 時薪分階段：rates 只有老師有教的階段；rate＝最低價。lv＝家長選的階段（沒選就用最低價）
const rateList=t=>CONFIG.levels.filter(l=>t.rates&&Number(t.rates[l])).map(l=>[l,Number(t.rates[l])]);
const rateOf=(t,lv)=>(lv&&t.rates&&Number(t.rates[lv]))||Number(t.rate)||0;
const rateUnit=(t,lv)=>lv&&t.rates&&Number(t.rates[lv])?`${lv} 元／時`:`元／時${new Set(rateList(t).map(x=>x[1])).size>1?' 起':''}`;
const friendlyError=e=>/fetch|network|failed|load/i.test((e&&e.message)||'')
  ?'無法連線到資料庫，請檢查網路後再試一次。':'資料暫時無法讀取，請稍後再試。';
const REVIEW_FIELDS=['name','university','dept','grade','exp','intro','philosophy','high_school','cap_score','gsat','scores','awards','features'];
const IC_RV='<span class="rvs" role="img" aria-label="改了要審核" title="改了要審核">審</span>';   // 小字「審」：已公開的老師改了這欄要重新審核
const REVIEW_LABEL={name:'姓名',university:'學校',dept:'科系',grade:'身分',exp:'教學經驗',intro:'自我介紹',philosophy:'教學理念',high_school:'高中母校',cap_score:'會考成績',gsat:'學測成績',scores:'成績與獎項',awards:'獎項',features:'教學特色'};
// 完整介紹：有填高中母校＋成績與檢定；完整度＝選填六項填了幾項
const UNI_ALIAS={'台灣大學':['台大'],'台灣師範大學':['師大','台師大'],'政治大學':['政大'],'台北大學':['北大'],'台北科技大學':['北科','台北科大'],'台灣科技大學':['台科'],
  '陽明交通大學':['陽明','交大','陽交'],'台北教育大學':['北教大','國北教'],'東吳大學':['東吳'],'淡江大學':['淡江'],'輔仁大學':['輔大'],'世新大學':['世新'],'中國文化大學':['文化大學','文大'],'實踐大學':['實踐'],'銘傳大學':['銘傳'],
  '清華大學':['清大'],'成功大學':['成大'],'中央大學':['中央'],'中興大學':['中興']};   // 中山大學不設簡稱「中山」，避免配到中山醫學大學   // 老師常寫的簡稱
const uniHit=(text,u)=>{const k=uniKey(u);return [k].concat(UNI_ALIAS[k]||[]).some(x=>text.includes(x));};
const uniMatch=(t,u)=>{const text=uniKey(t.university+t.dept);   // 學校篩選：模糊比對全名與常見簡稱；「其他」＝不屬於清單上任何一間
  return /^其他/.test(u)?!CONFIG.universities.filter(x=>!/^其他/.test(x)).some(x=>uniHit(text,x)):uniHit(text,u);};
const uniKey=x=>String(x||'').replace(/臺/g,'台').replace(/^(國立|市立|私立|臺北市立|台北市立)/,'').replace(/\s/g,'');   // 學校自填：篩選時去掉「國立」等字、臺台視為相同
// 三項亮點：高中母校、會考、學測；填兩項以上＝完整介紹
const capOk=t=>t.cap_score&&t.cap_score!=='不提供';
const hiList=t=>[t.high_school,capOk(t)?'會考 '+t.cap_score:'',t.gsat?'學測 '+t.gsat:''].filter(Boolean);
const isFull=t=>!!t&&hiList(t).length>=2;
const slotsText=sl=>{const a=['平日白天','平日晚上','週六','週日','時間可討論'].filter(x=>arr(sl).includes(x));   // 平日白天＋平日晚上都勾 → 平日白天/晚上
  return (a.includes('平日白天')&&a.includes('平日晚上')?['平日白天/晚上'].concat(a.filter(x=>!x.startsWith('平日'))):a).join('、');};
const slotParts=sl=>{const a=arr(sl),wd=['平日白天','平日晚上'].filter(x=>a.includes(x)),we=['週六','週日'].filter(x=>a.includes(x));   // 卡片上分兩格：平日／週末
  return [wd.length===2?'平日白天/晚上':wd.join(''),we.join('、'),a.includes('時間可討論')?'時間可討論':''].filter(Boolean);};
const cardHL=t=>hiList(t);   // 卡片左下：三項亮點（上課時段放右側中間、免費試教放最上排中間）
const fullPct=t=>Math.round(100*[t.high_school,t.cap_score,t.gsat,t.scores,arr(t.slots).length,t.trial].filter(Boolean).length/6);
const linesHTML=x=>`<ul class="tlines">${String(x||'').split(/\n+/).map(l=>l.replace(/^[\s・\-•]+/,'').trim()).filter(Boolean).map(l=>`<li>${esc(l)}</li>`).join('')}</ul>`;
// 修改申請：列出和公開版不同的欄位（家長目前看到 vs 送審中／被退回）
// 逐行比對：刪掉的行標紅、新加的行標綠，行內真正改到的字再加深；沒改的行不標。全部經過 esc()
function lineDiff(a,b){
  const A=String(a||'').split('\n'),B=String(b||'').split('\n'),n=A.length,m=B.length,L=Array.from({length:n+1},()=>new Uint16Array(m+1));
  for(let i=n-1;i>=0;i--)for(let j=m-1;j>=0;j--)L[i][j]=A[i]===B[j]?L[i+1][j+1]+1:Math.max(L[i+1][j],L[i][j+1]);
  const O=[],N=[];let i=0,j=0,del=[],add=[];
  const row=(c,x,o)=>{   // o＝另一邊對應的行：頭尾相同的字不加深
    if(o===undefined)return `<span class="${c}">${esc(x)||' '}</span>`;
    const X=Array.from(x),Y=Array.from(o);let p=0,q=0;while(p<X.length&&p<Y.length&&X[p]===Y[p])p++;
    while(q<X.length-p&&q<Y.length-p&&X[X.length-1-q]===Y[Y.length-1-q])q++;
    const mid=X.slice(p,X.length-q).join('');
    return `<span class="${c}">${esc(X.slice(0,p).join(''))}${mid?`<mark>${esc(mid)}</mark>`:''}${esc(X.slice(X.length-q).join(''))||(mid||p?'':' ')}</span>`;};
  const flush=()=>{const k=del.length===add.length;del.forEach((x,z)=>O.push(row('dl',x,k?add[z]:undefined)));add.forEach((x,z)=>N.push(row('ad',x,k?del[z]:undefined)));del=[];add=[];};
  while(i<n||j<m){
    if(i<n&&j<m&&A[i]===B[j]){flush();const h=`<span>${esc(A[i])||' '}</span>`;O.push(h);N.push(h);i++;j++;}
    else if(j>=m||(i<n&&L[i+1][j]>=L[i][j+1]))del.push(A[i++]);
    else add.push(B[j++]);
  }
  flush();return [O.join(''),N.join('')];
}
const editCompareHTML=(t,ed,newLbl)=>REVIEW_FIELDS.filter(k=>(ed[k]||'')!==(t[k]||'')).map(k=>{const o=t[k]||'',w=ed[k]||'',[dO,dN]=o&&w?lineDiff(o,w):[o?`<span class="dl">${esc(o)}</span>`:'（空白）',w?`<span class="ad">${esc(w)}</span>`:'（空白）'];return `<div class="edcmp"><small>${REVIEW_LABEL[k]}<span class="edtag">已修改</span></small>
  <div class="edrow"><span class="k">家長目前看到</span><span class="old">${dO}</span><span class="k">${newLbl}</span><span class="new">${dN}</span></div></div>`;}).join('')||'<p class="note">（這次修改的內容和公開版相同）</p>'; // 修改後需重新審核（由資料庫觸發器實際執行）
const sameSet=(a,b)=>arr(a).slice().sort().join('\u0001')===arr(b).slice().sort().join('\u0001');
/* ---------- 老師大頭照：資料庫只存 Storage 路徑，畫面組成公開網址；沒有照片時顯示姓名首字（預設頭像）---------- */
const AVATAR_BUCKET='teacher-photos',AVATAR_MAX=2*1024*1024,AVATAR_TYPES=['image/jpeg','image/png','image/webp'],AVATAR_SIZE=512;
const avatarSrc=path=>{
  // 網站內建插畫（由管理員設定）：site:avatars/檔名，對應 img/avatars/檔名
  const m=/^site:avatars\/([a-z0-9-]{1,40}\.(?:webp|jpg|png))$/.exec(path||'');if(m)return 'img/avatars/'+m[1];
  if(!/^[0-9a-f-]{36}\/[A-Za-z0-9._-]{1,100}$/.test(path||'')||/\.\./.test(path))return null;
  const base=((window.SUPABASE_CONFIG||{}).url||'').replace(/\/$/,'');
  return base?`${base}/storage/v1/object/public/${AVATAR_BUCKET}/${path}`:null;
};
// cls：av（56px）或 av lg（96px）；圖片載入失敗時自動換回預設頭像
const avatarTag=(t,cls='av')=>{
  const name=(t&&t.name)||'?',src=avatarSrc(t&&t.avatar_url),fb=esc(name[0]||'?');
  return src?`<img class="${cls} avimg" src="${esc(src)}" alt="${esc(name)} 的大頭照" loading="lazy" decoding="async" data-fb="${fb}" onerror="avatarFallback(this)">`
    :`<span class="${cls}" aria-hidden="true">${fb}</span>`;
};
window.avatarFallback=img=>{const s=document.createElement('span');s.className=img.className.replace(/\s*avimg/,'');s.setAttribute('aria-hidden','true');s.textContent=img.dataset.fb||'?';img.replaceWith(s);};
// 上傳前在瀏覽器裡處理：置中裁成正方形、縮到 512×512、轉 WebP（不支援時改 JPEG）
async function prepareAvatar(file){
  if(!file)throw new Error('ERR_AVATAR_NONE');
  if(!AVATAR_TYPES.includes(file.type))throw new Error('ERR_AVATAR_TYPE');
  if(file.size>AVATAR_MAX)throw new Error('ERR_AVATAR_SIZE');
  const url=URL.createObjectURL(file);
  try{
    const img=await new Promise((ok,bad)=>{const i=new Image();i.onload=()=>ok(i);i.onerror=()=>bad(new Error('ERR_AVATAR_READ'));i.src=url;});
    const w=img.naturalWidth,h=img.naturalHeight;if(!w||!h)throw new Error('ERR_AVATAR_READ');
    const side=Math.min(w,h),out=Math.min(AVATAR_SIZE,side);
    const c=document.createElement('canvas');c.width=c.height=out;
    const g=c.getContext('2d');g.imageSmoothingQuality='high';g.fillStyle='#fff';g.fillRect(0,0,out,out);
    g.drawImage(img,(w-side)/2,(h-side)/2,side,side,0,0,out,out);
    const toBlob=(type,q)=>new Promise(ok=>c.toBlob(ok,type,q));
    let blob=await toBlob('image/webp',0.85);
    if(!blob||blob.type!=='image/webp')blob=await toBlob('image/jpeg',0.85);
    if(!blob)throw new Error('ERR_AVATAR_READ');
    if(blob.size>AVATAR_MAX)throw new Error('ERR_AVATAR_SIZE');
    return blob;
  }finally{URL.revokeObjectURL(url);}
}
// 介紹的其他照片：保留原比例，長邊縮到 1280，轉 WebP（不支援時改 JPEG）；原檔可到 20MB，壓縮後才上傳
const PHOTO_MAX=3,PHOTO_RAW_MAX=20*1024*1024,PHOTO_SIDE=1280;
async function preparePhoto(file){
  if(!AVATAR_TYPES.includes(file.type))throw new Error('ERR_AVATAR_TYPE');
  if(file.size>PHOTO_RAW_MAX)throw new Error('ERR_PHOTO_RAW');
  const url=URL.createObjectURL(file);
  try{
    const img=await new Promise((ok,bad)=>{const i=new Image();i.onload=()=>ok(i);i.onerror=()=>bad(new Error('ERR_AVATAR_READ'));i.src=url;});
    const w=img.naturalWidth,h=img.naturalHeight;if(!w||!h)throw new Error('ERR_AVATAR_READ');
    const k=Math.min(1,PHOTO_SIDE/Math.max(w,h)),c=document.createElement('canvas');c.width=Math.max(1,Math.round(w*k));c.height=Math.max(1,Math.round(h*k));
    const g=c.getContext('2d');g.imageSmoothingQuality='high';g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.drawImage(img,0,0,c.width,c.height);
    const toBlob=(type,q)=>new Promise(ok=>c.toBlob(ok,type,q));
    let blob=await toBlob('image/webp',0.85);
    if(!blob||blob.type!=='image/webp')blob=await toBlob('image/jpeg',0.85);
    if(!blob)throw new Error('ERR_AVATAR_READ');
    if(blob.size>AVATAR_MAX)throw new Error('ERR_AVATAR_SIZE');
    return blob;
  }finally{URL.revokeObjectURL(url);}
}
const avatarError=e=>{const m=(e&&e.message)||'';
  if(/ERR_PHOTO_RAW/.test(m))return '照片太大了，單張最大 20MB。';
  if(/ERR_PHOTO_FULL|teachers_photos_check/.test(m))return '最多 3 張照片，請先刪除一張再新增。';
  if(/ERR_AVATAR_TYPE|mime/i.test(m))return '只能上傳 JPG、PNG 或 WebP 圖片。';
  if(/ERR_AVATAR_SIZE|size|too large|413/i.test(m))return '圖片太大了，單張最大 2MB。';
  if(/ERR_AVATAR_READ/.test(m))return '這張圖片無法讀取，請換一張試試。';
  if(/ERR_AVATAR_PATH|row-level|policy|403|Unauthorized/i.test(m))return '沒有權限修改這張照片，請重新登入後再試。';
  return friendlyError(e);};
const normalizeOwn=r=>Object.assign(normalizeTeacher(r),{status:r.status||'pending',reject_reason:r.reject_reason||'',resubmitted_at:r.resubmitted_at||null});
// 只送出有變更的欄位；審核狀態等管理欄位永遠不由前端送出
function diffTeacher(t,d){
  const ch={};
  REVIEW_FIELDS.filter(k=>k!=='dept'&&k in d).forEach(k=>{if((d[k]||'')!==(t[k]||''))ch[k]=d[k]||'';});
  ['levels','subjects','districts','slots'].forEach(k=>{if(!sameSet(d[k],t[k]))ch[k]=arr(d[k]);});
  if((d.trial||'')!==(t.trial||''))ch.trial=d.trial||'';
  if(d.rates&&CONFIG.levels.some(l=>(Number(d.rates[l])||0)!==(Number((t.rates||{})[l])||0)))ch.rates=d.rates;
  return ch;
}
const PARENT_BANNED_TEXT='您的帳號已被停權，目前無法發布需求或邀請老師。如有疑問請來信 service@kcghq.com。';
function friendlyWriteError(e){
  const code=e&&e.code,m=(e&&e.message)||'';
  if(/ERR_AUTH/.test(m))return '請先使用 Google 登入。';
  if(/ERR_RATES/.test(m))return '請填寫每個有教階段的時薪（三位數或四位數）。';
  if(/ERR_PARENT_BANNED/.test(m))return PARENT_BANNED_TEXT;
  if(/ERR_TCONSENT_OLD/.test(m))return '確認事項已經更新，請重新整理頁面後再送出。';
  if(/ERR_TCONSENT_ITEMS/.test(m))return '請先勾選所有必勾的確認事項。';
  if(/ERR_REPORT_DETAIL/.test(m))return '請寫下發生了什麼事（5 到 1000 個字）。';
  if(/ERR_REPORT_DUP/.test(m))return '您已經檢舉過，我們正在處理，不用重複送出。';
  if(/ERR_REPORT_LIMIT/.test(m)){const n=(m.match(/ERR_REPORT_LIMIT:(\d+)/)||[])[1];return n?`24 小時內最多檢舉 ${n} 次，請稍後再試。`:'檢舉次數已達上限，請稍後再試。';}
  if(/ERR_REPORT_SELF/.test(m))return '不能檢舉自己。';
  if(/ERR_REPORT_TARGET/.test(m))return '目前無法檢舉這個對象，請重新整理頁面，或來信 service@kcghq.com。';
  if(/ERR_INVITE_TALKING/.test(m))return '這筆需求正在和另一位老師談，不能邀請別人。要換老師，請先到「我的發布」按「沒談好，重選老師」。';
  if(/ERR_INVITE_WAIT/.test(m))return '這筆需求正在等另一位老師回覆。要換老師，請先到「我的發布」按「取消選擇，重選老師」，再回來邀請。';
  if(/ERR_INVITE_LIMIT/.test(m))return '24 小時內最多邀請 5 次，請稍後再試。';
  if(/ERR_TEACHER_HIDDEN/.test(m))return '這位老師目前不開放邀請。';
  if(/ERR_CONSENT/.test(m))return '請勾選同意聯絡資料提供的說明。';
  if(/ERR_DATE/.test(m))return CFG.start_max_days?`開始日期不正確，需在今天起 ${CFG.start_max_days} 天內。`:'開始日期不正確，請重新選擇。';
  if(/ERR_RATE/.test(m))return '請稍候一分鐘再發布下一筆需求。';
  if(/ERR_PUBLIC_NOTE/.test(m))return '公開說明不能包含電話、Email、LINE 等聯絡資料，且不能超過 200 字。';
  if(/ERR_NOT_REJECTED/.test(m))return '目前的審核狀態不需要重新送審，請重新整理頁面。';
  if(/ERR_NOT_APPROVED/.test(m))return '只有通過審核的老師可以接單。';
  if(/ERR_CLOSED/.test(m))return '這筆需求已關閉或下架，無法執行這個操作。';
  if(/ERR_ALREADY_SELECTED/.test(m))return '這筆需求已經選擇了一位老師，請先取消選擇或重選。';
  if(/ERR_NO_SELECTION/.test(m))return '目前沒有選擇中的老師，請重新整理頁面。';
  if(/ERR_SAME_TEACHER/.test(m))return '您已經選擇這位老師了。';
  if(/ERR_NOT_APPLIED/.test(m))return '這位老師這次無法接您的家教，清單已更新。';
  if(/ERR_TEACHER_UNAVAILABLE/.test(m))return '這位老師目前無法被選擇。';
  if(/ERR_ALREADY_UNLOCKED/.test(m))return '您已經解鎖過這筆需求了，沒有重複扣款或重複建立紀錄。';
  if(/ERR_NOT_SELECTED/.test(m))return '家長目前沒有選擇您（可能已取消或重選其他老師），無法解鎖聯絡資料。';
  if(/ERR_NO_CONSENT/.test(m))return '這筆需求沒有家長的同意紀錄，無法提供聯絡資料。';
  if(/ERR_FEE_CHANGED/.test(m))return '解鎖費用剛剛已調整，請確認新的費用後再試一次。';
  if(/ERR_FEE_INVALID/.test(m))return '費用必須是 0 到 10000 之間的整數。';
  if(/ERR_FORBIDDEN/.test(m))return '只有管理者可以執行這個操作。';
  if(/ERR_NOT_UNLOCKED/.test(m))return '老師還沒同意，無法確認上課。';
  if(/ERR_REVIEW/.test(m))return '請先完成三項評分再確認。';
  if(/ERR_REVIEWED/.test(m))return '這筆媒合已經評價過了。';
  if(/ERR_NOT_MATCHED/.test(m))return '老師還沒確認媒合成功，暫時不能評價。';
  if(/ERR_FEEDBACK/.test(m))return '請先選擇關閉原因並完成三項評分。';
  if(/ERR_UNLOCKED/.test(m))return '您已經解鎖這筆需求，不能取消接單。';
  if(/ERR_PHONE/.test(m))return '請填寫可以聯絡到您的電話（09 開頭共 10 碼）。';
  if(/ERR_NAME/.test(m))return '請填寫真實姓名或稱呼，例如：王媽媽、陳先生。';
  if(/ERR_LINE/.test(m))return 'LINE ID 只能包含英文字母、數字、. _ -';
  if(/ERR_CONTACT_LIMIT/.test(m)){const n=(m.match(/ERR_CONTACT_LIMIT:(\d+)/)||[])[1];return n?`24 小時內最多修改 ${n} 次，請稍後再試。`:'修改次數已達上限，請稍後再試。';}
  if(/ERR_EMAIL/.test(m))return '請填寫可以收信的 Email。';
  if(/ERR_CONFIRMED/.test(m))return '您已確認上課，無法重選老師。請重新整理頁面。';
  if(/ERR_ENDED/.test(m))return '這筆需求已經結束（家長已婉拒、沒談好，或您已取消媒合），不能再接同一筆。';
  if(/ERR_NO_REOPEN/.test(m))return '已結束的需求不能再移回。';
  if(/ERR_FULL/.test(m))return '這筆需求的接單人數已滿。';
  if(/ERR_ALREADY_APPLIED/.test(m))return '您已經對這筆需求表達過接單意願了。';
  if(/ERR_OWN_REQUEST/.test(m))return '不能對自己發布的需求接單。';
  if(/ERR_NOT_FOUND/.test(m))return '找不到這筆需求或相關紀錄，請重新整理頁面。';
  if(/ERR_LIMIT\b/.test(m))return '本週表達意願次數已用完，下週一會重新計算。';
  if(/ERR_HIDDEN_BY_ADMIN/.test(m))return '這筆需求已被管理者下架，無法變更狀態。';
  if(/ERR_LIMIT_OPEN/.test(m)){const n=(m.match(/ERR_LIMIT_OPEN:(\d+)/)||[])[1];return `您目前已有 ${n||'上限數量'} 筆開放中的需求，請先關閉一筆再發布。`;}   // 上限由資料庫 open_request_limit() 決定
  if(code==='23505')return '這個帳號已經建立過老師介紹。';
  if(code==='42501'||/row-level security|permission denied/i.test(m))return '沒有權限執行這個操作，請重新登入後再試。';
  if(code==='PGRST116')return '找不到可修改的資料，請重新整理頁面。';
  if(code==='23514'||code==='22P02')return '有欄位不符合格式規定，請檢查後再送出。';
  if(code==='PGRST301'||/jwt/i.test(m))return '登入已過期，請重新登入。';
  if(/fetch|network|failed to load/i.test(m))return '無法連線到資料庫，請檢查網路後再試一次。';
  return '儲存失敗，請稍後再試。';
}
const Store={
  _cache:{t:0,p:null},
  listTeachers(force){
    const c=this._cache;
    if(!force&&c.p&&Date.now()-c.t<60000)return c.p;
    if(!DB)return Promise.reject(new Error('Supabase 尚未設定'));
    c.t=Date.now();
    c.p=(async()=>{
      const {data,error}=await DB.from('teachers_public').select('*').order('id');
      if(error)throw error;
      return arr(data).map(normalizeTeacher).filter(t=>t.searchable);  // 不公開的老師不出現在找老師
    })();
    c.p.catch(()=>{c.p=null;});
    return c.p;
  },
  // 「找學生」記住的篩選條件：存在 user_prefs（只有本人讀寫），跟著帳號走
  async getBoardFilter(){if(!Auth.user)return null;const {data,error}=await DB.from('user_prefs').select('board_filter').eq('user_id',Auth.user.id).maybeSingle();if(error)throw error;return data?data.board_filter:null;},
  async setBoardFilter(v){if(!Auth.user)return;const {error}=await DB.from('user_prefs').upsert({user_id:Auth.user.id,board_filter:v||null,updated_at:new Date().toISOString()},{onConflict:'user_id'});if(error)throw error;},
  async getTeacher(id){
    if(!Number.isInteger(id)||id<1)return null;
    if(!DB)throw new Error('Supabase 尚未設定');
    const {data,error}=await DB.from('teachers_public').select('*').eq('id',id).maybeSingle();
    if(error)throw error;
    return data?normalizeTeacher(data):null;
  },
  // 取得「自己」的老師介紹與私人資料（RLS：只能讀到自己的）
  async founderCard(id){   // 卡片預覽要不要畫創始會員外框：已登記的看本人，還沒登記的看活動是否進行中
    if(!DB)return false;
    if(id){const {data,error}=await DB.rpc('is_founder',{p_teacher_id:id});if(error)throw error;return data===true;}
    const {data,error}=await DB.from('founder_program').select('start_at,end_at').eq('id',1).maybeSingle();if(error)throw error;
    const n=Date.now();return !!data&&new Date(data.start_at)<=n&&(!data.end_at||new Date(data.end_at)>n);
  },
  async getMyTeacher(){
    if(!DB||!Auth.user)return {teacher:null,private:null};
    const {data:t,error}=await DB.from('teachers').select('*').eq('user_id',Auth.user.id).maybeSingle();
    if(error)throw error;
    if(!t)return {teacher:null,private:null};
    const {data:p,error:pe}=await DB.from('teacher_private').select('email,phone,line').eq('teacher_id',t.id).maybeSingle();
    if(pe)throw pe;
    const {data:ed}=await DB.from('teacher_profile_edits').select('*').eq('teacher_id',t.id).maybeSingle();   // 已通過老師送審中或被退回的修改
    return {teacher:normalizeOwn(t),private:p,edit:ed||null};
  },
  async featuredIds(){const {data,error}=await DB.rpc('featured_teachers');if(error)throw error;return arr(data).sort((x,y)=>x.pos-y.pos).map(x=>Number(x.teacher_id));},
  async myTeacherConsent(){const {data,error}=await DB.rpc('my_teacher_consent');if(error)throw error;return data||{};},
  async recordTeacherConsent(c){const {error}=await DB.rpc('record_teacher_consent',{p_version:TCONSENT_VERSION,p_items:c.items,p_social:c.social});if(error)throw error;},
  async setTeacherSocial(on){const {error}=await DB.rpc('set_teacher_social',{p_on:!!on});if(error)throw error;},
  async adminListTeacherConsents(){const {data,error}=await DB.rpc('admin_list_teacher_consents');if(error)throw error;return arr(data);},
  async submitReport(dir,id,reason,detail){const {error}=await DB.rpc('submit_report',{p_direction:dir,p_target:Number(id),p_reason:reason,p_detail:detail});if(error)throw error;},
  async resubmitMyTeacher(){const {error}=await DB.rpc('resubmit_my_teacher');if(error)throw error;},
  async declineApplicant(id,tid){const {error}=await DB.rpc('parent_decline_applicant',{p_request_id:Number(id),p_teacher_id:Number(tid)});if(error)throw error;},
  async myParentBanned(){const {data,error}=await DB.rpc('my_parent_banned');if(error)throw error;return data===true;},
  async adminBanParent(requestId,ban,reason){const {data,error}=await DB.rpc('admin_ban_parent',{p_request_id:Number(requestId),p_ban:!!ban,p_reason:reason||''});if(error)throw error;return Number(data)||0;},
  async adminListReports(){const {data,error}=await DB.rpc('admin_list_reports');if(error)throw error;return arr(data);},
  async adminSetReportStatus(id,st){const {error}=await DB.rpc('admin_set_report_status',{p_id:Number(id),p_status:st});if(error)throw error;},
  // 新註冊：不送 status，資料庫一律設為 pending；要先有同意紀錄，資料庫才會收
  async createTeacher(d,consent){
    if(!DB||!Auth.user)throw new Error('請先登入');
    await this.recordTeacherConsent(consent);
    const row={user_id:Auth.user.id,name:d.name,university:d.university,dept:'',grade:d.grade,exp:d.exp||'',intro:d.intro,
      philosophy:d.philosophy||'',levels:d.levels,subjects:d.subjects,city:CITY.name,districts:d.districts,rates:d.rates,rate:Math.min(...Object.values(d.rates)),
      high_school:d.high_school||'',cap_score:d.cap_score||'',gsat:d.gsat||'',scores:d.scores||'',awards:d.awards||'',features:d.features||'',slots:arr(d.slots),trial:d.trial||''};
    const {data,error}=await DB.from('teachers').insert(row).select('id,status').single();
    if(error)throw error;
    const p=await DB.from('teacher_private').upsert({teacher_id:data.id,email:d.email,phone:d.phone,line:d.line||''},{onConflict:'teacher_id'});
    if(p.error){const e=new Error('私人資料儲存失敗');e.partial=true;throw e;}
    return data;
  },
  // 老師邀請碼：看自己的介紹（不用登入）、不需要、登記後加入
  async inviteView(code){const {data,error}=await DB.rpc('invite_view',{p_code:code});if(error)throw error;return data||{};},
  async inviteDecline(code){const {data,error}=await DB.rpc('invite_decline',{p_code:code});if(error)throw error;return data===true;},
  async inviteJoin(code,id){const {data,error}=await DB.rpc('invite_join',{p_code:code,p_teacher_id:Number(id)});if(error)throw error;return data||{};},
  async updateMyTeacher(id,changes){
    const {data,error}=await DB.from('teachers').update(changes).eq('id',id).select('*').single();
    if(error)throw error;
    return normalizeOwn(data);
  },
  // 大頭照：先上傳新檔（路徑在自己的使用者資料夾），再更新 avatar_url，最後刪除舊檔
  async uploadAvatar(t,blob){
    if(!DB||!Auth.user)throw new Error('請先登入');
    const ext=blob.type==='image/webp'?'webp':'jpg',path=`${Auth.user.id}/avatar-${Date.now()}.${ext}`,bucket=DB.storage.from(AVATAR_BUCKET);
    const up=await bucket.upload(path,blob,{contentType:blob.type,cacheControl:'31536000',upsert:false});
    if(up.error)throw up.error;
    let saved;
    try{saved=await this.updateMyTeacher(t.id,{avatar_url:path});}
    catch(e){await bucket.remove([path]).catch(()=>{});throw e;}
    if(t.avatar_url&&t.avatar_url!==path&&t.avatar_url.startsWith(Auth.user.id+'/'))await bucket.remove([t.avatar_url]).catch(()=>{});
    this._cache.p=null;
    return saved;
  },
  async deleteAvatar(t){
    if(!DB||!Auth.user)throw new Error('請先登入');
    const saved=await this.updateMyTeacher(t.id,{avatar_url:null});
    if(t.avatar_url&&t.avatar_url.startsWith(Auth.user.id+'/'))await DB.storage.from(AVATAR_BUCKET).remove([t.avatar_url]).catch(()=>{});
    this._cache.p=null;
    return saved;
  },
  // 其他照片：每次都先讀最新清單再改，避免把管理者刪掉的照片又存回去
  async myPhotos(id){const {data,error}=await DB.from('teachers').select('photos').eq('id',id).single();if(error)throw error;return arr(data.photos);},
  async addPhoto(t,blob){
    if(!DB||!Auth.user)throw new Error('請先登入');
    const now=await this.myPhotos(t.id);if(now.length>=PHOTO_MAX)throw new Error('ERR_PHOTO_FULL');
    const path=`${Auth.user.id}/photo-${Date.now()}.${blob.type==='image/webp'?'webp':'jpg'}`,bucket=DB.storage.from(AVATAR_BUCKET);
    const up=await bucket.upload(path,blob,{contentType:blob.type,cacheControl:'31536000',upsert:false});
    if(up.error)throw up.error;
    try{const saved=await this.updateMyTeacher(t.id,{photos:now.concat(path)});this._cache.p=null;return saved.photos;}
    catch(e){await bucket.remove([path]).catch(()=>{});throw e;}
  },
  async deletePhoto(id,path){   // 老師刪自己的、管理者刪任何人的：權限由資料庫決定
    const left=(await this.myPhotos(id)).filter(x=>x!==path);
    const {data,error}=await DB.from('teachers').update({photos:left}).eq('id',id).select('photos').single();if(error)throw error;
    if(!path.startsWith('site:'))await DB.storage.from(AVATAR_BUCKET).remove([path]).catch(()=>{});
    this._cache.p=null;return arr(data.photos);
  },
  async savePrivate(teacherId,d){
    const {error}=await DB.from('teacher_private').upsert({teacher_id:teacherId,email:d.email,phone:d.phone,line:d.line||''},{onConflict:'teacher_id'});
    if(error)throw error;
  },
  // 發布需求：只能透過資料庫函式（伺服器端驗證：必須登入、必須同意、有數量與頻率限制）
  // 摘要與私人聯絡資料由函式分別寫入兩張表；前端沒有直接寫入需求資料表的權限
  async submitRequest(d){
    if(!DB||!Auth.user)throw new Error('ERR_AUTH');
    const asap=d.startMode==='盡快';
    const {data,error}=await DB.rpc('create_tutoring_request',{
      p_level:d.level,p_subject:d.subject,p_district:d.district,p_mode:d.mode,p_budget:d.budget,p_frequency:d.freq,
      p_start_date:asap?null:(d.start_date||null),p_start_asap:asap,p_max_teachers:Number(d.maxT),
      p_parent_name:d.parent,p_phone:d.phone,p_email:d.email,p_line_id:d.line||null,p_note:d.note||'',p_public_note:d.public_note||'',
      p_consent:d.consent===true,p_consent_version:CONSENT_VERSION});
    if(error)throw error;
    return data;
  },
  // ----- 老師：公開需求與接單（資料庫函式負責驗證；老師看不到任何家長聯絡資料）-----
  async listOpenRequests(){
    if(!DB)throw new Error('尚未連線到資料庫');
    const {data,error}=await DB.from('open_requests').select('*').order('created_at',{ascending:false});
    if(error)throw error;
    return arr(data).map(r=>({...r,id:Number(r.id),budget:Number(r.budget)||0,application_count:Number(r.application_count)||0,applied:!!r.applied,public_note:r.public_note||''}));
  },
  async applyToRequest(id){const {error}=await DB.rpc('apply_to_request',{p_request_id:id});if(error)throw error;},
  async myApplyQuota(){const {data,error}=await DB.rpc('my_apply_quota');if(error)throw error;const q=arr(data)[0];if(!q)throw new Error('ERR_NOT_FOUND');
    return {limit:Number(q.weekly_limit),used:Number(q.used),remaining:Number(q.remaining),resetsAt:q.resets_at};},
  async withdrawApplication(id){const {error}=await DB.rpc('withdraw_application',{p_request_id:id});if(error)throw error;},
  async listMyApplications(){
    if(!DB)throw new Error('尚未連線到資料庫');
    const {data,error}=await DB.from('my_applications').select('*').order('applied_at',{ascending:false});
    if(error)throw error;
    return arr(data);
  },
  // ----- 家長：看到向自己需求接單的老師（只含老師介紹欄位）-----
  async listSelections(){
    if(!DB||!Auth.user)return [];
    const {data,error}=await DB.from('request_selections').select('*').order('created_at',{ascending:false});
    if(error)throw error;
    return arr(data);
  },
  // 選擇、重選、取消：只能透過資料庫函式（只有需求發布者可以；被選的老師必須是有效接單且已審核）
  async inviteTeacher(requestId,teacherId){const {error}=await DB.rpc('invite_teacher',{p_request_id:requestId,p_teacher_id:teacherId});if(error)throw error;},
  async selectTeacher(requestId,teacherId){const {error}=await DB.rpc('select_teacher',{p_request_id:requestId,p_teacher_id:teacherId});if(error)throw error;},
  async changeSelection(requestId,teacherId){const {error}=await DB.rpc('change_selection',{p_request_id:requestId,p_teacher_id:teacherId});if(error)throw error;},
  async restartSelection(requestId,r){const {error}=await DB.rpc('parent_restart_selection',{p_request_id:requestId,p_s1:r.s1,p_s2:r.s2,p_s3:r.s3,p_comment:r.comment||''});if(error)throw error;},
  async cancelSelection(requestId){const {error}=await DB.rpc('cancel_selection',{p_request_id:requestId});if(error)throw error;},
  // ----- 2-4：老師解鎖家長聯絡資料。資格與費用一律由資料庫判斷；expectedFee 只是「畫面上看到的價格」，不一致資料庫會拒絕 -----
  async getUnlockFee(){
    const {data,error}=await DB.rpc('get_unlock_fee');
    if(error)throw error;
    if(!data||typeof data.fee!=='number')throw new Error('fee');
    return {fee:data.fee,currency:data.currency||'TWD'};
  },
  async unlockRequest(requestId,expectedFee){
    const {data,error}=await DB.rpc('unlock_request',{p_request_id:requestId,p_expected_fee:expectedFee});
    if(error)throw error;
    return data;
  },
  async setUnlockClosed(requestId,closed){   // 老師把已解鎖需求標記結束／移回（資料庫函式只允許本人、只改已解鎖的需求）
    if(!DB)throw new Error('尚未連線到資料庫');
    const {error}=await DB.rpc('teacher_set_unlock_closed',{p_request_id:Number(requestId),p_closed:!!closed});
    if(error)throw error;
  },
  async setContactFeedback(requestId,result){
    const {error}=await DB.rpc('set_contact_feedback',{p_request_id:Number(requestId),p_result:result||null});if(error)throw error;},
  async listMyUnlocks(){   // 只會回傳「我已成功解鎖」的聯絡資料（資料庫檢視表已過濾）；不會預先載入其他資料
    if(!DB||!Auth.user)return [];
    const {data,error}=await DB.from('my_unlocks').select('*').order('unlocked_at',{ascending:false});
    if(error)throw error;
    return arr(data);
  },
  // ----- 管理員（權限由資料庫的 is_admin() 把關；前端只是決定要不要顯示入口）-----
  async isAdmin(){
    if(!DB||!Auth.user)return false;
    try{const {data,error}=await DB.rpc('is_admin');return !error&&data===true;}catch(e){return false;}
  },
  async setUnlockFee(fee){
    const {data,error}=await DB.rpc('set_unlock_fee',{p_fee:fee});
    if(error)throw error;
    return data;
  },
  async discardProfileEdit(){const {error}=await DB.rpc('teacher_discard_profile_edit');if(error)throw error;},
  async adminReviewEdit(id,approve,reason){const {data,error}=await DB.rpc('admin_review_profile_edit',{p_teacher_id:id,p_approve:approve,p_reason:reason||''});if(error)throw error;return data;},
  async adminListTeachers(){const {data,error}=await DB.rpc('admin_list_teachers');if(error)throw error;return arr(data);},
  async adminSetTeacherStatus(id,status,reason){const {data,error}=await DB.rpc('admin_set_teacher_status',{p_teacher_id:id,p_status:status,p_reason:reason||''});if(error)throw error;return data;},
  async adminTeacherLog(id){
    const {data,error}=await DB.from('admin_actions').select('action,from_status,to_status,reason,created_at').eq('teacher_id',id).order('created_at',{ascending:false}).limit(20);
    if(error)throw error;return arr(data);
  },
  async adminListRequests(){const {data,error}=await DB.rpc('admin_list_requests');if(error)throw error;return arr(data);},
  async adminSetRequestStatus(id,status,reason){const {data,error}=await DB.rpc('admin_set_request_status',{p_request_id:id,p_status:status,p_reason:reason||''});if(error)throw error;return data;},
  async adminListReviews(){const {data,error}=await DB.rpc('admin_list_reviews');if(error)throw error;return arr(data);},
  async adminSetReviewStatus(id,status,reason){const {data,error}=await DB.rpc('admin_set_review_status',{p_review_id:id,p_status:status,p_reason:reason||''});if(error)throw error;return data;},
  async adminContentLog(type,id){
    const {data,error}=await DB.from('admin_content_actions').select('action,from_value,to_value,reason,created_at').eq('target_type',type).eq('target_id',id).order('created_at',{ascending:false}).limit(20);
    if(error)throw error;return arr(data);
  },
  async getWeeklyLimit(){const {data,error}=await DB.rpc('apply_weekly_limit');if(error)throw error;return Number(data);},
  async adminSetWeeklyLimit(n){const {data,error}=await DB.rpc('admin_set_weekly_limit',{p_limit:n});if(error)throw error;return Number(data);},
  async adminStorageUsage(){const {data,error}=await DB.rpc('admin_storage_usage');if(error)throw error;return data||{};},   // 照片空間：現在用量＋每 6 小時的紀錄
  async adminDashboard(days){const {data,error}=await DB.rpc('admin_dashboard',{p_days:days});if(error)throw error;return data||{};},
  async adminSummary(){const {data,error}=await DB.rpc('admin_unlock_summary');if(error)throw error;return data||{};},
  async listFeeHistory(){
    const {data,error}=await DB.from('unlock_fee_history').select('*').order('changed_at',{ascending:false}).limit(10);
    if(error)throw error;
    return arr(data);
  },
  async listApplicants(){
    if(!DB||!Auth.user)return [];
    const {data,error}=await DB.from('request_applicants').select('*').order('applied_at',{ascending:true});
    if(error)throw error;
    return arr(data);
  },
  // 我發布的需求（只有摘要；RLS 只讓本人讀到自己的）
  async listMyMatches(){
    const {data,error}=await DB.from('request_matches').select('*');if(error)throw error;return data||[];},
  async myMatchReviews(){   // 家長自己的上課後評價（每筆需求一則）
    if(!DB||!Auth.user)return [];
    const {data,error}=await DB.from('teacher_reviews').select('request_id,score_attitude,score_ability,score_punctual,score_comm,created_at').eq('reviewer_id',Auth.user.id).not('request_id','is',null);
    if(error)throw error;return data||[];},
  async parentReviewMatch(id,r){const {error}=await DB.rpc('parent_review_match',{p_request_id:Number(id),p_a:r.s1,p_b:r.s2,p_c:r.s3,p_d:r.s4,p_comment:r.comment||''});if(error)throw error;},
  async parentConfirmMatch(id,r){const {error}=await DB.rpc('parent_confirm_match',{p_request_id:Number(id),p_s1:r.s1,p_s2:r.s2,p_s3:r.s3,p_comment:r.comment||''});if(error)throw error;},
  async parentWithdrawMatch(id){const {error}=await DB.rpc('parent_withdraw_match',{p_request_id:Number(id)});if(error)throw error;},
  async teacherRespondMatch(id,ok,r){const {error}=await DB.rpc('teacher_respond_match',{p_request_id:Number(id),p_accept:!!ok,p_s1:r.s1,p_s2:r.s2,p_s3:r.s3,p_comment:r.comment||''});if(error)throw error;},
  async myClassReviews(){const {data,error}=await DB.from('teacher_student_reviews').select('request_id,score_attitude,score_cooperation,score_punctual,score_comm,created_at').not('request_id','is',null);if(error)throw error;return data||[];},
  async teacherReviewClass(id,r){const {error}=await DB.rpc('teacher_review_parent_class',{p_request_id:Number(id),p_a:r.s1,p_b:r.s2,p_c:r.s3,p_d:r.s4,p_comment:r.comment||''});if(error)throw error;},
  async teacherEndContact(id,result,r){const {error}=await DB.rpc('teacher_end_contact',{p_request_id:Number(id),p_result:result,p_s1:r?r.s1:null,p_s2:r?r.s2:null,p_s3:r?r.s3:null,p_comment:r?r.comment||'':''});if(error)throw error;},
  async listMyRequests(){
    if(!DB||!Auth.user)return [];
    const {data,error}=await DB.from('tutoring_requests').select('id,case_no,level,subject,district,mode,budget,frequency,start_date,start_asap,public_note,max_teachers,status,created_at,auto_closed_at')
      .eq('user_id',Auth.user.id).order('created_at',{ascending:false});
    if(error)throw error;
    return arr(data);
  },
  async adminEmailOverview(){const {data,error}=await DB.rpc('admin_email_overview');if(error)throw error;return data||{};},
  async adminEmailHealth(){const {data,error}=await DB.rpc('admin_email_health');if(error)throw error;return data||{};},
  async adminListEmails(d){const {data,error}=await DB.rpc('admin_list_emails',{p_limit:300,p_from:(d&&d.from)||null,p_to:(d&&d.to)||null});if(error)throw error;return arr(data);},
  async adminSetNotifyPending(on){const {error}=await DB.rpc('admin_set_notify_pending',{p_on:!!on});if(error)throw error;},
  async adminSetEmailMode(m){const {error}=await DB.rpc('admin_set_email_mode',{p_mode:m});if(error)throw error;},
  async adminRetryEmail(id){const {error}=await DB.rpc('admin_retry_email',{p_id:Number(id)});if(error)throw error;},
  async myRequestExpiry(){const {data,error}=await DB.rpc('my_request_expiry');if(error)throw error;return arr(data);},   // 開放中的需求何時會自動關閉
  async extendRequest(id){const {error}=await DB.rpc('extend_request',{p_request_id:Number(id)});if(error)throw error;},
  async myRequestDetail(id){   // 家長查看自己填的內容（公開說明＋私人聯絡資料）
    const [a,b]=await Promise.all([DB.from('tutoring_requests').select('public_note').eq('id',id).maybeSingle(),DB.from('tutoring_request_private').select('parent_name,phone,email,line_id,note').eq('request_id',id).maybeSingle()]);
    if(a.error)throw a.error;if(b.error)throw b.error;return {pub:a.data||{},pv:b.data||{}};
  },
  async myTodos(){const {data,error}=await DB.rpc('my_todos');if(error)throw error;return arr(data);},
  async updateContact(id,d){const {error}=await DB.rpc('parent_update_contact',{p_request_id:Number(id),p_parent_name:d.parent,p_phone:d.phone,p_email:d.email,p_line_id:d.line||null});if(error)throw error;},
  async adminContactHistory(id){const {data,error}=await DB.rpc('admin_contact_history',{p_request_id:Number(id)});if(error)throw error;return arr(data);},
  async closeRequest(id,f){   // 關閉需求必須附上回饋（原因＋三項評分）
    const {error}=await DB.rpc('parent_close_request',{p_request_id:Number(id),p_reason:f.reason,p_s_find:f.s1,p_s_ease:f.s2,p_s_overall:f.s3,p_comment:f.comment||''});
    if(error)throw error;
  },
  async deleteRequest(id){
    const {data,error}=await DB.from('tutoring_requests').delete().eq('id',id).select('id');
    if(error)throw error;
    if(!arr(data).length)throw Object.assign(new Error('blocked'),{code:'BLOCKED'});
  },
  // 評價老師：需 Google 登入；reviewer_id 由登入身分決定，資料庫 RLS 會再檢查一次
  async submitStudentReview(d){
    if(!DB||!Auth.user)throw new Error('請先登入');
    const row={teacher_id:d.teacher_id,reviewer_id:Auth.user.id,score_attitude:d.a,score_ability:d.b,score_punctual:d.c,score_comm:d.d,overall:d.overall,comment:d.comment};
    const {error}=await DB.from('teacher_reviews').insert(row);
    this._pend=null;
    if(error)throw error;
  },
  async getMyReview(teacherId){
    if(!DB||!Auth.user)return null;
    const {data,error}=await DB.from('teacher_reviews').select('id').eq('teacher_id',teacherId).eq('reviewer_id',Auth.user.id).maybeSingle();
    if(error)throw error;
    return data;
  },
  // 家長只能評價「解鎖過自己需求」的老師（資料庫 RLS 同樣檢查）
  async canReviewTeacher(tid){const {data,error}=await DB.rpc('can_review_teacher',{tid});if(error)throw error;return !!data;},
  // 待評價清單（家長＋老師）；due＝解鎖滿 7 天。短暫快取，送出評價後清掉
  _pend:null,
  async myPendingReviews(force){
    if(!DB||!Auth.user)return [];
    const uid=Auth.user.id,c=this._pend;
    if(!force&&c&&c.uid===uid&&Date.now()-c.at<60000)return c.list;
    const {data,error}=await DB.rpc('my_pending_reviews');if(error)throw error;
    const list=arr(data).map(x=>({...x,request_id:Number(x.request_id),teacher_id:Number(x.teacher_id),due:!!x.due}));
    this._pend={uid,at:Date.now(),list};return list;
  },
  // 內部評價（老師評學生）：只有老師本人與管理者看得到（RLS 控管），不公開
  async submitTeacherReview(d){
    if(!DB||!Auth.user)throw new Error('請先登入');
    const row={teacher_id:d.teacher_id,request_id:d.request_id,student_label:d.label,score_attitude:d.a,score_cooperation:d.b,score_punctual:d.c,score_comm:d.d,overall:d.overall,comment:d.comment};
    const {error}=await DB.from('teacher_student_reviews').insert(row);
    this._pend=null;
    if(error)throw error;
  },
  async adminListPreReviews(){const {data,error}=await DB.rpc('admin_list_pre_reviews');if(error)throw error;return arr(data);},
  async adminListCloseFeedback(){const {data,error}=await DB.rpc('admin_list_close_feedback');if(error)throw error;return arr(data);},
  async adminListStudentReviews(){const {data,error}=await DB.rpc('admin_list_student_reviews');if(error)throw error;return arr(data);}
};
/* ---------- 登入（Google／Supabase Auth） ---------- */
// 只負責登入狀態。是否能讀寫資料，一律由資料庫 RLS 決定，前端不做權限判斷。
const Auth={
  user:null,profileState:'idle',error:'',ready:false,_ready:null,
  displayName(){const u=this.user;if(!u)return '';const m=u.user_metadata||{};return m.full_name||m.name||(u.email||'').split('@')[0]||'會員';},
  redirectUrl(){return location.origin+location.pathname.replace(/index\.html$/,'');},
  cleanUrl(){
    const u=new URL(location.href);
    ['code','error','error_code','error_description','state'].forEach(k=>u.searchParams.delete(k));
    const h=u.hash.includes('error_description=')?'#login':u.hash;
    try{history.replaceState(null,'',u.pathname+u.search+h);}catch(e){}
  },
  async init(){
    const sp=new URLSearchParams(location.search);
    const hp=location.hash.includes('error_description=')?new URLSearchParams(location.hash.slice(1)):null;
    const err=sp.get('error_description')||(hp&&hp.get('error_description'));
    if(err)this.error='登入失敗：'+err;
    if(DB){
      try{
        const {data,error}=await DB.auth.getSession(); // 會等待 Google 返回後的 code 換取完成
        if(error)this.error='登入狀態讀取失敗，請重新登入。';
        await this.setUser(data&&data.session?data.session.user:null);
      }catch(e){this.error='登入狀態讀取失敗，請重新登入。';}
      // 注意：callback 內不可直接 await Supabase 方法，改用 setTimeout 延後
      DB.auth.onAuthStateChange((ev,session)=>{setTimeout(()=>this.setUser(session?session.user:null),0);});
    }
    this.cleanUrl();
    this.ready=true;if(this._ready)this._ready();
    let back=null;try{back=sessionStorage.getItem('frt_return');sessionStorage.removeItem('frt_return');}catch(e){}
    if(err)location.hash='#login'; // 只有「Google 返回錯誤」才跳到登入頁顯示原因
    else if(back&&this.user)location.hash=back;
    this.render(true);
  },
  async setUser(u){
    const changed=((this.user&&this.user.id)||null)!==((u&&u.id)||null)||!this.ready;
    this.user=u;this.profileState='idle';this.isAdmin=false;
    if(u&&DB){
      try{
        const {data,error}=await DB.from('profiles').select('id,display_name').eq('id',u.id).maybeSingle();
        this.profileState=error?'error':(data?'ok':'missing');
      }catch(e){this.profileState='error';}
    }
    if(u&&DB){this.isAdmin=await Store.isAdmin();if(!this.user||this.user.id!==u.id)return;}
    this.render(changed);
  },
  async signIn(pick){   // pick：一定要讓使用者自己選 Google 帳號，不沿用瀏覽器已登入的帳號
    if(!DB)throw new Error('尚未連線到資料庫');
    try{sessionStorage.setItem('frt_return',!location.hash||currentPage()==='login'?'#home':location.hash);}catch(e){}
    const {error}=await DB.auth.signInWithOAuth({provider:'google',options:Object.assign({redirectTo:this.redirectUrl()},pick?{queryParams:{prompt:'select_account'}}:{})});
    if(error)throw error;
  },
  async signOut(){
    if(!DB)return;
    const {error}=await DB.auth.signOut({scope:'local'}); // 只登出這台裝置
    if(error)throw error;
    this.user=null;this.profileState='idle';this.render(true);
  },
  // pageRefresh=true（登入／登出／初始化）才重繪註冊與管理頁，避免 token 自動更新時洗掉使用者正在輸入的內容
  render(pageRefresh){
    const ad=$('#navAdmin');if(ad)ad.hidden=!(this.user&&this.isAdmin);
    const a=$('#navLogin');
    if(a){const n=this.user?this.displayName():'';a.textContent=n?(n.length>8?n.slice(0,8)+'…':n):'登入／註冊';a.setAttribute('aria-label',n?'帳號：'+n:'登入／註冊');}
    const p=currentPage();
    if(p==='login')renderLogin();
    else if(pageRefresh&&p==='become')renderBecome(++navSeq);
    else if(pageRefresh&&p==='dashboard')renderDashboard(++navSeq);
    else if(pageRefresh&&p==='request')renderRequest(++navSeq);
    else if(pageRefresh&&p==='admin')renderAdmin(++navSeq);
    if(pageRefresh)updateReviewBar();
  }
};
Auth.whenReady=new Promise(r=>{Auth._ready=r;});
let navSeq=0,flash='';
const currentPage=()=>{const el=$$('[data-page]').find(s=>!s.hidden);return el?el.dataset.page:'';};

/* 評價資料結構（供未來資料庫使用） */
const SCHEMA={
  studentReviewsTeacher:['教學態度','教學能力','準時程度','溝通能力','overall','comment'], // 公開
  teacherReviewsStudent:['學習態度','配合程度','準時程度','溝通情況','overall','comment']  // 內部，不公開
};
const avg=t=>t.reviews.length?t.reviews.reduce((a,r)=>a+r.overall,0)/t.reviews.length:0;
/* ---------- 評分排序（Bayesian average）與評分細項 ----------
   只用公開（status='visible'）的家長評價：teachers_public 只帶這些；老師評學生的分數不在這裡。
   排序分數＝（全站平均 × K ＋ 該老師總分）÷（K ＋ 該老師評價數），K＝CONFIG.ratingPrior。畫面星數仍用實際平均。 */
const SCORE_DIMS=[['ability','教學能力','教學能力'],['attitude','教學態度','教學態度'],['comm','溝通能力','溝通能力'],['punctual','準時程度','準時程度']];
const dimLabel=k=>(SCORE_DIMS.find(d=>d[0]===k)||[])[1];
const revVals=(t,dim)=>t.reviews.map(r=>Number(dim?r.scores[dimLabel(dim)]:r.overall)).filter(v=>v>=1&&v<=5);
const dimAvg=(t,dim)=>{const v=revVals(t,dim);return v.length?v.reduce((a,b)=>a+b,0)/v.length:0;};
// 全站平均
const siteMean=(list,dim)=>{
  const v=list.flatMap(t=>revVals(t,dim));return v.length?v.reduce((a,b)=>a+b,0)/v.length:0;};
const rankScore=(t,dim,mean)=>{const k=Math.max(0,Number(CONFIG.ratingPrior)||0),v=revVals(t,dim);
  return (k+v.length)?(mean*k+v.reduce((a,b)=>a+b,0))/(k+v.length):0;};
// 依評價排序（dim 空白＝總評）；同分時評價多的在前，再依編號
const sortByRating=(list,dim)=>{const m=siteMean(list,dim),sc=new Map(list.map(t=>[t,rankScore(t,dim,m)]));
  return list.sort((a,b)=>sc.get(b)-sc.get(a)||revVals(b,dim).length-revVals(a,dim).length||Number(isFull(b))-Number(isFull(a))||a.id-b.id);};   // 分數相同時，完整介紹排前面
const subScoresHTML=t=>t.reviews.length?`<p class="subscores">${SCORE_DIMS.map(([k,,s])=>{const a=dimAvg(t,k);return a?`<span>${s} <b>${a.toFixed(1)}</b></span>`:'';}).join('')}</p>`:'';

/* ---------- 驗證 ---------- */
const Validate={
  email:v=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v),
  // 手機 09xx-xxx-xxx 或市話 02-2345-6789（可含空格、連字號）；與資料庫檢查規則相同
  phone:v=>/^[0-9 -]+$/.test(v.trim())&&/^(09\d{8}|0[2-8]\d{7,9})$/.test(v.replace(/[ -]/g,'')),
  // 家長聯絡資料：只收手機，擋掉明顯亂填的資料（規則與資料庫 create_tutoring_request 相同）
  parentPhone(v){const d=v.replace(/[ -]/g,'');
    if(!/^[0-9 -]+$/.test(v.trim())||!/^09\d{8}$/.test(d))return '請填寫電話（09 開頭共 10 碼）';
    const t=d.slice(2);
    if(/^(\d)\1{7}$/.test(t)||/^(\d\d)\1{3}$/.test(t)||/^(\d{4})\1$/.test(t)||'0123456789'.includes(t)||'9876543210'.includes(t))return '這個電話看起來不是真的，請填寫可以聯絡到您的電話';
    return '';},
  parentName(v){const n=v.trim();
    if(/^[\d\s\p{P}\p{S}]+$/u.test(n)||/^(.)\1*$/u.test(n)||/^(test|testing|測試|無|不告訴你|abc|xxx|asd|qwe|none|n\/?a|家長|我)$/i.test(n))return '請填寫真實姓名或稱呼，例如：王媽媽、陳先生';
    return '';},
  parentEmail(v){return /@(example|test|test123|abc)\.(com|net|org)$/i.test(v.trim())?'這個 Email 看起來不是真的信箱，請填寫可以收信的 Email':'';},
  run(form,fields){
    let ok=true,first=null;
    fields.forEach(f=>{
      const box=$(`[data-f="${f.name}"]`,form);let msg='';
      let val;
      if(f.type==='rates'){   // 時薪：有勾的階段一定要填，沒勾的階段不能填
        const ins=$$(`input[name="${f.name}"]`,form),lv=$$('input[name="levels"]:checked',form).map(i=>i.value),v=i=>i.value.trim();
        const bad=ins.filter(i=>v(i)&&!/^[1-9][0-9]{2,3}$/.test(v(i))),miss=ins.filter(i=>lv.includes(i.dataset.lv)&&!v(i)),extra=ins.filter(i=>lv.length&&!lv.includes(i.dataset.lv)&&v(i)),n=a=>a.map(i=>i.dataset.lv).join('、');
        if(!ins.some(v))msg='請填寫時薪，有教的階段才填';
        else if(bad.length)msg=`${n(bad)}的時薪請輸入三位數或四位數的數字，例如 600 或 1200`;
        else if(miss.length)msg=`請填寫${n(miss)}的時薪`;
        else if(extra.length)msg=`有填${n(extra)}的時薪，但下面沒有勾${n(extra)}的科目，請勾選科目或清空時薪`;
        const red=!ins.some(v)?ins:bad.length?bad:miss.length?miss:extra;ins.forEach(i=>i.setAttribute('aria-invalid',msg&&red.includes(i)?'true':'false'));}
      else if(f.type==='checks'){val=$$(`input[name="${f.name}"]:checked`,form);if(f.required&&!val.length)msg=`請至少選擇一項${f.label}`;
        else if(f.name==='subjects'&&form.querySelector('input[name="levels"]')){   // 有勾的階段，每個至少勾一科
          const miss=$$('input[name="levels"]:checked',form).map(i=>i.value).filter(l=>!val.some(x=>x.value.startsWith(l)));
          if(miss.length)msg=`${miss.join('、')}至少勾選一科，或取消勾選「${miss.join('、')}」`;}}
      else if(f.type==='agree'){val=form.elements[f.name].checked;if(f.required&&!val)msg='請勾選同意後才能送出';}
      else{const el=form.elements[f.name];val=(el.value||'').trim();
        const req=f.required||(f.requiredIf&&form.elements[f.requiredIf.name].value===f.requiredIf.value);
        let cm;
        if(req&&!val)msg=`請填寫${f.label}`;
        else if(val&&f.check&&(cm=f.check(val)))msg=cm;
        else if(val&&f.type==='date'&&(val<el.min||val>el.max))msg=`日期需在今天起 ${CFG.start_max_days} 天內`;
        else if(val&&f.pattern&&!new RegExp(f.pattern).test(val))msg=f.patternMsg||'格式不正確';
        else if(val&&f.forbid&&new RegExp(f.forbid,'i').test(val))msg=f.forbidMsg||'內容不符合規定';
        else if(val&&f.type==='email'&&!Validate.email(val))msg='Email 格式不正確';
        else if(val&&f.type==='tel'&&!Validate.phone(val))msg='電話格式不正確，例如 0912-345-678 或 02-2345-6789';
        else if(val&&f.type==='number'&&f.nmin!==undefined&&(!/^\d+$/.test(val)||+val<f.nmin||+val>f.nmax))msg=`請輸入 ${f.nmin}～${f.nmax} 之間的整數`;
        else if(val&&f.min&&val.length<f.min)msg=`${f.label}至少需要 ${f.min} 個字`;
        if(el)el.setAttribute('aria-invalid',msg?'true':'false');
        if(f.errInBox&&el){   // 沒填時，錯誤提示直接放在輸入框裡（紅色灰字），不另外顯示在下面；下拉選單放在第一個選項
          const sel=el.tagName==='SELECT',o0=sel?el.options[0]:null;
          if(el.dataset.ph===undefined)el.dataset.ph=sel?(o0?o0.text:''):(el.placeholder||'');
          const inBox=!!req&&!val;   // 一定要是 true／false，否則選填欄位也會變紅
          if(sel){if(o0)o0.text=inBox?msg:el.dataset.ph;}else el.placeholder=inBox?msg:el.dataset.ph;
          el.classList.toggle('pherr',inBox);
          if(!el.dataset.phw){el.dataset.phw='1';el.addEventListener(sel?'change':'input',()=>{if(sel){if(el.options[0])el.options[0].text=el.dataset.ph;}else el.placeholder=el.dataset.ph;el.classList.remove('pherr');});}
          if(inBox){const e0=$('.err',box);e0.textContent='';if(msg){ok=false;first=first||box;}return;}}}
      const e=$('.err',box);e.textContent=msg;
      if(msg){ok=false;first=first||box;}
    });
    if(first){const i=$('input,select,textarea',first);i&&i.focus();}
    return ok;
  }
};

/* ---------- 表單產生 ---------- */
const IC_HORN='<svg class="sti" aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="#fff" stroke="#64748B" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-4px;margin-right:5px"><path d="M3 10v4h4l8 5V5L7 10z"/><path d="M18.500 9a4.500 4.500 0 0 1 0 6" fill="none"/></svg>';   // 灰白色喇叭：會公開
const field=(f)=>{
  if(f.type==='section')return f.kind
    ?`<div class="fsec inline" data-kind="${esc(f.kind)}"><h3><span class="fsecno">${esc(f.no)}</span>${esc(f.label)}</h3>${f.hint?`<span class="fsechint">${f.hintIcon==='lock'?IC_LOCK:f.hintIcon==='horn'?IC_HORN:''}${esc(f.hint)}</span>`:''}</div>`   // 底色框分區：說明放在標題同一行
    :`<div class="fsec"><h3><span class="fsecno">${esc(f.no)}</span>${esc(f.label)}</h3>${f.hint?`<p class="note">${f.hintIcon==='lock'?IC_LOCK:f.hintIcon==='horn'?IC_HORN:''}${esc(f.hint)}</p>`:''}</div>`;   // 表單分區標題
  let c='';
  if(f.type==='select')c=`<select id="${f.name}" name="${f.name}">${f.optLabels?`<option value="">${f.first||'請選擇'}</option>`+f.options.map(v=>`<option value="${esc(v)}">${esc(f.optLabels[v]||v)}</option>`).join(''):opts(f.options,f.first||'請選擇')}</select>`;
  else if(f.type==='textarea')c=`<textarea id="${f.name}" name="${f.name}"${f.max?` maxlength="${f.max}"`:''}${f.placeholder?` placeholder="${esc(f.placeholder)}"`:''}></textarea>`;
  else if(f.type==='agree')c=`<label class="agree"><input type="checkbox" id="${f.name}" name="${f.name}" value="1"><span>${f.html||esc(f.text)}</span></label>`;
  else if(f.type==='checks'&&f.groups)c=f.groups.map(g=>`<div class="chkgroup"><strong>${esc(g.label)}</strong><div class="checks">${g.options.map(o=>`<label><input type="checkbox" name="${f.name}" value="${esc(o)}">${esc(subjLabel(o))}</label>`).join('')}</div></div>`).join('');
  else if(f.type==='checks')c=`<div class="checks">${f.options.map(o=>`<label><input type="checkbox" name="${f.name}" value="${esc(o)}">${esc(o)}</label>`).join('')}</div>`;
  else if(f.type==='rates')c=`<div class="rate3">${CONFIG.levels.map((l,i)=>`<label><span>${esc(l)}</span><input id="${f.name}${i}" name="${f.name}" data-lv="${esc(l)}" type="text" maxlength="4" inputmode="numeric" autocomplete="off" placeholder="例600"></label>`).join('')}</div>`;   // 三格時薪
  else c=`<input id="${f.name}" name="${f.name}" type="${f.type||'text'}" ${f.attrs||''}>`;
  const lbl=f.type==='agree'?`<strong>${f.label}</strong><span class="req" aria-label="必填">*</span>`:`${f.label}${f.noMark?'':f.required?'<span class="req" aria-label="必填">*</span>':f.requiredIf?'':'<span class="opt">選填</span>'}`;   // 必填用紅色 *，選填用灰色小字，標題比較短
  const hint=(f.hint?`<small class="note">${f.hint}</small>`:'')+(f.tips?`<ul class="ftips">${f.tips.map(x=>`<li${x.startsWith('⚠')?' class="warn"':''}>${x.startsWith('⚠')?IC_ALERT+esc(x.replace(/^⚠\s*/,'')):esc(x)}</li>`).join('')}</ul>`:'');
  const cls=[f.half&&'half',f.inline&&'inl'].filter(Boolean).join(' '),ca=cls?` class="${cls}"`:'';   // inl＝標題在左、輸入在右
  return f.type==='checks'||f.type==='rates'
    ?`<fieldset data-f="${f.name}"${ca}><legend>${lbl}</legend>${c}${hint}<span class="err" role="alert"></span></fieldset>`
    :f.type==='agree'
    ?`<div data-f="${f.name}"${f.half?' class="half"':''}><div>${lbl}</div>${c}${hint}<span class="err" role="alert"></span></div>`
    :`<div data-f="${f.name}"${ca}><label for="${f.name}">${lbl}</label>${c}${hint}<span class="err" role="alert"></span></div>`;
};
const FREQ=['每週 1 次','每週 2 次','每週 3 次以上','每兩週 1 次','視需求而定'];
const PRIVATE_HINT='僅供平台聯絡，不會公開顯示。';
const TUTOR_FIELDS=[   // 順序跟家長看到的老師介紹頁一樣
 {type:'section',no:'1',kind:'tpv',label:'聯絡資料',hint:'不公開'},
 {name:'email',label:'Email',type:'email',required:true,inline:true,attrs:'maxlength="100" autocomplete="email"'},
 {name:'phone',label:'電話',type:'tel',required:true,inline:true,errInBox:true,attrs:'maxlength="20" autocomplete="tel" placeholder="09xx-xxx-xxx"'},
 {type:'section',no:'2',kind:'tpub',label:'基本資料',hint:'家長看得到'},
 {name:'name',label:'姓名',required:true,inline:true,attrs:'maxlength="50" autocomplete="name"'},
 {name:'university',label:'學校科系',required:true,inline:true,attrs:'maxlength="100" placeholder="例如：台灣大學 電機系"'},
 {name:'grade',label:'身分',type:'select',options:CONFIG.grades,optLabels:{'現役學生':'大學生（含研究生）','社會人士':'社會人士（已畢業或在職）'},required:true,inline:true},
 {name:'rates',label:'時薪',type:'rates',required:true,inline:true,hint:'有教的才填（元／時）'},
 {name:'high_school',label:'高中母校',inline:true,noMark:true,attrs:'maxlength="100" placeholder="選填，例如：建國中學、北一女中 數理資優班"'},
 {name:'cap_score',label:'會考成績',type:'select',first:'選填',options:['5A 以上','4A 以上','不提供'],inline:true,noMark:true},
 {name:'gsat',label:'學測成績',inline:true,noMark:true,attrs:'maxlength="40" placeholder="選填，例如：數學 15、英文 14"'},
 {name:'slots',label:'上課時段',type:'checks',inline:true,required:true,options:['平日白天','平日晚上','週六','週日','時間可討論']},
 {name:'trial',label:'試教',type:'select',first:'選填',inline:true,noMark:true,options:['免費試教','比照正式薪資','可討論','不提供']},
 {type:'section',no:'3',kind:'tpub',label:'成績與獎項（選填）',hint:'家長看得到'},
 {name:'scores',label:'成績與獎項',noMark:true,type:'textarea',max:2000,big:true,placeholder:'自己排版就好，例如：\n分科測驗國文 60 級分\n多益 930\n全國科展物理科第二名'},
 {type:'section',no:'4',kind:'tpub',label:'自我介紹（必填）',hint:'家長看得到'},
 {name:'intro',label:'自我介紹',type:'textarea',required:true,noMark:true,min:20,max:2000,big:true,placeholder:'至少 20 字，可以照這 4 段寫：\n【教學經驗】\n教過誰、教多久、學生進步多少\n【教學方式】\n怎麼教、用什麼教材、怎麼回報\n【我的特色】\n擅長什麼、個性、自己的讀書方法\n【上課安排】\n方便的捷運站、到府或咖啡廳\n長期或寒暑假、試教價錢\n※ 請不要寫電話、LINE'},
 {type:'section',no:'5',kind:'tpub',label:'上課資訊（必填）',hint:'家長看得到'},
 {name:'levels',label:'學生階段',type:'checks',options:CONFIG.levels,inline:true,noMark:true},
 {name:'subjects',label:'可教科目',type:'checks',options:CONFIG.subjects,groups:CONFIG.levels.map(l=>({label:l,options:SBL[l].map(n=>l+n)})),required:true},
 {name:'districts',label:`上課地區（${CITY.name}，可複選）`,type:'checks',options:DISTRICTS,required:true}];
TUTOR_FIELDS.forEach(f=>{if(f.name&&f.type!=='checks'&&f.type!=='rates')f.errInBox=true;});   // 老師介紹：沒填的提示一律放進格子裡
const MODES=['到府面對面','外地點面對面（如圖書館、咖啡廳）','皆可'];
const CONSENT_VERSION='v5-2026-12-26';   // 同意文字改版就要換版本號（資料庫會記錄家長同意的是哪一版；各版文字見 supabase/consent_versions.md）
const LEGAL_LINK=(h,t)=>`<a href="#${h}" target="_blank" rel="noopener">《${t}》</a>`;   // 新分頁打開，不會清掉填到一半的需求
const CONSENT_HTML=`我已閱讀並同意${LEGAL_LINK('terms','服務條款')}與${LEGAL_LINK('privacy','隱私權政策')}，並了解：<br>①「本次學生需求」（學生階段、科目、地區、上課方式、預算、上課頻率與公開說明）會公開給通過審核的老師；<br>②「家長聯絡資料」（姓名、電話、Email、LINE ID 與私人說明）只有我選擇的老師同意後，才會提供給該位老師；<br>③ 我填寫的資料真實、正確；<br>④ 平台只提供媒合服務，上課時間、地點、費用與教學內容，由我和老師自行約定。`;
// 老師送出介紹前的確認（文字改版：這裡、資料庫 teacher_consent_version()、consent_versions.md 要一起換版本號）
const TCONSENT_VERSION='t3-2026-12-30';
const TCONSENT=[
 ['terms','條款與隱私',`我已閱讀並同意${LEGAL_LINK('terms','服務條款')}與${LEGAL_LINK('privacy','隱私權政策')}。`],
 ['public','公開範圍','我知道姓名、學校科系、成績、經歷、自我介紹、時薪和照片會公開；電話、Email 不會公開，只供平台聯絡使用。'],
 ['truth','資料真實','我填寫的資料和照片都真實，而且我有權使用。如有不實，由我自行負責，平台可以退回、隱藏或停權。我已滿 18 歲，未滿者已取得法定代理人同意。'],
 ['role','平台角色','平台只提供媒合，不是我的雇主，也不保證接到學生。上課時間、地點、學費和付款，由我和家長自行約定。'],
 ['privacy','家長個資','取得的家長聯絡資料，只用在該筆需求，不會轉傳、公開或做其他用途。'],
 ['conduct','行為規範','我會遵守法律，尊重學生和家長，不騷擾、不做不當接觸；取得聯絡資料之前，不會私下留聯絡資料。']];
const SHOW_SOCIAL=true;   // 社群宣傳：老師自己選要不要（在「我的介紹」最後一區的下面）；改成 false 就整個不顯示
const SOCIAL_TEXT='願意讓平台把我的姓名、學校、介紹和照片放到社群宣傳，之後可以隨時取消。';
const tconsentHTML=no=>`<div class="tcw" data-tcw><h3>${no?`<span class="fsecno">${no}</span>送出前請確認`:'請確認'}</h3>
  <div class="tcscroll" tabindex="0" role="region" aria-label="老師確認事項">${TCONSENT.filter(x=>x[0]!=='terms').map(([,t,h])=>`<p><b>${t}：</b>${h}</p>`).join('')}</div>
  <div class="tchint" role="status">↓ 請往下滑，看完才能勾選</div>
  <label class="tci tcone off"><input type="checkbox" data-tc disabled><span><b>以上內容我都了解並同意</b><br>也已閱讀並同意${LEGAL_LINK('terms','服務條款')}與${LEGAL_LINK('privacy','隱私權政策')}。</span></label></div>`;
// 條文滑到底才能勾（條文不用捲動就看得完時直接打開）
function bindTconsent(root){
  const w=$('[data-tcw]',root);if(!w)return;
  const b=$('.tcscroll',w),c=$('[data-tc]',w),l=c.closest('.tci');
  const chk=()=>{if(!c.disabled||!b.clientHeight||b.scrollTop+b.clientHeight<b.scrollHeight-12)return;
    c.disabled=false;l.classList.remove('off','bad');const h=$('.tchint',w);h.textContent='✓ 已看完，請勾選下面';h.classList.add('ok');};
  b.addEventListener('scroll',chk);new ResizeObserver(chk).observe(b);
  c.onchange=()=>{if(c.checked)l.classList.remove('bad');};
}
// 檢查：0＝已勾；1＝還沒勾；2＝條文還沒滑到底
function checkTconsent(box){
  const c=$('[data-tc]',box),l=c.closest('.tci'),n=c.checked?0:c.disabled?2:1;
  l.classList.toggle('bad',!!n);c.setAttribute('aria-invalid',String(!!n));return n;}
const readTconsent=(box,social=false)=>({items:$('[data-tc]',box).checked?TCONSENT.map(x=>x[0]):[],social:!!social});
const tcMissing=n=>n===2?'請先把條文滑到最下面，再勾選同意。':'請勾選同意，看紅框的地方。';
const ymd=d=>new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10);
// 欄位在每次顯示頁面時產生，日期範圍才會從今天起算；上下限讀 CFG（要先 await loadCfg()）
const reqFields=()=>{
  const t0=new Date(),t1=new Date(t0.getTime()+CFG.start_max_days*86400000),mt=CFG.max_teachers;
  return [
 {type:'section',no:'1',kind:'pub',label:'本次學生需求',tag:'所有老師都看得到',hintIcon:'horn',hint:'所有老師都看得到，勿填聯絡資料'},
 {name:'level',label:'學生階段',type:'select',options:CONFIG.levels,required:true,half:true},
 {name:'subject',label:'科目',type:'select',options:CONFIG.subjects,required:true,half:true},
 {name:'district',label:'上課地區',type:'select',options:DISTRICTS,required:true,half:true},
 {name:'mode',label:'上課方式',type:'select',options:MODES,required:true,half:true},
 {name:'budget',label:'每小時預算（元）',half:true,type:'number',attrs:`min="${CFG.budget_min}" max="${CFG.budget_max}" step="50"`,nmin:CFG.budget_min,nmax:CFG.budget_max,required:true},
 {name:'freq',label:'上課頻率',type:'select',options:FREQ,required:true,half:true},
 {name:'startMode',label:'期望開始',type:'select',options:['盡快','指定時間'],required:true,half:true},
 {name:'start_date',label:'期望開始日期',type:'date',half:true,attrs:`min="${ymd(t0)}" max="${ymd(t1)}"`,requiredIf:{name:'startMode',value:'指定時間'}},
 {name:'maxT',label:'最多收到幾位老師的意願',type:'select',options:Array.from({length:mt},(_,i)=>String(i+1)),required:true,hint:`例如選 ${mt}：最多 ${mt} 位老師表達意願，您再從中選 1 位。只有您選的那位同意後，才會看到您的電話。覺得老師不適合，可以移除，空出名額給其他老師。`},
 {name:'public_note',label:'公開說明',type:'textarea',max:200,forbid:'(@|line|賴|\\d[ -]?\\d[ -]?\\d[ -]?\\d[ -]?\\d[ -]?\\d[ -]?\\d[ -]?\\d)',forbidMsg:'公開說明不能包含電話、Email、LINE 等聯絡資料',
   tips:['⚠ 不要寫電話、Email、LINE 或孩子全名（會被擋下）'],
   placeholder:'・孩子目前的程度或成績，想加強哪個部分\n・希望的上課時段，例如平日晚上 7 點後、週六上午\n・對老師的期待，例如有耐心、有會考經驗、擅長引導\n・孩子的個性，例如比較害羞、需要多鼓勵'},
 {type:'section',no:'2',kind:'pv',label:'家長聯絡資料',tag:'不主動公開',hintIcon:'lock',hint:'只有您選擇、而且同意的老師才看得到'},
 {name:'parent',label:'家長姓名',required:true,half:true,check:v=>Validate.parentName(v),attrs:'maxlength="50" autocomplete="name"'},
 {name:'phone',label:'電話',type:'tel',required:true,half:true,check:v=>Validate.parentPhone(v),attrs:'maxlength="20" autocomplete="tel" inputmode="tel" placeholder="09xx-xxx-xxx"'},
 {name:'email',label:'Email',type:'email',required:true,half:true,check:v=>Validate.parentEmail(v),attrs:'maxlength="100" autocomplete="email"'},
 {name:'line',label:'LINE ID',attrs:'maxlength="50" autocomplete="off"',pattern:'^[A-Za-z0-9._-]{1,50}$',patternMsg:'LINE ID 只能包含英文字母、數字、. _ -',half:true},
 {name:'note',label:'私人說明',type:'textarea',max:1000,
   tips:['⚠ 請勿填寫孩子全名、完整住址或學校'],
   placeholder:'・方便接電話或回訊息的時段，例如平日晚上 8 點後\n・偏好的聯絡方式，例如先傳 LINE 再打電話\n・比較詳細的上課地點，例如捷運站附近、社區名稱\n・其他想私下跟老師說的事，例如孩子的學習狀況'},
 {name:'consent',label:'我同意將聯絡資料提供給我選擇的老師',type:'agree',html:CONSENT_HTML,required:true}];
};

function collect(form,fields){
  const d={};
  fields.forEach(f=>{
    if(f.type==='rates'){d[f.name]=Object.fromEntries($$(`input[name="${f.name}"]`,form).map(i=>[i.dataset.lv,Number(i.value.trim())]).filter(x=>x[1]));return;}
    if(f.type==='checks'){
      d[f.name]=$$(`input[name="${f.name}"]:checked`,form).map(i=>i.value);
      if(f.name==='subjects'&&form.querySelector('input[name="levels"]')){const lv=$$('input[name="levels"]:checked',form).map(i=>i.value);d.subjects=d.subjects.filter(x=>lv.some(l=>x.startsWith(l)));}
    }
    else if(f.type==='agree')d[f.name]=form.elements[f.name].checked;
    else{const v=(form.elements[f.name].value||'').trim();d[f.name]=f.type==='number'?(v===''?null:Number(v)):v;}
  });
  return d;
}
function fillForm(form,fields,values){
  fields.forEach(f=>{
    const v=values[f.name];if(v===undefined||v===null)return;
    if(f.type==='rates'){$$(`input[name="${f.name}"]`,form).forEach(i=>{i.value=v[i.dataset.lv]||'';});return;}
    if(f.type==='checks'){$$(`input[name="${f.name}"]`,form).forEach(i=>{i.checked=v.includes(i.value);});return;}
    const el=form.elements[f.name];
    if(el.tagName==='SELECT'&&![...el.options].some(o=>o.value===String(v))){const o=document.createElement('option');o.value=o.textContent=String(v);el.appendChild(o);}
    el.value=String(v);
  });
}
// opts：demo（預設 true，顯示展示模式提示）、values（預填）、disabled（唯讀）
// submit(data) 回傳 {saved,message,after} 或 {cancelled:true}；丟出錯誤時顯示友善訊息
// 階段與科目連動：取消階段→該階段科目全部取消（同一次編輯內重新勾回會還原）；勾科目→自動勾該階段
function linkLevels(form){
  if(!form.querySelector('input[name="levels"]')||!form.querySelector('input[name="subjects"]'))return;
  // 學生階段不用老師勾：有勾哪個階段的科目，就是有教那個階段（格子藏起來，資料照樣存）
  const lvs=$$('input[name="levels"]',form),sync=()=>lvs.forEach(l=>{l.checked=$$('input[name="subjects"]',form).some(i=>i.checked&&i.value.startsWith(l.value));});
  const box=lvs[0].closest('[data-f]');if(box)box.hidden=true;
  sync();form.addEventListener('change',e=>{if(e.target&&e.target.name==='subjects')sync();},true);
}
function setupForm(form,allFields,submit,label,done,opts){
  opts=opts||{};const fields=allFields.filter(f=>f.type!=='section');
  const notice=opts.demo===false?'':'<div class="notice">展示模式：目前尚未串接資料庫，送出後資料不會被儲存。</div>';
  const trap=opts.honeypot?'<div style="position:absolute;left:-9999px" aria-hidden="true"><label>請勿填寫<input name="website" tabindex="-1" autocomplete="off"></label></div>':'';
  form.innerHTML=allFields.map(field).join('')+(opts.consent?tconsentHTML(opts.consent):'')+trap+notice+`<button class="btn cta" type="submit">${label}${opts.finger?FINGER:''}</button><div id="${form.id}Msg" role="status" aria-live="polite"></div>`;
  // 分區標題之後的欄位包進同一個底色框（公開＝淡藍、私人＝淡灰）
  $$('.fsec[data-kind]',form).forEach(h=>{const box=document.createElement('div');box.className='fbox '+h.dataset.kind;box.dataset.sec='';h.before(box);
    let n=h;while(n&&(n===h||(n.matches('[data-f]')))){const nx=n.nextElementSibling;box.appendChild(n);n=nx;if(n&&n.classList.contains('fsec'))break;}});
  if(opts.consent)bindTconsent(form);
  if(opts.values)fillForm(form,fields,opts.values);
  linkLevels(form);
  if(opts.disabled)$$('input,select,textarea,button',form).forEach(el=>{el.disabled=true;});
  form.addEventListener('submit',async e=>{
    e.preventDefault();const msg=$(`#${form.id}Msg`),btn=$('button[type=submit]',form);
    const okF=Validate.run(form,fields),miss=opts.consent?checkTconsent(form):0;
    if(!okF){msg.innerHTML=`<p class="err">表單有欄位需要修正，請查看紅字提示。${miss?tcMissing(miss):''}</p>`;return;}
    if(miss){msg.innerHTML=`<p class="err">${tcMissing(miss)}</p>`;$('.tci.bad',form).scrollIntoView({block:'center'});return;}
    btn.disabled=true;msg.innerHTML='<p class="note">處理中…</p>';
    try{
      const r=await submit(collect(form,fields));
      if(r.cancelled){msg.innerHTML='';btn.disabled=false;return;}
      if(r.error){msg.innerHTML=`<p class="err">${esc(r.error)}</p>`;btn.disabled=false;return;}
      msg.innerHTML=r.saved?`<p class="ok">${esc(r.message||'已儲存。')}</p>`:`<p class="ok">${done}</p>`;
      if(r.saved&&r.reset){form.reset();btn.disabled=false;return;}
      if(r.saved&&r.after){r.after();return;}
      btn.disabled=false;
    }catch(err){msg.innerHTML=`<p class="err">${esc(friendlyWriteError(err))}</p>`;btn.disabled=false;}
  });
}

/* ---------- 畫面 ---------- */
const cardHTML=(t,dim,pl)=>{   // pl＝家長選的階段：時薪顯示那個階段的價錢
  // 全版照片卡片：照片鋪滿；右上評價、右中學校、右下價格、左下姓名與教學範圍；整張卡片可點
  const lv=['國小','國中','高中'].filter(x=>t.subjects.some(s=>String(s).startsWith(x)));
  const dist=t.districts.length>=12?'全台北':t.districts.length>1?t.districts[0]+` 等 ${t.districts.length} 區`:t.districts.join('、');
  const n=t.reviews?t.reviews.length:(Number(t.review_count)||0);   // 家長「我的發布」的老師資料沒有評價明細，用 rating／review_count
  const da=dim&&n&&t.reviews?dimAvg(t,dim):0;   // 依細項排序時，順便顯示該細項平均
  const rating=n?`<b>★ ${(t.reviews?avg(t):Number(t.rating)||0).toFixed(1)}</b><small>${n} 則評價</small>${da?`<small class="tcxdim">${esc(SCORE_DIMS.find(d=>d[0]===dim)[2])} ${da.toFixed(1)}</small>`:''}`:'<small>尚無評價</small>';
  const card=`<a class="card tcx${t.match_count?' hasm':''}" href="#teacher/${t.id}" style="--h:${(Number(t.id)*47)%360}" aria-label="查看 ${esc(t.name)} 的介紹">
    ${avatarTag(t,'tcxphoto')}<span class="tcxshade" aria-hidden="true"></span>
    ${cardHL(t).length?`<span class="tcxhl">${cardHL(t).map(x=>`<span>${esc(x)}</span>`).join('')}</span>`:''}
    ${t.trial==='免費試教'?'<span class="tcxtrial">免費試教</span>':''}
    ${arr(t.slots).length?`<span class="tcxslots">${slotParts(t.slots).map(x=>`<span>${esc(x)}</span>`).join('')}</span>`:''}
    ${t.match_count?`<span class="tcxmatch">成功媒合 ${t.match_count} 次</span>`:''}<span class="tcxchip tcxrate">${rating}</span>
    <span class="tcxname">${idTag(t.grade)}<span class="tcxnbox"><strong>${esc(t.name)}</strong><small class="tcxuni">${esc([t.university,t.dept].filter(Boolean).join(' '))}</small></span></span>
    <span class="tcxprice"><strong>${rateOf(t,pl)}</strong><small>${rateUnit(t,pl)}</small></span></a>`;
  return t.is_founder?`<div class="tcxfr"><span class="tcxfrtab" aria-hidden="true">★ 創始會員 ★</span>${card}</div>`:card;   // 創始會員：冰藍外框＋光暈＋上方標籤（金色留給以後的 VIP）
};
const loadingHTML='<p class="note" role="status">載入中…</p>';
const errorHTML=e=>`<div class="card empty" role="alert"><h3>資料載入失敗</h3><p>${esc(friendlyError(e))}</p><button class="btn cta" type="button" data-retry>重新載入</button></div>`;
const emptyHTML='<div class="card empty"><h3>找不到符合條件的老師</h3><p>請放寬條件，或清除篩選後重新搜尋。</p></div>';

async function renderHome(){
  const box=$('#featured');box.innerHTML=loadingHTML;
  try{
    const [all,ids]=await Promise.all([Store.listTeachers(),Store.featuredIds()]);   // 名單和順序由資料庫決定
    const list=ids.map(id=>all.find(t=>Number(t.id)===id)).filter(Boolean);
    box.innerHTML=list.length?list.map(t=>cardHTML(t)).join(''):'<div class="card empty"><h3>目前還沒有老師</h3><p>老師審核通過後會顯示在這裡。</p></div>';
  }catch(e){box.innerHTML=errorHTML(e);}
}
/* 從 LINE／Facebook／Instagram 裡面打開：Google 不准在 App 內建視窗登入，改帶使用者用手機瀏覽器打開。
   LINE 網址加 openExternalBrowser=1 會自動跳出去；如果沒跳成功（網址已有這個參數、仍在 LINE 裡），改顯示手動步驟 */
const IAB=(()=>{const u=navigator.userAgent||'',tried=new URLSearchParams(location.search).get('openExternalBrowser')==='1';
  const app=/\bLine\/\d/i.test(u)?'LINE':/FBAN|FBAV|FB_IAB/.test(u)?'Facebook':/Instagram/.test(u)?'Instagram':'';
  return app?{app,auto:app==='LINE'&&!tried,and:app!=='LINE'&&/Android/i.test(u),where:app==='LINE'?'LINE':'Facebook、Messenger、Instagram'}:null;})();
const iabUrl=ext=>{const u=new URL(location.href);if(ext)u.searchParams.set('openExternalBrowser','1');else u.searchParams.delete('openExternalBrowser');return u.href;};
const iabHTML=()=>IAB.auto?'Google 不能在 LINE 裡面登入。按下面按鈕，會用手機瀏覽器打開這一頁，再登入就可以了。'
  :IAB.and?`Google 不能在 ${IAB.where} 裡面登入。按下面按鈕，會用手機瀏覽器打開這一頁，再登入就可以了。如果手機問「要繼續嗎？」，請按「<b>繼續</b>」。`
  :`Google 不能在 ${IAB.where} 裡面登入，請這樣做：<br><b>1.</b> 按畫面右上角的「<b>⋯</b>」<br><b>2.</b> 選「<b>以瀏覽器開啟</b>」（有的手機寫「在瀏覽器中開啟」）<br>找不到的話，按下面複製網址，貼到 Chrome 或 Safari。`;
async function iabGo(btn,msg){
  if(IAB.auto){location.href=iabUrl(true);return;}
  const url=iabUrl(false);let ok=false;
  try{await navigator.clipboard.writeText(url);ok=true;}
  catch(e){const t=document.createElement('textarea');t.value=url;t.style.cssText='position:fixed;opacity:0';(btn.closest('dialog')||document.body).appendChild(t);t.select();try{ok=document.execCommand('copy');}catch(e2){}t.remove();}
  msg.innerHTML=ok?'<p class="ok">已複製網址，請打開 Chrome 或 Safari 貼上。</p>':`<p class="note">請長按複製這個網址：<br><b style="user-select:all;word-break:break-all">${esc(url)}</b></p>`;
}
// Android 的 Facebook／Instagram：用 intent 網址請手機打開預設瀏覽器；沒反應時照下面的步驟手動開
const iabIntent=()=>{const u=iabUrl(false);return 'intent://'+u.replace(/^https?:\/\//,'')+'#Intent;scheme=https;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;end';};
const iabCard=()=>IAB.and?`<h2>請用手機瀏覽器登入</h2><p>${iabHTML()}</p><a class="btn cta" href="${esc(iabIntent())}">用手機瀏覽器打開</a>
  <p style="margin:18px 0 8px">沒有跳出去的話：<br><b>1.</b> 按畫面右上角的「<b>⋮</b>」或「<b>⋯</b>」<br><b>2.</b> 選「<b>使用外部瀏覽器開啟</b>」</p><button class="btn ghost" type="button" data-iab>複製網址</button><div data-iabmsg role="status"></div>`
  :`<h2>請用手機瀏覽器登入</h2><p>${iabHTML()}</p><button class="btn cta" type="button" data-iab>${IAB.auto?'用手機瀏覽器打開':'複製網址'}</button><div data-iabmsg role="status"></div>`;
function iabBind(box){$('[data-iab]',box).onclick=e=>iabGo(e.currentTarget,$('[data-iabmsg]',box));}
function iabDialog(){   // 評價、檢舉等直接要求登入的地方
  const d=document.createElement('dialog');d.className='cfm';
  d.innerHTML=iabCard()+'<div class="cfm-btns cfm-col" style="margin-top:10px"><button type="button" class="btn ghost" data-iabx>返回</button></div>';
  const x=()=>{d.close();d.remove();};d.addEventListener('cancel',e=>{e.preventDefault();x();});
  document.body.appendChild(d);$('[data-iab]',d).style.width='100%';iabBind(d);$('[data-iabx]',d).onclick=x;d.showModal();
}
if(!IAB&&new URLSearchParams(location.search).has('openExternalBrowser')){try{history.replaceState(null,'',iabUrl(false));}catch(e){}}   // 已在瀏覽器：把參數從網址拿掉
function renderLogin(){
  const v=$('#loginView');if(!v)return;
  const msg=Auth.error?`<p class="err" role="alert">${esc(Auth.error)}</p>`:'';
  if(!DB){v.innerHTML='<div class="notice" role="alert">登入功能暫時無法使用（尚未連線到資料庫）。您仍可瀏覽老師。</div>';return;}
  if(!Auth.ready){v.innerHTML=loadingHTML;return;}
  if(!Auth.user&&IAB){v.innerHTML=`<div class="card form">${iabCard()}</div>`;iabBind(v);return;}
  if(!Auth.user){
    v.innerHTML=`<div class="card form"><h2>使用 Google 帳號登入</h2>
      <p>家長、學生與老師都使用 Google 帳號登入或註冊，不需要另外設定快跑家教密碼。</p>
      <button class="btn cta" type="button" id="googleBtn">使用 Google 登入${FINGER}</button>${msg}
      <p class="note">Google 登入只代表帳號登入成功，不代表已驗證身分，老師所刊登之介紹、學歷、經歷、教學專長、證照及其他相關資訊，均由老師自行填寫及提供。</p></div>`;
    $('#googleBtn').onclick=async e=>{
      const b=e.currentTarget;b.disabled=true;b.textContent='前往 Google…';Auth.error='';
      try{await Auth.signIn();}
      catch(err){b.disabled=false;b.innerHTML='使用 Google 登入'+FINGER;Auth.error='無法啟動 Google 登入，請稍後再試。';renderLogin();}
    };
    return;
  }
  const name=Auth.displayName();
  const ps={ok:'',missing:'<p class="notice">找不到帳號資料，請登出後重新登入；若持續發生請聯絡管理者。</p>',error:'<p class="notice">帳號資料暫時讀取失敗，不影響瀏覽網站。</p>',idle:''}[Auth.profileState];
  const ic=d=>`<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  v.innerHTML=`<div class="card form acct"><div class="acchd"><span class="av" aria-hidden="true">${esc(name[0]||'會')}</span><div><h2>${esc(name)}</h2><p class="note">${esc(Auth.user.email||'')}</p></div></div>${ps}
    <div class="acctiles"><a href="#search">${ic('<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>')}<span>找老師</span>${FINGER}</a><a href="#become">${ic('<path d="M3 9l9-4 9 4-9 4z"/><path d="M7 11v5c3 2.2 7 2.2 10 0v-5"/>')}<span>我要當家教／<wbr>老師管理</span>${FINGER}</a></div>
    <button class="accout" type="button" id="logoutBtn">登出</button><div id="logoutMsg" role="status"></div></div>`;
  $('#logoutBtn').onclick=async e=>{const b=e.currentTarget;
    b.disabled=true;
    try{await Auth.signOut();}
    catch(err){b.disabled=false;$('#logoutMsg').innerHTML='<p class="err">登出失敗，請稍後再試。</p>';}
  };
}
function renderLoginPrompt(box,msg){
  if(IAB){box.innerHTML=`<div class="card form">${iabCard()}<p class="note">Google 登入只代表帳號登入成功，不代表已驗證身分，老師所刊登之介紹、學歷、經歷、教學專長、證照及其他相關資訊，均由老師自行填寫及提供。</p></div>`;iabBind(box);return;}
  box.innerHTML=`<div class="card form"><h2>請先使用 Google 登入</h2><p>${esc(msg)}</p>
    <button class="btn cta" type="button" id="promptLogin">使用 Google 登入${FINGER}</button><div id="promptMsg" role="alert"></div>
    <p class="note">Google 登入只代表帳號登入成功，不代表已驗證身分，老師所刊登之介紹、學歷、經歷、教學專長、證照及其他相關資訊，均由老師自行填寫及提供。</p></div>`;
  $('#promptLogin').onclick=async e=>{
    const b=e.currentTarget;b.disabled=true;b.textContent='前往 Google…';
    try{await Auth.signIn();}
    catch(err){b.disabled=false;b.innerHTML='使用 Google 登入'+FINGER;$('#promptMsg').innerHTML='<p class="err">無法啟動 Google 登入，請稍後再試。</p>';}
  };
}
// 「我的亮點」：老師卡片上看得到的欄位都包進黃框，下面放找老師卡片的即時預覽（跟著表單內容更新）
function setupHighlights(form,base){
  if(form&&!$('.reqtip',form))form.insertAdjacentHTML('afterbegin','<p class="reqtip"><span class="req">*</span> 一定要填，其他可以不填</p>');
  const fs=['name','university','grade','rates','high_school','cap_score','gsat','slots','trial'].map(n=>$(`[data-f="${n}"]`,form)).filter(Boolean);if(fs.length<3)return;
  const box=document.createElement('div');box.className='hibox';fs[0].before(box);
  box.innerHTML='<p class="hih"><svg class="sti" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" aria-hidden="true"><path d="M12 17.8l-6.2 3.2 1.2-6.9-5-4.8 6.9-1L12 2l3.1 6.3 6.9 1-5 4.8 1.2 6.9z"/></svg>我的亮點</p><p class="his">這一框填的，都會直接顯示在家長「找老師」的卡片上，是家長第一眼看到的地方。</p>';
  fs.forEach(f=>box.appendChild(f));
  // 大頭照也放進亮點區：管理頁直接搬現有的照片卡；註冊頁先選照片，送出登記成功後才上傳
  const avc=$('#avatarCard');
  if(base&&avc){avc.classList.add('inhi');const h=$('h2',avc);if(h)h.outerHTML='<p class="hipl" style="margin:0">大頭照</p>';$('[data-f="name"]',form).before(avc);}
  else if(!base){
    const row=document.createElement('div');row.className='hiav';
    row.innerHTML=`<span class="hiavl">大頭照</span><div class="hiavr"><span id="regAvPrev"><span class="av" aria-hidden="true">?</span></span>
      <label class="btn ghost sm" for="regAvFile">選擇照片</label><input type="file" id="regAvFile" accept="image/jpeg,image/png,image/webp" hidden>
      <small class="note" id="regAvMsg">選填，JPG、PNG、WebP，最大 2MB，送出登記時一起上傳</small></div>`;
    $('[data-f="name"]',form).before(row);
    $('#regAvFile',row).onchange=async e=>{const f=e.target.files&&e.target.files[0];if(!f)return;
      try{const b=await prepareAvatar(f);if(form._avUrl)URL.revokeObjectURL(form._avUrl);form._avBlob=b;form._avUrl=URL.createObjectURL(b);
        $('#regAvPrev',row).innerHTML=`<img class="av avimg" src="${form._avUrl}" alt="預覽">`;$('#regAvMsg',row).textContent='已選好，送出登記時一起上傳';draw();}
      catch(err){$('#regAvMsg',row).innerHTML=`<span class="err">${esc(avatarError(err))}</span>`;}};
  }
  const pv=document.createElement('div');pv.className='hiprev';pv.innerHTML='<p class="hipl">家長在卡片上會看到：</p><div class="hicard" aria-hidden="true"></div>';$('.his',box).after(pv);let fdr=false;   // 卡片預覽放在框的最上面；fdr＝創始會員，卡片加外框
  const v=n=>{const el=form.elements[n];return el&&typeof el.value==='string'&&!el.length?el.value.trim():(el&&el.tagName==='SELECT'?el.value:'');};
  const ck=n=>$$(`input[name="${n}"]:checked`,form).map(i=>i.value);
  const ratesNow=()=>{const o=Object.fromEntries($$('input[name="rates"]',form).map(i=>[i.dataset.lv,Number(i.value.trim())]).filter(x=>x[1]>=100)),a=Object.values(o);return {rates:o,rate:a.length?Math.min(...a):0};};
  const draw=()=>{const t={id:(base&&base.id)||1,reviews:(base&&base.reviews)||[],match_count:(base&&base.match_count)||0,avatar_url:base?base.avatar_url:null,photo_url:base?base.photo_url:null,dept:'',
      name:v('name')||'（姓名）',university:v('university')||'（學校）',grade:v('grade'),...ratesNow(),subjects:ck('subjects'),districts:ck('districts'),
      high_school:v('high_school'),cap_score:v('cap_score'),gsat:v('gsat'),slots:ck('slots'),trial:v('trial'),is_founder:fdr};
    form._cur=()=>({...t,levels:ck('levels'),intro:v('intro')||'（自我介紹）',scores:v('scores'),awards:'',exp:'',philosophy:'',features:'',photos:base?arr(base.photos):[],photoUrls:base?null:(form._phs||[]).map(x=>x.url)});
    $('.hicard',pv).innerHTML=cardHTML(t,'');
    if(form._avUrl){const ph=$('.hicard .tcxphoto',pv);if(ph)ph.outerHTML=`<img class="tcxphoto avimg" src="${form._avUrl}" alt="">`;}};
  form._hiDraw=draw;
  form.addEventListener('input',draw);form.addEventListener('change',draw);draw();
  Store.founderCard(base&&base.id).then(x=>{if(x){fdr=true;draw();}}).catch(()=>{});
  // 已通過的老師：小卡片補上真的評價與媒合次數（跟家長看到的一樣）；讀不到就維持原樣
  if(base&&base.status==='approved')Store.getTeacher(base.id).then(x=>{if(x){base.reviews=x.reviews;base.match_count=x.match_count;draw();}}).catch(()=>{});
  // 預覽我的履歷：用表單目前的內容畫出家長看到的整頁，只看、不存檔
  const sb=$('button[type=submit]',form);if(!sb||sb.disabled)return;
  const pb=document.createElement('button');pb.type='button';pb.className='btn ghost pvbtn';pb.textContent='預覽我的履歷';sb.before(pb);
  pb.onclick=async()=>{const t=form._cur();
    if(base&&base.status==='approved'){pb.disabled=true;try{const x=await Store.getTeacher(base.id);if(x)Object.assign(t,{reviews:x.reviews,match_count:x.match_count});}catch(e){}pb.disabled=false;}
    openResume(t,form._avUrl);};
}
function openResume(t,avUrl){
  const d=document.createElement('dialog');d.className='pvw';d.setAttribute('aria-label','預覽我的履歷');
  d.innerHTML=`<div class="pvwh"><div><b>家長看到的樣子</b><small>這是預覽，還沒有存檔</small></div><button type="button" class="btn ghost sm" data-x>返回</button></div><div class="pvwb"><div class="tpmain">${teacherMainHTML(t)}</div></div>`;
  if(avUrl){const a=$('.tphead .av',d);if(a)a.outerHTML=`<img class="av lg avimg" src="${esc(avUrl)}" alt="大頭照">`;}
  const off=()=>d.close();
  d.addEventListener('click',e=>{if(e.target===d||e.target.closest('[data-x]'))d.close();});
  d.addEventListener('close',()=>{removeEventListener('hashchange',off);document.documentElement.classList.remove('pvwon');d.remove();});
  addEventListener('hashchange',off);
  $$('.phopen',d).forEach(b=>{b.onclick=()=>{const i=$('img',b);openPhoto(i.src,i.alt);};});
  document.documentElement.classList.add('pvwon');document.body.appendChild(d);d.showModal();$('.pvwb',d).scrollTop=0;
}
// 登記表單的「更多照片」：跟「我的介紹」同樣放第 3 區（後面的編號往後順延）；先選好，送出登記成功後才上傳
const PHOTO_RULES='照片裡有其他人時，請先取得對方同意；未成年學生需家長同意。<br>上傳學生證、成績單或獎狀時，請先遮住學號、身分證字號、生日等個資。';
function setupRegPhotos(form){
  const b=$$('.fbox[data-sec]',form);if(!b[1])return;
  const box=document.createElement('div');box.className='fbox tpub';box.id='regPhotos';b[1].after(box);
  b.slice(2).concat($$('.tcw',form)).forEach(x=>{const n=$('.fsecno',x);if(n)n.textContent=Number(n.textContent)+1;});
  const list=form._phs=[];
  const draw=(m='')=>{
    box.innerHTML=`<div class="fsec inline"><h3><span class="fsecno">3</span>更多照片（選填）</h3><span class="fsechint">家長看得到</span></div><p class="note" style="margin:0">最多 ${PHOTO_MAX} 張，家長點進您的介紹就能看到。可以放上課、生活或得獎的照片，送出登記時一起上傳。</p>
      <div class="tpphotos">${list.map((x,i)=>`<div class="phbox"><img src="${x.url}" alt="照片 ${i+1}"><button type="button" class="phdel" data-ph="${i}" aria-label="移除照片 ${i+1}">✕</button></div>`).join('')}${'<label class="phadd" for="regPhFile"><b>＋</b>新增照片</label>'.repeat(Math.max(0,PHOTO_MAX-list.length))}</div>
      <input type="file" id="regPhFile" accept="image/jpeg,image/png,image/webp" hidden>
      <p class="note" style="margin:8px 0 0">${PHOTO_RULES}</p><div id="regPhMsg" role="status">${m}</div>`;
    $('#regPhFile',box).onchange=async e=>{const f=e.target.files&&e.target.files[0];if(!f)return;
      e.target.disabled=true;$$('.phadd',box).forEach(l=>l.classList.add('disabled'));
      try{const blob=await preparePhoto(f);list.push({blob,url:URL.createObjectURL(blob)});draw();}
      catch(err){draw(`<p class="err">${esc(avatarError(err))}</p>`);}};
    $$('.phdel',box).forEach(d=>{d.onclick=()=>{const x=list.splice(Number(d.dataset.ph),1)[0];if(x)URL.revokeObjectURL(x.url);draw();};});
  };
  draw();
}
/* ---------- 老師邀請碼 ----------
   連結 https://tutor.kcghq.com/?KP74M2 或在「我要當家教」輸入。碼先記在這台裝置，登入 Google 回來才接得上；加入、不需要或過期就清掉 */
const invGet=()=>{try{return JSON.parse(localStorage.getItem('frt_invite')||'null');}catch(e){return null;}};
const invSet=x=>{try{x?localStorage.setItem('frt_invite',JSON.stringify(x)):localStorage.removeItem('frt_invite');}catch(e){}invMem=x;
  if(!x&&INV_URL.test(location.search))try{history.replaceState(null,'',location.pathname+location.hash);}catch(e){}};
const INV_URL=/^\?([A-HJKMNP-Za-hjkmnp-z2-9]{6})(?:=?(?:&|$))/;
let invMem=null;
// 這次開啟網頁是不是剛從 Google 選完帳號回來。邀請加入一定要老師自己選過帳號（go:1 去選、go:2 選好了，uid 是選的帳號），不看瀏覽器原本登入誰
const OAUTH_BACK=/[?&]code=/.test(location.search)||/access_token=/.test(location.hash);
{const m=location.search.match(INV_URL);if(m&&!/error_description=/.test(location.hash)){invSet({code:m[1].toUpperCase()});try{if(!sessionStorage.getItem('frt_return'))history.replaceState(null,'',location.pathname+location.search+'#become');}catch(e){location.hash='#become';}}}
// 平常只是一行小字，點了才出現輸入格；沒有邀請碼的老師不會覺得自己少了什麼
const invBoxHTML=m=>`<p class="note" style="margin:0"${m?' hidden':''}><button type="button" class="linkbtn" id="invOpen" style="color:inherit">輸入邀請碼</button></p><form class="card form" id="invForm" novalidate${m?'':' style="display:none"'}><p class="note" style="margin:0 0 8px">輸入圖片上的 6 個字，就能看到您的介紹。</p>
  <div style="display:flex;gap:8px;flex-wrap:wrap"><input id="invCode" aria-label="邀請碼" maxlength="8" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="邀請碼" style="flex:1 1 9em;min-width:0;text-transform:uppercase;letter-spacing:2px"><button class="btn ghost" type="submit" style="margin:0">看我的介紹</button></div><div id="invMsg" role="alert">${m?`<p class="err">${esc(m)}</p>`:''}</div></form>`;
function invBox(v,seq,m){
  const d=document.createElement('div');d.innerHTML=invBoxHTML(m);
  if(Auth.user){d.style.marginBottom='14px';v.prepend(d);}else{d.style.marginTop='16px';v.append(d);}   // 還沒登入：放在登入框下面；已登入：表單很長，放上面才找得到
  $('#invOpen').onclick=()=>{$('#invOpen').parentNode.hidden=true;$('#invForm').style.display='';$('#invCode').focus();};
  if(m)d.scrollIntoView({block:'center'});
  $('#invForm').onsubmit=async e=>{e.preventDefault();const c=$('#invCode').value.toUpperCase().replace(/[^A-Z0-9]/g,'');
    if(c.length!==6){$('#invMsg').innerHTML='<p class="err">邀請碼是 6 個字，請看圖片最上面。</p>';return;}
    invSet({code:c});renderBecome(++navSeq);};
}
// 沒寫時薪的介紹：價錢的地方改成「由您填寫」
const invNeed=d=>[['rates','時薪'],['subjects','科目'],['districts','地區']].filter(x=>!Object.keys(d[x[0]]||{}).length).map(x=>x[1]);   // 留給老師自己填的項目
function invNoRate(box,d){const nd=invNeed(d).filter(x=>x!=='時薪'),tc=nd.length&&$$('.tpmain .card',box).find(c=>{const h=$('h2',c);return h&&h.textContent==='上課資訊';});
  if(tc)[...nd].reverse().forEach(x=>{const rows=$$('.tprow',tc),el=document.createElement('div');el.className='tprow';el.innerHTML=`<b>${x}</b><div>由您填寫</div>`;if(x==='地區'&&rows[0]&&$('b',rows[0]).textContent==='科目')rows[0].after(el);else if(rows[0])rows[0].before(el);});
  if(d.rates&&Object.keys(d.rates).length)return;const p=$('.tcxprice',box),q=$('.tprate',box);if(p)p.innerHTML='<small style="font-size:13px;font-weight:700;margin:4px 0">時薪由您填寫</small>';if(q)q.textContent='時薪由您填寫';}
const invTeacher=(d,founder)=>normalizeTeacher(Object.assign({},d,{id:5,is_founder:!!founder,rate:Math.min(...Object.values(d.rates||{}).map(Number),1e9)%1e9,levels:CONFIG.levels.filter(l=>arr(d.subjects).some(x=>String(x).startsWith(l)))}));
function renderInvite(v,seq,inv,x){
  const d=x.data||{},t=invTeacher(d,x.founder),days=Math.max(1,Math.ceil((new Date(x.expires_at)-Date.now())/864e5)),nd=invNeed(d);
  const go='使用 Google 登入並加入';
  const cta=()=>IAB?`<div class="card form" data-iabbox style="margin:12px 0 0;border:2px solid var(--blue)">${iabCard().replace('請用手機瀏覽器登入','想加入，請改用手機瀏覽器打開')}</div>`:`<button class="btn cta" type="button" data-inv="go">${go}${FINGER}</button>`;
  v.innerHTML=`<div class="card form" id="invJoin"><h2>${esc(d.name)}老師，這是我們幫您做的介紹</h2>
    <p style="margin:0"><strong>現在還沒有公開，家長看不到</strong>。新平台推廣期間，老師免費註冊、免費刊登履歷，無論主動接案或主動聯絡家長，都不收取任何費用！</p>${IAB?cta():`<p style="margin:0">覺得可以的話，照下面做就能加入：</p>
    <ol style="margin:0;padding-left:1.4em"><li>用 Google 登入，選擇要<strong>綁定的帳號</strong>（以後都用這個帳號登入）</li><li>填上<strong>必填資料</strong>（${['電話',...nd].join('、')}），內容要改也可以改</li><li>勾選同意，送出</li></ol>
    ${cta()}`}<div id="invMsg" role="alert"></div><p class="note" style="margin:10px 0 0">不需要的話不用理會，${days} 天後會自動刪除。也可以<button type="button" class="linkbtn" data-inv="no">現在就刪除</button></p></div>
    <h2 style="margin:22px 0 4px">家長搜尋時看到的字卡</h2><div class="cards invcard" style="display:block;max-width:440px">${cardHTML(t)}</div>
    <h2 style="margin:22px 0 10px">家長點進去看到的履歷</h2><div class="tpmain">${teacherMainHTML(t)}</div>`;
  invNoRate(v,d);$$('.tpmain .card',v).forEach(c=>{const h=$('h2',c);if(h&&h.textContent==='家長評價')c.remove();});const a=$('.invcard a',v);if(a){a.removeAttribute('href');a.style.cursor='default';}
  const ib=$('[data-iabbox]',v);if(ib)iabBind(ib);
  v.onclick=async e=>{const b=e.target.closest('[data-inv]');if(!b)return;
    if(b.dataset.inv==='go'){invSet({code:inv.code,go:1});
      b.disabled=true;b.textContent='前往 Google…';try{await Auth.signIn(true);}catch(err){b.disabled=false;b.textContent=go;$('#invMsg').innerHTML='<p class="err">無法啟動 Google 登入，請稍後再試。</p>';}return;}
    if(!await askConfirm('刪除後，這份介紹和邀請碼就不能再用了，我們也不會再傳訊息給您。',{title:'刪除我的介紹',ok:'刪除'}))return;
    try{await Store.inviteDecline(inv.code);invSet(null);v.onclick=null;v.innerHTML='<div class="card form"><h2>已經刪除了</h2><p>您的介紹已經刪除，不會公開，我們也不會再傳訊息給您。打擾您了，謝謝。</p></div>';}
    catch(err){$('#invMsg').innerHTML=`<p class="err">${esc(friendlyError(err))}</p>`;}};
}
async function renderBecome(seq){
  const v=$('#becomeView');if(!v)return;
  if(!DB){v.innerHTML='<div class="notice" role="alert">目前無法連線到資料庫，暫時無法登記。</div>';return;}
  v.innerHTML=loadingHTML;
  await Auth.whenReady;if(seq!==navSeq)return;v.onclick=null;
  const topNote=$('[data-page="become"] .wrap>.note');if(topNote)topNote.hidden=false;
  let inv=invGet()||invMem,iv=null,bad='';
  if(inv){try{iv=await Store.inviteView(inv.code);}catch(e){if(seq===navSeq)v.innerHTML=errorHTML(e);return;}if(seq!==navSeq)return;
    if(iv.kind!=='ok'){bad=iv.kind==='busy'?'現在太多人在使用，請過一小時再試。':'找不到這組邀請碼，可能打錯了，或已經過期、用過了。';if(iv.kind!=='busy')invSet(null);inv=null;}
    if(inv&&topNote)topNote.hidden=true;   // 邀請的介紹沒改內容會直接公開，上面那句「送出後會進入審核」先收起來
    if(inv&&inv.go===1&&OAUTH_BACK&&Auth.user)invSet(inv={code:inv.code,go:2,uid:Auth.user.id});
    if(inv&&!(inv.go===2&&Auth.user&&inv.uid===Auth.user.id)){renderInvite(v,seq,inv,iv);return;}}
  if(!Auth.user){renderLoginPrompt(v,'登記成為家教前，請先使用 Google 帳號登入。');invBox(v,seq,bad);return;}
  let me;
  try{me=await Store.getMyTeacher();}catch(e){if(seq===navSeq)v.innerHTML=errorHTML(e);return;}
  if(seq!==navSeq)return;
  if(me.teacher){if(inv)invSet(null);location.hash='#dashboard';return;}  // 已有介紹：直接進管理頁
  const ivd=inv?iv.data||{}:null,ivNd=ivd?['電話',...invNeed(ivd)]:[];
  v.innerHTML=(inv?`<div class="notice" id="invNote" style="margin-bottom:14px">綁定的 Google 帳號：<strong>${esc(Auth.user.email||'')}</strong><br><strong>內容已經幫您填好了。</strong>請補上${ivNd.join('、')}，看一下內容，最下面勾選同意後送出。<br>內容沒改，送出後<strong>馬上公開</strong>；有改姓名、學校、成績或自我介紹，要等平台審核。</div>`:'')+'<form class="card form" id="tutorForm" novalidate></form>';
  if(!inv)invBox(v,seq,bad);
  const toDash=()=>{location.hash='#dashboard/profile';};  // 剛送出登記：先看自己的介紹與審核狀態
  setupForm($('#tutorForm'),TUTOR_FIELDS,async d=>{
    let created;
    try{created=await Store.createTeacher(d,readTconsent($('#tutorForm')));}
    catch(e){
      if(e&&e.partial){flash='基本資料已建立，但聯絡資料（Email、電話）儲存失敗，請在下方重新填寫並儲存。';return {saved:true,message:flash,after:toDash};}
      if(e&&e.code==='23505')return {saved:true,message:'您已經建立過老師介紹，正在前往管理頁。',after:toDash};
      throw e;
    }
    flash='登記成功！您的介紹目前是「審核中」，平台審核通過後才會出現在搜尋結果。';
    const fm=$('#tutorForm');
    if(fm&&fm._avBlob&&created){try{await Store.uploadAvatar({id:created.id,avatar_url:null},fm._avBlob);}catch(e){flash+='（大頭照上傳失敗，請在「我的介紹」重新上傳）';}}
    if(fm&&fm._phs&&created){let bad=0;for(const x of fm._phs){try{await Store.addPhoto({id:created.id},x.blob);}catch(e){bad++;}}
      if(bad)flash+=`（有 ${bad} 張照片上傳失敗，請在「我的介紹」的「更多照片」重新上傳）`;}
    if(inv&&created){let ok=false;try{const j=await Store.inviteJoin(inv.code,created.id);ok=j.approved===true;if(ok){Store._cache.p=null;flash='加入成功！您的介紹已經公開，家長現在找得到您了。'+(flash.match(/（.*）$/)||[''])[0];}}catch(e){}invSet(null);}
    return {saved:true,message:flash,after:toDash};
  },'送出登記','',{demo:false,finger:true,consent:'6',values:{name:Auth.displayName(),...(ivd||{}),email:Auth.user.email||''}});
  setupHighlights($('#tutorForm'),null);
  setupRegPhotos($('#tutorForm'));
}
const TSTATUS={pending:'審核中',approved:'已通過',rejected:'未通過',suspended:'已停權'};
const startText=r=>r.start_asap?'盡快':(r.start_date||'');
const dateText=v=>String(v||'').slice(0,10);
// 指引框：藍框一句話＋箭頭，下面是橘色大按鈕（只放現在該按的那一顆）
// 要按的地方：框裡一個標題＋灰色說明，按鈕白底藍框（家長、老師同一種樣式）
// 會動的手指：指著要處理的卡片的「點開處理」（展開後由 CSS 隱藏），以及點開後希望他按的那一顆（家長「我的發布」、老師「我的接單」共用；圖形來自 Tabler Icons，MIT）
const FINGER='<span class="tapfinger" aria-hidden="true"><svg width="28" height="28" viewBox="0 0 24 24"><g fill="#fff"><path d="M8 13v-8.5a1.5 1.5 0 0 1 3 0v7.5"/><path d="M11 11.5v-2a1.5 1.5 0 0 1 3 0v2.5"/><path d="M14 10.5a1.5 1.5 0 0 1 3 0v1.5"/><path d="M17 11.5a1.5 1.5 0 0 1 3 0v4.5a6 6 0 0 1 -6 6h-2h.208a6 6 0 0 1 -5.012 -2.7l-.196 -.3c-.312 -.479 -1.407 -2.388 -3.286 -5.728a1.5 1.5 0 0 1 .536 -2.022a1.867 1.867 0 0 1 2.28 .28l1.47 1.47"/></g><g class="ray"><path d="M5 3l-1 -1"/><path d="M4 7h-1"/><path d="M14 3l1 -1"/><path d="M15 6h1"/></g></svg></span>';
const actBox=(title,note,btns,one)=>`<div class="selbanner st-todo bnrow actbox${one?' one':''}"><span class="acttx">${esc(title)}<small class="bnsub">${esc(note)}</small></span><span class="bnbtns">${btns}</span></div>`;
// 公開課程需求：只有已審核老師看得到；沒有任何家長聯絡資料
let boardN=null;
// 「我的接單」分頁數字＝步驟 1～3 要老師處理的筆數（條件要和 renderMyApps 的 grp／rank 1～3 一致）
const tNeedN=l=>l.filter(a=>a.request_status==='open'&&(a.unlocked_at?a.match_state!=='matched'&&!a.teacher_closed_at&&a.application_status!=='ended':a.selection_state==='selected')).length;
const setBoardCount=n=>{boardN=n;const el=$('#boardTabCount');if(!el)return;el.textContent=n;el.hidden=!n;el.setAttribute('aria-label',`${n} 筆可接的需求`);};
// 「公開的需求」框：老師端（找學生、我的接單）和家長端（我的發布、媒合成功）共用
const pubBox=a=>`<div class="pubbox"><div class="boxhd"><span><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="4" width="12" height="17" rx="2"/><path d="M9 4V3h6v1M9 10h6M9 14h6M9 18h4"/></svg>公開的需求</span>${(a.request_status||a.status||'open')==='open'?'<small>所有老師都看得到</small>':''}</div>
        <div class="kvtbl"><span>上課方式</span><b>${esc(a.mode)}</b><span>預算／上課頻率</span><b>${Number(a.budget)} 元／時｜${esc(a.frequency)}</b><span>期望開始</span><b>${esc(startText(a))}</b><span>公開說明</span><b class="pubtxt">${String(a.public_note||'').trim()?esc(a.public_note):'未填寫'}</b></div></div>`;
// 家長信用：只顯示事實（Google 登入、加入時間、成功媒合次數、其他老師的聯絡回饋），讓老師自己判斷
const caseNo=x=>x&&x.case_no?`<span class="caseno">${esc(x.case_no)}</span>`:'';   // 需求編號 YYMM-NNN
function credHTML(r){
  if(r.parent_since===undefined)return '';
  let mon=0;try{const a=new Date(r.parent_since),n=new Date();mon=(n.getFullYear()-a.getFullYear())*12+n.getMonth()-a.getMonth();}catch(e){}
  const ok=Number(r.parent_fb_ok)||0,bad=Number(r.parent_fb_bad)||0;
  const tags=['<span class="cred good">Google 驗證</span>',
    `<span class="cred">${mon>=1?`加入 ${mon} 個月`:'本月新加入'}</span>`];
  const mn=Number(r.parent_matched_n)||0;   // 這位家長媒合成功的次數
  if(mn)tags.push(`<span class="cred good">媒合成功 ${mn}</span>`);
  if(ok)tags.push(`<span class="cred good">聯絡順利 ${ok}</span>`);
  if(bad)tags.push(`<span class="cred bad">聯絡不上 ${bad}</span>`);
  const rn=Number(r.parent_rev_n)||0;   // 老師給這位家長的評分（容易聯絡／需求資料正確／溝通態度的平均，匿名）
  if(rn)tags.push(`<span class="cred star">聯絡評分 ${Number(r.parent_rev_avg).toFixed(1)}（${rn} 位）</span>`);
  const cn=Number(r.parent_class_n)||0;   // 老師上課後給這位家長的評分（四項平均，匿名）
  if(cn)tags.push(`<span class="cred star">上課評分 ${Number(r.parent_class_avg).toFixed(1)}（${cn} 位）</span>`);
  if(!mn&&!ok&&!bad&&!rn&&!cn)tags.push('<span class="cred">尚無老師評價</span>');
  return `<span class="credtags" aria-label="家長信用">${tags.join('')}</span>`;
}
let boardCache=null;   // 「找學生」清單快取：流程按鈕切換時不用重新讀取
async function renderBoard(t,seq,opt={}){
  const box=$('#tabBody');if(!box)return;
  if(t.status!=='approved'){box.innerHTML=`<div class="notice">只有通過審核的老師可以瀏覽需求並接單。您目前的審核狀態是「${esc(TSTATUS[t.status]||t.status)}」。</div>`;return;}
  const fetchList=async()=>{try{return await Store.listOpenRequests();}catch(e){return e;}};
  let list;
  if(opt.cached&&boardCache)list=boardCache;
  else{box.innerHTML=loadingHTML;list=await fetchList();if(Array.isArray(list))boardCache=list;}
  if(seq!==navSeq||!$('#tabBody'))return;
  if(list instanceof Error||!Array.isArray(list)){$('#tabBody').innerHTML=errorHTML(list);return;}
  $('#tabBody').innerHTML=`<p class="note">這裡是家長發布的需求。被家長選擇後，才能在「我的接單」解鎖取得家長的聯絡資料。</p>
    <p class="note" id="quotaLine" role="status" style="margin:8px 0 8px"></p>
    <form class="card mapfilter boardfilter" id="boardFilter" aria-label="篩選需求" novalidate>
      <fieldset class="distfs"><legend>想教哪一區？</legend><p class="mapsub">點一區，看那一區家長的需求</p><select name="district" class="${CONFIG.activeCity==='taipei'?'srhide':''}" aria-label="上課地區">${opts(DISTRICTS,'不限')}</select>${CONFIG.activeCity==='taipei'?distMapHTML('boardMap'):''}</fieldset>
      <fieldset class="frow"><legend>階段</legend><input type="hidden" name="level" value=""><div class="segbtns" id="bLevelBtns">${['不限'].concat(CONFIG.levels).map(v=>`<button type="button" class="segbtn" data-val="${v==='不限'?'':esc(v)}" aria-pressed="false">${esc(v)}</button>`).join('')}</div></fieldset>
      <fieldset class="frow"><legend>科目</legend><input type="hidden" name="core" value=""><div class="segbtns" id="bCoreBtns"></div><select name="subject" aria-label="其他科目">${otherOpts('','其他科目')}</select></fieldset>
      <label class="rememberchk"><input type="checkbox" name="remember"> 記住這次的選擇（下次進來自動套用）</label></form>
    <div id="boardNotice" role="alert"></div><p id="boardCount" role="status" aria-live="polite" style="margin:12px 0 4px"></p><div id="boardList"></div>`;
  let bSaved='';   // 上次存進資料庫的內容，沒變就不重寫
  {const f=$('#boardFilter');let sv=null;try{sv=await Store.getBoardFilter();}catch(e){}
    if(seq!==navSeq||!$('#boardFilter'))return;
    bSaved=sv?JSON.stringify(sv):'null';
    if(sv){f.elements.level.value=sv.level||'';f.elements.core.value=sv.core||'';syncOther(f.elements.level.value,f.elements.subject,'其他科目');f.elements.subject.value=sv.subject||'';f.elements.district.value=sv.district||'';f.elements.remember.checked=true;}
    const fire=()=>f.dispatchEvent(new Event('change',{bubbles:true}));
    $('#bLevelBtns').addEventListener('click',e=>{const b=e.target.closest('.segbtn');if(!b)return;f.elements.level.value=(b.dataset.val&&f.elements.level.value===b.dataset.val)?'':b.dataset.val;fire();});
    $('#bCoreBtns').addEventListener('click',e=>{const b=e.target.closest('.segbtn');if(!b)return;f.elements.core.value=f.elements.core.value===b.dataset.val?'':b.dataset.val;f.elements.subject.value='';fire();});
    f.elements.subject.addEventListener('change',()=>{if(f.elements.subject.value)f.elements.core.value='';});
    const bm=$('#boardMap');if(bm)bm.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;f.elements.district.value=b.dataset.val&&f.elements.district.value!==b.dataset.val?b.dataset.val:'';fire();});
  }
  const draw=()=>{
    const f=$('#boardFilter'),g=n=>f.elements[n].value;
    { // 按鈕狀態同步；高中時「數學」換成「數學A／數學B」；記住選擇
      const hs=g('level')==='高中';if(hs&&g('core')==='數')f.elements.core.value='';if(!hs&&/^數[AB]$/.test(g('core')))f.elements.core.value='';
      const cb=$('#bCoreBtns');if(cb.dataset.hs!==String(hs)){cb.dataset.hs=String(hs);cb.innerHTML=(hs?CORE_HS:CORE).map(([v,t])=>`<button type="button" class="segbtn" data-val="${v}" aria-pressed="false">${t}</button>`).join('');}
      syncOther(g('level'),f.elements.subject,'其他科目');
      $$('#bLevelBtns .segbtn').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.val===g('level'))));
      $$('#bCoreBtns .segbtn').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.val===g('core'))));
      $$('#boardMap button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.val===g('district'))));
      f.elements.subject.classList.toggle('on',!!g('subject'));
      {const v=f.elements.remember.checked?{level:g('level'),core:g('core'),subject:g('subject'),district:g('district')}:null,j=JSON.stringify(v);
        if(j!==bSaved){bSaved=j;Store.setBoardFilter(v).catch(()=>{});}}
    }
    const base=list.filter(r=>(!g('level')||r.level===g('level'))&&(!g('subject')||r.subject===g('subject'))&&(!g('core')||coreMatch(g('core'),subjLabel(r.subject))));
    $$('#boardMap button').forEach(b=>{const n=base.filter(r=>(boardShowApplied||!r.applied)&&(!b.dataset.val||r.district===b.dataset.val)).length;const c=$('.dc',b);if(c)c.textContent=`${n} 筆`;b.classList.toggle('z',!n);});   // 每區顯示符合條件的需求數
    const all=base.filter(r=>!g('district')||r.district===g('district'));
    const nApplied=all.filter(r=>r.applied).length;
    setBoardCount(list.filter(r=>!r.applied).length);   // 接單或取消後，分頁上的數字跟著更新
    const rows=boardShowApplied?all:all.filter(r=>!r.applied);   // 預設隱藏已接單（已接的到「我的接單」看）
    $('#boardCount').innerHTML=`共 ${rows.length} 筆${boardShowApplied?'':'可接的'}需求${nApplied?`<label class="showapplied"><input type="checkbox" id="showApplied"${boardShowApplied?' checked':''}> 顯示已接單（${nApplied}）</label>`:''}`;
    if($('#showApplied'))$('#showApplied').onchange=e=>{boardShowApplied=e.target.checked;draw();};
    $('#boardList').innerHTML=rows.length?rows.map(r=>{   // 精簡列：跟「我的接單」同一種樣式，細節收在「詳細內容」
      const info=`${r.level}／${subjLabel(r.subject)}｜${r.district}｜預算 ${Number(r.budget)} 元／時`;
      const btn=r.applied?'<span class="appliedtag">✓ 已接單</span>':'<button class="btn cta sm" type="button" data-act="apply">我要接單</button>';   // 已接單：右邊只顯示狀態，取消接單收進「詳細內容」，避免兩種按鈕混在一起
      return `<div class="unlrow todorow" data-rid="${r.id}" data-info="${esc(info)}"><div class="todotop"><div class="todoinfo">
        <span class="unlmain">${caseNo(r)}<strong>${esc(r.level)}／${esc(subjLabel(r.subject))}</strong>｜${esc(r.district)}</span>
        <span class="unlsub">已接單 ${Number(r.application_count)}／${Number(r.max_teachers)} 位｜發布於 ${esc(dateText(r.created_at))}</span>${credHTML(r)}</div><div class="todoright"><b class="feeinline">${Number(r.budget)} 元／時</b>${btn}</div></div>
        <details><summary class="todomore" aria-label="展開或收合詳細內容"></summary>
        ${pubBox(r)}${r.applied?'<p style="margin:8px 0 0"><button class="linkbtn" type="button" data-act="withdraw">取消接單</button><small class="note">（本週次數不退還）</small></p>':''}</details>
        <div class="rmsg" role="status"></div></div>`;}).join(''):(all.length?'<div class="card empty"><h3>沒有其他可接的需求</h3><p>符合條件的需求您都接過了，可以到「我的接單」查看進度，或勾選「顯示已接單」。</p></div>':list.length?'<div class="card empty"><h3>找不到符合條件的需求</h3><p>請放寬階段、科目或地區條件。</p></div>':'<div class="card empty"><h3>目前沒有開放中的需求</h3><p>有新的需求時會顯示在這裡。</p></div>');
    $$('#boardList [data-act]').forEach(b=>{b.onclick=async()=>{
      const card=b.closest('[data-rid]'),id=Number(card.dataset.rid),msg=$('.rmsg',card),apply=b.dataset.act==='apply';
      if(!apply&&!await askConfirm('確定要取消對這筆需求的接單意願嗎？\n\n取消後，本週已使用的表達意願次數不會退還。',{title:'取消接單',ok:'確定取消接單',cancel:'返回'}))return;
      if(apply){
        b.disabled=true;let q=null;try{q=await Store.myApplyQuota();}catch(e){}
        b.disabled=false;if(q)showQuota(q);
        if(q&&q.remaining<=0){msg.innerHTML=`<p class="err">本週表達意願次數已用完（每週 ${q.limit} 次），下週一會重新計算。</p>`;return;}
        const info=card.dataset.info||'';
        if(!await askConfirm(`${info}\n\n按「我要接單」只是向家長表達意願，家長會在自己的頁面看到您的介紹。表達意願即表示您接受家長的預算。\n\n${q?`本週剩餘表達意願次數：${q.remaining}／${q.limit} 次\n確認後會扣 1 次，之後取消接單也不會退還。`:'目前無法讀取本週剩餘次數。'}`,{title:'確定要接這筆需求嗎？',ok:'確定送出'}))return;
      }
      b.disabled=true;
      try{await (apply?Store.applyToRequest(id):Store.withdrawApplication(id));}
      catch(e){b.disabled=false;msg.innerHTML=`<p class="err">${esc(friendlyWriteError(e))}</p>`;
        if(/ERR_CLOSED|ERR_NOT_FOUND|ERR_FULL/.test((e&&e.message)||'')){const nl=await fetchList();if(Array.isArray(nl)&&$('#boardList')){list=nl;draw();$('#boardNotice').innerHTML=`<p class="err">${esc(friendlyWriteError(e))}（清單已更新）</p>`;}}return;}
      const nl=await fetchList();
      if(seq!==navSeq||!$('#boardList'))return;
      if(Array.isArray(nl)){list=nl;boardCache=nl;}
      if($('#stepTabs'))renderMyApps(t,seq,{stepsOnly:true});   // 接單／取消後更新上方流程的數字與快取
      draw();
      let left='';if(apply){try{const q=await Store.myApplyQuota();showQuota(q);left=`本週剩餘 ${q.remaining} 次。`;}catch(e){}}
      const okMsg=`<p class="ok">${apply?'已向家長表達接單意願，可以到「我的接單」查看進度。'+left:'已取消接單（本週次數不退還）。'}</p>`;
      const again=$(`#boardList [data-rid="${id}"] .rmsg`);if(again)again.innerHTML=okMsg;else $('#boardNotice').innerHTML=okMsg;   // 接單後該筆會被隱藏，訊息改顯示在清單上方
    };});
  };
  const showQuota=q=>{const el=$('#quotaLine');if(el)el.innerHTML=`本週剩餘表達意願次數：<strong>${q.remaining}／${q.limit}</strong> 次（每週一重新計算，取消接單不退還）`;};
  Store.myApplyQuota().then(showQuota).catch(()=>{});
  $('#boardFilter').addEventListener('change',draw);$('#boardFilter').addEventListener('submit',e=>e.preventDefault());
  draw();
}
let lastAppMsg=null,appTab=null,boardShowApplied=false,appTabKeep=false;   // appTabKeep：從流程按鈕切換時保留選的分頁
const timeText=v=>{try{return new Date(v).toLocaleString('zh-TW',{timeZone:'Asia/Taipei',hour12:false});}catch(e){return String(v||'').slice(0,16);}};
const ntd=n=>'NT$'+Number(n);
let appCache=null,myAppsFoldOpen=false,myAppsMatchTab=false;   // myAppsMatchTab：目前在「媒合成功」頁籤
const T_STEP_NO=true;   // 老師狀態標籤前顯示流程編號 1~6（2026-12-26 決定：正式保留，不要拿掉）
const tno=(k,txt)=>(T_STEP_NO?k+'．':'')+txt;
const svgI=d=>`<svg class="sti" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const IC_PHONE_OFF=svgI('<path d="M3 21L21 3"/><path d="M5.8 14.2A16 16 0 0 1 3 6a2 2 0 0 1 2-2h4l2 5-2.5 1.5c.1.2.2.4.3.6m1.8 2.3a11 11 0 0 0 2.9 2.1l1.5-2.5 5 2v4a2 2 0 0 1-2 2 16 16 0 0 1-10.3-4.7"/>'),
  IC_HAND_OFF=svgI('<path d="M8 13V8.5a1.5 1.5 0 0 1 3 0V11"/><path d="M11 9.5V8a1.5 1.5 0 0 1 3 0v2"/><path d="M14 10.5a1.5 1.5 0 0 1 3 0V12"/><path d="M17 11.5a1.5 1.5 0 0 1 3 0V16a6 6 0 0 1-6 6h-2a6 6 0 0 1-5-2.7l-.2-.3c-.3-.5-1.4-2.4-3.3-5.7a1.5 1.5 0 0 1 .5-2 1.9 1.9 0 0 1 2.3.3L8 13"/><path d="M3 3l18 18"/>'),
  IC_BAN=svgI('<circle cx="12" cy="12" r="9"/><path d="M5.7 5.7l12.6 12.6"/>'),
  IC_USER_X=svgI('<circle cx="9" cy="7" r="4"/><path d="M3 21v-2a4 4 0 0 1 4-4h4"/><path d="M17 17l4 4m0-4l-4 4"/>'),
  IC_STAR=svgI('<path d="M12 17.8l-6.2 3.2 1.2-6.9-5-4.8 6.9-1L12 2l3.1 6.3 6.9 1-5 4.8 1.2 6.9z"/>'),
  IC_PHONE_CHECK=svgI('<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5l1.5-2.5 5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/><path d="M15 6l2 2 4-4"/>'),
  IC_BELL=svgI('<path d="M10 5a2 2 0 1 1 4 0 7 7 0 0 1 4 6v3a4 4 0 0 0 2 3H4a4 4 0 0 0 2-3v-3a7 7 0 0 1 4-6"/><path d="M9 17v1a3 3 0 0 0 6 0v-1"/>');
const IC_ALERT=svgI('<path d="M12 9v4"/><path d="M10.4 3.9L2.2 17.6a1.9 1.9 0 0 0 1.6 2.9h16.4a1.9 1.9 0 0 0 1.6-2.9L13.6 3.9a1.9 1.9 0 0 0-3.2 0z"/><path d="M12 16h.01"/>'),
  IC_LOCK=svgI('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'),
  IC_EYE_OFF=svgI('<path d="M3 3l18 18"/><path d="M10.6 10.6a2 2 0 0 0 2.8 2.8"/><path d="M9.4 5.4A9.6 9.6 0 0 1 12 5c4 0 7.3 2.3 9.5 7a13 13 0 0 1-2.2 3.3m-2.7 1.9A9.5 9.5 0 0 1 12 19c-4 0-7.3-2.3-9.5-7a13 13 0 0 1 3.9-4.9"/>'),
  IC_CLIP=svgI('<rect x="6" y="4" width="12" height="17" rx="2"/><path d="M9 4V3h6v1M9 10h6M9 14h6M9 18h4"/>');
const IC_CLOCK=svgI('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/>'),IC_CHECK=svgI('<circle cx="12" cy="12" r="9"/><path d="M8.5 12.5l2.5 2.5 4.5-5"/>');   // 等家長＝時鐘、已評價＝圓圈勾（灰色）  // 我的接單資料快取：切換小分頁時不重新讀資料庫
async function renderMyApps(t,seq,opt={}){
  const box=$('#tabBody');if(!box)return;
  let list,fee=null,unl=[],unlErr=false,pend=[],myCls=[];
  if(opt.cached&&appCache){({list,fee,unl,unlErr,pend,myCls}=appCache);myCls=myCls||[];}
  else{
  if(!opt.list&&!opt.stepsOnly)box.innerHTML=loadingHTML;
  try{list=opt.list||await Store.listMyApplications();}catch(e){if(seq===navSeq&&$('#tabBody'))$('#tabBody').innerHTML=errorHTML(e);return;}
  if(seq!==navSeq||!$('#tabBody'))return;
  // 費用與「我已解鎖的聯絡資料」另外載入；失敗只影響解鎖區塊，不影響接單清單
  const needFee=true;   // 流程圖 C 也要顯示解鎖費
  const needUnl=list.some(a=>a.unlocked_at);
  try{await loadCfg();}catch(e){}   // 提醒天數；讀不到就先不提醒
  if(needFee||needUnl){if(opt.list&&!opt.stepsOnly)box.innerHTML=loadingHTML;try{[fee,unl]=await Promise.all([needFee?Store.getUnlockFee():null,needUnl?Store.listMyUnlocks():[]]);}catch(e){unlErr=true;}}
  // 老師端舊的「解鎖滿 7 天待評價」提醒已拿掉：媒合成功才評價，提醒在「媒合成功」頁籤
  if(list.some(a=>a.match_state==='matched')){try{myCls=await Store.myClassReviews();}catch(e){}}   // 上課後評價家長
  if(seq!==navSeq||!$('#tabBody'))return;
  appCache={list,fee,unl,unlErr,pend,myCls};
  }
    if(!list.length&&!opt.stepsOnly){$('#tabBody').innerHTML=tFlowHTML(0,null)+'<div class="card empty"><h3>您還沒有接過單</h3><p>到「找學生」看看有沒有適合的需求。</p><a class="btn cta" href="#dashboard/requests">瀏覽需求'+FINGER+'</a></div>';return;}
  const unlMap={};unl.forEach(u=>{unlMap[u.request_id]=u;});
  const RS={open:['開放中','approved'],closed:['已關閉','suspended'],hidden:['已下架','rejected']};
  const selBanner=a=>({
    other_selected:'<p class="notice" style="margin:6px 0">家長已選擇其他老師</p>',
    cancelled:'<p class="notice" style="margin:6px 0">家長已取消選擇</p>'}[a.selection_state]||'');
  const unlockHTML=a=>{
    if(a.unlocked_at){
      const u=unlMap[a.request_id];
      const gone=a.selection_state==='cancelled'||a.selection_state==='other_selected';
      const contact=u?`<div class="contactbox"><strong>家長聯絡資料</strong>
        <p style="margin:4px 0 0">姓名：${esc(u.parent_name)}</p><p style="margin:2px 0 0">電話：${esc(u.phone)}</p><p style="margin:2px 0 0">Email：${esc(u.email)}</p>
        ${u.line_id?`<p style="margin:2px 0 0">LINE ID：${esc(u.line_id)}</p>`:''}${u.parent_note?`<p style="margin:2px 0 0">私人說明：${esc(u.parent_note)}</p>`:''}
        <p class="note" style="margin:6px 0 0">資料使用提醒：這些聯絡資料僅限用於與這筆需求相關的聯絡，請勿轉傳、公開或用於其他用途。</p></div>`
        :`<p class="notice" style="margin:6px 0">${unlErr?'聯絡資料暫時無法載入，請重新整理頁面。':'聯絡資料目前無法顯示（需求可能已被管理者下架）。'}</p>`;
      return `<div class="ok selbanner" role="status">已成功解鎖</div>
        <p class="note" style="margin:2px 0 0">解鎖時間：${esc(timeText(a.unlocked_at))}｜解鎖費用：${esc(ntd(a.unlock_fee))}</p>
        ${gone?'<p class="note" style="margin:2px 0 0">家長之後已取消選擇或重選其他老師；您在解鎖時取得的聯絡資料授權仍保留，但請先確認家長仍有意願再聯絡。</p>':''}${contact}`;
    }
    if(a.selection_state==='selected'&&a.request_status==='open'){
      const btn=fee?`<p style="margin:4px 0">解鎖費用：<strong>${esc(ntd(fee.fee))}</strong></p><button class="btn cta" type="button" data-act="unlock" data-fee="${Number(fee.fee)}" data-budget="${Number(a.budget)}">解鎖家長聯絡資料</button>`
        :'<p class="notice" style="margin:6px 0">目前無法取得解鎖費用，請重新整理頁面。</p>';
      return `<div class="ok selbanner" role="status">家長已選擇您</div><p class="note" style="margin:4px 0 6px">目前尚未正式成立家教合作。解鎖後才能取得家長的聯絡資料。</p>${btn}`;
    }
    return selBanner(a);
  };
  // 分組：待解鎖｜已解鎖｜等待家長｜已結束
  const grp=a=>{
    if(a.unlocked_at&&a.match_state==='matched')return 'match';   // 家長和老師都確認 → 媒合成功
    if(a.unlocked_at)return (a.teacher_closed_at||a.request_status!=='open'||a.application_status==='ended')?'done':'unl';   // ended＝家長表示沒談好   // 已解鎖：老師按結束，或家長關閉／被下架 → 已結束（聯絡資料仍可看）
    if(a.selection_state==='selected'&&a.request_status==='open')return 'todo';
    if(a.application_status==='active'&&a.request_status==='open')return 'wait';   // 家長取消或重選他人時，意願仍有效，家長還能再選回來 → 仍算等待家長
    return 'done';
  };
  const G=[['wait','等家長'],['todo','解鎖資料'],['unl','聯絡家長'],['match','成功'],['done','已結束']];   // 依流程順序；「已結束」前有分隔線
  const by={todo:[],unl:[],wait:[],match:[],done:[]};list.forEach(a=>by[grp(a)].push(a));
  by.todo.sort((x,y)=>(y.source==='parent_invite')-(x.source==='parent_invite'));
  by.unl.sort((x,y)=>String(y.unlocked_at).localeCompare(String(x.unlocked_at)));   // 已解鎖：最新解鎖的在上面，解鎖越久越下面（與上方提醒一致）
  if(lastAppMsg){const hit=list.find(a=>Number(a.request_id)===Number(lastAppMsg.id));if(hit)appTab=grp(hit);}
  if(opt.fresh&&!opt.stepsOnly&&!lastAppMsg){   // 進入「我的接單」：有要解鎖的就先顯示「解鎖資料」，沒有就顯示「等家長」
    appTab=by.todo.length?'todo':'wait';
  }
  if(!appTab||!by[appTab])appTab=(G.find(([k])=>by[k].length)||G[0])[0];
  const lineUrl=id=>'https://line.me/ti/p/~'+encodeURIComponent(String(id).trim());
  const telUrl=p=>'tel:'+String(p).replace(/[^\d+]/g,'');
  // 待解鎖：科目地區 → 來源 → 解鎖 → 需求細節
  // 家長信用（聯絡不上、評分…）收在展開裡，卡片才不會太大；開始收費時，要考慮放進「解鎖」確認視窗，讓老師付費前看得到
  const todoCard=a=>{
    const btn=fee?`<button class="btn cta" type="button" data-act="unlock" data-fee="${Number(fee.fee)}" data-budget="${Number(a.budget)}">解鎖 ${esc(ntd(fee.fee))}${FINGER}</button>`:'<span class="note">費用載入失敗</span>';
    return `<details class="unlrow" data-rid="${Number(a.request_id)}"><summary><span class="unlmain">${caseNo(a)}<strong>${esc(a.level)}／${esc(subjLabel(a.subject))}</strong>｜${esc(a.district)}</span><b class="feeinline">${Number(a.budget)} 元／時</b><span class="unlsub"><span class="badge pending lblong">${tno(1,a.source==='parent_invite'?'家長邀請您，請解鎖取得聯絡資料':'家長已選擇您，請解鎖取得聯絡資料')}</span></span></summary>
      ${fee?actBox('',(Number(fee.fee)>0?'付費':'')+'解鎖後，就能看到家長的聯絡資料。',btn,true):btn}
      ${credHTML(a)}
      <p class="note" style="margin:4px 0 0">${a.source==='parent_invite'?'家長主動邀請':'接單於 '+esc(dateText(a.applied_at))}${a.selected_at?'｜'+(a.source==='parent_invite'?'家長邀請於 ':'家長選擇於 ')+esc(dateText(a.selected_at)):''}</p>
      ${pubBox(a)}
      <p class="note" style="margin:8px 0 0">尚未正式成立家教合作，解鎖後才能取得家長的聯絡資料。<br>解鎖後不保證媒合成功，能不能談成由您和家長決定。</p>
      ${a.application_status==='active'?`<div class="row" style="margin-top:6px"><button class="btn ghost sm" type="button" data-act="withdraw">${a.source==='parent_invite'?'婉拒邀請':'取消接單'}</button></div>`:''}
      <div class="rmsg" role="status"></div></details>`;};
  // 已解鎖：精簡一列，點開才看到聯絡資料
  // 評價學生只在「媒合成功」或「已結束」後才出現；還在「聯絡家長」階段不顯示待評價
  const revOK=x=>{const a=list.find(y=>Number(y.request_id)===Number(x.request_id));return a&&['match','done'].includes(grp(a));};
  pend=(pend||[]).filter(revOK);
  const pendMap={};pend.forEach(x=>{pendMap[x.request_id]=x;});
  const tsrHTML=a=>pendMap[a.request_id]
    ?`<div class="tsrbox"><button class="btn cta sm" type="button" data-tsr="open">評價這位學生</button><div class="tsrform"></div></div>`
    :'<p class="note" style="margin:6px 0 0">✓ 您已評價過這位學生。</p>';
  // 右欄「其他」：評價學生、結束這筆／移回已解鎖
  const actOther=a=>{
    const rv=pendMap[a.request_id]?'<button class="btn cta sm" type="button" data-tsr="open">評價學生</button>':'<span class="actdone">✓ 已評價學生</span>';
    const cl=!a.unlocked_at||a.request_status!=='open'?'':'';   // 「結束這筆」已取消（與家長確認後的「未媒合」重複）；已結束的需求仍可「移回聯絡家長」
    return cl;};   // 暫時拿掉「評價學生」與「聯絡結果」按鈕（使用者還在考慮）
  // 家長再次邀請曾經解鎖過的老師：不用重新解鎖，直接回到「聯絡家長」
  const reinv=a=>a.source==='parent_invite'&&!!a.unlocked_at&&!!a.selected_at&&!a.match_state&&new Date(a.selected_at)>new Date(a.unlocked_at);
  const clsMap={};(myCls||[]).forEach(v=>{clsMap[v.request_id]=v;});
  const unlRow=a=>{
    const cv=a.match_state==='matched'?clsMap[a.request_id]:null,cavg=cv?((Number(cv.score_attitude)+Number(cv.score_cooperation)+Number(cv.score_punctual)+Number(cv.score_comm))/4).toFixed(1):'';
    const u=unlMap[a.request_id],gone=a.selection_state==='cancelled'||a.selection_state==='other_selected';
    const who=u&&u.parent_name?esc(u.parent_name):'家長';
    const body=u?`<div class="contactbox" style="margin-top:6px">
        <div class="boxhd"><span><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-2"/></svg>${Number(a.unlock_fee)>0?'付費':'已'}取得的聯絡資料</span><small>解鎖費用 ${esc(ntd(a.unlock_fee))}</small></div>
        ${u.contact_updated_at?`<div class="ctupd"><b>家長已更新聯絡資料（${esc(emTime(u.contact_updated_at))}）</b>請用下面新的資料聯絡</div>`:''}
        <div class="ctrow"><span>電話</span><a href="${esc(telUrl(u.phone))}">${esc(u.phone)}${(!a.match_state||a.match_state==='rejected')&&a.request_status==='open'&&!a.teacher_closed_at&&a.application_status!=='ended'?FINGER:''}</a></div>
        <div class="ctrow"><span>LINE</span>${u.line_id?`<a href="${esc(lineUrl(u.line_id))}" target="_blank" rel="noopener">${esc(u.line_id)}</a>`:'<span class="ctnote">未填寫</span>'}</div>
        <div class="ctrow"><span>Email</span><a href="mailto:${esc(u.email)}">${esc(u.email)}</a></div>
        <div class="ctrow"><span>私人說明</span><span class="ctnote">${esc(String(u.parent_note||'').trim()||'未填寫')}</span></div></div>`
      :`<p class="notice" style="margin:6px 0">${unlErr?'聯絡資料暫時無法載入，請重新整理頁面。':'聯絡資料目前無法顯示（需求可能已被管理者下架）。'}</p>`;
    return `<details class="unlrow" data-rid="${Number(a.request_id)}"><summary><span class="unlmain">${caseNo(a)}<strong>${esc(a.level)}／${esc(subjLabel(a.subject))}</strong>｜${esc(a.district)}</span><b class="feeinline">${Number(a.budget)} 元／時</b><span class="unlsub">${appTab==='done'?`${!endBadge(a)?`<span class="endtag unl">曾解鎖</span>${esc(unlEndWhy(a))}`:''}${endBadge(a)?`<span class="badge unreach">${endIcon(a)}${esc(endBadge(a))}</span>`:''}${pendMap[a.request_id]&&!endBadge(a)?'｜<span class="badge pending">待評價</span>':''}`
      :a.match_state==='matched'?`${cv?`<span class="badge approved">${IC_CHECK}媒合成功｜已評價 ★${cavg}</span>`:`<span class="badge urgent">${tno(4,'★ 媒合成功，請評價家長')}</span>`}`
      :a.match_state==='parent_confirmed'?`<span class="badge urgent">${tno(3,'★ 請確認是否媒合成功')}</span>`
      :a.request_status==='open'&&!a.teacher_closed_at?`<span class="badge pending">${tno(2,reinv(a)?'家長再次邀請您':'請聯絡家長洽談上課')}</span>`:''}${u&&u.contact_updated_at&&Date.now()-new Date(u.contact_updated_at)<7*864e5?' <span class="badge urgent">聯絡資料已更新</span>':''}${gone?' <span class="badge info">家長已取消選擇或重選</span>':''}<span class="pname">｜<strong>${who}</strong></span></span></summary>
      ${a.match_state==='matched'?(cv?`<div class="selbanner st-done" style="margin-top:6px">已評價這位家長・謝謝您</div><div class="myrev"><span class="muted">您的評價（${esc(dateText(cv.created_at))}）：</span>學習態度 ★${Number(cv.score_attitude)}｜配合程度 ★${Number(cv.score_cooperation)}｜準時程度 ★${Number(cv.score_punctual)}｜溝通情況 ★${Number(cv.score_comm)}</div>`:`<div class="selbanner st-todo bnrow" style="margin-top:6px"><span>上課還順利嗎？給家長幾顆星？</span><button class="btn sm okbtn" type="button" data-act="trate">${IC_STAR}給幾顆星${FINGER}</button></div>`):''}
      ${a.match_state==='parent_confirmed'?actBox('準備開課囉！請完成最後確認！','家長已同意上課，請按下「媒合成功」，完成本次媒合！',`<button class="btn cta" type="button" data-act="maccept">媒合成功${FINGER}</button><button class="btn ghost sm" type="button" data-act="mreject">不同意媒合</button>`):''}
      ${(!a.match_state||a.match_state==='rejected')&&a.request_status==='open'&&!a.teacher_closed_at&&a.application_status!=='ended'?'<div class="selbanner st-todo bnrow actbox"><span class="acttx">請聯絡家長，並請家長按「已談好，確認上課」<small class="bnsub">家長按下後，換您按「媒合成功」，就完成媒合。成功媒合的次數會顯示在您的介紹，給其他家長參考。</small></span><span class="bnbtns"><button class="btn ghost sm" type="button" data-act="close">沒談好或聯絡不上，取消媒合</button></span></div>':''}
      <p class="note" style="margin:6px 0 0">解鎖於 ${esc(dateText(a.unlocked_at))}${a.matched_at&&a.match_state==='matched'?'｜媒合於 '+esc(dateText(a.matched_at)):''}</p>
      <div class="ctwrap">${body}${actOther(a)?`<div class="actcol">${actOther(a)}</div>`:''}</div>
      ${pubBox(a)}
      ${gone?'<p class="note" style="margin:6px 0 0">您解鎖時取得的聯絡資料授權仍保留，但請先確認家長仍有意願再聯絡。</p>':''}
      <p class="note" style="margin:8px 0 0">聯絡資料僅限這筆需求使用，禁止轉傳、公開或用於其他用途。您的評價會匿名統計給其他老師參考。</p>
      <p class="rplink"><button type="button" data-report="t2p" data-id="${Number(a.request_id)}" data-who="${esc(`需求：${a.case_no||''} ${a.level}／${subjLabel(a.subject)}｜${a.district}`)}">檢舉這位家長</button></p>
      ${pendMap[a.request_id]?'<div class="tsrform"></div>':''}
      <div class="rmsg" role="status"></div></details>`;};
  // 等待家長／已結束：同樣用可展開的精簡列
  const endWhy=a=>a.request_status==='matched'&&a.match_state!=='matched'?'家長已找到老師':a.end_reason==='parent_declined'?'家長已婉拒':a.end_reason==='invite_cancelled'?'家長已取消邀請':a.application_status==='ended'?'家長表示沒談好':a.application_status!=='active'?(a.source==='parent_invite'?'您已婉拒邀請':'您已取消接單'):a.selection_state==='other_selected'?'家長已選擇其他老師':a.selection_state==='cancelled'?'家長已取消選擇':a.request_status==='hidden'?'需求已被下架':a.request_status==='closed'?'需求已關閉':'已結束';
  const fbCtl=a=>{const f=a.contact_feedback||'',b=(v,txt)=>`<button class="btn ghost sm fbbtn${f===v?' on':''}" type="button" data-fb="${v}" aria-pressed="${f===v}">${txt}</button>`;
    return `<div class="fbbox"><span class="fblabel">聯絡結果</span>${b('ok','👍 聯絡順利')}${b('unreachable','👎 聯絡不上')}</div>`;};
  const unreach=a=>!!a.teacher_closed_at&&a.contact_feedback==='unreachable';
  // 已結束的標籤（跟「聯絡不上」同格式）：不同意媒合／有聯絡上而結束
  const endBadge=a=>!a.teacher_closed_at?'':a.match_state==='rejected'?'您不同意媒合':a.contact_feedback==='unreachable'?'聯絡不上家長，您已取消媒合':a.contact_feedback==='ok'?'有聯絡上，您已取消媒合':'';
  const endIcon=a=>!a.teacher_closed_at?'':a.match_state==='rejected'?IC_BAN:a.contact_feedback==='unreachable'?IC_PHONE_OFF:a.contact_feedback==='ok'?IC_HAND_OFF:'';   // 老師結束時回報「聯絡不上」
  const unlEndWhy=a=>a.end_reason==='parent_declined'?'家長已婉拒':a.match_state==='rejected'&&a.teacher_closed_at?'您不同意媒合':a.teacher_closed_at?'您已取消媒合':a.application_status==='ended'?'家長表示沒談好':a.request_status==='hidden'?'需求已被下架':a.request_status==='closed'?'需求已關閉':'已結束';
  const closeCtl=a=>!a.unlocked_at||a.request_status!=='open'?''
    :a.teacher_closed_at?''
    :'<div class="row" style="margin-top:8px"><button class="btn ghost sm" type="button" data-act="close">取消媒合</button></div><p class="note" style="margin:4px 0 0">談完或確定不合作時按「取消媒合」，聯絡資料仍可在「已結束」查看。</p>';
  const smallRow=a=>{
    const wait=appTab==='wait',active=a.application_status==='active';
    return `<details class="unlrow" data-rid="${Number(a.request_id)}"><summary><span class="unlmain">${caseNo(a)}<strong>${esc(a.level)}／${esc(subjLabel(a.subject))}</strong>｜${esc(a.district)}</span><b class="feeinline">${Number(a.budget)} 元／時</b><span class="unlsub">${wait&&active&&!['cancelled','other_selected'].includes(a.selection_state)?'<span class="badge waitp">'+IC_CLOCK+'等家長選擇</span>':''}${wait&&active&&a.selection_state==='cancelled'?'<span class="badge waitp">'+IC_USER_X+'家長曾選擇您後取消</span>':''}${wait&&active&&a.selection_state==='other_selected'?'<span class="badge waitp">'+IC_CLOCK+'家長先選了其他老師，您仍在候補</span>':''}${wait?'':endWhy(a)==='家長已取消選擇'?'<span class="badge unreach">'+IC_USER_X+'家長已取消選擇</span>':`<span class="endtag">未媒合</span><span class="warn">${esc(endWhy(a))}</span>`}</span></summary>
      ${wait&&active?credHTML(a):''}
      <p class="note" style="margin:6px 0 0">${a.source==='parent_invite'?'家長邀請於':'接單於'} ${esc(dateText(a.applied_at))}</p>
      ${pubBox(a)}
      ${wait&&active?'<div class="row" style="margin-top:8px"><button class="btn ghost sm" type="button" data-act="withdraw">取消接單</button></div>':''}
      <div class="rmsg" role="status"></div></details>`;};
  const hint={match:'媒合成功的需求。聯絡資料仍可查看，也可以評價學生。',todo:'家長已選擇您，按「解鎖」取得家長聯絡資料。',unl:'點一下需求即可看到家長聯絡資料；電話、LINE、Email 可直接點開聯絡。',wait:'您已表達接單意願，正在等家長選擇。點一下需求可看詳細內容或取消接單。',done:'結束的需求都在這裡。下一個學生正在「找學生」等您！'};
  const empty={match:'目前還沒有媒合成功的需求。',todo:'目前沒有要解鎖聯絡資料的需求。',unl:'您還沒有解鎖過需求。',wait:'目前沒有等待中的需求。',done:'目前沒有已結束的需求。'};
  // 版本 4：不分步驟按鈕，全部放同一個清單（跟家長「我的發布」一樣）。依步驟排序，同步驟需求編號小的在上；已結束收在最下面
  const rank=a=>{const g=grp(a);if(g==='todo')return 1;if(g==='unl')return a.match_state==='parent_confirmed'?3:2;if(g==='match')return clsMap[a.request_id]?6:4;if(g==='wait')return 5;return 9;};
  const ordered=list.slice().sort((x,y)=>rank(x)-rank(y)||String(x.case_no||'').localeCompare(String(y.case_no||''))||Number(x.request_id)-Number(y.request_id));
  const rowOf=a=>{const g=grp(a);appTab=g;const h=g==='todo'?todoCard(a):g==='unl'||g==='match'?unlRow(a):g==='done'&&a.unlocked_at?unlRow(a):smallRow(a);return rank(a)<=4?h.replace('class="unlrow','class="unlrow act').replace('</summary>',FINGER+'</summary>'):h;};   // 橘色（要老師處理）的卡片加 act：展開字樣為「點開處理」
  // 「媒合成功」頁籤只放媒合成功的需求；「我的接單」放其他（進行中＋已結束）
  const isM=a=>grp(a)==='match',nM=ordered.filter(a=>rank(a)===4).length;
  {const c=$('#tMatchN');if(c){c.textContent=nM;c.hidden=!nM;}}
  {const c=$('#tNeedN'),n=tNeedN(list);if(c){c.textContent=n;c.hidden=!n;c.setAttribute('aria-label',`${n} 筆需要您處理`);}}
  const view=myAppsMatchTab?ordered.filter(isM):ordered.filter(a=>!isM(a));
  const act=view.filter(a=>rank(a)<9),ended=view.filter(a=>rank(a)>=9);
  const foldOpen=myAppsFoldOpen||(lastAppMsg&&ended.some(a=>Number(a.request_id)===Number(lastAppMsg.id)));
  if(boardN!==null)setBoardCount(boardN);
  if(opt.stepsOnly)return;
  const tDone=list.some(a=>a.match_state==='matched')?4:list.some(a=>a.unlocked_at)?3:list.some(a=>a.selection_state==='selected'||a.unlocked_at)?2:list.length?1:0;
  if(myAppsMatchTab){$('#tabBody').innerHTML=`<p class="note">已經媒合成功的學生。可以在這裡查看家長的聯絡資料；上課後記得給家長評價。</p>${act.length?act.map(rowOf).join(''):'<div class="card empty"><p>目前還沒有媒合成功的需求。</p></div>'}`;}
  else $('#tabBody').innerHTML=`${tFlowHTML(tDone,fee)}<p class="reqlegend"><span class="reqst or">請您處理</span><span class="reqst bl">等家長回覆</span><span class="reqst gy">已完成</span></p>${act.map(rowOf).join('')}${ended.length?`<details class="endfold"${foldOpen?' open':''}><summary>已結束的需求（${ended.length}）</summary>${ended.map(rowOf).join('')}</details>`:''}`;
  {const f=$('#tabBody details.endfold');if(f)f.addEventListener('toggle',()=>{myAppsFoldOpen=f.open;});}
  if(lastAppMsg){const d=$(`#tabBody details[data-rid="${lastAppMsg.id}"]`);if(d)d.open=true;const c=$(`#tabBody [data-rid="${lastAppMsg.id}"] .rmsg`);if(c)c.innerHTML=lastAppMsg.html;lastAppMsg=null;}
  $$('#tabBody [data-tsr]').forEach(b=>{b.onclick=()=>{
    const card=b.closest('[data-rid]'),id=Number(card.dataset.rid),a=list.find(x=>Number(x.request_id)===id);if(!a)return;
    $$('#tabBody .tsrform').forEach(x=>{x.innerHTML='';});$$('#tabBody [data-tsr]').forEach(x=>{x.hidden=false;});
    b.hidden=true;
    const box=$('.tsrform',card);box.innerHTML='<form id="tsrForm" novalidate></form>';
    const fields=[...TSR_KEYS.map(k=>({name:k,label:k,type:'select',options:['5','4','3','2','1'],required:true})),
      {name:'overall',label:'整體評分',type:'select',options:['5','4','3','2','1'],required:true},{name:'comment',label:'文字評論',type:'textarea',required:true,min:10,max:1000}];
    setupForm($('#tsrForm'),fields,async d=>{
      const u=unlMap[id],label=`${a.level}／${subjLabel(a.subject)}｜${a.district}${u&&u.parent_name?'｜'+u.parent_name:''}`.slice(0,50);
      try{await Store.submitTeacherReview({teacher_id:t.id,request_id:id,label,a:+d['學習態度'],b:+d['配合程度'],c:+d['準時程度'],d:+d['溝通情況'],overall:+d.overall,comment:d.comment});}
      catch(e){
        if(e&&e.code==='23505'){}
        else if(e&&(e.code==='42501'||/row-level security/i.test(e.message||'')))return {error:'目前無法評價這位學生（只能評價您解鎖過的需求）。'};
        else throw e;
      }
      return {saved:true,message:'謝謝您的評價！',after:()=>{if(appCache)appCache.pend=(appCache.pend||[]).filter(x=>x.request_id!==id);lastAppMsg={id,html:'<p class="ok">謝謝您的評價！</p>'};renderMyApps(t,navSeq,{cached:true});}};
    },'送出評價','',{demo:false});
  };});
  $$('#tabBody [data-fb]').forEach(b=>{b.onclick=async()=>{
    const card=b.closest('[data-rid]'),id=Number(card.dataset.rid),msg=$('.rmsg',card),ap=(appCache&&appCache.list||[]).find(x=>Number(x.request_id)===id);
    const v=b.dataset.fb,next=ap&&ap.contact_feedback===v?null:v;   // 再按一次同一個＝取消回饋
    $$('[data-fb]',card).forEach(x=>x.disabled=true);
    try{await Store.setContactFeedback(id,next);if(ap)ap.contact_feedback=next;
      // 重畫整個列表：「待回報聯絡」標籤與上方提醒會依目前狀態出現或消失（取消回報後也會回來）
      lastAppMsg={id,html:`<p class="ok">${next?'已記錄聯絡結果，謝謝您的回饋。':'已取消聯絡結果。'}</p>`};
      const y=window.scrollY,top=card.getBoundingClientRect().top;
      await renderMyApps(t,navSeq,{cached:true});
      const nc=$(`#tabBody [data-rid="${id}"]`);window.scrollTo(0,nc?window.scrollY+nc.getBoundingClientRect().top-top:y);
      return;}
    catch(e){msg.innerHTML=`<p class="err">${esc(friendlyWriteError(e))}</p>`;}
    $$('[data-fb]',card).forEach(x=>x.disabled=false);
  };});
  $$('#tabBody [data-act]').forEach(b=>{b.onclick=async()=>{
    const card=b.closest('[data-rid]'),id=Number(card.dataset.rid),msg=$('.rmsg',card);
    if(b.dataset.act==='trate'){   // 媒合成功後：上課後評價家長（四項必填，送出後無法修改）
      const pname=(b.closest('[data-rid]').querySelector('.pname strong')||{}).textContent||'';
      const rv=await askPreReview(pname,{title:'評價家長',q:'學生上課的情況，和家長的配合如何？',bullets:['送出後無法修改'],hd:'請評價這位家長',keys:['學習態度','配合程度','準時程度','溝通情況'],ph:'想補充的話（選填，只有平台看得到）',ok:'送出評價'});
      if(!rv)return;
      b.disabled=true;
      try{await Store.teacherReviewClass(id,rv);lastAppMsg={id,html:'<p class="ok">已送出評價，謝謝您！</p>'};renderMyApps(t,navSeq);}
      catch(e){b.disabled=false;msg.innerHTML=`<p class="err">${esc(friendlyWriteError(e))}</p>`;}
      return;
    }
    if(b.dataset.act==='maccept'||b.dataset.act==='mreject'){   // 媒合成功／不同意媒合：都要先評價家長
      const yes=b.dataset.act==='maccept';
      const pname=(b.closest('[data-rid]').querySelector('.pname strong')||{}).textContent||'';
      const rv=await askPreReview(pname,{title:yes?'確認媒合成功':'不同意媒合',q:`和${pname}家長聯絡的感受如何？`,bullets:yes?['確認後這筆需求會自動關閉，移到「媒合成功」']:['結束後會移到「已結束」，家長會被通知重選老師，您之後不能再接這筆'],hd:'請評價這位家長',keys:T2P_KEYS,ph:'想補充的話（選填，只有平台看得到）',ok:yes?'送出評價並確認':'送出評價並結束'});
      if(!rv)return;
      b.disabled=true;
      try{await Store.teacherRespondMatch(id,yes,rv);
        appTab=yes?'match':'done';
        lastAppMsg={id,html:`<p class="ok">${yes?'恭喜媒合成功！':'已取消媒合。'}</p>`};renderMyApps(t,navSeq);}
      catch(e){b.disabled=false;msg.innerHTML=`<p class="err">${esc(friendlyWriteError(e))}</p>`;}
      return;
    }
    if(b.dataset.act==='unlock'){
      const shown=Number(b.dataset.fee);
      const bud=Number(b.dataset.budget);
      const text=`確定要解鎖這位家長的聯絡資料嗎？\n\n${bud?`• 家長的預算：${bud} 元／時，解鎖即表示您接受這個價格。\n`:''}• 本次解鎖費用：${ntd(shown)}\n• 解鎖後可取得家長提供的姓名、電話和 Email（家長有填才會有 LINE）。\n• 解鎖後不保證媒合成功，能不能談成由您和家長決定。\n• 聯絡資料僅限這筆需求使用，禁止轉傳、公開或用於其他用途。\n• 解鎖後會留下解鎖紀錄與當時的費用。`;
      if(!await askConfirm(text,{title:'解鎖聯絡資料',ok:'確定解鎖',cancel:'返回'}))return;
      b.disabled=true;
      try{
        const r=await Store.unlockRequest(id,shown);
        lastAppMsg={id,html:`<p class="ok">已成功解鎖（${esc(ntd(r&&r.unlock_fee!=null?r.unlock_fee:shown))}）。</p>`};
      }catch(e){lastAppMsg={id,html:`<p class="err">${esc(friendlyWriteError(e))}</p>`};}
      renderMyApps(t,navSeq);return;
    }
    if(b.dataset.act==='close'){   // 家長沒回應，結束這筆：第 1 步問有沒有聯絡上；有聯絡上→第 2 步評價家長（必填）；聯絡不上→直接結束
      const ap=(appCache&&appCache.list||[]).find(x=>Number(x.request_id)===id);
      const info=ap?`${ap.level}／${subjLabel(ap.subject)}｜${ap.district}`:'';
      const pname=(b.closest('[data-rid]').querySelector('.pname strong')||{}).textContent||'';
      let v,rv=null;
      for(;;){
        v=await askChoice(info,{title:'取消媒合？有聯絡上家長嗎？',bullets:['取消後會移到「已結束」，聯絡資料仍可查看','家長會被通知重選老師','您的評價會匿名統計，幫其他老師避開聯絡不上的家長'],cancel:'返回',choices:[{value:'ok',label:'有聯絡上',icon:IC_PHONE_CHECK,cls:'cta'},{value:'unreachable',label:'聯絡不上',icon:IC_PHONE_OFF}]});
        if(!v)return;
        if(v==='unreachable')break;
        rv=await askPreReview(pname,{title:'評價這位家長',q:`和${pname}家長聯絡的感受如何？`,bullets:['結束後會移到「已結束」，家長會被通知重選老師，您之後不能再接這筆'],hd:'請評價這位家長',keys:T2P_KEYS,ph:'想補充的話（選填，只有平台看得到）',ok:'送出評價並結束'});
        if(!rv)return;break;   // 按「取消」就不結束
      }
      b.disabled=true;
      try{await Store.teacherEndContact(id,v,rv);appTab='done';lastAppMsg={id,html:'<p class="ok">已取消媒合。</p>'};renderMyApps(t,navSeq);}
      catch(e){b.disabled=false;msg.innerHTML=`<p class="err">${esc(friendlyWriteError(e))}</p>`;}
      return;
    }
    {const ap=(appCache&&appCache.list||[]).find(x=>Number(x.request_id)===id);
    const iv=ap&&ap.source==='parent_invite';
    if(!await askConfirm(iv?'確定要婉拒這位家長的邀請嗎？婉拒後家長可以重選其他老師。':'確定要取消對這筆需求的接單意願嗎？\n\n取消後，本週已使用的表達意願次數不會退還。',{title:iv?'婉拒邀請':'取消接單',ok:iv?'確定婉拒':'確定取消接單',cancel:'返回'}))return;}
    b.disabled=true;
    try{await Store.withdrawApplication(id);renderMyApps(t,navSeq);}
    catch(e){b.disabled=false;msg.innerHTML=`<p class="err">${esc(friendlyWriteError(e))}</p>`;}
  };});
}
/* ---------- 管理者後台：老師審核／老師管理／收費設定（權限全部由資料庫的 is_admin() 與各函式把關，前端只負責畫面）---------- */
// 後台標籤分兩層：[大類, [[網址, 名稱], …]]；網址不變（#admin/xxx）
const ADM_GROUPS=[['老師',[['review','老師審核'],['teachers','老師管理']]],['家長',[['requests','需求管理'],['feedback','家長回饋']]],
  ['評價檢舉',[['reports','檢舉'],['reviews','評價管理']]],['平台',[['stats','數據'],['emails','信件'],['fee','營運設定']]],['邀請卡',[['invite','邀請卡']]]];
const ADM_TABS=ADM_GROUPS.flatMap(g=>g[1]);
function admNavHTML(tab,todo){   // todo：各頁待處理的數量；大類顯示加總
  const cnt=(n,red)=>n?`<span class="count${red?' red':''}" aria-label="${red?`${n} 封信沒有寄出去`:`${n} 件待處理`}">${n}</span>`:'',cur=ADM_GROUPS.find(g=>g[1].some(x=>x[0]===tab));
  const a=(k,n,on,c,red)=>`<a href="#admin/${k}" class="${on?'active':''}"${on?' aria-current="page"':''}>${n}${cnt(c,red)}</a>`;
  return `<nav class="tabs admtop" aria-label="管理者後台分類">${ADM_GROUPS.map(g=>a((g[1].find(x=>todo[x[0]])||g[1][0])[0],g[0],g===cur,g[1].reduce((t,x)=>t+(todo[x[0]]||0),0),g[1].some(x=>x[0]==='emails'))).join('')}</nav>
    ${cur[1].length>1?`<nav class="tabs admsub" aria-label="${cur[0]}">${cur[1].map(([k,n])=>a(k,n,k===tab,todo[k],k==='emails')).join('')}</nav>`:''}`;
}
const ADM_FILTERS=[['all','全部'],['approved','已通過'],['pending','審核中'],['rejected','未通過'],['suspended','已停權']];
let admFilter='all',admQuery='';
const ADM_ACT={approve:'通過審核',reject:'退回',suspend:'停權',restore:'恢復',edit_approve:'通過介紹修改',edit_reject:'退回介紹修改'};
function admError(e){const m=(e&&e.message)||'';
  if(/ERR_BAN_ADMIN/.test(m))return '不能停權管理者的帳號。';
  if(/ERR_REASON_REQUIRED/.test(m))return '請填寫原因。';
  if(/ERR_REASON_LONG/.test(m))return '原因最多 200 字。';
  if(/ERR_BAD_TRANSITION/.test(m))return '這位老師的狀態剛剛已被變更，請重新整理後再試。';
  if(/ERR_STATUS_BLOCKED/.test(m))return '狀態沒有更新成功（被資料庫規則擋下），請回報給開發者。';
  if(/ERR_NOT_FOUND/.test(m))return '找不到這筆資料，請重新整理頁面。';
  if(/ERR_BAD_LIMIT/.test(m))return '每週接單上限必須是 1 到 100 之間的整數。';
  return friendlyWriteError(e);}
async function renderAdmin(seq,flashMsg){
  const v=$('#adminView');if(!v)return;
  if(!DB){v.innerHTML='<div class="notice" role="alert">目前無法連線到資料庫。</div>';return;}
  v.innerHTML=loadingHTML;
  await Auth.whenReady;if(seq!==navSeq)return;
  if(!Auth.user){renderLoginPrompt(v,'管理者後台需要先使用 Google 登入。');return;}
  const ok=await Store.isAdmin();if(seq!==navSeq)return;
  if(!ok){v.innerHTML='<div class="notice" role="alert">您沒有管理者權限。</div>';return;}
  let tab=location.hash.replace(/^#/,'').split('?')[0].split('/')[1]||'review';
  if(!ADM_TABS.some(x=>x[0]===tab))tab='review';
  let list;
  try{list=await Store.adminListTeachers();}catch(e){if(seq===navSeq)v.innerHTML=errorHTML(e);return;}
  if(seq!==navSeq)return;
  const pendingN=list.filter(t=>t.status==='pending'||(t.edit&&t.edit.status==='pending')).length;   // 新登記＋修改介紹，都算待審核
  let reps=null,cons=[],emH={};
  [reps,cons,emH]=await Promise.all([Store.adminListReports().catch(()=>null),Store.adminListTeacherConsents().catch(()=>[]),Store.adminEmailHealth().catch(()=>({}))]);if(seq!==navSeq)return;
  const cmap=Object.fromEntries(cons.map(c=>[c.teacher_id,c]));list.forEach(t=>{t.consent=cmap[t.id];});
  const repN=arr(reps).filter(x=>x.status==='pending').length;
  v.innerHTML=`${admNavHTML(tab,{review:pendingN,reports:repN,emails:(Number(emH.stuck)||0)+(Number(emH.failed)||0)})}
    ${flashMsg?`<div class="ok" role="status">${esc(flashMsg)}</div>`:''}<div id="admBody"></div>`;
  if(flashMsg){const ok=$('.ok',v);if(ok)ok.scrollIntoView({block:'start'});} // 手機上操作完常已往下捲，把成功提示捲回看得到的位置
  if(tab==='invite')return renderAdminInvite(seq);
  if(tab==='fee')return renderAdminFee(seq);
  if(tab==='stats')return renderAdminStats(seq);
  if(tab==='emails')return renderAdminEmails(seq,emH);
  if(tab==='reports')return renderAdminReports(reps);
  if(tab==='requests')return renderAdminRequests(seq);
  if(tab==='reviews')return renderAdminReviews(seq);
  if(tab==='feedback')return renderAdminFeedback(seq);
  renderAdminTeachers(list,tab);
}
// 邀請卡：程式放在 js/invite.js，打開這一頁才載入
const loadJS=src=>new Promise((ok,no)=>{const s=document.createElement('script');s.src=src+'?v='+APP_VERSION.replace(/\D/g,'');s.onload=ok;s.onerror=()=>{s.remove();no(new Error('load failed'));};document.head.appendChild(s);});
let inviteP=null,inviteUI=null;
async function renderAdminInvite(seq){
  const v=$('#admBody');if(!v)return;v.innerHTML=loadingHTML;
  try{await (inviteP||(inviteP=loadJS('js/invite.js').catch(e=>{inviteP=null;throw e;})));}catch(e){if(seq===navSeq)v.innerHTML=errorHTML(e);return;}
  if(!inviteUI)inviteUI=window.FRTInvite({$,$$,arr,esc,DB,CONFIG,idLabel,normalizeTeacher,cardHTML,teacherMainHTML,errorHTML,loadingHTML,admError,askChoice,loadJS,noRate:invNoRate,seq:()=>navSeq});
  if(seq===navSeq)inviteUI.render(v,seq);
}
/* 家長回饋：上課前評價老師（確認上課／沒談好重選時）＋關閉需求回饋 */
async function renderAdminFeedback(seq){
  const v=$('#admBody');if(!v)return;
  v.innerHTML=loadingHTML;
  let pre,cls;
  try{[pre,cls]=await Promise.all([Store.adminListPreReviews(),Store.adminListCloseFeedback()]);}catch(e){if(seq===navSeq&&$('#admBody'))v.innerHTML=errorHTML(e);return;}
  if(seq!==navSeq||!$('#admBody'))return;
  const avg=(a,k)=>a.length?(a.reduce((t,x)=>t+Number(x[k]||0),0)/a.length).toFixed(1):'—';
  const OUT={confirmed:'確認上課時',not_agreed:'沒談好重選時',teacher_ended:'有聯絡上、結束時',teacher_matched:'媒合成功時',teacher_rejected:'不同意媒合時'};
  const RSN={found:'在其他地方找到老師了',no_fit:'沒有合適的老師',other:'其他'};
  const P2T=[['s1','聯絡態度'],['s2','回覆速度'],['s3','說明清楚']],T2P=[['s1','容易聯絡'],['s2','需求資料正確'],['s3','溝通態度']],CLS=[['s_find','找老師容易嗎'],['s_ease','操作好用嗎'],['s_overall','整體滿意度']];
  const stars=n=>'★'.repeat(Number(n)||0)+'☆'.repeat(5-(Number(n)||0));
  const req=x=>`${esc(x.case_no||'#'+x.request_id)}｜${esc(x.level||'')}／${esc(x.subject?subjLabel(x.subject):'')}｜${esc(x.district||'')}`;
  const when=x=>x.updated_at||x.created_at,out=(x,ok)=>admBadge(OUT[x.outcome]||x.outcome,x.outcome===ok?'approved':'info');
  // 一列：日期｜誰｜平均分數｜什麼時候評的；展開看三項分數、需求、Email、留言
  const line=(x,ks,main,last,who)=>admTr(last===null?'g-fb3':'g-fb','',[tpDate(when(x)),main,`★ ${(ks.reduce((t,[k])=>t+Number(x[k]||0),0)/ks.length).toFixed(1)}`,...(last===null?[]:[last])],
    `${admTable(null,ks.map(([k,n])=>[n,`<span class="star">${stars(x[k])}</span>`]))}<p class="note">${req(x)}${who?'｜'+esc(who):''}</p><p class="note admtext"><strong>留言：</strong>${x.comment?esc(x.comment):'（沒有文字）'}</p>`);
  const avgs=(a,ks)=>a.length?'<p class="note">平均分數</p>'+admTable(ks.map(k=>k[1]),[ks.map(([k])=>avg(a,k))],'even'):'';
  const none='沒有符合的資料。',name=x=>esc(x.teacher_name||'老師#'+x.teacher_id);
  v.innerHTML=`<p class="note">只有管理者看得到。家長在「確認上課」或「沒談好，重選老師」時評價老師；老師在「取消媒合（有聯絡上）」、「媒合成功」或「不同意媒合」時評價家長；家長在「關閉需求」時填原因並評價平台。</p>
    ${admDateBar('feedback','日期')}<p class="note" id="admCount" role="status" style="margin:6px 0 12px"></p><div id="admList"></div>`;
  const draw=()=>{
    const p=pre.filter(x=>x.direction==='p2t'&&admIn('feedback',when(x))),t=pre.filter(x=>x.direction==='t2p'&&admIn('feedback',when(x))),c=cls.filter(x=>admIn('feedback',when(x)));
    $('#admCount').textContent=`共 ${p.length+t.length+c.length} 則${admRange('feedback')}`;
    $('#admList').innerHTML=admSec(`上課前評價老師（${p.length} 則）`,avgs(p,P2T)+admList('g-fb',['日期','老師','平均','時機'],p.map(x=>line(x,P2T,`<b>${name(x)}</b><small>${esc(x.case_no||'')}</small>`,out(x,'confirmed'),x.reviewer_email)),none))
      +admSec(`老師評家長・上課前（${t.length} 則）`,avgs(t,T2P)+(t.length?'<p class="note">其他老師只看得到這位家長三項合併的平均分數。</p>':'')+admList('g-fb',['日期','家長','平均','時機'],t.map(x=>line(x,T2P,`<b>${esc(x.parent_email||'家長')}</b><small>${name(x)}評</small>`,out(x,'teacher_matched'),'')),none))
      +admSec(`關閉需求回饋（${c.length} 則）`,(c.length?admTable(['關閉原因','則數','占全部'],Object.keys(RSN).map(k=>{const n=c.filter(x=>x.reason===k).length;return [RSN[k],n,pct(n,c.length)];})):'')+avgs(c,CLS)+admList('g-fb3',['日期','原因','平均'],c.map(x=>line(x,CLS,`<b>${esc(RSN[x.reason]||x.reason)}</b><small>${esc(x.case_no||'')}</small>`,null,x.parent_email)),none));
  };
  draw();bindAdmDate('feedback',draw);
}
/* 數據儀表板：所有數字由資料庫函式 admin_dashboard 計算（僅管理員可呼叫）；時間以台灣時間的日期為界 */
const ADM_RANGES=[[7,'近 7 天'],[30,'近 30 天'],[0,'全部']];
let admDays=30;
const pct=(a,b)=>Number(b)>0?Math.round(Number(a)/Number(b)*100)+'%':'—';
// 橫條圖：一列一個項目，數值寫在條的右邊；條長以最大值為 100%
function admBars(rows,unit){
  const max=Math.max(1,...rows.map(r=>r[1]));
  return `<ul class="hbars">${rows.map(([k,n,sub])=>`<li title="${esc(k)}：${n} ${unit}${sub?'（'+esc(sub)+'）':''}"><span class="bk">${esc(k)}</span><span class="bt"><span class="bf" style="width:${n?Math.max(2,n/max*100):0}%"></span></span><span class="bn">${n}${sub?`<small>${esc(sub)}</small>`:''}</span></li>`).join('')}</ul>`;
}
// 照片空間列表（只有管理者看得到）：額度與提醒門檻在資料庫 app_settings
const sizeText=b=>{b=Number(b)||0;const a=Math.abs(b);return a>=1048576000?+(b/1073741824).toFixed(2)+' GB':a>=1048576?+(b/1048576).toFixed(1)+' MB':a?+(b/1024).toFixed(a<10240?1:0)+' KB':'0';};
const diffText=b=>b>0?'＋'+sizeText(b):b<0?'－'+sizeText(-b):'沒有變';
function storageHTML(u){
  const used=Number(u.used)||0,quota=Number(u.quota)||1,p=used/quota*100,warn=p>=Number(u.warn_pct),log=arr(u.log).map(x=>({at:x.at,used:Number(x.used)||0,files:Number(x.files)||0}));
  // 跟 h 小時前最接近的一筆比（前後差 4 小時內才算）；紀錄還不夠久就不顯示
  const since=h=>{const c=log.map(l=>({l,a:(Date.now()-new Date(l.at))/36e5})).sort((x,y)=>Math.abs(x.a-h)-Math.abs(y.a-h))[0];return c&&Math.abs(c.a-h)<=4?{d:used-c.l.used,days:c.a/24}:null;};
  const d1=since(24),d7=since(168),left=Math.max(0,quota-used),days=d7&&d7.d>0?Math.floor(left/(d7.d/d7.days)):0;
  const row=(k,v)=>`<li><span>${k}</span><b>${v}</b></li>`,none='還沒有紀錄';
  return `<h2>照片空間</h2>${warn?`<div class="notice" role="alert" style="margin-bottom:8px">已經用了 ${Math.floor(p)}%，請考慮清理照片或升級方案。</div>`:''}
    <ul class="admlist">${row('還剩下',sizeText(left))}${row('已用',`${sizeText(used)}／${sizeText(quota)}（${p&&p<0.1?'不到 0.1':+p.toFixed(1)}%）`)}
      ${row('近 24 小時',d1?diffText(d1.d):none)}${row('近 7 天',d7?diffText(d7.d):none)}${days?row('照近 7 天的速度，還能用',days>3650?'10 年以上':`約 ${days} 天`):''}
      ${row('照片',`${Number(u.files)||0} 張`)}${row('沒在用的',`${Number(u.unused_files)||0} 張${Number(u.unused)?`（${sizeText(u.unused)}）`:''}`)}</ul>
    ${log.length?`<details class="stolog"><summary>每 6 小時的紀錄</summary><table><thead><tr><th>時間</th><th>已用</th><th>增減</th><th>張數</th></tr></thead><tbody>${log.slice(0,28).map((x,i)=>`<tr><td>${esc(new Date(x.at).toLocaleString('zh-TW',{timeZone:'Asia/Taipei',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}))}</td><td>${sizeText(x.used)}</td><td>${log[i+1]?diffText(x.used-log[i+1].used):'—'}</td><td>${x.files}</td></tr>`).join('')}</tbody></table></details>`:''}`;
}
// 後台統計表格（給自己看的，用表格，不用卡片）：第一欄靠左，其他欄靠右；內容要先自己 esc
const admTable=(heads,rows,cls='')=>`<table class="admtab ${cls}">${heads?`<thead><tr>${heads.map(h=>`<th scope="col">${h}</th>`).join('')}</tr></thead>`:''}<tbody>${rows.map(r=>`<tr>${r.map((c,i)=>i?`<td>${c}</td>`:`<th scope="row">${c}</th>`).join('')}</tr>`).join('')}</tbody></table>`;
const admSec=(title,html)=>`<section class="admsec"><h2>${title}</h2>${html}</section>`;
async function renderAdminStats(seq){
  const v=$('#admBody');if(!v)return;
  v.innerHTML=`<div id="admSto"></div><div class="segbtns" role="group" aria-label="統計期間" style="margin-bottom:12px">${ADM_RANGES.map(([d,n])=>`<button type="button" class="segbtn" data-days="${d}" aria-pressed="${d===admDays}">${n}</button>`).join('')}</div><div id="admStats">${loadingHTML}</div>`;
  $$('#admBody [data-days]').forEach(b=>{b.onclick=()=>{admDays=Number(b.dataset.days);renderAdminStats(navSeq);};});
  const box=$('#admStats');
  Store.adminStorageUsage().then(storageHTML).catch(()=>'<h2>照片空間</h2><p class="note">暫時讀不到用量，請稍後再看。</p>').then(h=>{const b=$('#admSto');if(b&&seq===navSeq)b.innerHTML=h;});
  let d;
  try{d=await Store.adminDashboard(admDays);}catch(e){if(seq===navSeq&&$('#admStats'))box.innerHTML=errorHTML(e);return;}
  if(seq!==navSeq||!$('#admStats'))return;
  const N=k=>Number(d[k])||0,obj=k=>d[k]&&typeof d[k]==='object'?d[k]:{};
  const range=N('days')?`${dateText(d.since)} 起（台灣時間，含今天）`:'網站上線至今';
  const ts=obj('teachers_by_status');
  const req=N('requests'),ap=N('requests_applied'),se=N('requests_selected'),un=N('requests_unlocked');
  const funnel=[['發布需求',req,'—','—'],['有老師接單',ap,pct(ap,req),pct(ap,req)],['已選擇老師',se,pct(se,ap),pct(se,req)],['老師已解鎖',un,pct(un,se),pct(un,req)]];
  const dist=obj('by_district'),subj=obj('by_subject');
  const distRows=DISTRICTS.map(x=>[x,Number(dist[x])||0]).concat(Object.keys(dist).filter(x=>!DISTRICTS.includes(x)).map(x=>[x||'（未填）',Number(dist[x])||0]))
    .sort((a,b)=>b[1]-a[1]);
  const subjByLevel=CONFIG.levels.map(l=>{const rows=Object.keys(subj).filter(k=>k.startsWith(l)).map(k=>[subjLabel(k),Number(subj[k])||0]).sort((a,b)=>b[1]-a[1]);
    return [l,rows,rows.reduce((t,r)=>t+r[1],0)];});
  const otherSubj=Object.keys(subj).filter(k=>!CONFIG.levels.some(l=>k.startsWith(l)));
  const none='<p class="note">這段期間還沒有需求。</p>';
  box.innerHTML=`<p class="note" style="margin:0 0 10px">統計期間：${esc(range)}</p>
    ${admSec('新增',admTable(null,[['新帳號',N('new_users')],['新老師',N('new_teachers')],['新需求',req],['老師接單次數',N('applications')],['解鎖次數',N('unlocks')]]))}
    ${admSec('老師總數（不限期間）',admTable(['已通過','審核中','未通過','已停權'],[[Number(ts.approved)||0,Number(ts.pending)||0,Number(ts.rejected)||0,Number(ts.suspended)||0]],'even'))}
    ${admSec('媒合轉換',admTable(['階段','筆數','占上一步','占全部'],funnel)+'<p class="note">只算期間內發布的需求。接單、選擇後就算撤回或取消也照算。</p>')}
    ${admSec('各區需求量',req?admBars(distRows,'筆需求'):none)}
    ${admSec('各科需求量',req?subjByLevel.map(([l,rows,t])=>`<h3 style="font-size:1rem;margin-top:10px">${esc(l)}　<span style="font-weight:500;color:var(--mute);font-size:.9rem">${t} 筆</span></h3>${rows.length?admBars(rows,'筆需求'):'<p class="note">沒有需求。</p>'}`).join('')
      +(otherSubj.length?`<h3 style="font-size:1rem;margin-top:10px">其他</h3>${admBars(otherSubj.map(k=>[k,Number(subj[k])||0]),'筆需求')}`:''):none)}`;
}
/* 後台清單：表格樣式，一列一筆，點一下展開看細節與操作。cls 決定欄寬（見 css .g-xxx） */
const tpDate=v=>{const d=new Date(v);return isNaN(d)?'':d.toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'});};
const admCells=c=>c.map(x=>`<span>${x}</span>`).join('');
const admTr=(cls,attr,cells,detail)=>`<details class="admrow admtr" ${attr}><summary class="admg ${cls}">${admCells(cells)}</summary><div class="admdet">${detail}</div></details>`;
const admList=(cls,heads,rows,empty)=>rows.length?`<div class="admth admg ${cls}">${admCells(heads)}</div>${rows.join('')}`:`<p class="note admnone">${empty}</p>`;
const admBadge=(t,c)=>`<span class="badge ${esc(c)}">${esc(t)}</span>`;
// 日期查詢：每個分頁各記一組，按「查詢」才套用；日期都以台灣時間計算
const admDates={};
const admIn=(k,v)=>{const d=admDates[k]||{},x=tpDate(v);return (!d.from||x>=d.from)&&(!d.to||x<=d.to);};
const admRange=k=>{const d=admDates[k]||{};return d.from||d.to?`（${d.from||'最早'} ～ ${d.to||'今天'}）`:'';};
const admDateBar=(k,label)=>{const d=admDates[k]||{};return `<form class="admdate" novalidate><label>${label}</label><input type="date" name="from" value="${esc(d.from||'')}" aria-label="${label}，從"><span>～</span><input type="date" name="to" value="${esc(d.to||'')}" aria-label="${label}，到"><button class="btn cta sm" type="submit">查詢</button><button class="btn ghost sm" type="button" data-dclear>清除</button></form>`;};
function bindAdmDate(k,redraw){
  const f=$('#admBody .admdate');if(!f)return;
  f.onsubmit=e=>{e.preventDefault();e.stopPropagation();let a=f.elements.from.value,b=f.elements.to.value;if(a&&b&&a>b){[a,b]=[b,a];f.elements.from.value=a;f.elements.to.value=b;}admDates[k]={from:a,to:b};redraw();};
  $('[data-dclear]',f).onclick=e=>{e.stopPropagation();f.elements.from.value=f.elements.to.value='';delete admDates[k];redraw();};
}
// 老師一列：精簡顯示，點開看完整介紹、聯絡資料與操作
function admTeacherRow(t){
  const st=TSTATUS[t.status]||t.status;
  const subj=arr(t.subjects).join('、')||'—',dist=arr(t.districts).join('、')||'—';
  const acts={
    pending:[['approve','通過','cta'],['reject','退回','ghost']],
    approved:[['suspend','停權','ghost']],
    rejected:[['approve','改為通過','cta'],['suspend','停權','ghost']],
    suspended:[['restore','恢復','cta']]
  }[t.status]||[];
  const ed=t.edit,edp=ed&&ed.status==='pending';
  if(edp)acts.unshift(['eapprove','通過修改','cta'],['ereject','退回修改','ghost']);
  return admTr('g-tea',`data-tid="${Number(t.id)}"`,[tpDate(t.created_at),`<b>${esc(t.name||'（未填姓名）')}</b><small>${esc(t.university||'')}${t.dept?' '+esc(t.dept):''}</small>`,Number(t.apply_count)||0,Number(t.unlock_count)||0,
      admBadge(st,t.status)+(edp?admBadge('修改審核中','pending'):ed?admBadge('修改未通過','info'):'')+(t.searchable===false?'<small>不公開</small>':'')],`
    <div class="admhead">${avatarTag(t)}<div class="admmeta">${[t.grade,rateList(t).length?rateList(t).map(x=>x.join(' ')).join('、')+' 元／時':Number(t.rate)?Number(t.rate)+' 元／時':''].filter(Boolean).map(esc).join('｜')||'—'}</div></div>
    <div class="contactbox" style="margin-top:6px">
      ${t.phone?`<div class="ctrow"><span>電話</span><a href="${esc('tel:'+String(t.phone).replace(/[^\d+]/g,''))}">${esc(t.phone)}</a></div>`:''}
      ${t.line?`<div class="ctrow"><span>LINE</span><span>${esc(t.line)}</span></div>`:''}
      ${t.email?`<div class="ctrow"><span>Email</span><a href="mailto:${esc(t.email)}">${esc(t.email)}</a></div>`:''}
      ${!t.phone&&!t.email?'<p class="note" style="margin:0">沒有私人聯絡資料。</p>':''}</div>
    ${t.consent?`<p class="note" style="margin:8px 0 0"><strong>同意紀錄：</strong>${t.consent.agreed_at?`${esc(timeText(t.consent.agreed_at))}（版本 ${esc(t.consent.version)}${t.consent.current?'':'，舊版'}）`:'還沒有，下次進入老師管理頁時要補勾'}${SHOW_SOCIAL?`｜<strong>社群宣傳：</strong>${t.consent.social?'同意':'未同意'}`:''}</p>`:''}
    <p class="note" style="margin:8px 0 0"><strong>科目：</strong>${esc(subj)}</p>
    <p class="note" style="margin:2px 0 0"><strong>地區：</strong>${esc(dist)}</p>
    ${t.exp?`<p class="note admtext"><strong>教學經驗：</strong>${esc(t.exp)}</p>`:''}
    ${t.intro?`<p class="note admtext"><strong>自我介紹：</strong>${esc(t.intro)}</p>`:''}
    ${t.philosophy?`<p class="note admtext"><strong>教學理念：</strong>${esc(t.philosophy)}</p>`:''}
    ${['high_school','cap_score','gsat','scores','awards','features'].filter(k=>t[k]).map(k=>`<p class="note admtext"><strong>${REVIEW_LABEL[k]}：</strong>${esc(t[k])}</p>`).join('')}
    ${arr(t.slots).length||t.trial?`<p class="note admtext"><strong>時段／試教：</strong>${esc([arr(t.slots).join('、'),t.trial].filter(Boolean).join('｜'))}</p>`:''}
    ${arr(t.photos).length?`<p class="note admtext"><strong>照片：</strong></p><div class="tpphotos admph">${arr(t.photos).map((x,i)=>`<div class="phbox"><img src="${esc(avatarSrc(x)||'')}" alt="照片 ${i+1}" loading="lazy"><button type="button" class="phdel" data-adm="photodel" data-ph="${esc(x)}" aria-label="刪除照片 ${i+1}">✕</button></div>`).join('')}</div>`:''}
    ${t.status==='rejected'&&t.reject_reason?`<p class="warn" style="margin:6px 0 0">退回原因：${esc(t.reject_reason)}</p>`:''}
    ${ed?`<div class="card edcard ${edp?'wait':'rej'}" style="margin-top:8px"><div class="edban"><b>${edp?'介紹修改審核中':'介紹修改未通過'}</b>${edp?'下面是這次修改的欄位，通過後才會換上公開版。':'退回原因：'+esc(ed.reject_reason||'')}</div>${editCompareHTML(t,ed,edp?'修改後':'未通過')}</div>`:''}
    <div class="row" style="margin-top:10px">${acts.map(([a,n,c])=>`<button class="btn ${c} sm" type="button" data-adm="${a}">${n}</button>`).join('')}
      ${t.status==='approved'?`<a class="btn ghost sm" href="#teacher/${Number(t.id)}">老師介紹</a>`:''}
      <button class="btn ghost sm" type="button" data-adm="log">操作紀錄</button></div>
    <form class="admreason" hidden novalidate><label><span class="admreason-title"></span><textarea maxlength="200" rows="3"></textarea></label>
      <p class="note admreason-hint" style="margin:2px 0 6px"></p>
      <div class="row"><button class="btn cta sm" type="submit">確認</button><button class="btn ghost sm" type="button" data-adm="cancel">取消</button></div></form>
    <div class="admlog" hidden></div>
    <div class="rmsg" role="status"></div>`);
}
const TEA_HEADS=['建立日期','老師','接單','解鎖','狀態'];
function renderAdminTeachers(list,tab){
  const body=$('#admBody');if(!body)return;
  if(tab==='review'){
    const pend=list.filter(t=>t.status==='pending'||(t.edit&&t.edit.status==='pending')).sort((a,b)=>String(a.created_at).localeCompare(String(b.created_at)));
    body.innerHTML=`<p class="note" style="margin:0 0 10px">新登記或修改了介紹重點內容的老師會出現在這裡，先送審的排前面。點一下可看完整介紹後再決定通過或退回；退回原因會顯示給老師看。</p>
      <div id="admList">${admList('g-tea',TEA_HEADS,pend.map(admTeacherRow),'目前沒有審核中的老師。有新的申請時會顯示在這裡。')}</div>`;
  }else{
    const cnt=k=>list.filter(t=>(k==='all'||t.status===k)&&admIn('teachers',t.created_at)).length;
    body.innerHTML=`<p class="note" style="margin:0 0 10px">搜尋老師、查看聯絡資料與接單紀錄；可以停權或恢復。</p>
      <input id="admSearch" type="search" placeholder="搜尋姓名、學校、Email 或電話" value="${esc(admQuery)}" style="width:100%;margin-bottom:10px" aria-label="搜尋老師">${admDateBar('teachers','建立日期')}
      <div class="tabs subtabs" role="tablist">${ADM_FILTERS.map(([k,n])=>`<button type="button" role="tab" data-afil="${k}" class="${k===admFilter?'active':''}" aria-selected="${k===admFilter}">${n}<span class="count" style="background:#94a3b8">${cnt(k)}</span></button>`).join('')}</div>
      <p class="note" id="admCount" role="status" style="margin:6px 0"></p><div id="admList"></div>`;
    const draw=()=>{
      const q=admQuery.trim().toLowerCase();
      $$('#admBody [data-afil]').forEach(b=>{$('.count',b).textContent=cnt(b.dataset.afil);});
      const shown=list.filter(t=>(admFilter==='all'||t.status===admFilter)&&admIn('teachers',t.created_at)&&(!q||[t.name,t.university,t.dept,t.email,t.phone].some(x=>String(x||'').toLowerCase().includes(q))))
        .sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at)));
      $('#admCount').textContent=`共 ${shown.length} 位${admRange('teachers')}`;
      $('#admList').innerHTML=admList('g-tea',TEA_HEADS,shown.map(admTeacherRow),'沒有符合的老師。');
    };
    draw();bindAdmDate('teachers',draw);
    $('#admSearch').oninput=e=>{admQuery=e.target.value;draw();};
    $$('#admBody [data-afil]').forEach(b=>{b.onclick=()=>{admFilter=b.dataset.afil;$$('#admBody [data-afil]').forEach(x=>{const on=x===b;x.classList.toggle('active',on);x.setAttribute('aria-selected',on);});draw();};});
  }
  // 所有按鈕用事件委派（老師管理的清單會重畫）
  body.onclick=async e=>{
    const b=e.target.closest('[data-adm]');if(!b)return;
    const row=b.closest('.admrow'),id=Number(row.dataset.tid),t=list.find(x=>Number(x.id)===id);if(!t)return;
    const act=b.dataset.adm,msg=$('.rmsg',row),form=$('.admreason',row);
    msg.innerHTML='';
    if(act==='cancel'){form.hidden=true;return;}
    if(act==='log'){
      const box=$('.admlog',row);
      if(!box.hidden){box.hidden=true;return;}
      box.hidden=false;box.innerHTML='<p class="note">載入中…</p>';
      try{const log=await Store.adminTeacherLog(id);
        box.innerHTML=log.length?`<ul class="hist">${log.map(x=>`<li>${esc(timeText(x.created_at))}　${esc(ADM_ACT[x.action]||x.action)}${x.reason?'：'+esc(x.reason):''}</li>`).join('')}</ul>`:'<p class="note">還沒有管理操作紀錄。</p>';}
      catch(err){box.innerHTML=`<p class="err">${esc(friendlyError(err))}</p>`;}
      return;
    }
    if(act==='photodel'){
      if(!await askConfirm(`確定刪除「${t.name||'這位老師'}」的這張照片嗎？\n\n刪除後無法復原，家長馬上就看不到。`,{title:'刪除照片',ok:'刪除'}))return;
      b.disabled=true;
      try{t.photos=await Store.deletePhoto(t.id,b.dataset.ph);b.closest('.phbox').remove();msg.innerHTML='<p class="ok">照片已刪除。</p>';}
      catch(err){b.disabled=false;msg.innerHTML=`<p class="err">${esc(admError(err))}</p>`;}
      return;
    }
    if(act==='eapprove'){
      if(!await askConfirm(`確定通過「${t.name||'這位老師'}」的介紹修改嗎？\n\n通過後，修改的內容會換上公開版，家長馬上看得到。`))return;
      b.disabled=true;
      try{await Store.adminReviewEdit(t.id,true,'');Store._cache.p=null;renderAdmin(navSeq,`「${t.name||'老師'}」的介紹修改已通過。`);}
      catch(err){b.disabled=false;msg.innerHTML=`<p class="err">${esc(admError(err))}</p>`;}
      return;
    }
    if(act==='reject'||act==='suspend'||act==='ereject'){
      form.hidden=false;form.dataset.act=act;
      $('.admreason-title',form).textContent=act==='suspend'?'停權原因（必填，只記錄在後台）':'退回原因（必填，會顯示給老師看）';
      $('.admreason-hint',form).textContent=act==='suspend'?'停權後老師不會出現在搜尋結果，也不能接單或修改介紹。':'例如：自我介紹內容太少，請補充教學經驗與可教科目的細節。';
      $('textarea',form).value='';$('textarea',form).focus();
      return;
    }
    const name=t.name||'這位老師';
    const q=act==='approve'?`確定讓「${name}」通過審核嗎？\n\n通過後，老師會出現在找老師（若老師有設定公開），並可以開始接單。`:`確定恢復「${name}」嗎？\n\n恢復後狀態會回到「已通過」。`;
    if(!await askConfirm(q))return;
    await admApply(b,msg,t,'approved','');
  };
  body.onsubmit=async e=>{
    const form=e.target.closest('.admreason');if(!form)return;e.preventDefault();
    const row=form.closest('.admrow'),id=Number(row.dataset.tid),t=list.find(x=>Number(x.id)===id),msg=$('.rmsg',row);
    const why=$('textarea',form).value.trim(),act=form.dataset.act;
    if(!why){msg.innerHTML='<p class="err">請填寫原因。</p>';return;}
    if(act==='suspend'&&!await askConfirm(`確定將「${t.name||'這位老師'}」停權嗎？\n\n原因：${why}`))return;
    if(act==='ereject'){const btn=$('button[type=submit]',form);btn.disabled=true;
      try{await Store.adminReviewEdit(t.id,false,why);renderAdmin(navSeq,`「${t.name||'老師'}」的介紹修改已退回，公開版不變。`);}
      catch(err){btn.disabled=false;msg.innerHTML=`<p class="err">${esc(admError(err))}</p>`;}
      return;}
    await admApply($('button[type=submit]',form),msg,t,act==='reject'?'rejected':'suspended',why);
  };
}
async function admApply(btn,msg,t,status,why){
  btn.disabled=true;
  try{await Store.adminSetTeacherStatus(t.id,status,why);Store._cache.p=null;
    const word={approved:t.status==='suspended'?'已恢復':'已通過審核',rejected:'已退回',suspended:'已停權'}[status];
    renderAdmin(navSeq,`「${t.name||'老師'}」${word}。`);}
  catch(e){btn.disabled=false;msg.innerHTML=`<p class="err">${esc(admError(e))}</p>`;}
}
/* 需求管理、評價管理：清單由資料庫函式提供（僅管理員）；下架、隱藏的原因只記在後台 */
let admReqFilter='all',admReqQuery='',admRevFilter='all',admRevQuery='';
const ADM_CACT={hide:'下架／隱藏',restore:'恢復',set_weekly_limit:'調整每週接單上限'};
const REV_ST={visible:['顯示中','approved'],hidden:['已隱藏','rejected']};
const REV_KEYS=[['score_attitude','教學態度'],['score_ability','教學能力'],['score_punctual','準時程度'],['score_comm','溝通能力']];
function admReasonForm(){return `<form class="admreason" hidden novalidate><label><span class="admreason-title"></span><textarea maxlength="200" rows="3"></textarea></label>
  <p class="note admreason-hint" style="margin:2px 0 6px"></p>
  <div class="row"><button class="btn cta sm" type="submit">確認</button><button class="btn ghost sm" type="button" data-adm="cancel">取消</button></div></form>
  <div class="admlog" hidden></div><div class="rmsg" role="status"></div>`;}
const banBadge=x=>x.parent_banned?'<span class="badge rejected">家長已停權</span>':'';
const banBtn=x=>x.parent_banned?'<button class="btn ghost sm" type="button" data-ban="off">恢復家長</button>':'<button class="btn ghost sm" type="button" data-ban="on">停權家長</button>';
const BAN_HINT='停權後家長不能發布需求或邀請老師，開放中的需求會一起下架。已經媒合成功的需求不受影響。';
// 恢復家長：帳號恢復，之前一起下架的需求要另外到需求管理恢復
async function liftBan(requestId,msg,btn){
  if(!await askConfirm('確定恢復這位家長嗎？\n\n恢復後可以再發布需求和邀請老師。之前下架的需求不會自動恢復，需要的話請到「需求管理」逐筆恢復。'))return;
  btn.disabled=true;
  try{await Store.adminBanParent(requestId,false);renderAdmin(navSeq,'家長已恢復。');}
  catch(e){btn.disabled=false;msg.innerHTML=`<p class="err">${esc(admError(e))}</p>`;}}
async function doBan(requestId,why,msg,btn){
  if(!await askConfirm(`確定停權這位家長嗎？\n\n${BAN_HINT}\n\n原因：${why}`))return;
  btn.disabled=true;
  try{const n=await Store.adminBanParent(requestId,true,why);renderAdmin(navSeq,`家長已停權${n?`，並下架 ${n} 筆需求`:''}。`);}
  catch(e){btn.disabled=false;msg.innerHTML=`<p class="err">${esc(admError(e))}</p>`;}}
function admReqRow(r){
  const [stN,stC]=REQ_ST[r.status]||[r.status,'suspended'];
  const when=r.start_asap?'盡快':(r.start_date?dateText(r.start_date)+' 開始':'');
  return admTr('g-req',`data-cid="${Number(r.id)}"`,[`${tpDate(r.created_at)}<small>${esc(r.case_no||'#'+r.id)}</small>`,`<b>${esc(r.subject||'')}</b><small>${esc(r.district||'')}</small>`,Number(r.apply_count)||0,
      `${r.selected_teacher?esc(r.selected_teacher):'—'}${Number(r.unlock_count)?`<small>已解鎖${Number(r.unlock_count)>1?' '+Number(r.unlock_count):''}</small>`:''}`,admBadge(stN,stC)+banBadge(r)],`
    <p class="note" style="margin:6px 0 0">${[r.level,r.mode,Number(r.budget)?'預算 '+Number(r.budget)+' 元／時':'',r.frequency,when].filter(Boolean).map(esc).join('｜')}</p>
    <p class="note admtext"><strong>公開說明：</strong>${r.public_note?esc(r.public_note):'（無）'}</p>
    <p class="note" style="margin:2px 0 0"><strong>發布者：</strong>${r.poster_email?esc(r.poster_email):'—'}</p>${r.parent_banned?`<p class="note" style="margin:2px 0 0"><strong>停權原因：</strong>${esc(r.parent_banned)}</p>`:''}
    <div class="row" style="margin-top:10px">${r.status==='hidden'?'<button class="btn cta sm" type="button" data-adm="restore">恢復</button>':'<button class="btn ghost sm" type="button" data-adm="hide">下架</button>'}
      ${banBtn(r)}<button class="btn ghost sm" type="button" data-adm="log">操作紀錄</button></div>${admReasonForm()}`);
}
const admCut=c=>{c=String(c||'');return c?esc(c.slice(0,24))+(c.length>24?'…':''):'（沒有文字）';};
function admRevRow(v){
  const [stN,stC]=REV_ST[v.status]||[v.status,'suspended'];
  return admTr('g-rev',`data-cid="${Number(v.id)}"`,[tpDate(v.created_at),`<b>${esc(v.teacher_name||'（老師已刪除）')}</b><small>${admCut(v.comment)}</small>`,`★ ${Number(v.overall)||0}`,admBadge(stN,stC)],`
    <p class="note" style="margin:6px 0 0">${REV_KEYS.map(([k,n])=>v[k]!=null?`${n} ${Number(v[k])}/5`:'').filter(Boolean).join('｜')||'—'}</p>
    <p class="note admtext"><strong>內容：</strong>${v.comment?esc(v.comment):'（沒有文字）'}</p>
    <p class="note" style="margin:2px 0 0"><strong>評價者：</strong>${v.reviewer_email?esc(v.reviewer_email):'—'}</p>
    <div class="row" style="margin-top:10px">${v.status==='hidden'?'<button class="btn cta sm" type="button" data-adm="restore">恢復顯示</button>':'<button class="btn ghost sm" type="button" data-adm="hide">隱藏</button>'}
      ${v.teacher_id&&v.teacher_status==='approved'?`<a class="btn ghost sm" href="#teacher/${Number(v.teacher_id)}">老師介紹頁</a>`:''}
      <button class="btn ghost sm" type="button" data-adm="log">操作紀錄</button></div>${admReasonForm()}`);
}
// 共用：搜尋＋狀態篩選＋精簡可展開列；kind = request | review
async function renderAdminContent(seq,kind){
  const body=$('#admBody');if(!body)return;
  const isReq=kind==='request';
  body.innerHTML=loadingHTML;
  let list;
  try{list=await (isReq?Store.adminListRequests():Store.adminListReviews());}catch(e){if(seq===navSeq&&$('#admBody'))body.innerHTML=errorHTML(e);return;}
  if(seq!==navSeq||!$('#admBody'))return;
  const filters=isReq?[['all','全部'],['open','開放中'],['matched','媒合成功'],['closed','已關閉'],['hidden','已下架']]:[['all','全部'],['visible','顯示中'],['hidden','已隱藏']];
  const getF=()=>isReq?admReqFilter:admRevFilter,getQ=()=>isReq?admReqQuery:admRevQuery;
  const dk=isReq?'requests':'reviews',cnt=k=>list.filter(x=>(k==='all'||x.status===k)&&admIn(dk,x.created_at)).length;
  body.innerHTML=`${isReq?'':admRevModeHTML()}<p class="note" style="margin:0 0 10px">${isReq
      ?'查看所有家長需求。內容不當可以「下架」：下架後老師看不到、也不能接單，家長端會顯示「已被管理者下架」；已解鎖的老師也會看不到聯絡資料。下架原因只記錄在後台。'
      :'查看所有家長評價。惡意或不實的評價可以「隱藏」：隱藏後不會出現在老師介紹頁，也不算進平均分數。隨時可以恢復顯示。隱藏原因只記錄在後台。'}</p>
    <input id="admSearch" type="search" placeholder="${isReq?'搜尋科目、地區、說明、Email 或編號':'搜尋老師姓名、評價內容或 Email'}" value="${esc(getQ())}" style="width:100%;margin-bottom:10px" aria-label="搜尋">${admDateBar(dk,isReq?'發布日期':'評價日期')}
    <div class="tabs subtabs" role="tablist">${filters.map(([k,n])=>`<button type="button" role="tab" data-afil="${k}" class="${k===getF()?'active':''}" aria-selected="${k===getF()}">${n}<span class="count" style="background:#94a3b8">${cnt(k)}</span></button>`).join('')}</div>
    <p class="note" id="admCount" role="status" style="margin:6px 0"></p><div id="admList"></div>`;
  const fields=x=>isReq?['#'+x.id,x.case_no,x.subject,x.level,x.district,x.public_note,x.poster_email]:[x.teacher_name,x.comment,x.reviewer_email];
  const draw=()=>{
    const q=getQ().trim().toLowerCase(),f=getF();
    $$('#admBody [data-afil]').forEach(b=>{$('.count',b).textContent=cnt(b.dataset.afil);});
    const shown=list.filter(x=>(f==='all'||x.status===f)&&admIn(dk,x.created_at)&&(!q||fields(x).some(y=>String(y||'').toLowerCase().includes(q))));
    $('#admCount').textContent=`共 ${shown.length} ${isReq?'筆需求':'則評價'}${admRange(dk)}`;
    $('#admList').innerHTML=isReq?admList('g-req',['發布／編號','需求','接單','已選老師','狀態'],shown.map(admReqRow),'沒有符合的需求。'):admList('g-rev',['日期','老師／內容','分數','狀態'],shown.map(admRevRow),'沒有符合的評價。');
  };
  draw();bindAdmDate(dk,draw);
  if(!isReq)bindRevMode(seq);
  $('#admSearch').oninput=e=>{if(isReq)admReqQuery=e.target.value;else admRevQuery=e.target.value;draw();};
  $$('#admBody [data-afil]').forEach(b=>{b.onclick=()=>{if(isReq)admReqFilter=b.dataset.afil;else admRevFilter=b.dataset.afil;
    $$('#admBody [data-afil]').forEach(x=>{const on=x===b;x.classList.toggle('active',on);x.setAttribute('aria-selected',on);});draw();};});
  const find=row=>list.find(x=>Number(x.id)===Number(row.dataset.cid));
  const label=x=>isReq?`需求 #${x.id}（${x.subject||''}）`:`「${x.teacher_name||'老師'}」的這則評價`;
  const apply=async(btn,msg,x,status,why)=>{
    btn.disabled=true;
    try{await (isReq?Store.adminSetRequestStatus(x.id,status,why):Store.adminSetReviewStatus(x.id,status,why));
      if(!isReq)Store._cache.p=null;
      renderAdmin(navSeq,`${label(x)}${status==='hidden'?(isReq?'已下架':'已隱藏'):(isReq?'已恢復':'已恢復顯示')}。`);}
    catch(e){btn.disabled=false;msg.innerHTML=`<p class="err">${esc(admError(e))}</p>`;}
  };
  body.onclick=async e=>{
    const bn=e.target.closest('[data-ban]');
    if(bn){const row=bn.closest('.admrow'),x=find(row),form=$('.admreason',row);if(!x)return;
      if(bn.dataset.ban==='off')return liftBan(x.id,$('.rmsg',row),bn);
      form.dataset.stop='1';form.hidden=false;$('.admreason-title',form).textContent='停權原因（必填，只記錄在後台）';$('.admreason-hint',form).textContent=BAN_HINT;$('textarea',form).value='';$('textarea',form).focus();return;}
    const b=e.target.closest('[data-adm]');if(!b)return;
    const row=b.closest('.admrow'),x=find(row);if(!x)return;
    delete $('.admreason',row).dataset.stop;
    const act=b.dataset.adm,msg=$('.rmsg',row),form=$('.admreason',row);
    msg.innerHTML='';
    if(act==='cancel'){form.hidden=true;return;}
    if(act==='log'){
      const box=$('.admlog',row);
      if(!box.hidden){box.hidden=true;return;}
      box.hidden=false;box.innerHTML='<p class="note">載入中…</p>';
      try{const log=await Store.adminContentLog(kind,Number(x.id)),old=isReq?await Store.adminContactHistory(x.id):[];
        box.innerHTML=(old.length?`<p class="note" style="margin:6px 0 0"><strong>家長改過聯絡資料 ${old.length} 次（下面是修改前的）</strong></p><ul class="hist">${old.map(h=>`<li>${esc(timeText(h.changed_at))}　${[h.parent_name,h.phone,h.email,h.line_id?'LINE '+h.line_id:''].filter(Boolean).map(esc).join('｜')}</li>`).join('')}</ul>`:'')+(log.length?`<ul class="hist">${log.map(l=>`<li>${esc(timeText(l.created_at))}　${esc(ADM_CACT[l.action]||l.action)}${l.reason?'：'+esc(l.reason):''}</li>`).join('')}</ul>`:'<p class="note">還沒有管理操作紀錄。</p>');}
      catch(err){box.innerHTML=`<p class="err">${esc(friendlyError(err))}</p>`;}
      return;
    }
    if(act==='hide'){
      form.hidden=false;
      $('.admreason-title',form).textContent=isReq?'下架原因（必填，只記錄在後台）':'隱藏原因（必填，只記錄在後台）';
      $('.admreason-hint',form).textContent=isReq?'例如：公開說明含不當內容、疑似廣告或重複發布。':'例如：內容含人身攻擊、與教學無關，或疑似不實評價。';
      $('textarea',form).value='';$('textarea',form).focus();
      return;
    }
    if(act==='restore'){
      if(!await askConfirm(isReq?`確定恢復${label(x)}嗎？\n\n會回到下架前的狀態（開放中或已關閉）。`:`確定恢復顯示${label(x)}嗎？\n\n恢復後會再出現在老師介紹頁，並算進平均分數。`))return;
      await apply(b,msg,x,isReq?'restore':'visible','');
    }
  };
  body.onsubmit=async e=>{
    const form=e.target.closest('.admreason');if(!form)return;e.preventDefault();
    const row=form.closest('.admrow'),x=find(row),msg=$('.rmsg',row);
    const why=$('textarea',form).value.trim();
    if(!why){msg.innerHTML='<p class="err">請填寫原因。</p>';return;}
    if(form.dataset.stop)return doBan(x.id,why,msg,$('button[type=submit]',form));
    if(!await askConfirm(`確定${isReq?'下架':'隱藏'}${label(x)}嗎？\n\n原因：${why}`))return;
    await apply($('button[type=submit]',form),msg,x,'hidden',why);
  };
}
const renderAdminRequests=seq=>renderAdminContent(seq,'request');
let admRevMode='public';
const admRevModeHTML=()=>`<div class="tabs subtabs" role="tablist" style="margin-bottom:8px">${[['public','家長評老師（公開）'],['internal','老師評家長（不公開）']].map(([k,n])=>`<button type="button" role="tab" data-revmode="${k}" class="${admRevMode===k?'active':''}" aria-selected="${admRevMode===k}">${n}</button>`).join('')}</div>`;
function bindRevMode(seq){$$('#admBody [data-revmode]').forEach(b=>{b.onclick=e=>{e.stopPropagation();admRevMode=b.dataset.revmode;renderAdminReviews(seq);};});}
const TSR_COLS=[['score_attitude','學習態度'],['score_cooperation','配合程度'],['score_punctual','準時程度'],['score_comm','溝通情況']];
async function renderAdminStudentReviews(seq){
  const body=$('#admBody');if(!body)return;
  body.onclick=null;body.onsubmit=null;
  body.innerHTML=loadingHTML;
  let list;
  try{list=await Store.adminListStudentReviews();}catch(e){if(seq===navSeq&&$('#admBody'))body.innerHTML=errorHTML(e);return;}
  if(seq!==navSeq||!$('#admBody'))return;
  body.innerHTML=`${admRevModeHTML()}<p class="note" style="margin:0 0 10px">老師對家長的評價。可用來了解哪些家長常不回應或配合度低。</p>
    ${admDateBar('tsr','評價日期')}<p class="note" id="admCount" role="status" style="margin:6px 0"></p><div id="admList"></div>`;
  const draw=()=>{const l=list.filter(v=>admIn('tsr',v.created_at));
    $('#admCount').textContent=`共 ${l.length} 則評價${admRange('tsr')}`;
    $('#admList').innerHTML=admList('g-rev3',['日期','老師 → 學生','分數'],l.map(v=>admTr('g-rev3','',[tpDate(v.created_at),`<b>${esc(v.teacher_name||'（老師已刪除）')}</b><small>${esc(v.student_label||'')}</small>`,`★ ${Number(v.overall)||0}`],
      `<p class="note" style="margin:6px 0 0">${TSR_COLS.map(([k,n])=>v[k]!=null?`${n} ${Number(v[k])}/5`:'').filter(Boolean).join('｜')}</p>
      <p class="note admtext"><strong>內容：</strong>${v.comment?esc(v.comment):'（沒有文字）'}</p>
      <p class="note" style="margin:2px 0 0"><strong>需求：</strong>${v.request_id?'#'+Number(v.request_id)+' ':''}${esc([v.level,v.subject?subjLabel(v.subject):'',v.district].filter(Boolean).join('／'))}｜<strong>家長：</strong>${v.parent_email?esc(v.parent_email):'—'}</p>`)),'沒有老師給家長的評價。');};
  draw();bindAdmDate('tsr',draw);
  bindRevMode(seq);
}
const renderAdminReviews=seq=>admRevMode==='internal'?renderAdminStudentReviews(seq):renderAdminContent(seq,'review');
/* 信件：寄信開關、用量、每封信的效果與寄送紀錄 */
const EM_KIND={report:['管理者','收到檢舉，請處理','收到後有處理'],teacher_selected:['老師','家長選擇您，請解鎖','收到後有解鎖'],parent_interest:['家長','有老師表達意願，請選擇','收到後有選老師'],parent_reselect:['家長','沒談好，請重選老師','收到後有重選'],teacher_pending:['管理者','有老師等待審核','收到後有審核'],teacher_result:['老師','審核結果通知','收到後有接單']};
const EM_ST={pending:['等待寄出','pending'],sending:['寄送中','pending'],sent:['已寄出','approved'],skipped:['不用寄','suspended'],failed:['寄送失敗','rejected']};
const EM_MODE={off:['關閉','不會寄出任何信'],test:['測試','所有信都只寄到您的信箱'],live:['正式','寄給真正的老師和家長']};
const emTime=v=>v?new Date(v).toLocaleString('zh-TW',{timeZone:'Asia/Taipei',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}):'';
// 有信卡住或失敗：一句話寫原因和怎麼處理；正常時不顯示
function emHealthHTML(h){
  const st=Number(h&&h.stuck)||0,f=Number(h&&h.failed)||0,q=Number(h&&h.quota_wait)||0,w=String((h&&h.why)||''),l=[];
  if(st)l.push(`<b>有 ${st} 封信卡住了</b>，最早的一封應該在 ${emTime(h.since)} 寄出。${h.no_key?'原因：找不到 Resend 金鑰。請到 Supabase 重新填 RESEND_API_KEY，填好後會自動補寄。':'原因：寄信程式沒有正常執行。請把這個畫面截圖給 Claude 處理，修好後會自動補寄。'}`);
  if(f)l.push(`<b>有 ${f} 封信寄送失敗</b>。${/^40[13]/.test(w)?'原因：Resend 拒絕寄送，可能是金鑰失效或網域有問題。請先處理好，再':/^422/.test(w)?'原因：對方的信箱可能有問題。請先確認信箱，再':/^429/.test(w)?'原因：寄太多，超過 Resend 的額度。請明天再':'原因：可能是一時連不上 Resend。請'}到下面的「失敗」，點開那封信按「重新寄送」。`);
  return (l.length?`<div class="notice emwarn" role="alert">${l.map(x=>`<p>${x}</p>`).join('')}</div>`:'')+(q?`<div class="notice" role="status">今天的寄信額度用完了，還有 ${q} 封在等，早上 8 點後會自動繼續寄。</div>`:'');
}
async function renderAdminEmails(seq,health){
  const v=$('#admBody');if(!v)return;v.innerHTML=loadingHTML;
  let o,list;
  try{[o,list]=await Promise.all([Store.adminEmailOverview(),Store.adminListEmails(admDates.emails)]);}catch(e){if(seq===navSeq)v.innerHTML=errorHTML(e);return;}
  if(seq!==navSeq)return;
  let flt='all';
  const row=x=>{const k=EM_KIND[x.kind]||['','',''],st=EM_ST[x.status]||[x.status,'pending'];
    return admTr('g-em','',[emTime(x.sent_at||x.created_at),`<b>${esc(k[1])}</b><small>給${esc(k[0])}${x.is_test?'（測試）':''}</small>`,admBadge(st[0],st[1])+(x.status==='sent'?`<small class="${x.acted?'emok':''}">${x.acted?'✓ 有動作':'沒動作'}</small>`:'')],
      `<p class="note">${x.kind==='report'?`${x.report_dir==='p2t'?`被檢舉：老師 ${esc(x.report_target||'')}`:`被檢舉：家長（需求 ${esc(x.case_no||'')}）`}｜${esc(((RP_REASON[x.report_dir]||[]).find(a=>a[0]===x.report_reason)||['',''])[1])}`:x.kind.startsWith('teacher_p')||x.kind==='teacher_result'?`老師：${esc(x.teacher_name||'')}`:`${esc(x.case_no||'')}　${esc(x.level)}／${esc(subjLabel(x.req_subject))}｜${esc(x.district)}`}${x.teacher_name&&!['teacher_pending','teacher_result'].includes(x.kind)?`｜老師：${esc(x.teacher_name)}`:''}</p>
      <p class="note">${x.status==='sent'?`${emTime(x.sent_at)} 寄到 ${esc(x.sent_to||'')}${x.is_test?'（測試）':''}`:x.status==='pending'?`預計 ${emTime(x.send_after)} 寄出`:emTime(x.created_at)}${x.note?`　${esc(x.note)}`:''}</p>
      ${x.status==='sent'?`<p class="${x.acted?'emok':'note'}">${x.acted?'✓ '+esc(k[2]):'還沒有動作'}</p>`:''}
      ${x.status==='failed'?`<button type="button" class="btn ghost sm" data-emretry="${Number(x.id)}">重新寄送</button>`:''}`);};
  const draw=()=>{const l=list.filter(x=>flt==='all'||(flt==='pending'?['pending','sending'].includes(x.status):x.status===flt));
    $('#admCount').textContent=`共 ${l.length} 封${admRange('emails')}${list.length>=300?'，只列最新 300 封，更早的請用日期查':''}`;
    $('#emList').innerHTML=admList('g-em',['時間','信件','狀態'],l.map(row),'沒有符合的信件。');
    $$('[data-emf]',v).forEach(b=>b.setAttribute('aria-pressed',b.dataset.emf===flt));};
  v.innerHTML=`${emHealthHTML(health)}<div class="card"><h2>寄信開關</h2><div class="emchips">${Object.entries(EM_MODE).map(([k,m])=>`<button type="button" class="emc" data-emm="${k}" aria-pressed="${o.mode===k}">${m[0]}</button>`).join('')}</div>
      <p class="note" style="margin:8px 0 0">目前：<b>${EM_MODE[o.mode]?EM_MODE[o.mode].join('，'):''}</b>${o.mode==='test'?`（${esc(o.test_to)}）`:''}</p><div id="emMsg" role="status"></div></div>
    <div class="card"><h2>選用的通知</h2><label class="agree"><input type="checkbox" id="emPending"${o.notify_pending?' checked':''}> <span>有老師等待審核時，寄信通知我（會用掉寄信額度）</span></label><div id="emPendingMsg" role="status"></div></div>
    ${admSec('用量',admTable(null,[['今天已寄',`${Number(o.today)||0}／${Number(o.cap)||100} 封`],['近 30 天',`${Number(o.month)||0}／3000 封`],['等待寄出',`${Number(o.pending)||0} 封`],['失敗',`${Number(o.failed)||0} 封`]])+'<p class="note">寄送順序：1 檢舉（馬上寄，每天保留 10 封）→ 2 家長選擇老師 → 3 其他</p>')}
    ${admSec('效果（近 30 天）',admTable(['寄給誰｜信件','寄出','有動作','比例'],Object.entries(EM_KIND).map(([k,n])=>{const d=(o.kinds||{})[k]||{sent:0,acted:0};
      return [`${n[0]}｜${n[1]}<small>${n[2]}</small>`,Number(d.sent)||0,Number(d.acted)||0,pct(d.acted,d.sent)];})))}
    <section class="admsec"><h2>寄送紀錄</h2>${admDateBar('emails','日期')}<div class="emchips">${[['all','全部'],['pending','等待寄出'],['sent','已寄出'],['skipped','不用寄'],['failed','失敗']].map(([k,n])=>`<button type="button" class="emc" data-emf="${k}">${n}</button>`).join('')}</div><p class="note" id="admCount" role="status" style="margin:6px 0"></p><div id="emList"></div></section>`;
  draw();
  bindAdmDate('emails',async()=>{$('#emList').innerHTML=loadingHTML;try{const l=await Store.adminListEmails(admDates.emails);if(seq!==navSeq||!$('#emList'))return;list=l;draw();}catch(e){if($('#emList'))$('#emList').innerHTML=errorHTML(e);}});
  $$('[data-emf]',v).forEach(b=>{b.onclick=()=>{flt=b.dataset.emf;draw();};});
  $('#emPending').onchange=async e=>{const c=e.currentTarget,on=c.checked;c.disabled=true;
    try{await Store.adminSetNotifyPending(on);$('#emPendingMsg').innerHTML=`<p class="ok">${on?'已開啟，有老師等待審核時會寄信通知您。':'已關閉。'}</p>`;}
    catch(err){c.checked=!on;$('#emPendingMsg').innerHTML=`<p class="err">${esc(admError(err))}</p>`;}
    c.disabled=false;};
  $$('[data-emm]',v).forEach(b=>{b.onclick=async()=>{const m=b.dataset.emm;if(m===o.mode)return;
    if(!await askConfirm(`確定切換成「${EM_MODE[m][0]}」嗎？\n\n${EM_MODE[m][1]}。還沒寄出的信會取消。`,{title:'切換寄信模式',ok:'切換'}))return;
    b.disabled=true;try{await Store.adminSetEmailMode(m);renderAdmin(navSeq,`寄信已切換成「${EM_MODE[m][0]}」。`);}catch(e){b.disabled=false;$('#emMsg').innerHTML=`<p class="err">${esc(admError(e))}</p>`;}};});
  $('#emList').onclick=async e=>{const b=e.target.closest('[data-emretry]');if(!b)return;b.disabled=true;
    try{await Store.adminRetryEmail(b.dataset.emretry);renderAdmin(navSeq,'已重新排入寄送。');}catch(err){b.disabled=false;$('#emMsg').innerHTML=`<p class="err">${esc(admError(err))}</p>`;}};
}
/* 檢舉：看內容、標記處理狀態；停權與下架沿用原本的管理函式，原因會留在操作紀錄 */
const RP_ST={pending:['待處理','pending'],done:['已處理','approved'],invalid:['不成立','suspended']};
let repFilter='pending';
function renderAdminReports(list){
  const v=$('#admBody');if(!v)return;
  if(!list){v.innerHTML=errorHTML(new Error('load'));return;}
  const cnt=k=>list.filter(x=>(k==='all'||x.status===k)&&admIn('reports',x.created_at)).length;
  const row=x=>{const p=x.direction==='p2t',st=RP_ST[x.status],rs=(RP_REASON[x.direction].find(a=>a[0]===x.reason)||['',x.reason])[1];
    return admTr('g-rp',`data-rp="${Number(x.id)}"`,[tpDate(x.created_at),`<b>${esc(x.target_name||'（已刪除）')}</b><small>${p?'家長檢舉老師':'老師檢舉家長'}</small>`,esc(String(rs).split('（')[0]),admBadge(st[0],st[1])+banBadge(x)],`
      <p class="note">原因：<b>${esc(rs)}</b>　${emTime(x.created_at)}${x.case_no?`　需求 ${esc(x.case_no)}`:''}</p><div class="rpq">${esc(x.detail)}</div>
      <p class="note">檢舉人：${esc([x.reporter_teacher,x.reporter_email].filter(Boolean).join('｜')||'（帳號已刪除）')}（只有您看得到）</p>
      ${Number(x.reporters)>1?`<p class="err">${p?'這位老師':'這位家長'}已被 ${Number(x.reporters)} 位不同的${p?'家長':'老師'}檢舉</p>`:''}
      ${p&&x.teacher_status==='suspended'?'<p class="note">這位老師目前已停權。</p>':''}${!p&&x.request_status==='hidden'?'<p class="note">這筆需求目前已下架。</p>':''}
      <div class="row" style="margin-top:8px">${p?`${x.teacher_status==='approved'?`<a class="btn ghost sm" href="#teacher/${Number(x.teacher_id)}">看老師介紹</a><button type="button" class="btn ghost sm" data-rpa="act">停權老師</button>`:''}`
        :`${x.request_id?'<button type="button" class="btn ghost sm" data-rpa="see">看需求</button>':''}${['open','closed'].includes(x.request_status)?'<button type="button" class="btn ghost sm" data-rpa="act">下架需求</button>':''}${x.request_id?banBtn(x):''}`}
        ${x.status==='pending'?'<button type="button" class="btn cta sm" data-rpa="done">標記已處理</button><button type="button" class="btn ghost sm" data-rpa="invalid">不成立</button>':'<button type="button" class="btn ghost sm" data-rpa="pending">改回待處理</button>'}</div>
      ${admReasonForm()}`);};
  const draw=()=>{const l=list.filter(x=>admIn('reports',x.created_at)&&(repFilter==='all'||x.status===repFilter));
    v.innerHTML=`${admDateBar('reports','檢舉日期')}<div class="emchips">${[['pending','待處理'],['done','已處理'],['invalid','不成立'],['all','全部']].map(([k,n])=>`<button type="button" class="emc" data-rpf="${k}" aria-pressed="${k===repFilter}">${n} ${cnt(k)}</button>`).join('')}</div><p class="note" id="admCount" role="status" style="margin:6px 0">共 ${l.length} 筆${admRange('reports')}</p>${admList('g-rp',['日期','被檢舉','原因','狀態'],l.map(row),'沒有符合的檢舉。')}`;bindAdmDate('reports',draw);};
  draw();
  const find=el=>{const box=el.closest('.admtr');return [box,list.find(x=>Number(x.id)===Number(box.dataset.rp))];};
  v.onclick=async e=>{
    const f=e.target.closest('[data-rpf]');if(f){repFilter=f.dataset.rpf;draw();return;}
    if(e.target.closest('[data-adm="cancel"]')){e.target.closest('.admreason').hidden=true;return;}
    const bn=e.target.closest('[data-ban]');
    if(bn){const [box,x]=find(bn),fm=$('.admreason',box);if(bn.dataset.ban==='off')return liftBan(x.request_id,$('.rmsg',box),bn);
      fm.dataset.stop='1';fm.hidden=false;$('.admreason-title',fm).textContent='停權原因（必填，只記錄在後台）';$('.admreason-hint',fm).textContent=BAN_HINT;$('textarea',fm).value='';$('textarea',fm).focus();return;}
    const b=e.target.closest('[data-rpa]');if(!b)return;const [box,x]=find(b),a=b.dataset.rpa,p=x.direction==='p2t';
    if(a==='see'){delete admDates.requests;admReqFilter='all';admReqQuery=x.case_no||'';location.hash='#admin/requests';return;}
    if(a==='act'){const fm=$('.admreason',box);delete fm.dataset.stop;fm.hidden=false;
      $('.admreason-title',fm).textContent=p?'停權原因（必填，只記錄在後台）':'下架原因（必填，只記錄在後台）';
      $('.admreason-hint',fm).textContent=p?'停權後老師不會出現在搜尋結果，也不能接單或修改介紹。':'下架後老師看不到這筆需求，已解鎖的老師也會看不到聯絡資料。';
      $('textarea',fm).value='';$('textarea',fm).focus();return;}
    b.disabled=true;
    try{await Store.adminSetReportStatus(x.id,a);renderAdmin(navSeq,`檢舉已標記為「${RP_ST[a][0]}」。`);}
    catch(err){b.disabled=false;$('.rmsg',box).innerHTML=`<p class="err">${esc(admError(err))}</p>`;}};
  v.onsubmit=async e=>{const fm=e.target.closest('.admreason');if(!fm)return;e.preventDefault();
    const [box,x]=find(fm),p=x.direction==='p2t',why=$('textarea',fm).value.trim(),msg=$('.rmsg',box);
    if(!why){msg.innerHTML='<p class="err">請填寫原因。</p>';return;}
    if(fm.dataset.stop)return doBan(x.request_id,why,msg,$('button[type=submit]',fm));
    if(!await askConfirm(`確定將「${p?x.target_name:x.case_no}」${p?'停權':'下架'}嗎？\n\n原因：${why}`))return;
    const b=$('button[type=submit]',fm);b.disabled=true;
    try{if(p){await Store.adminSetTeacherStatus(x.teacher_id,'suspended',why);Store._cache.p=null;}else await Store.adminSetRequestStatus(x.request_id,'hidden',why);
      renderAdmin(navSeq,`${p?'老師已停權':'需求已下架'}。這筆檢舉處理完後，請記得按「標記已處理」。`);}
    catch(err){b.disabled=false;msg.innerHTML=`<p class="err">${esc(admError(err))}</p>`;}};
}
async function renderAdminFee(seq){
  const v=$('#admBody');if(!v)return;
  v.innerHTML=loadingHTML;
  let fee,sum,hist;
  let lim=null;
  try{[fee,sum,hist,lim]=await Promise.all([Store.getUnlockFee(),Store.adminSummary(),Store.listFeeHistory(),Store.getWeeklyLimit().catch(()=>null)]);}catch(e){if(seq===navSeq&&$('#admBody'))v.innerHTML=errorHTML(e);return;}
  if(seq!==navSeq||!$('#admBody'))return;
  const rate=Number(sum.selections)>0?Math.round(Number(sum.unlocks)/Number(sum.selections)*100)+'%':'—';
  v.innerHTML=`<div class="card"><h2>媒合收費設定</h2>
      <p>目前老師解鎖費用：<strong>${esc(ntd(fee.fee))}</strong>（新台幣，固定費用，每位老師每筆需求解鎖一次）</p>
      <form id="feeForm" class="row" style="align-items:flex-end" novalidate>
        <label>新的解鎖費用（NT$，0 到 10000 的整數）<br><input id="feeInput" type="number" inputmode="numeric" min="0" max="10000" step="1" value="${Number(fee.fee)}" required></label>
        <button class="btn cta" type="submit">儲存費用</button></form>
      <div id="feeMsg" role="status"></div>
      <p class="note">修改後只影響「之後」的解鎖；已解鎖的需求會保留當時的費用。目前沒有串接任何金流，費用為 NT$0 時仍會留下每一筆解鎖紀錄。</p></div>
    <div class="card"><h2>每週接單上限</h2>
      <p>目前每位老師每週最多接單：<strong>${lim!=null?Number(lim)+' 次':'讀取失敗'}</strong>（每週一 00:00 台灣時間重新計算；取消接單不退還；家長邀請不佔次數）</p>
      <form id="limForm" class="row" style="align-items:flex-end" novalidate>
        <label>新的每週上限（1 到 100 的整數）<br><input id="limInput" type="number" inputmode="numeric" min="1" max="100" step="1" value="${lim!=null?Number(lim):10}" required></label>
        <button class="btn cta" type="submit">儲存上限</button></form>
      <div id="limMsg" role="status"></div>
      <p class="note">修改後立即生效，本週已用的次數照算。例如老師本週已接 8 次，上限從 10 改成 5，本週就不能再接單。</p></div>
    ${admSec('解鎖統計',admTable(null,[['需求',Number(sum.requests)],['老師接單',Number(sum.applications)],['家長選擇紀錄',Number(sum.selections)],['成功解鎖',Number(sum.unlocks)],['選擇後解鎖率',esc(rate)],['收費解鎖',Number(sum.paid_unlocks)],['累計解鎖費用',esc(ntd(sum.revenue))]]))}
    ${admSec('調價紀錄（最近 10 筆）',hist.length?admTable(['時間','原本','改成'],hist.map(h=>[esc(timeText(h.changed_at)),esc(ntd(h.old_fee)),esc(ntd(h.new_fee))])):'<p class="note">尚未調整過費用。</p>')}`;
  $('#limForm').onsubmit=async ev=>{
    ev.preventDefault();
    const raw=$('#limInput').value.trim(),msg=$('#limMsg');
    if(!/^\d{1,3}$/.test(raw)||Number(raw)<1||Number(raw)>100){msg.innerHTML='<p class="err">請輸入 1 到 100 之間的整數。</p>';return;}
    const n=Number(raw);
    if(lim!=null&&n===Number(lim)){msg.innerHTML='<p class="note">上限沒有變更。</p>';return;}
    if(!await askConfirm(`確定將每週接單上限${lim!=null?`從 ${lim} 次`:''}改為 ${n} 次嗎？\n\n立即生效，本週已用的次數照算。`))return;
    const btn=ev.target.querySelector('button');btn.disabled=true;
    try{await Store.adminSetWeeklyLimit(n);renderAdmin(navSeq,`每週接單上限已更新為 ${n} 次。`);}
    catch(e){btn.disabled=false;msg.innerHTML=`<p class="err">${esc(admError(e))}</p>`;}
  };
  $('#feeForm').onsubmit=async ev=>{
    ev.preventDefault();
    const raw=$('#feeInput').value.trim(),msg=$('#feeMsg');
    if(!/^\d{1,5}$/.test(raw)||Number(raw)>10000){msg.innerHTML='<p class="err">請輸入 0 到 10000 之間的整數。</p>';return;}
    const n=Number(raw);
    if(n===Number(fee.fee)){msg.innerHTML='<p class="note">費用沒有變更。</p>';return;}
    if(!await askConfirm(`確定將老師解鎖費用從 ${ntd(fee.fee)} 改為 ${ntd(n)} 嗎？\n\n只影響之後的解鎖；已解鎖的需求保留當時的費用。`))return;
    const btn=ev.target.querySelector('button');btn.disabled=true;
    try{await Store.setUnlockFee(n);renderAdmin(navSeq,`解鎖費用已更新為 ${ntd(n)}。`);}
    catch(e){btn.disabled=false;msg.innerHTML=`<p class="err">${esc(friendlyWriteError(e))}</p>`;}
  };
}
async function renderDashboard(seq){
  const v=$('#dashboardView');if(!v)return;
  if(!DB){v.innerHTML='<div class="notice" role="alert">目前無法連線到資料庫。</div>';return;}
  v.innerHTML=loadingHTML;
  await Auth.whenReady;if(seq!==navSeq)return;
  if(!Auth.user){renderLoginPrompt(v,'老師管理頁需要先使用 Google 登入。');return;}
  let me;
  try{me=await Store.getMyTeacher();}catch(e){if(seq===navSeq)v.innerHTML=errorHTML(e);return;}
  if(seq!==navSeq)return;
  const t=me.teacher;
  if(!t){v.innerHTML='<div class="notice">您還沒有建立老師介紹。</div><p><a class="btn cta" href="#become">建立老師介紹</a></p>';return;}
  let tcon={agreed:true};
  if(t.status!=='suspended'){try{tcon=await Store.myTeacherConsent();}catch(e){}if(seq!==navSeq)return;}   // 讀取失敗就先不擋
  if(!tcon.agreed){   // 之前登記、還沒有同意紀錄的老師：先補勾
    v.innerHTML=`<h2>請先確認平台規則</h2><p>平台新增了老師的確認事項。勾選後就能繼續使用，您的介紹不受影響。</p><div class="card form" id="tcGate">${tconsentHTML('')}<button class="btn cta" type="button" id="tcGo">確認並繼續</button><div id="tcMsg" role="status" aria-live="polite"></div></div>`;
    bindTconsent($('#tcGate'));
    $('#tcGo').onclick=async e=>{const g=$('#tcGate'),n=checkTconsent(g),b=e.currentTarget;
      if(n){$('#tcMsg').innerHTML=`<p class="err">${tcMissing(n)}</p>`;$('.tci.bad',g).scrollIntoView({block:'center'});return;}
      b.disabled=true;try{await Store.recordTeacherConsent(readTconsent(g,tcon.social));renderDashboard(++navSeq);window.scrollTo(0,0);}
      catch(err){b.disabled=false;$('#tcMsg').innerHTML=`<p class="err">${esc(friendlyWriteError(err))}</p>`;}};
    return;}
  const tab=location.hash.replace(/^#/,'').split('?')[0].split('/')[1]||(t.status==='approved'?'applications':'profile');  // 預設：審核通過→我的接單；尚未通過→我的介紹
  let selN=0;  // 要老師處理的需求數（讓老師登入後一眼看到）
  let myApps=null;
  if(t.status==='approved'){try{myApps=await Store.listMyApplications();selN=tNeedN(myApps);}catch(e){}}
  if(seq!==navSeq)return;
  const tabsHTML=`<nav class="tabs" aria-label="老師管理選單">${[['applications','我的接單','#dashboard/applications'],['match','媒合成功','#dashboard/match'],['requests','找學生','#dashboard/requests'],['profile','我的介紹','#dashboard/profile']].map(x=>`<a href="${x[2]}" class="${tab===x[0]?'active':''}"${x[0]==='requests'?' data-sep="1"':''}${tab===x[0]?' aria-current="page"':''}>${x[1]}${x[0]==='applications'?`<span class="count" id="tNeedN" aria-label="${selN} 筆需要您處理"${selN?'':' hidden'}>${selN}</span>`:''}${x[0]==='match'?'<span class="count" id="tMatchN" aria-label="待評價家長" hidden></span>':''}${x[0]==='requests'?'<span class="count soft" id="boardTabCount" hidden></span>':''}</a>`).join('')}</nav>`;
  if(t.status==='approved')Store.listOpenRequests().then(l=>{boardCache=l;if(seq===navSeq)setBoardCount(l.filter(r=>!r.applied).length);}).catch(()=>{});   // 「找學生」分頁上的數字＝目前可接的需求數
  // 「媒合成功」分頁數字（待評價家長）：我的接單、媒合成功兩頁由 renderMyApps 填；找學生、我的介紹在這裡填（條件要和 rank 4 一致）
  const mt=(tab==='requests'||tab==='profile')&&myApps?myApps.filter(a=>a.unlocked_at&&a.match_state==='matched'):[];
  if(mt.length)Store.myClassReviews().then(l=>{if(seq!==navSeq)return;const ok=new Set((l||[]).map(x=>Number(x.request_id))),n=mt.filter(a=>!ok.has(Number(a.request_id))).length,c=$('#tMatchN');if(c){c.textContent=n;c.hidden=!n;}}).catch(()=>{});
  // 「找學生」是上方獨立按鈕；我的接單的步驟：等家長 → 解鎖資料 → 聯絡家長 → 成功 ｜ 已結束
  if(tab==='requests'){v.innerHTML=tabsHTML+'<h2>找學生</h2><div id="tabBody"></div>';renderBoard(t,seq);return;}   // 每次進入都重新讀取
  if(tab==='applications'||tab==='match'){myAppsMatchTab=tab==='match';v.innerHTML=tabsHTML+`<h2>${tab==='match'?'媒合成功':'我的接單'}</h2><div id="tabBody"></div>`;renderMyApps(t,seq,{list:myApps||undefined,fresh:!appTabKeep});appTabKeep=false;return;}
  const ST={
    pending:['審核中','pending','您的介紹正在等待平台審核。審核通過後才會出現在家長的搜尋結果。'],
    approved:['已通過','approved',t.searchable?'您的介紹已公開，家長可以在搜尋中找到您。':'您的介紹已通過審核，目前設定為不公開，家長在「找老師」搜尋不到您。'],
    rejected:['未通過','rejected','審核未通過。'+(t.reject_reason?'原因：'+t.reject_reason+'。':'')+'改好後請重新送審。'],
    suspended:['已停權','suspended','您的帳號已被停權，目前無法修改資料。如有疑問請聯絡平台管理者。']
  }[t.status]||[t.status,'pending',''];
  const p=me.private,ed=me.edit,rej=t.status==='rejected';
  const edCard=!ed?'':`<div class="card edcard ${ed.status==='rejected'?'rej':'wait'}"><div class="edban"><b>${ed.status==='rejected'?'這次修改未通過':'修改審核中'}</b>${ed.status==='rejected'?`原因：${esc(ed.reject_reason||'')}。家長目前看到的仍是上次通過的內容，沒有受到影響。`:'黃框是這次修改的欄位。「家長目前看到」的內容在通過前都不會變。'}</div>
    ${editCompareHTML(t,ed,ed.status==='rejected'?'未通過':'審核中')}
    <div class="row" style="margin-top:8px">${ed.status==='rejected'?'<button type="button" class="btn cta sm" id="edGo">繼續修改再送審</button><button type="button" class="btn ghost sm" id="edDrop">放棄修改</button>':'<button type="button" class="btn ghost sm" id="edDrop">撤回這次修改</button>'}</div><div id="edMsg" role="status"></div></div>`;
  v.innerHTML=`${tabsHTML}<h2>我的介紹</h2>${flash?`<div class="ok" role="status">${esc(flash)}</div>`:''}
    ${rej?`<div class="card rscard rej"><p class="rsbig">審核未通過，請修改後重新送審</p>${t.reject_reason?`<div class="rswhy">原因：${esc(t.reject_reason)}</div>`:''}<ol><li>依照原因修改</li><li>按最下面的「改好了，重新送審」</li></ol>`
      :t.status==='pending'&&t.resubmitted_at?`<div class="card rscard wait"><p class="rsbig">已重新送審，等待審核中</p><p style="margin:0">送出時間：${esc(emTime(t.resubmitted_at))}<br>不用再做其他動作。通過後，家長就能在「找老師」看到您。</p>`
      :`<div class="card dtop"><h2>審核狀態　<span class="badge ${ST[1]}">${esc(ST[0])}</span></h2><p>${esc(ST[2])}</p>`}
    ${t.status==='approved'&&t.searchable?`<a class="btn ghost" href="#teacher/${t.id}">查看我的介紹</a>`:''}</div>${edCard}
    ${t.status==='suspended'?'':`<div class="card dtop fulltip"><b>${isFull(t)?'完整介紹':'目前是快速介紹'}</b>${isFull(t)?'家長會看到「完整介紹」標章。':'在第 2 區「基本資料」填上高中母校、會考成績、學測成績其中兩項（約 1 分鐘），會顯示「完整介紹」標章，在找老師裡排得更前面。'}
      <div class="fbar"><i style="width:${fullPct(t)}%"></i></div><small>介紹完整度 ${fullPct(t)}%</small></div>`}
    ${t.status==='suspended'?'':`<div class="card dtop" id="searchCard"><h2>搜尋設定</h2><label class="agree"><input type="checkbox" id="searchToggle"${t.searchable?' checked':''}> <span>在「找老師」公開我的介紹，讓家長可以搜尋並邀請我</span></label>
      <p class="note" style="margin:6px 0 0">關閉後：家長搜尋不到您，也無法主動邀請您；您仍然可以在「找學生」接單，被您接單的家長看得到您的介紹。切換不需要重新審核，立即生效。</p><div id="searchMsg" role="status"></div></div>${SHOW_SOCIAL?`<div class="card" id="socialCard"><h2>社群宣傳</h2><label class="agree"><input type="checkbox" id="socialToggle"${tcon.social?' checked':''}> <span>${SOCIAL_TEXT}</span></label><div id="socialMsg" role="status"></div></div>`:''}`}
    <p class="note" id="rvNote">${rej?'電話與 Email 不會公開。</p>':t.status==='approved'?`有「${IC_RV}」的欄位，改了要等平台審核，審核期間家長會看到原本的內容，您不會被下架。其他欄位存檔後馬上生效。</p>`:`修改姓名、學校、科系、身分、高中母校、會考與學測成績、成績與獎項、自我介紹後，需要經過審核；審核期間家長仍會看到上次通過的內容，您不會被下架。修改時薪、科目、上課地區、上課時段與試教會立即生效。電話與 Email 不會公開。</p>`}
    <div class="card avcard" id="avatarCard"><h2>大頭照</h2>
      <div class="avrow"><div id="avPreview">${avatarTag(t,'av lg')}</div>
        <div><p class="note" style="margin:0 0 8px">支援 JPG、PNG、WebP，單張最大 2MB。上傳前會自動裁成正方形並壓縮。${rej?'換好後請按最下面的「改好了，重新送審」。':'更換照片不需要重新審核。'}</p>
        <div class="row" id="avBtns">${t.status==='suspended'?'':`<label class="btn cta" for="avFile">${t.avatar_url?'更換照片':'上傳照片'}</label>${t.avatar_url?'<button type="button" class="btn ghost" id="avDel">刪除照片</button>':''}`}</div>
        <div class="row" id="avConfirm" hidden><button type="button" class="btn cta" id="avSave">使用這張照片</button><button type="button" class="btn ghost" id="avCancel">取消</button></div>
        <input type="file" id="avFile" accept="image/jpeg,image/png,image/webp" hidden></div></div>
      <div id="avMsg" role="status"></div></div>
    ${t.status==='suspended'?'':`<div class="card" id="photosCard"></div>`}
    ${p?'':'<div class="notice">尚未儲存聯絡資料（Email、電話），請填寫後按「儲存修改」。</div>'}
    <form class="card form" id="dashForm" novalidate></form>
    <div class="row"><button class="btn ghost" type="button" id="dashLogout">登出</button></div><div id="dashLogoutMsg" role="status"></div>
    ${rej?'<div class="rspad"></div><div class="rsbar"><p id="rsMsg" role="status">還沒送審，平台看不到您的修改</p><button class="btn cta" type="button" id="rsGo">改好了，重新送審'+FINGER+'</button></div>':''}`;
  flash='';
  if($('#socialToggle'))$('#socialToggle').onchange=async e=>{
    const cb=e.currentTarget,on=cb.checked;cb.disabled=true;
    try{await Store.setTeacherSocial(on);$('#socialMsg').innerHTML=`<p class="ok">${on?'已同意社群宣傳。':'已取消社群宣傳。'}</p>`;}
    catch(err){cb.checked=!on;$('#socialMsg').innerHTML=`<p class="err">${esc(friendlyWriteError(err))}</p>`;}
    cb.disabled=false;};
  if($('#searchToggle'))$('#searchToggle').onchange=async e=>{
    const cb=e.currentTarget,on=cb.checked;cb.disabled=true;
    try{await Store.updateMyTeacher(t.id,{searchable:on});Store._cache.p=null;flash=on?'已公開您的介紹，家長可以搜尋到您。':'已設定為不公開，家長在「找老師」搜尋不到您。';renderDashboard(++navSeq);}
    catch(err){cb.checked=!on;cb.disabled=false;$('#searchMsg').innerHTML=`<p class="err">${esc(friendlyWriteError(err))}</p>`;}
  };
  setupForm($('#dashForm'),TUTOR_FIELDS,async d=>{
    const ch=diffTeacher(t,d),pc=!p||d.email!==p.email||d.phone!==p.phone;
    const base=ed?Object.assign({},t,Object.fromEntries(REVIEW_FIELDS.map(k=>[k,ed[k]]))):t;   // 有修改申請時，以修改內容當作目前表單的起點
    if(!rej&&!Object.keys(diffTeacher(base,d)).length&&!pc&&!(ed&&ed.status==='rejected'))return {saved:true,message:'沒有任何變更。'};
    if(t.status==='approved'&&REVIEW_FIELDS.some(k=>k in ch)&&!await askConfirm('您修改了需要審核的介紹內容。審核期間，家長仍會看到上次通過的內容，您也不會被下架。確定要送出審核嗎？',{title:'送出審核',ok:'確定送審',cancel:'返回'}))return {cancelled:true};
    if(rej&&pc)await Store.savePrivate(t.id,{email:d.email,phone:d.phone,line:d.line||''});   // 未通過：聯絡資料先存，最後才送審
    if(Object.keys(ch).length)await Store.updateMyTeacher(t.id,ch);
    if(!rej&&pc)await Store.savePrivate(t.id,{email:d.email,phone:d.phone,line:d.line||''});
    if(rej){await Store.resubmitMyTeacher();flash='';return {saved:true,message:'已重新送審。',after:async()=>{await renderDashboard(++navSeq);scrollTo(0,0);rsDone();}};}
    flash=t.status==='approved'&&REVIEW_FIELDS.some(k=>k in ch)?'已儲存。修改的內容已送出審核，通過前家長仍會看到原本的內容。':'已儲存。';
    return {saved:true,message:flash,after:()=>renderDashboard(++navSeq)};
  },'儲存修改','',{demo:false,disabled:t.status==='suspended',values:{
    name:t.name,email:(p&&p.email)||Auth.user.email||'',phone:(p&&p.phone)||'',line:(p&&p.line)||'',university:[t.university,t.dept].filter(Boolean).join(' '),grade:t.grade,
    levels:t.levels,subjects:t.subjects,districts:t.districts,rates:t.rates,exp:t.exp,intro:t.intro,philosophy:t.philosophy,
    high_school:t.high_school,cap_score:t.cap_score,gsat:t.gsat,scores:t.scores,awards:t.awards,features:t.features,slots:t.slots,trial:t.trial,
    ...(ed?Object.fromEntries(REVIEW_FIELDS.map(k=>[k,ed[k]||''])):{})}});
  if(rej){   // 未通過：整頁只有最下面一個按鈕，按下去先存檔再送審
    const f=$('#dashForm'),go=$('#rsGo'),m=$('#rsMsg'),src=$('#dashFormMsg'),sb=$('button[type=submit]',f);sb.hidden=true;sb.style.display='none';src.hidden=true;
    new MutationObserver(()=>{const x=src.textContent.trim(),er=$('.err',src);m.textContent=x||'還沒送審，平台看不到您的修改';go.disabled=!!x&&!er;}).observe(src,{childList:true,subtree:true});
    go.onclick=()=>{if(!$('#avConfirm').hidden){m.textContent='大頭照還沒儲存，請先按「使用這張照片」或「取消」';$('#avatarCard').scrollIntoView({block:'center'});return;}
      f.requestSubmit();};
  }
  setupHighlights($('#dashForm'),t);
  if(t.status==='approved'&&$('.reqtip',$('#dashForm'))){$('#rvNote').classList.add('rvnote');$('.reqtip',$('#dashForm')).after($('#rvNote'));}   // 「審」的說明放進表格，跟 * 的說明放一起
  if(t.status==='approved')REVIEW_FIELDS.forEach(k=>{   // 已公開的老師：改了要審核的欄位，名稱後面加小字「審」
    const b=$(`#dashForm [data-f="${k}"]`),l=b&&$('label',b);if(l)l.insertAdjacentHTML('beforeend',IC_RV);});
  placeDashCards($('#dashForm'));
  setupAvatarCard(t);setupPhotosCard(t);
  if($('#edGo'))$('#edGo').onclick=()=>{const f=$('#dashForm');f.scrollIntoView({behavior:'smooth',block:'start'});const x=f.querySelector('textarea,input');if(x)setTimeout(()=>x.focus(),400);};
  if($('#edDrop'))$('#edDrop').onclick=async e=>{
    const b=e.currentTarget;   // 等待確認後 e.currentTarget 會變空，先記下按鈕
    if(!await askConfirm(ed.status==='rejected'?'放棄後會刪除這次未通過的修改，介紹回到目前公開的內容。確定要放棄嗎？':'撤回後這次修改不會送審，介紹回到目前公開的內容。確定要撤回嗎？',ed.status==='rejected'?{title:'放棄修改',ok:'確定放棄',cancel:'返回'}:{title:'撤回修改',ok:'確定撤回',cancel:'返回'}))return;
    b.disabled=true;
    try{await Store.discardProfileEdit();flash=ed.status==='rejected'?'已放棄修改，介紹回到目前公開的內容。':'已撤回修改，介紹回到目前公開的內容。';renderDashboard(++navSeq);}
    catch(err){b.disabled=false;$('#edMsg').innerHTML=`<p class="err">${esc(friendlyWriteError(err))}</p>`;}
  };
  $('#dashLogout').onclick=async e=>{const b=e.currentTarget;
    b.disabled=true;
    try{await Auth.signOut();}catch(err){b.disabled=false;$('#dashLogoutMsg').innerHTML='<p class="err">登出失敗，請稍後再試。</p>';}
  };
}
// 重新送審成功的大提示
function rsDone(){
  const d=document.createElement('dialog');d.className='cfm rsdone';
  d.innerHTML='<div class="rstick" aria-hidden="true">✓</div><h2>已重新送審</h2><p class="cfm-text">平台會再次審核您的介紹，不用再做其他動作。</p><button type="button" class="btn cta">知道了</button>';
  const x=()=>{d.close();d.remove();};d.addEventListener('cancel',e=>{e.preventDefault();x();});$('button',d).onclick=x;
  document.body.appendChild(d);d.showModal();
}
// 管理頁：「更多照片」放進表單當第 3 區（後面的編號往後順延），「社群宣傳」放在最後一區下面
function placeDashCards(form){
  const ph=$('#photosCard'),so=$('#socialCard'),b=$$('.fbox[data-sec]',form);
  if(ph&&b[1]){ph.className='fbox tpub';b[1].after(ph);b.slice(2).forEach(x=>{const n=$('.fsecno',x);n.textContent=Number(n.textContent)+1;});}
  if(so&&b.length){so.className='fbox tpub';const h=$('h2',so);h.outerHTML='<div class="fsec inline"><h3>社群宣傳</h3></div>';b[b.length-1].after(so);}
}
function setupPhotosCard(t){
  const box=$('#photosCard');if(!box)return;
  const draw=(m='')=>{
    box.innerHTML=`<div class="fsec inline"><h3><span class="fsecno">3</span>更多照片（${t.photos.length}／${PHOTO_MAX}）</h3><span class="fsechint">家長看得到</span></div><p class="note" style="margin:0">最多 ${PHOTO_MAX} 張，家長點進您的介紹就能看到。可以放上課、生活或得獎的照片，${t.status==='approved'?'新增後會立即公開':'審核通過後會公開'}。</p>
      <div class="tpphotos">${t.photos.map((x,i)=>`<div class="phbox"><img src="${esc(avatarSrc(x)||'')}" alt="照片 ${i+1}"><button type="button" class="phdel" data-ph="${i}" aria-label="刪除照片 ${i+1}">✕</button></div>`).join('')}${'<label class="phadd" for="phFile"><b>＋</b>新增照片</label>'.repeat(Math.max(0,PHOTO_MAX-t.photos.length))}</div>
      <input type="file" id="phFile" accept="image/jpeg,image/png,image/webp" hidden>
      <p class="note" style="margin:8px 0 0">${PHOTO_RULES}</p><div id="phMsg" role="status">${m}</div>`;
    const lock=on=>{$$('.phdel',box).forEach(b=>{b.disabled=on;});$('#phFile').disabled=on;$$('.phadd',box).forEach(l=>l.classList.toggle('disabled',on));};
    const say=(c,x)=>{$('#phMsg').innerHTML=`<p class="${c}">${esc(x)}</p>`;};
    $('#phFile').onchange=async e=>{
      const f=e.target.files&&e.target.files[0];if(!f)return;lock(true);say('note','上傳中…');
      try{t.photos=await Store.addPhoto(t,await preparePhoto(f));draw(`<p class="ok">照片已新增${t.status==='approved'?'，家長現在就看得到':t.status==='rejected'?'，但還沒送審':''}。</p>`);}
      catch(err){lock(false);e.target.value='';say('err',avatarError(err));}
    };
    $$('.phdel',box).forEach(b=>{b.onclick=async()=>{
      if(!await askConfirm('刪除後家長就看不到這張照片，確定要刪除嗎？',{title:'刪除照片',ok:'刪除'}))return;
      lock(true);say('note','刪除中…');
      try{t.photos=await Store.deletePhoto(t.id,t.photos[Number(b.dataset.ph)]);draw('<p class="ok">照片已刪除。</p>');}
      catch(err){lock(false);say('err',avatarError(err));}
    };});
  };
  draw();
}
function setupAvatarCard(t){
  const file=$('#avFile'),msg=$('#avMsg'),prev=$('#avPreview');if(!file)return;
  let blob=null,blobUrl=null;
  const reset=()=>{if(blobUrl)URL.revokeObjectURL(blobUrl);blob=blobUrl=null;file.value='';prev.innerHTML=avatarTag(t,'av lg');$('#avBtns').hidden=false;$('#avConfirm').hidden=true;};
  const busy=on=>$$('#avatarCard button,#avatarCard label.btn').forEach(b=>{b.disabled=on;b.classList.toggle('disabled',on);});
  file.onchange=async()=>{
    const f=file.files&&file.files[0];if(!f)return;
    msg.innerHTML='<p class="note">正在處理圖片…</p>';
    try{blob=await prepareAvatar(f);}catch(e){reset();msg.innerHTML=`<p class="err">${esc(avatarError(e))}</p>`;return;}
    blobUrl=URL.createObjectURL(blob);
    prev.innerHTML=`<img class="av lg avimg" src="${blobUrl}" alt="預覽">`;
    $('#avBtns').hidden=true;$('#avConfirm').hidden=false;
    msg.innerHTML=`<p class="note">預覽（壓縮後約 ${Math.max(1,Math.round(blob.size/1024))} KB），確認後按「使用這張照片」。</p>`;
  };
  $('#avCancel').onclick=()=>{reset();msg.innerHTML='';};
  $('#avSave').onclick=async()=>{
    if(!blob)return;busy(true);msg.innerHTML='<p class="note">上傳中…</p>';
    try{const nt=await Store.uploadAvatar(t,blob);t.avatar_url=nt.avatar_url;reset();busy(false);
      $('#avBtns').innerHTML='<label class="btn cta" for="avFile">更換照片</label><button type="button" class="btn ghost" id="avDel">刪除照片</button>';bindDel();
      msg.innerHTML=`<p class="ok">大頭照已更新${t.status==='rejected'?'，但還沒送審':''}。</p>`;const df=$('#dashForm');if(df&&df._hiDraw)df._hiDraw();}
    catch(e){busy(false);msg.innerHTML=`<p class="err">${esc(avatarError(e))}</p>`;}
  };
  const bindDel=()=>{const d=$('#avDel');if(!d)return;d.onclick=async()=>{
    if(!await askConfirm('刪除後會改回預設頭像，確定要刪除大頭照嗎？',{title:'刪除大頭照',ok:'刪除'}))return;
    busy(true);msg.innerHTML='<p class="note">刪除中…</p>';
    try{await Store.deleteAvatar(t);t.avatar_url=null;reset();busy(false);
      $('#avBtns').innerHTML='<label class="btn cta" for="avFile">上傳照片</label>';msg.innerHTML='<p class="ok">已刪除大頭照，改回預設頭像。</p>';const df=$('#dashForm');if(df&&df._hiDraw)df._hiDraw();}
    catch(e){busy(false);msg.innerHTML=`<p class="err">${esc(avatarError(e))}</p>`;}
  };};
  bindDel();
}
let reqFlash='',reqTab='mine',pendingInvite=null;  // pendingInvite：從老師介紹頁按「邀請老師」但還沒有需求時，發布後自動邀請
// 「我有需求」底下的三顆分頁按鈕：我發布的需求／找老師／發布新需求
const parentTabsHTML=cur=>`<nav class="tabs" aria-label="需求選單">${[['mine','我的發布','#request'],['match','媒合成功','#request/match'],['search','找老師','#search'],['new','發布新需求','#request/new']].map(x=>`<a href="${x[2]}" class="${cur===x[0]?'active':''}"${x[0]==='search'?' data-sep="1"':''}${cur===x[0]?' aria-current="page"':''}>${x[1]}${x[0]==='mine'||x[0]==='match'?`<span class="count" id="p${x[0]==='mine'?'Need':'Match'}N" hidden></span>`:''}</a>`).join('')}</nav>`;
// 家長分頁上的橘色數字：我的發布＝要家長處理（步驟 1、3）；媒合成功＝還沒評價老師。條件要和 loadMyRequests 的 stateOf 橘色（or）一致
function setParentCounts(reqs,apps,sels,mts,revs){
  const need=reqs.filter(r=>{if(r.status!=='open')return false;
    const sel=sels.find(x=>x.request_id===r.id&&x.status==='active');if(!sel)return true;
    const a=apps.find(x=>x.request_id===r.id&&Number(x.teacher_id)===Number(sel.teacher_id)),m=mts.find(x=>x.request_id===r.id);
    return !!(a&&a.unlocked)&&!(m&&m.parent_confirmed_at&&!m.matched_at);}).length;
  const rate=reqs.filter(r=>r.status==='matched'&&!revs.some(v=>v.request_id===r.id)).length;
  [['#pNeedN',need,'筆需要您處理'],['#pMatchN',rate,'位老師還沒評價']].forEach(([q,n,t])=>{$$(q).forEach(c=>{c.textContent=n;c.hidden=!n;c.setAttribute('aria-label',`${n} ${t}`);});});   // 「找老師」頁也有一排同樣的分頁，兩排都要更新
}
// 新手（沒登入，或沒發布過需求、也沒登記老師）：「找老師」「發布新需求」兩個分頁出現小手
const newbieHands=()=>$$('nav.tabs[aria-label="需求選單"]').forEach(n=>$$('a[href="#search"],a[href="#request/new"]',n).forEach(a=>{if(!$('.tapfinger',a))a.insertAdjacentHTML('beforeend',FINGER);}));
async function loadParentCounts(reqs){   // 讀不到就不顯示數字
  if(!DB)return;await Auth.whenReady;if(!Auth.user)return newbieHands();
  try{reqs=reqs||await Store.listMyRequests();if(!reqs.length){setParentCounts([],[],[],[],[]);if(!(await Store.getMyTeacher()).teacher)newbieHands();return;}
    setParentCounts(reqs,...await Promise.all([Store.listApplicants(),Store.listSelections(),Store.listMyMatches(),Store.myMatchReviews()]));}catch(e){}
}
const REQ_ST={open:['開放中','approved'],closed:['已關閉','suspended'],hidden:['已下架','rejected'],matched:['媒合成功','approved']};
// 家長流程圖：done＝已完成到第幾步（已完成的步驟顯示綠色 ✓）
// 老師流程圖：跟家長端同樣式；C 的說明跟著後台解鎖費（0 元＝推廣期間免費）
function tFlowHTML(done,fee){
  const st=[['尋找教學機會','主動接單，或等家長邀請'],['獲得家長選擇','家長看介紹後選擇您'],['取得聯絡資料',fee&&Number(fee.fee)>0?`付 ${ntd(fee.fee)} 解鎖`:'推廣期間免費解鎖'],['聯絡家長、媒合成功','累積好評，更多家長選您']];
  return `<ol class="flow4" aria-label="老師使用流程">${st.map(([b,sm],k)=>`<li><span class="fno">${'ABCD'[k]}</span><b>${b}</b><small>${esc(sm)}</small></li>`).join('')}</ol>
    <p class="note" style="margin:8px 0 12px">家長選擇您之後，按「解鎖」取得家長聯絡資料。需要更多學生，請到「找學生」。</p>`;
}
function flowHTML(done){
  const st=[['您發布需求','Google 登入，家長免費'],['您選擇老師','挑選老師或直接邀請'],['老師聯絡您','取得聯絡資料後聯絡您'],['確認上課','談好後雙方確認媒合']];
  return `<ol class="flow4" aria-label="家長使用流程">${st.map(([b,sm],k)=>`<li><span class="fno">${'ABCD'[k]}</span><b>${b}</b><small>${sm}</small></li>`).join('')}</ol>`;
}
async function renderRequest(seq,arg){
  if(arg===undefined)arg=location.hash.replace(/^#/,'').split('?')[0].split('/')[1];   // 登入狀態更新時重畫：沿用網址上的分頁，不要跳回「我的發布」
  reqTab=arg==='new'?'new':arg==='match'?'match':'mine';
  const v=$('#requestView');if(!v)return;
  // 流程圖（A 版）：四步驟橫排，手機兩排兩格
  const intro=`<h2>發布新需求</h2>${flowHTML(0)}
    <p class="flowpriv">${IC_LOCK}您的姓名、電話、Email、LINE 只有步驟 B 選中的老師看得到，取得後無法收回</p>
    <p class="note" style="margin:6px 0 14px">平台不保證媒合、不安排上課、不代收學費。<br>${cfgT('需求 {auto_close_days} 天沒有動靜會自動關閉，可以在「我的發布」延長。','需求太久沒有動靜會自動關閉，可以在「我的發布」延長。')}</p>`;
  if(!DB){v.innerHTML=parentTabsHTML(reqTab)+intro+'<div class="notice" role="alert">目前無法連線到資料庫，暫時無法發布需求。</div>';return;}
  v.innerHTML=loadingHTML;
  await Auth.whenReady;if(seq!==navSeq)return;
  if(!Auth.user){v.innerHTML=parentTabsHTML(reqTab)+intro+'<div id="reqLogin"></div>';newbieHands();renderLoginPrompt($('#reqLogin'),'發布需求前，請先使用 Google 帳號登入。');return;}
  try{await loadCfg();}catch(e){if(seq===navSeq)v.innerHTML=parentTabsHTML(reqTab)+errorHTML(e);return;}if(seq!==navSeq)return;
  let banned=false;try{banned=await Store.myParentBanned();}catch(e){}if(seq!==navSeq)return;   // 讀不到就照常顯示，資料庫仍會擋
  v.innerHTML=`${reqFlash?`<div class="ok" role="status">${esc(reqFlash)}</div>`:''}
    ${parentTabsHTML(reqTab)}${banned?`<div class="notice" role="alert" style="margin-bottom:16px">${esc(PARENT_BANNED_TEXT)}</div>`:''}
    <div data-rpane="mine"${reqTab==='mine'||reqTab==='match'?'':' hidden'}>${reqTab==='match'?'<h2>媒合成功</h2><p class="note">已經找到老師的需求。可以查看老師介紹，上課一段時間後記得評價老師。</p>':`<h2>我的發布</h2>${flowHTML(1)}<p class="note">這裡列出您發布過、還在找老師的需求。通過審核的老師表達意願後，會顯示在該需求下方；您可以查看老師介紹，並選擇一位希望洽談的老師。只有被您選擇、而且同意的老師可以取得您的聯絡資料（家長免費）。需要新的家教，請按「發布新需求」。</p>`}<div id="myRequests">${loadingHTML}</div></div>
    <div data-rpane="new"${reqTab==='new'?'':' hidden'}>${pendingInvite?`<div class="ok invitebar" role="status">發布這筆需求後，會自動邀請「${esc(pendingInvite.name)}」老師。</div>`:''}${intro}<form class="card form" id="requestForm" novalidate${banned?' style="display:none"':''}></form></div>`;
  reqFlash='';
  setupForm($('#requestForm'),reqFields(),async d=>{
    const rid=await Store.submitRequest(d);
    let msg='需求已發布！只有您選擇的老師可以取得您的聯絡資料。';
    if(pendingInvite&&rid){const pi=pendingInvite;pendingInvite=null;
      try{await Store.inviteTeacher(Number(rid),pi.tid);msg=`需求已發布，並已邀請「${pi.name}」。老師登入後會看到邀請，同意後就能和您聯絡。`;}
      catch(e){msg='需求已發布，但邀請老師失敗：'+friendlyWriteError(e);}}
    return {saved:true,message:msg,after:()=>{reqFlash=msg;if(location.hash==='#request')renderRequest(++navSeq);else location.hash='#request';}};
  },'發布需求','',{demo:false,finger:true,values:{startMode:'盡快',maxT:String(CFG.max_teachers),email:Auth.user.email||'',parent:Auth.displayName()}});
  { // 科目跟著學生階段變動
    const rf=$('#requestForm');
    rf.insertAdjacentHTML('afterbegin','<p class="reqtip"><span class="req">*</span> 一定要填，其他可以不填</p>');
    const syncReq=()=>{const lv=rf.elements.level.value;if(lv)syncSubject(lv,rf.elements.subject,'請選擇');else rf.elements.subject.innerHTML='<option value="">請先選擇學生階段</option>';};
    syncReq();rf.elements.level.addEventListener('change',syncReq);
  }
  { // 「期望開始」選「指定時間」才顯示日期欄；改回「盡快」時清空並藏起來
    const rf=$('#requestForm'),box=$('[data-f="start_date"]',rf);
    const syncStart=()=>{const on=rf.elements.startMode.value==='指定時間';if(box)box.hidden=!on;if(!on)rf.elements.start_date.value='';};
    syncStart();rf.elements.startMode.addEventListener('change',syncStart);
  }
  loadMyRequests(seq);
}
const avatarHTML=a=>avatarTag(a);
const ratingText=a=>Number(a.review_count)>0?`★ ${Number(a.rating).toFixed(1)}（${Number(a.review_count)} 則評價）`:'尚無評價';
const expText=a=>{const x=String(a.exp||'').trim();return x?(x.length>80?x.slice(0,80)+'…':x):'未填寫';};
// 一位家長對一筆需求只能選一位老師：沒選時顯示「選擇這位老師」；已選時，被選者可「取消選擇」，其他人顯示「目前未選擇」並可「重選」
function applicantsHTML(r,list,sels,failed,pend,m){
  pend=pend||new Set();
  if(failed)return '<p class="note" style="margin:6px 0 0">表達意願的老師名單暫時無法載入。</p>';
  const active=sels.find(x=>x.status==='active');
  let head='';
  const activeApp=active&&list.find(a=>Number(a.teacher_id)===Number(active.teacher_id));
  const activeUnl=!!(activeApp&&activeApp.unlocked);
  // 狀態列：每筆需求都顯示目前進度（不同狀態不同顏色）
  if(r.status==='matched'){   // 媒合成功：還沒評價＝橘框邀請評價；評完＝灰框＋自己的評價
    const tn=active?active.teacher_name:(list.find(a=>m&&Number(a.teacher_id)===Number(m.teacher_id))||{}).name||'';
    head=m&&m.rev
      ?`<div class="selbanner st-done" role="status">已和${esc(tn)}媒合成功・感謝您的評價</div><div class="myrev"><span class="muted">您的評價（${esc(dateText(m.rev.created_at))}）：</span>教學態度 ★${Number(m.rev.score_attitude)}｜教學能力 ★${Number(m.rev.score_ability)}｜準時程度 ★${Number(m.rev.score_punctual)}｜溝通能力 ★${Number(m.rev.score_comm)}</div>`
      :`<div class="selbanner st-todo bnrow" role="status"><span>恭喜找到老師了！上課感覺如何？</span>${m?`<button class="btn sm okbtn" type="button" data-act="prate" data-tname="${esc(tn)}">${IC_STAR}給幾顆星${FINGER}</button>`:''}</div><p class="note selnote" style="margin:4px 0 0">花 30 秒評價，幫下一位家長找到好老師。</p>`;
  }
  else if(active&&activeUnl&&m&&m.parent_confirmed_at&&!m.matched_at)
    head=`<div class="selbanner st-info bnrow" role="status"><span>媒合已完成，等待老師結案：<bdi class="nowrap">${esc(active.teacher_name)}</bdi></span>${r.status==='open'?'<button class="btn ghost sm" type="button" data-act="pwithdraw">撤回確認</button>':''}</div><p class="note selnote" style="margin:4px 0 0">老師確認後就媒合成功，這筆需求會移到上方「媒合成功」頁籤。老師一直沒有回覆時，可以撤回確認，再重選老師。</p>`;
  else if(active)head=activeUnl
    ?`<div class="selbanner st-todo bnrow" role="status"><span>${m&&m.teacher_rejected_at?`老師已同意：${esc(active.teacher_name)}`:`${esc(active.teacher_name)}老師應該已經聯絡您`}</span>${r.status==='open'?`<span class="bnbtns"><button class="btn cta" type="button" data-act="pconfirm" data-tname="${esc(active.teacher_name)}">已談好，確認上課${FINGER}</button><button class="btn ghost sm" type="button" data-act="restart" data-tname="${esc(active.teacher_name)}">沒談好，重選老師</button></span>`:''}</div><p class="note selnote" style="margin:4px 0 0">${m&&m.teacher_rejected_at?'老師表示尚未媒合，如有疑問請直接聯絡老師。':'<b class="bncall">請和老師談好上課時間、地點與學費。</b>談好了，請按「已談好，確認上課」；沒談好，請按「沒談好，重選老師」。<br>還沒接到聯絡的話，請留意電話和訊息。'}</p>`
    :`<div class="selbanner st-info bnrow" role="status"><span>等待老師聯絡：${esc(active.teacher_name)}</span>${r.status==='open'?'<button class="btn ghost sm" type="button" data-act="cancelsel" data-unl="0"'+(activeApp&&activeApp.source==='parent_invite'?' data-inv="1"':'')+'>取消選擇，重選老師</button>':''}</div><p class="note selnote" style="margin:4px 0 0">老師同意後，才會取得您的聯絡資料並主動聯絡您。</p>`;
  else if(sels[0]&&sels[0].cancel_reason==='parent_not_agreed'&&r.status==='open')
    head=`<div class="selbanner st-todo" role="status">請重選老師</div><p class="note selnote" style="margin:4px 0 0">您和${esc(sels[0].teacher_name)}沒談好，${list.length?'請從下方表達意願的老師中重選一位。':'可以等其他老師表達意願，或到「找老師」主動邀請。'}</p>`;
  else if(sels[0]&&['teacher_unreachable','teacher_ended','teacher_rejected'].includes(sels[0].cancel_reason)&&r.status==='open')   // 老師結束聯絡：跟「請選擇老師」同版型，多一行黃色提醒
    head=`<div class="selbanner st-todo" role="status">請重選老師<span class="reqwarn">${IC_ALERT}${esc(sels[0].teacher_name)}${{teacher_unreachable:'聯絡不上您',teacher_ended:'已取消媒合',teacher_rejected:'不同意媒合'}[sels[0].cancel_reason]}</span></div>${sels[0].cancel_reason==='teacher_unreachable'?'<p class="note selnote" style="margin:4px 0 0">請確認您留的聯絡資料是否正確，以免下一位老師也聯絡不上。</p>':''}${list.length?'':'<p class="note selnote" style="margin:4px 0 0">目前還沒有老師表達意願。您可以再等等，也可以到「找老師」主動邀請。</p>'}`;
  else if(sels[0]&&['teacher_withdrew','teacher_unavailable'].includes(sels[0].cancel_reason))
    head=`<div class="selbanner st-todo" role="status">請重選老師<span class="reqwarn">${IC_ALERT}${esc(sels[0].teacher_name)}${sels[0].cancel_reason==='teacher_withdrew'?'這次無法接':'目前無法被選擇'}</span></div><p class="note selnote" style="margin:4px 0 0">${list.length?'請從下方老師中重選一位。':'目前還沒有老師表達意願。您可以再等等，也可以到「找老師」主動邀請。'}</p>`;
  else if(r.status==='open'&&list.length)
    head=`<div class="selbanner st-todo" role="status">請選擇老師</div><p class="note selnote" style="margin:4px 0 0">請從下方表達意願的老師中，選一位洽談。喜歡哪位老師，請按「選擇這位老師」。</p>`;
  else if(r.status==='open')
    head=`<div class="selbanner st-todo" role="status">請選擇老師</div><p class="note selnote" style="margin:4px 0 0">目前還沒有老師表達意願。您可以再等等，也可以到「找老師」主動邀請。</p>`;
  // 狀態框下方的灰色說明，搬進狀態框裡（標題下面一行）
  head=head.replace(/^(<div class="selbanner[^"]*"[^>]*>)([\s\S]*?)(<\/div>)((?:<p class="note selnote"[^>]*>[\s\S]*?<\/p>)+)/,(all,o,inner,c,ps)=>{
    const sub=[...ps.matchAll(/<p class="note selnote"[^>]*>([\s\S]*?)<\/p>/g)].map(x=>x[1]).filter(Boolean).map(x=>`<small class="bnsub">${x}</small>`).join('');
    if(!sub)return o+inner+c;
    return o+(/bnrow/.test(o)?inner.replace('</span>',sub+'</span>'):inner+sub)+c;});
  if(r.status==='matched')list=list.filter(a=>m&&Number(a.teacher_id)===Number(m.teacher_id));   // 媒合成功只顯示媒合的老師
  const locked=r.status!=='matched'&&activeUnl&&!(m&&m.teacher_rejected_at);   // 第 3 步起（老師已同意）：只顯示被選的老師，不能再重選；老師回報「未媒合」時才重新開放
  if(locked)list=list.filter(a=>Number(a.teacher_id)===Number(active.teacher_id));
  if(!list.length)return head;
  const open=r.status==='open'&&!locked;
  if(!(r.status==='matched'||locked)){   // 「已有 N／3 位老師表達意願…」放進狀態框（說明的下一行）；沒有狀態框時照舊放在卡片上方
    const ln=`已有 ${list.length}／${Number(r.max_teachers)} 位老師表達意願。只有您選擇且同意的老師能看到您的聯絡資料，取得後無法收回。`;
    const m2=head.match(/^<div class="selbanner[^"]*"[^>]*>[\s\S]*?<\/div>/);
    if(m2){const b=m2[0],add=`<small class="bnsub">${ln}</small>`;
      const nb=/bnrow/.test(b)?b.replace(/<\/span>/,add+'</span>'):b.replace(/<\/div>$/,add+'</div>');
      head=nb+head.slice(b.length);}
    else head+=`<p class="note selnote" style="margin:8px 0 4px">${ln}</p>`;
  }
  return head+`<ul class="applicants cards applcards">${list.map((a,i)=>{
    const tid=Number(a.teacher_id),isSel=!!active&&Number(active.teacher_id)===tid;
    let action='';
    if(open){
      if(!active)action=`<button class="btn cta sm" type="button" data-act="select" data-tid="${tid}" data-tname="${esc(a.name)}">選擇這位老師${FINGER}</button>`;
      else if(isSel)action='';   // 「取消選擇」移到上方狀態框（等待老師聯絡）右邊   // 老師已解鎖後，取消選擇也收不回資料，所以不顯示「取消」
      else action=`<button class="btn ghost sm" type="button" data-act="change" data-tid="${tid}" data-tname="${esc(a.name)}" data-unl="${activeUnl?1:0}"${activeApp&&activeApp.source==='parent_invite'?' data-inv="1"':''}>重選這位老師</button>`;
    }
    if(open&&!isSel)action+=`<button class="btn ghost sm" type="button" data-act="decline" data-tid="${tid}" data-tname="${esc(a.name)}">不適合</button>`;
    // 全版照片卡片（跟「找老師」一樣）：右上評價、右中學校、左下姓名與狀態、右下按鈕
    const n=Number(a.review_count)||0;
    const tags=[a.source==='parent_invite'?'您邀請的':''].filter(Boolean).join('・');
    // 卡片跟「找老師」一模一樣（點卡片開介紹）；狀態文字與按鈕放在卡片下方
    return `<li class="appitem${isSel?' picked':''}">${cardHTML({...a,id:tid},'',r.level)}
      <div class="appbar"><span class="apptxt">${tags}</span><span class="appbtns">${action}<a class="btn ghost sm" href="#teacher/${tid}">看介紹</a></span></div></li>`;}).join('')}</ul>`;
}
let lastReqMsg=null;const reqOpen=new Set();let endFoldOpen=false;   // 記住哪幾筆需求是展開的
async function loadMyRequests(seq){
  const box=$('#myRequests');if(!box)return;
  let list;
  try{list=await Store.listMyRequests();}catch(e){if(seq===navSeq&&$('#myRequests'))$('#myRequests').innerHTML=errorHTML(e);return;}
  if(seq!==navSeq||!$('#myRequests'))return;
  const isMatchTab=reqTab==='match',allReqs=list;
  list=list.filter(r=>isMatchTab?r.status==='matched':r.status!=='matched');   // 「媒合成功」分頁只放已媒合；「我的發布」放其他
  if(!list.length){loadParentCounts(allReqs);$('#myRequests').innerHTML=isMatchTab?'<p class="note">目前還沒有媒合成功的需求。老師聯絡您並談好後，請在「我的發布」按「已談好，確認上課」。</p>':'<p class="note">目前沒有開放中的需求。</p><button type="button" class="btn cta" id="goNewReq">發布新需求'+FINGER+'</button>';const g=$('#goNewReq');if(g)g.onclick=()=>{location.hash='#request/new';};return;}
  let apps=[],sels=[],appsErr=false,pend=[],mts=[];
  try{[apps,sels]=await Promise.all([Store.listApplicants(),Store.listSelections()]);}catch(e){appsErr=true;}
  try{mts=await Store.listMyMatches();}catch(e){}
  const mByReq={};mts.forEach(m=>{mByReq[m.request_id]=m;});
  let revs=null;try{revs=await Store.myMatchReviews();revs.forEach(v=>{if(mByReq[v.request_id])mByReq[v.request_id].rev=v;});}catch(e){}
  try{pend=(await Store.myPendingReviews()).filter(x=>x.role==='parent');}catch(e){}
  const expBy={};if(!isMatchTab){try{(await Store.myRequestExpiry()).forEach(x=>{expBy[x.request_id]=x.expires_at;});}catch(e){}}
  const daysLeft=r=>r.status==='open'&&expBy[r.id]?Math.max(0,Math.ceil((new Date(expBy[r.id])-Date.now())/864e5)):null;   // 剩幾天內才提醒：CFG.close_remind_days
  const leftText=n=>n<=1?'即將自動關閉':`${n} 天後自動關閉`;
  if(seq!==navSeq||!$('#myRequests'))return;
  if(!appsErr&&revs)setParentCounts(allReqs,apps,sels,mts,revs);
  const byReq={},selReq={};apps.forEach(a=>{(byReq[a.request_id]=byReq[a.request_id]||[]).push(a);});sels.forEach(x=>{(selReq[x.request_id]=selReq[x.request_id]||[]).push(x);});
  const pendSet=new Set(pend.map(x=>x.teacher_id));
  // 每筆需求的目前狀態：橘＝輪到家長動作、綠＝等老師、藍＝還沒有老師、灰＝已結束
  const stateOf=r=>{
    const apps=byReq[r.id]||[],sel=(selReq[r.id]||[]).find(x=>x.status==='active'),m=mByReq[r.id],max=Number(r.max_teachers);
    const selApp=sel&&apps.find(a=>Number(a.teacher_id)===Number(sel.teacher_id)),unl=!!(selApp&&selApp.unlocked);
    const cnt=`${apps.length}／${max} 位老師表達意願`;
    if(r.status==='matched'){const tn=sel?sel.teacher_name:'';const v=m&&m.rev;   // 媒合成功：還沒評價＝橘色第 5 步；評完＝灰色第 6 步
      if(v){const av=(Number(v.score_attitude)+Number(v.score_ability)+Number(v.score_punctual)+Number(v.score_comm))/4;return ['gy','媒合成功',`${tn}｜已評價 ★${av.toFixed(1)}`,6];}
      return ['or','上課滿意嗎？給老師幾顆星？',tn,5];}
    if(r.status==='hidden')return ['gy','已下架','',9];
    if(r.status==='closed')return ['gy',r.auto_closed_at?'已自動關閉':'已關閉','',9];   // 已結束的需求不顯示老師人數
    if(sel&&unl&&m&&m.parent_confirmed_at&&!m.matched_at)return ['bl','媒合已完成，等待老師結案',sel.teacher_name,4];
    if(sel&&unl)return ['or','談好了嗎？請確認',sel.teacher_name,3];
    if(sel)return ['bl','等待老師聯絡',sel.teacher_name,2];
    const last=(selReq[r.id]||[])[0];
    if(last&&last.cancel_reason==='teacher_unreachable')return ['or','老師聯絡不上您，已取消媒合，請重選',cnt,1,`${last.teacher_name}聯絡不上您`];   // 老師按「家長沒回應，結束這筆」
    if(last&&last.cancel_reason==='teacher_rejected')return ['or','老師不同意媒合，已取消媒合，請重選',cnt,1,`${last.teacher_name}不同意媒合`];
    if(last&&last.cancel_reason==='teacher_ended')return ['or','老師已取消媒合，請重選',cnt,1,`${last.teacher_name}已取消媒合`];
    if(last&&['teacher_withdrew','teacher_unavailable','parent_not_agreed'].includes(last.cancel_reason))return ['or','請重選老師',cnt,1];
    return ['or','請選擇老師',cnt,1];   // 有沒有老師表達意願都顯示「請選擇老師」（0／3 也一樣）
  };
  const SHOW_STEP_NO=true;   // 狀態標籤前顯示流程編號 1~5（2026-12-26 決定：正式保留，不要拿掉）
  list.forEach(r=>{r._st=stateOf(r);});
  list.sort((a,b)=>a._st[3]-b._st[3]||String(a.case_no||'').localeCompare(String(b.case_no||'')));   // 依流程 1~5 排序，同一步驟需求編號小的在上面；已關閉／下架最後
  $('#myRequests').innerHTML=(list.length?'<p class="reqlegend"><span class="reqst or">請您處理</span><span class="reqst bl">等老師回覆</span><span class="reqst gy">已完成</span></p>':'')+(()=>{const rowHTML=r=>{
    const [cls,txt,sub]=r._st,apps=byReq[r.id]||[],left=daysLeft(r),soon=left!==null&&left<=CFG.close_remind_days;
    const open=reqOpen.has(r.id)||(lastReqMsg&&lastReqMsg.id===r.id);
    const selA=(selReq[r.id]||[]).find(x=>x.status==='active'),selApp=selA&&apps.find(a=>Number(a.teacher_id)===Number(selA.teacher_id));
    const avs=r._st[3]>=9?'':(selApp?[selApp]:selA?[]:apps.slice(0,4)).map(a=>avatarTag(a,'miniav')).join('');   // 已選老師後只顯示被選的那位
    return `<details class="unlrow reqrow${cls==='or'&&r._st[3]<9?' act':''}" data-rid="${r.id}"${open?' open':''}>
      <summary><span class="unlmain">${caseNo(r)}<strong>${esc(r.level)}／${esc(subjLabel(r.subject))}</strong>｜${esc(r.district)}</span><b class="feeinline">${Number(r.budget)} 元／時</b>
        <span class="unlsub"><span class="reqst ${cls}">${SHOW_STEP_NO&&r._st[3]<9?r._st[3]+'．':''}${r._st[3]>=9?(txt==='已下架'?IC_EYE_OFF:IC_LOCK):''}${esc(txt)}</span>${avs&&sub?'<span class="whogrp">':''}${avs?`<span class="miniavs">${avs}</span>`:''}${sub?`<span style="color:var(--mute)">${esc(sub)}</span>`:''}${avs&&sub?'</span>':''}${soon?`<span class="badge pending">${IC_CLOCK}${leftText(left)}</span>`:''}</span>${cls==='or'&&r._st[3]<9&&(r._st[3]>1||apps.length)?FINGER:''}</summary>
      ${soon?`<div class="notice expbox"><span>${IC_CLOCK}這筆需求最近沒有動靜，${left<=1?'即將':`${left} 天後會`}自動關閉。</span><button class="btn ghost sm" type="button" data-act="extend">繼續開放 ${CFG.auto_close_days} 天</button></div>`:''}${r.auto_closed_at&&r.status==='closed'?'<p class="note">這筆需求 '+CFG.auto_close_days+' 天沒有動靜，已自動關閉。如果還需要老師，請重新發布。</p>':''}
      ${r._st[3]>=9?'':applicantsHTML(r,apps,selReq[r.id]||[],appsErr,pendSet,mByReq[r.id])}
      <p class="note dateln">發布於 ${esc(String(r.created_at||'').slice(0,10))}${r.status==='matched'&&mByReq[r.id]&&mByReq[r.id].matched_at?'｜媒合於 '+esc(dateText(mByReq[r.id].matched_at)):''}｜<a href="#" class="viewmine" data-view="${r.id}">查看我填的內容</a></p>
      ${pubBox(r)}
      ${r.status==='matched'?'':r.status==='hidden'?'<p class="note">這筆需求已被管理者下架，如有疑問請聯絡平台。</p>':(()=>{const locked=apps.some(a=>a.unlocked);
        return `<div class="row" style="margin-top:8px">${r.status==='open'?'<button class="btn ghost" type="button" data-act="close">關閉需求</button>':''}</div>`;})()}
      <div class="rmsg" role="status"></div></details>`;};
    // 已關閉／已下架收在最下面的「已結束的需求」區塊（預設收起）
    const act=list.filter(r=>r._st[3]<9),ended=list.filter(r=>r._st[3]>=9);
    const foldOpen=endFoldOpen||(lastReqMsg&&ended.some(r=>r.id===lastReqMsg.id));
    return act.map(rowHTML).join('')+(ended.length?`<details class="endfold"${foldOpen?' open':''}><summary>已結束的需求（${ended.length}）</summary>${ended.map(rowHTML).join('')}</details>`:'');})();
  $$('#myRequests [data-view]').forEach(a=>{a.onclick=e=>{e.preventDefault();const r=list.find(x=>x.id===Number(a.dataset.view));if(r)showMyRequestDetail(r);};});
  {const f=$('#myRequests details.endfold');if(f)f.addEventListener('toggle',()=>{endFoldOpen=f.open;});}
  $$('#myRequests details.reqrow').forEach(d=>d.addEventListener('toggle',()=>{const id=Number(d.dataset.rid);d.open?reqOpen.add(id):reqOpen.delete(id);}));
  if(lastReqMsg){const c=$(`#myRequests [data-rid="${lastReqMsg.id}"] .rmsg`);if(c)c.innerHTML=lastReqMsg.html;lastReqMsg=null;}
  $$('#myRequests [data-act]').forEach(b=>{b.onclick=async()=>{
    const card=b.closest('[data-rid]'),id=Number(card.dataset.rid),msg=$('.rmsg',card);
    if(b.dataset.act==='pconfirm'||b.dataset.act==='pwithdraw'){
      const yes=b.dataset.act==='pconfirm';
      let rv=null;
      if(yes){rv=await askPreReview(b.dataset.tname||'');if(!rv)return;}   // 確認上課前必須先評價老師（上課前評價）
      else if(!await askConfirm('確定要撤回確認嗎？\n\n撤回後會回到上一步，您可以重新確認上課，或按「沒談好，重選老師」。',{title:'撤回確認',ok:'確定撤回',cancel:'返回'}))return;
      b.disabled=true;
      try{await (yes?Store.parentConfirmMatch(id,rv):Store.parentWithdrawMatch(id));lastReqMsg={id,html:`<p class="ok">${yes?'已送出，等待老師確認。':'已撤回確認。您可以重新確認上課，或重選老師。'}</p>`};}
      catch(e){lastReqMsg={id,html:`<p class="err">${esc(friendlyWriteError(e))}</p>`};}
      loadMyRequests(navSeq);return;
    }
    if(b.dataset.act==='prate'){   // 媒合成功後：上課後評價老師（四項必填，送出後無法修改）
      const tn=b.dataset.tname||'這位';
      const rv=await askPreReview(tn,{title:'評價老師',ok:'送出評價',q:`孩子上${tn}老師的課，感受如何？可以先問問孩子。`,bullets:['分數會公開在老師介紹頁，送出後無法修改'],hd:'請評價這位老師',keys:['教學態度','教學能力','準時程度','溝通能力'],ph:'想補充的話（選填，只有平台看得到）'});if(!rv)return;
      b.disabled=true;
      try{await Store.parentReviewMatch(id,rv);lastReqMsg={id,html:'<p class="ok">已送出評價，謝謝您！</p>'};}
      catch(e){lastReqMsg={id,html:`<p class="err">${esc(friendlyWriteError(e))}</p>`};}
      loadMyRequests(navSeq);return;
    }
    if(b.dataset.act==='restart'){
      const rv=await askPreReview(b.dataset.tname||'',{title:'沒談好，重選老師',ok:'送出評價並重選老師',q:`確定和「${b.dataset.tname||''}」沒談好，要重選老師嗎？`,bullets:['這筆需求會回到第 1 步「請選擇老師」，空出來的名額可以讓其他老師表達意願','這位老師已經取得的聯絡資料無法收回']});if(!rv)return;   // 重選老師前也必須先評價這位老師
      b.disabled=true;
      try{await Store.restartSelection(id,rv);lastReqMsg={id,html:'<p class="ok">已回到「請選擇老師」。</p>'};}
      catch(e){lastReqMsg={id,html:`<p class="err">${esc(friendlyWriteError(e))}</p>`};}
      loadMyRequests(navSeq);return;
    }
    if(['select','change','cancelsel'].includes(b.dataset.act)){
      const act=b.dataset.act,tid=Number(b.dataset.tid||0),tname=b.dataset.tname||'';
      const text={
        select:`確定選擇「${tname}」嗎？\n\n• 選擇老師代表希望與該老師進一步洽談，尚未正式成立家教合作。\n• 被選擇的老師同意後，可以取得您留下的姓名、電話和 Email（有填 LINE 才會提供 LINE）。家長免費。\n• 老師同意前，您可以取消或重選；老師一旦同意，已取得的資料無法收回。`,
        change:`確定要重選為「${tname}」嗎？\n\n目前選擇的老師會被取消，並看到「${b.dataset.inv==='1'&&b.dataset.unl!=='1'?'家長已取消邀請':'家長先選了其他老師，您仍在候補'}」。${b.dataset.unl==='1'?'\n\n※ 目前選擇的老師已經取得您的聯絡資料，重選也無法收回。':''}\n新選擇的老師同意後，可以取得您的聯絡資料。`,
        cancelsel:b.dataset.unl==='1'?'確定要取消目前選擇的老師嗎？\n\n※ 這位老師已經取得您的聯絡資料，取消選擇也無法收回。':b.dataset.inv==='1'?'確定要取消這位老師的邀請嗎？\n\n• 該老師會看到「家長已取消邀請」\n• 老師會從名單移除，空出名額；之後想找他，可以到老師介紹頁再邀請':'確定要取消目前選擇的老師嗎？\n\n• 該老師會看到「家長曾選擇您後取消」\n• 之後您仍可以重選這位老師或其他老師'}[act];
      const inv=b.dataset.inv==='1'&&b.dataset.unl!=='1',back={cancel:'返回'};
      const btn={select:{title:'選擇這位老師',ok:'確定選擇',...back},change:{title:'重選這位老師',ok:'確定重選',...back},cancelsel:inv?{title:'取消邀請',ok:'確定取消邀請',...back}:{title:'取消選擇',ok:'確定取消選擇',...back}}[act];
      if(!await askConfirm(text,btn))return;
      b.disabled=true;
      try{
        await (act==='select'?Store.selectTeacher(id,tid):act==='change'?Store.changeSelection(id,tid):Store.cancelSelection(id));
        lastReqMsg={id,html:`<p class="ok">${act==='select'?'已選擇這位老師。':act==='change'?'已重選這位老師。':'已取消選擇。'}</p>`};
      }catch(e){lastReqMsg={id,html:`<p class="err">${esc(friendlyWriteError(e))}</p>`};}
      loadMyRequests(navSeq);return;
    }
    if(b.dataset.act==='decline'){
      if(!await askConfirm('移除後會空出名額，讓其他老師表達意願。之後想找他，可以到老師介紹頁邀請。',{title:`移除「${b.dataset.tname||''}」老師？`,ok:'確定移除'}))return;
      b.disabled=true;
      try{await Store.declineApplicant(id,b.dataset.tid);lastReqMsg={id,html:'<p class="ok">已移除這位老師，空出的名額可以讓其他老師表達意願。</p>'};}
      catch(e){lastReqMsg={id,html:`<p class="err">${esc(friendlyWriteError(e))}</p>`};}
      loadMyRequests(navSeq);return;
    }
    if(b.dataset.act==='extend'){
      b.disabled=true;
      try{await Store.extendRequest(id);lastReqMsg={id,html:`<p class="ok">已延長，這筆需求會繼續開放 ${CFG.auto_close_days} 天。</p>`};}
      catch(e){lastReqMsg={id,html:`<p class="err">${esc(friendlyWriteError(e))}</p>`};}
      loadMyRequests(navSeq);return;
    }
    const close=b.dataset.act==='close';
    let fb=null;
    if(close){const st=(list.find(x=>x.id===id)||{})._st||[],tn=esc(st[2]||'');   // 談好或只差老師確認時，提醒不要關閉
      fb=await askCloseFeedback(st[3]===3?`<div class="clswarn"><b>和${tn}老師談好了嗎？</b>談好要上課，請不要關閉，改按「已談好，確認上課」。</div>`:st[3]===4?`<div class="clswarn"><b>正在等${tn}老師確認</b>老師確認後就媒合成功，請不要關閉。</div>`:'');if(!fb)return;}   // 關閉需求：一律先填回饋（第 5 種回饋，只有平台看得到）
    else if(!await askConfirm('刪除後無法復原，這筆需求與您的聯絡資料都會被刪除。確定要刪除嗎？'))return;
    b.disabled=true;
    try{await (close?Store.closeRequest(id,fb):Store.deleteRequest(id));loadMyRequests(navSeq);}
    catch(e){b.disabled=false;msg.innerHTML=`<p class="err">${esc(e&&e.code==='BLOCKED'?(close?'無法關閉這筆需求，請重新整理頁面。':'無法刪除：可能已有老師取得這筆需求的聯絡資料，或需求已被下架。您可以先關閉需求。'):friendlyWriteError(e))}</p>`;}
  };});
}
let reviewThanks=false;
const SCORE_KEYS=['教學態度','教學能力','準時程度','溝通能力'];
const TSR_KEYS=['學習態度','配合程度','準時程度','溝通情況'];
let goReview=false;  // 從「待評價」連到老師介紹頁時，自動捲到評價表單
document.addEventListener('click',e=>{if(e.target.closest&&e.target.closest('[data-goreview]'))goReview=true;});
// 老師「我的接單」「找學生」：點卡片上半部（按鈕、連結以外）也能展開／收合，不用只點「點開處理」
document.addEventListener('click',e=>{const t=e.target.closest&&e.target.closest('.todorow .todotop');if(!t||e.target.closest('button,a,input,select,label,summary,details'))return;
  const d=t.closest('.todorow').querySelector('details');if(d)d.open=!d.open;});
async function renderReviewBox(t){
  const here=()=>{const b=$('#reviewBox');return b&&b.dataset.tid===String(t.id)?b:null;};
  if(!here())return;
  if(!DB){here().innerHTML='';return;}
  await Auth.whenReady;if(!here())return;
  if(!Auth.user){
    here().innerHTML='<p class="note">只有邀請或選擇過這位老師、而且老師已同意（取得聯絡資料）的家長，才能評價。請先使用 Google 登入。評價會公開顯示，但不會顯示您的姓名或 Email。</p><button class="btn ghost" type="button" id="reviewLogin">使用 Google 登入</button><div id="reviewLoginMsg" role="alert"></div>';
    $('#reviewLogin').onclick=async e=>{if(IAB){iabDialog();return;}const b=e.currentTarget;b.disabled=true;
      try{await Auth.signIn();}catch(err){b.disabled=false;$('#reviewLoginMsg').innerHTML='<p class="err">無法啟動 Google 登入，請稍後再試。</p>';}};
    return;
  }
  here().innerHTML=loadingHTML;
  let mine,me,can;
  try{[mine,me,can]=await Promise.all([Store.getMyReview(t.id),Store.getMyTeacher(),Store.canReviewTeacher(t.id)]);}
  catch(e){if(here())here().innerHTML='<p class="note">暫時無法載入評價表單，請稍後再試。</p>';return;}
  const box=here();if(!box)return;
  if(me.teacher&&me.teacher.id===t.id){box.innerHTML='<p class="note">這是您自己的介紹，不能評價自己。</p>';return;}
  if(mine){box.innerHTML=`<p class="ok">${reviewThanks?'謝謝您的評價！已顯示在左側的公開評價中。':'您已經評價過這位老師了。'}</p>`;reviewThanks=false;return;}
  if(!can){box.innerHTML='<p class="note">只有邀請或選擇過這位老師、而且老師已同意（取得您聯絡資料）的家長，才能評價。這樣每一則評價都來自真正接觸過老師的家長。</p>';return;}
  if(goReview){goReview=false;setTimeout(()=>box.scrollIntoView({block:'center'}),50);}
  box.innerHTML='<p class="note">評價會公開顯示為「家長／學生」，不會顯示您的姓名或 Email。每位老師只能評價一次。</p><form id="reviewForm" novalidate></form>';
  const rf=[...SCORE_KEYS.map(k=>({name:k,label:k,type:'select',options:['5','4','3','2','1'],required:true})),
    {name:'overall',label:'整體評分',type:'select',options:['5','4','3','2','1'],required:true},{name:'comment',label:'文字評論',type:'textarea',required:true,min:10,max:1000}];
  setupForm($('#reviewForm'),rf,async d=>{
    try{await Store.submitStudentReview({teacher_id:t.id,a:+d['教學態度'],b:+d['教學能力'],c:+d['準時程度'],d:+d['溝通能力'],overall:+d.overall,comment:d.comment});}
    catch(e){
      if(e&&e.code==='23505'){reviewThanks=false;return {saved:true,message:'您已經評價過這位老師了。',after:()=>renderTeacher(t.id)};}
      if(e&&(e.code==='42501'||/row-level security/i.test(e.message||'')))return {error:'目前無法評價這位老師：只有老師同意過您需求的家長才能評價，或老師目前未通過審核。'};
      throw e;
    }
    reviewThanks=true;
    return {saved:true,message:'謝謝您的評價！',after:()=>renderTeacher(t.id)};
  },'送出評價','',{demo:false});
}
/* ---------- 聯絡老師＝家長主動邀請：選一筆開放中的需求送出邀請；沒有需求就先發布 ---------- */
function setupContact(t){
  const btn=$('#contactBtn');if(!btn)return;
  btn.onclick=async()=>{
    const box=$('#contactMsg');
    if(!DB){box.innerHTML='<p class="notice">目前無法連線到資料庫，請稍後再試。</p>';return;}
    btn.disabled=true;box.innerHTML=loadingHTML;
    await Auth.whenReady;
    if(!Auth.user){btn.disabled=false;renderLoginPrompt(box,'邀請老師前，請先使用 Google 登入（家長免費）。');return;}
    let reqs;const busy={};   // busy：老師已同意、正在談的需求（不能再邀請別人）
    try{reqs=(await Store.listMyRequests()).filter(r=>r.status==='open');
      if(reqs.length){const [ap,sl,mt]=await Promise.all([Store.listApplicants(),Store.listSelections(),Store.listMyMatches()]);
        sl.filter(x=>x.status==='active'&&ap.some(a=>a.request_id===x.request_id&&Number(a.teacher_id)===Number(x.teacher_id)&&a.unlocked)).forEach(x=>{
          const m=mt.find(y=>y.request_id===x.request_id);busy[x.request_id]={name:x.teacher_name,same:Number(x.teacher_id)===Number(t.id),wait:!!(m&&m.parent_confirmed_at&&!m.matched_at)};});}}
    catch(e){btn.disabled=false;box.innerHTML=errorHTML(e);return;}
    btn.disabled=false;
    if(!reqs.length){
      box.innerHTML=`<div class="invitebox"><p style="margin:0 0 8px">您還沒有開放中的需求。先發布一筆需求（家長免費），發布後會自動邀請「${esc(t.name)}」。</p><button type="button" class="btn cta sm" id="goInviteNew">發布需求並邀請${FINGER}</button></div>`;
      $('#goInviteNew').onclick=()=>{pendingInvite={tid:Number(t.id),name:t.name};location.hash='#request/new';};
      return;}
    const free=reqs.filter(r=>!busy[r.id]),talk=reqs.filter(r=>busy[r.id]);
    const howTo=talk.length===1&&busy[talk[0].id].wait?'按「撤回確認」，再按「沒談好，重選老師」':'按「沒談好，重選老師」';
    box.innerHTML=`<div class="invitebox"><p style="margin:0 0 6px"><strong>要用哪一筆需求邀請「${esc(t.name)}」？</strong></p>
      ${free.map((r,i)=>`<label class="invpick"><input type="radio" name="invReq" value="${Number(r.id)}"${i?'':' checked'}> ${esc(r.level)}／${esc(subjLabel(r.subject))}｜${esc(r.district)}｜${Number(r.budget)} 元／時</label>`).join('')}${talk.map(r=>`<label class="invpick off"><input type="radio" disabled> <span>${esc(r.level)}／${esc(subjLabel(r.subject))}｜${esc(r.district)}｜${Number(r.budget)} 元／時<b>${busy[r.id].same?'已經在和這位老師談':`正在和${esc(busy[r.id].name)}談，不能邀請別人`}</b></span></label>`).join('')}
      ${talk.some(r=>!busy[r.id].same)?`<p class="note" style="margin:6px 0">要換老師，請先到 <a href="#request">我的發布</a> ${howTo}。</p>`:''}
      ${free.length?`<p class="note" style="margin:6px 0">邀請後就等於選擇這位老師；同一筆需求原本選擇的老師會被取消。</p>
      <button type="button" class="btn cta sm" id="sendInvite">送出邀請${FINGER}</button>`:'<a class="btn cta sm" href="#request">到我的發布</a>'} <a class="btn ghost sm" href="#request/new" id="inviteNewReq">用新需求邀請</a><div id="inviteMsg" role="status"></div></div>`;
    $('#inviteNewReq').onclick=()=>{pendingInvite={tid:Number(t.id),name:t.name};};
    if(free.length)$('#sendInvite').onclick=async e=>{
      const b=e.currentTarget,rid=Number((box.querySelector('input[name=invReq]:checked')||{}).value);
      if(!rid)return;
      const rq=free.find(r=>Number(r.id)===rid);
      if(!await askConfirm(`確定要邀請「${t.name}」嗎？\n需求：${rq.level}／${subjLabel(rq.subject)}｜${rq.district}｜${Number(rq.budget)} 元／時\n\n• 邀請後就等於選擇這位老師，這筆需求原本選擇的老師會被取消。\n• 老師同意後，可以取得您在需求裡留下的姓名、電話和 Email（有填 LINE 才會提供 LINE）。家長免費。\n• 老師同意前，您可以隨時取消，重選其他老師。`,{title:'邀請老師',ok:'確定邀請',cancel:'返回'}))return;
      b.disabled=true;
      try{await Store.inviteTeacher(rid,Number(t.id));
        box.innerHTML=`<p class="ok">已邀請「${esc(t.name)}」。老師登入後會看到邀請，同意後就會和您聯絡。您可以在 <a href="#request">我的發布</a> 查看狀態。</p>`;}
      catch(err){b.disabled=false;$('#inviteMsg').innerHTML=`<p class="err">${esc(friendlyWriteError(err))}</p>`;}
    };
  };
}
// 老師介紹頁（A 分區卡片）：沒填的項目與空卡片都不顯示
const tpCard=(h,body)=>body?`<div class="card tpc"><h2>${h}</h2>${body}</div>`:'';
const tpSub=(h,body)=>body?`<div class="tpsub"><h3>${h}</h3>${body}</div>`:'';
const tpNote=(body,note)=>body?`${body}<p class="note tpnote">${note}</p>`:'';   // 有內容才加說明
const tpRow=(h,body)=>body?`<div class="tprow"><b>${h}</b><div>${body}</div></div>`:'';
const subjByLevel=t=>CONFIG.levels.map(l=>{const a=t.subjects.filter(x=>x.startsWith(l)).map(x=>x.slice(l.length));return a.length?`<p><b>${esc(l)}</b>${a.map(esc).join('、')}</p>`:'';}).join('');
const photosHTML=t=>{const a=t.photoUrls||t.photos.map(avatarSrc).filter(Boolean);return a.length?`<div class="tpphotos">${a.map((u,i)=>`<button type="button" class="phopen" data-i="${i}" aria-label="放大照片 ${i+1}"><img src="${esc(u)}" alt="${esc(t.name)} 的照片 ${i+1}" onerror="this.parentNode.remove()"></button>`).join('')}</div>`:'';};
function openPhoto(src,alt){
  const d=document.createElement('dialog');d.className='phview';
  d.innerHTML=`<img src="${esc(src)}" alt="${esc(alt)}"><button type="button" class="btn ghost">關閉</button>`;
  d.onclick=()=>d.close();d.addEventListener('close',()=>d.remove());
  document.body.appendChild(d);d.showModal();
}
// 老師履歷內容：家長看的介紹頁、老師按「預覽我的履歷」都用這一份，兩邊一定一樣
function teacherMainHTML(t){
  const n=t.reviews.length;   // 評價：只顯示平均分數，家長的留言只有後台看得到；還沒有評價的留在最下面
  const revCard=tpCard('家長評價',n?`<div class="ravg"><div class="ravgn"><b>${avg(t).toFixed(1)}</b><span>★</span><small>${n} 則平均</small></div>
    <div class="ravgd">${SCORE_DIMS.map(([k,l])=>{const x=dimAvg(t,k);return x?`<span>${l}</span><i><u style="width:${x*20}%"></u></i><b>${x.toFixed(1)}</b>`:'';}).join('')}</div></div>`:'<p class="note">目前還沒有評價。</p>');
  return `<div class="card tphead">${avatarTag(t,'av lg')}<div><h1>${esc(t.name)}</h1>
    <p>${esc([t.university,t.dept].filter(Boolean).join(' '))}</p><p>${idTag(t.grade)}${isFull(t)?' <span class="badge info">完整介紹</span>':''}</p>
    <p class="tprate">${rateList(t).length?rateList(t).map(([l,n])=>`<span>${l} ${n}</span>`).join(''):Number(t.rate)||'（時薪）'}<span>元／時</span></p><p class="star">${t.reviews.length?`★ ${avg(t).toFixed(1)}（${t.reviews.length} 則評價）`:'尚無評價'}${t.match_count?` <span class="tpmatch">成功媒合 ${t.match_count} 次</span>`:''}</p></div>
    ${photosHTML(t)}</div>
  ${tpCard('學歷與成績',tpNote((hiList(t).length?`<div class="tphi">${[['高中',t.high_school],['會考',capOk(t)?t.cap_score:''],['學測',t.gsat]].filter(x=>x[1]).map(x=>`<div><small>${x[0]}</small><b>${esc(x[1])}</b></div>`).join('')}</div>`:'')
    +tpSub('成績與獎項',t.scores&&`<p class="pre">${esc(t.scores)}</p>`)+tpSub('獎項',t.awards&&linesHTML(t.awards)),'學經歷由老師自行填寫，平台沒有逐一驗證，上課前可以請老師出示證明。'))}
  ${t.reviews.length?revCard:''}
  ${tpCard('自我介紹',t.intro?`<p class="pre">${esc(t.intro)}</p>`:'')}
  ${tpCard('教學方式',tpSub('教學經驗',t.exp&&`<p class="pre">${esc(t.exp)}</p>`)+tpSub('教學理念',t.philosophy&&`<p class="pre">${esc(t.philosophy)}</p>`)+tpSub('教學特色',t.features&&linesHTML(t.features)))}
  ${tpCard('上課資訊',tpRow('科目',subjByLevel(t))+tpRow('地區',t.districts.length===CITY.districts.length?`${esc(CITY.name)}全部 ${t.districts.length} 區`:t.districts.map(esc).join('、'))
    +tpRow('時段',t.slots.map(x=>`<span class="tpchip">${esc(x)}</span>`).join(''))+tpRow('試教',t.trial?`<span class="tpchip ok">${esc(t.trial)}</span>`:''))}
  ${t.reviews.length?'':revCard}`;
}
async function renderTeacher(id){
  const v=$('#teacherView');v.innerHTML=loadingHTML;
  let t;
  try{t=await Store.getTeacher(id);}
  catch(e){v.innerHTML='<a href="#search">← 回到搜尋結果</a>'+errorHTML(e);return;}
  if(!t){v.innerHTML='<h1>找不到這位老師</h1><p class="notice">這位老師不存在或已下架。</p><a class="btn cta" href="#search">回到找老師</a>';return;}
  v.innerHTML=`<a href="#search">← 回到搜尋結果</a>
  <div class="detail"><div class="tpmain">
  ${teacherMainHTML(t)}
  </div>
  <aside class="card"><h2>邀請老師</h2><p class="note">按「邀請老師」並選擇您的需求，老師就會收到邀請。老師同意後，會用您在需求裡留下的方式聯絡您（家長免費）；老師的電話與 Email 不會公開。平台不代收學費。</p>
  <button class="btn cta" id="contactBtn" type="button">邀請老師${FINGER}</button><div id="contactMsg" role="status" aria-live="polite"></div>
  <p class="rplink"><button type="button" data-report="p2t" data-id="${Number(t.id)}" data-who="${esc('老師：'+t.name)}">檢舉這位老師</button></p>
  </aside></div>`;   // 「評價這位老師」區塊暫時拿掉（使用者之後再找地方放回；renderReviewBox 保留）
  $$('.phopen',v).forEach(b=>{b.onclick=()=>{const i=$('img',b);openPhoto(i.src,i.alt);};});
  setupContact(t);
}
async function runSearch(){
  const f=$('#filterForm'),g=n=>f.elements[n].value.trim();
  if(['university','min','max'].some(n=>g(n)))$('#moreFilters').open=true; // 有套用隱藏中的條件時自動展開，避免看不出為何結果變少
  $$('#levelBtns .segbtn').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.val===g('level'))));
  $$('#gradeBtns .segbtn').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.val===g('grade'))));
  $$('#slotBtns .segbtn').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.val===g('slot'))));
  $$('#capBtns .segbtn').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.val===g('cap'))));
  syncOther(g('level'),f.elements.subject,'其他科目');   // 其他科目選項跟著階段變動
  { // 科目按鈕：選高中時「數學」換成「數學A／數學B」
    const hs=g('level')==='高中';if(hs&&f.elements.core.value==='數')f.elements.core.value='';if(!hs&&/^數[AB]$/.test(f.elements.core.value))f.elements.core.value='數';
    const cb=$('#coreBtns');if(cb.dataset.hs!==String(hs)){cb.dataset.hs=String(hs);cb.innerHTML=(hs?CORE_HS:CORE).map(([v,t])=>`<button type="button" class="segbtn" data-val="${v}" aria-pressed="false">${t}</button>`).join('');}
    $$('#coreBtns .segbtn').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.val===g('core'))));
    $$('#distBtns .segbtn:not(.mapbtn)').forEach(b=>b.setAttribute('aria-pressed',String(!g('district'))));
    $$('#distMap button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.val===g('district'))));
    $$('#filterForm select').forEach(el=>el.classList.toggle('on',el.selectedIndex>0));   // 已選擇的下拉選單變色
  }
  const box=$('#results'),cnt=$('#resultCount');
  if(!Store._cache.p)box.innerHTML=loadingHTML;
  let all;
  try{all=await Store.listTeachers();}
  catch(e){cnt.textContent='';box.innerHTML=errorHTML(e);return;}
  const plv=g('level')||(g('subject').match(/^(國小|國中|高中)/)||[])[1]||'';   // 家長選的階段（只選科目時，用科目的階段）
  const base=all.filter(t=>   // 區域以外的條件
    (!g('level')||t.levels.includes(g('level')))&&(!g('subject')||t.subjects.includes(g('subject')))&&
    (!g('core')||t.subjects.some(x=>coreMatch(g('core'),subjLabel(x))&&(!g('level')||x.startsWith(g('level')))))&&(!g('university')||uniMatch(t,g('university')))&&
    (!g('grade')||t.grade===g('grade'))&&(!g('cap')||capRank(t.cap_score)>=+g('cap'))&&(!g('slot')||arr(t.slots).some(x=>x===g('slot')||x==='時間可討論'))&&
    (!g('min')||rateOf(t,plv)>=+g('min'))&&(!g('max')||rateOf(t,plv)<=+g('max')));
  $$('#distMap button').forEach(b=>{const n=b.dataset.val?base.filter(t=>t.districts.includes(b.dataset.val)).length:base.length;const c=$('.dc',b);if(c)c.textContent=`${n} 位`;b.classList.toggle('z',!n);});   // 地圖每區顯示符合其他條件的老師人數
  let list=base.filter(t=>!g('district')||t.districts.includes(g('district')));
  const s=g('sort'),dim=SCORE_DIMS.some(d=>d[0]===s)?s:'';
  if(s==='rateAsc'||s==='rateDesc')list.sort((a,b)=>(s==='rateAsc'?1:-1)*(rateOf(a,plv)-rateOf(b,plv)));else sortByRating(list,dim);
  cnt.textContent=`共找到 ${list.length} 位老師（${CITY.name}）`;
  box.innerHTML=list.length?list.map(t=>cardHTML(t,dim,plv)).join(''):(all.length?emptyHTML:'<div class="card empty"><h3>目前還沒有老師</h3><p>老師審核通過後會顯示在這裡。</p></div>');
}
function initStatic(){
  $('#hotSubjects').innerHTML=['國小數學','國中數學','國中英文','國中理化','高中數學A','高中英文','高中物理'].map(s=>`<a href="#search?subject=${encodeURIComponent(s)}">${s}</a>`).join('');
  $('#uniList').innerHTML=CONFIG.universities.map(u=>`<span>${u}</span>`).join('');
  const f=$('#filterForm').elements;
  // 學生就讀階段：按鈕式（單選；再按一次已選的按鈕＝回到「不限」）。實際值放在隱藏欄位 level，搜尋邏輯不變
  $('#levelBtns').innerHTML=['不限'].concat(CONFIG.levels).map(v=>`<button type="button" class="segbtn" data-val="${v==='不限'?'':esc(v)}" aria-pressed="false">${esc(v)}</button>`).join('');
  $('#levelBtns').addEventListener('click',e=>{const b=e.target.closest('.segbtn');if(!b)return;
    f.level.value=(b.dataset.val&&f.level.value===b.dataset.val)?'':b.dataset.val;f.level.dispatchEvent(new Event('change',{bubbles:true}));});
  $('#coreBtns').innerHTML=CORE.map(([v,t])=>`<button type="button" class="segbtn" data-val="${v}" aria-pressed="false">${t}</button>`).join('');
  $('#coreBtns').addEventListener('click',e=>{const b=e.target.closest('.segbtn');if(!b)return;
    f.core.value=f.core.value===b.dataset.val?'':b.dataset.val;f.subject.value='';f.core.dispatchEvent(new Event('change',{bubbles:true}));});  // 按鈕與下拉二選一
  f.subject.addEventListener('change',()=>{if(f.subject.value)f.core.value='';});
  f.subject.innerHTML=otherOpts('','其他科目');f.district.innerHTML=opts(DISTRICTS,'選擇行政區');
  if(CONFIG.activeCity==='taipei'){   // 台北市方塊地圖（5 欄）：第一格「全部」＝不限；點一區＝選那一區，再點一次＝回到全部。下拉選單隱藏，只用來存值
    f.district.classList.add('srhide');f.district.tabIndex=-1;f.district.setAttribute('aria-hidden','true');
    f.district.insertAdjacentHTML('afterend',distMapHTML('distMap'));const m=$('#distMap');
    m.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;f.district.value=b.dataset.val&&f.district.value!==b.dataset.val?b.dataset.val:'';f.district.dispatchEvent(new Event('change',{bubbles:true}));});
  }else{
    $('#distBtns').innerHTML='<button type="button" class="segbtn" aria-pressed="true">不限</button>';
    $('#distBtns').addEventListener('click',e=>{if(!e.target.closest('.segbtn'))return;f.district.value='';f.district.dispatchEvent(new Event('change',{bubbles:true}));});
  }
  f.university.innerHTML=opts(CONFIG.universities,'不限');$('#gradeBtns').innerHTML=['不限'].concat(CONFIG.grades).map(v=>`<button type="button" class="segbtn" data-val="${v==='不限'?'':esc(v)}" aria-pressed="false">${esc(v==='不限'?v:idLabel(v))}</button>`).join('');
  $('#gradeBtns').addEventListener('click',e=>{const b=e.target.closest('.segbtn');if(!b)return;
    f.grade.value=(b.dataset.val&&f.grade.value===b.dataset.val)?'':b.dataset.val;f.grade.dispatchEvent(new Event('change',{bubbles:true}));});
  $('#slotBtns').innerHTML=['不限','平日白天','平日晚上','週六','週日'].map(v=>`<button type="button" class="segbtn" data-val="${v==='不限'?'':v}" aria-pressed="false">${v}</button>`).join('');   // 時段：勾「時間可討論」的老師，選哪個時段都會出現
  $('#slotBtns').addEventListener('click',e=>{const b=e.target.closest('.segbtn');if(!b)return;
    f.slot.value=(b.dataset.val&&f.slot.value===b.dataset.val)?'':b.dataset.val;f.slot.dispatchEvent(new Event('change',{bubbles:true}));});
  $('#capBtns').addEventListener('click',e=>{const b=e.target.closest('.segbtn');if(!b)return;   // 會考成績：再點一次同一顆＝回到不限
    f.cap.value=(b.dataset.val&&f.cap.value===b.dataset.val)?'':b.dataset.val;f.cap.dispatchEvent(new Event('change',{bubbles:true}));});
  $('#filterForm').addEventListener('submit',e=>{e.preventDefault();runSearch();});
  {const mq=matchMedia('(min-width:861px)'),sync=()=>{if(mq.matches)$('#moreFilters').open=true;};sync();mq.addEventListener('change',sync);}   // 電腦版：更多篩選直接展開，不用點
  $('#filterForm').addEventListener('change',runSearch);
  $('#clearBtn').onclick=()=>{$('#filterForm').reset();$('#filterForm').elements.level.value='';$('#filterForm').elements.core.value='';$('#filterForm').elements.grade.value='';$('#filterForm').elements.cap.value='';$('#filterForm').elements.slot.value='';runSearch();};  // 隱藏欄位的 value 會變成預設值，reset 無法還原，所以手動清空
  document.addEventListener('click',e=>{if(e.target.closest('[data-retry]')){Store._cache.p=null;route();}});
  $('#menuBtn').onclick=e=>{const o=$('#navLinks').classList.toggle('open');e.currentTarget.setAttribute('aria-expanded',o);};
}

/* ---------- 路由 ---------- */
/* ---------- 站內確認視窗（取代瀏覽器內建的 confirm，不會顯示網址）---------- */
// 多選項確認視窗：回傳被按按鈕的 value，取消／Esc／點外面回傳 null
function askChoice(text,{title='請確認',choices=[],cancel='返回',bullets=[]}={}){
  return new Promise(res=>{
    const d=document.createElement('dialog');d.className='cfm prerev';
    d.innerHTML=`<h2>${esc(title)}</h2>${dlgHead(text,bullets)}<div class="cfm-btns cfm-col" style="margin-top:16px">${choices.map(c=>`<button type="button" class="btn ${c.cls||'ghost'}" data-v="${esc(c.value)}">${c.icon||''}${esc(c.label)}</button>`).join('')}<button type="button" class="btn ghost" data-v="">${esc(cancel)}</button></div>`;
    const done=v=>{d.close();d.remove();res(v||null);};
    d.addEventListener('cancel',e=>{e.preventDefault();done(null);});
    d.addEventListener('click',e=>{const b=e.target.closest('button');if(b)done(b.dataset.v);else if(e.target===d)done(null);});
    document.body.appendChild(d);d.showModal();
  });
}
// 評價視窗共用的開頭：問句＋灰色重點列點（三個視窗排版一致）
const dlgHead=(q,bul)=>`<p class="dq">${esc(q)}</p>${bul.length?`<ul class="dbul">${bul.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`:''}`;
const T2P_KEYS=['容易聯絡','需求資料正確','溝通態度'];   // 老師評家長（上課前）
// 家長按「已談好，確認上課」：必須先給老師上課前評價（三項星等全部自己點過才能送出，評語選填）
function askPreReview(tname,opt={}){
  const KEYS=opt.keys||['聯絡態度','回覆速度','說明清楚'];
  return new Promise(res=>{
    const d=document.createElement('dialog');d.className='cfm prerev';
    d.innerHTML=`<h2>${esc(opt.title||'已談好，確認上課')}</h2>${dlgHead(opt.q||`已和「${tname}」談好，確認要上課嗎？`,opt.bullets||['老師按「媒合成功」後，這筆需求會自動關閉'])}
      <p class="prerev-hd">${esc(opt.hd||'請評價這次聯絡的感受')} <span class="req">*每項必填</span></p>
      ${KEYS.map((k,i)=>`<div class="prerev-row" data-i="${i}"><span>${k}</span><span class="stars" role="radiogroup" aria-label="${k}">${[1,2,3,4,5].map(n=>`<button type="button" class="star" data-n="${n}" role="radio" aria-checked="false" aria-label="${n} 星">★</button>`).join('')}</span></div><p class="prerev-err" hidden>請點選${k}的星等</p>`).join('')}
      <textarea class="prerev-note" maxlength="500" rows="2" placeholder="${esc(opt.ph||'想補充的話（選填，只有平台看得到）')}"></textarea>
      
      <div class="cfm-btns"><button type="button" class="btn ghost" data-a="cancel">${esc(opt.cancel||'返回')}</button><button type="button" class="btn cta" data-a="ok">${esc(opt.ok||'送出評價並確認')}</button></div>`;
    const sc=KEYS.map(()=>0);
    const paint=i=>{const row=$(`.prerev-row[data-i="${i}"]`,d);$$('.star',row).forEach(b=>{const on=Number(b.dataset.n)<=sc[i];b.classList.toggle('on',on);b.setAttribute('aria-checked',String(Number(b.dataset.n)===sc[i]));});};
    const done=v=>{d.close();d.remove();res(v);};
    d.addEventListener('cancel',e=>{e.preventDefault();done(null);});
    d.addEventListener('click',e=>{
      if(e.target===d)return done(null);
      const st=e.target.closest('.star');
      if(st){const row=st.closest('.prerev-row'),i=Number(row.dataset.i);sc[i]=Number(st.dataset.n);paint(i);row.nextElementSibling.hidden=true;return;}
      const b=e.target.closest('button[data-a]');if(!b)return;
      if(b.dataset.a==='cancel')return done(null);
      let bad=false;sc.forEach((v,i)=>{const err=$(`.prerev-row[data-i="${i}"]`,d).nextElementSibling;err.hidden=!!v;if(!v)bad=true;});
      if(bad)return;
      done({s1:sc[0],s2:sc[1],s3:sc[2],s4:sc[3],comment:$('.prerev-note',d).value.trim()});
    });
    document.body.appendChild(d);d.showModal();const h=$('h2',d);h.tabIndex=-1;h.focus();
  });
}
// 檢舉：家長檢舉老師（p2t）、老師檢舉家長（t2p）；原因代碼與資料庫 reports 相同
const RP_REASON={p2t:[['false_info','資料不實（學歷、成績、經歷）'],['harass','騷擾或不當言行'],['impersonate','冒用他人身分或照片'],['other','其他']],
  t2p:[['fake_contact','假資料或電話不通'],['harass','騷擾或不當言行'],['mismatch','實際情況跟需求不符'],['unpaid','不付學費'],['other','其他']]};
async function openReport(dir,id,who){
  if(!Auth.user&&IAB){iabDialog();return;}
  if(!Auth.user){if(await askConfirm('檢舉前請先登入，我們才能查證並防止惡意檢舉。',{title:'請先登入',ok:'使用 Google 登入'})){try{await Auth.signIn();}catch(e){}}return;}
  const d=document.createElement('dialog');d.className='cfm prerev';
  d.innerHTML=`<h2>${dir==='p2t'?'檢舉這位老師':'檢舉這位家長'}</h2><p class="cfm-text" style="margin:0 0 6px">${esc(who)}</p>
    <p class="prerev-hd">檢舉原因 <span class="req">*必選</span></p>
    <div class="closereasons">${RP_REASON[dir].map(([v,t])=>`<label class="closeopt"><input type="radio" name="rpReason" value="${v}"> ${t}</label>`).join('')}</div><p class="prerev-err reasonerr" hidden>請選擇檢舉原因</p>
    <p class="prerev-hd">發生了什麼事 <span class="req">*必填</span></p>
    <textarea class="prerev-note rpnote" maxlength="1000" aria-label="發生了什麼事" placeholder="請寫下經過，例如時間、對話內容"></textarea><p class="prerev-err noteerr" hidden>請至少寫 5 個字</p>
    <p class="note" style="margin:8px 0">我們不會告訴對方是誰檢舉的。如果有立即危險，請先撥打 110。</p><div class="rpmsg" role="status"></div>
    <div class="cfm-btns"><button type="button" class="btn ghost" data-a="cancel">返回</button><button type="button" class="btn cta" data-a="ok">送出檢舉</button></div>`;
  const done=()=>{d.close();d.remove();};
  d.addEventListener('cancel',e=>{e.preventDefault();done();});
  d.addEventListener('change',()=>{if($('input:checked',d))$('.reasonerr',d).hidden=true;});
  d.addEventListener('click',async e=>{
    const b=e.target.closest('button[data-a]');if(!b)return;   // 點外面不關閉，避免打到一半的內容不見
    if(b.dataset.a==='cancel')return done();
    const r=$('input[name="rpReason"]:checked',d),tx=$('.rpnote',d).value.trim();
    $('.reasonerr',d).hidden=!!r;$('.noteerr',d).hidden=tx.length>=5;if(!r||tx.length<5)return;
    b.disabled=true;
    try{await Store.submitReport(dir,id,r.value,tx);
      d.innerHTML='<h2>已收到您的檢舉</h2><p class="cfm-text">謝謝您告訴我們，平台會查看並處理。</p><div class="cfm-btns"><button type="button" class="btn cta" data-a="cancel">關閉</button></div>';}
    catch(err){b.disabled=false;$('.rpmsg',d).innerHTML=`<p class="err">${esc(friendlyWriteError(err))}</p>`;}
  });
  document.body.appendChild(d);d.showModal();const h=$('h2',d);h.tabIndex=-1;h.focus();
}
document.addEventListener('click',e=>{const b=e.target.closest('[data-report]');if(b)openReport(b.dataset.report,b.dataset.id,b.dataset.who);});
// 家長關閉需求：關閉原因（必選）＋評價快跑家教三項（必填）＋留言（選填）
function askCloseFeedback(warn=''){   // warn：正在談或等老師確認時的提醒
  const REASONS=[['found','在其他地方找到老師了'],['no_fit','沒有合適的老師'],['other','其他']];
  const KEYS=['找老師容易嗎','操作好用嗎','整體滿意度'];
  return new Promise(res=>{
    const d=document.createElement('dialog');d.className='cfm prerev';
    d.innerHTML=`<h2>關閉需求</h2>${warn}${dlgHead('確定要關閉這筆需求嗎？',['老師就不會再看到這筆需求，也無法重新開啟'])}
      <p class="prerev-hd">關閉原因 <span class="req">*必選</span></p>
      <div class="closereasons">${REASONS.map(([v,t])=>`<label class="closeopt"><input type="radio" name="closeReason" value="${v}"> ${t}</label>`).join('')}</div>
      <p class="prerev-err reasonerr" hidden>請選擇關閉原因</p>
      <p class="prerev-hd">評價快跑家教 <span class="req">*每項必填</span></p>
      ${KEYS.map((k,i)=>`<div class="prerev-row" data-i="${i}"><span>${k}</span><span class="stars" role="radiogroup" aria-label="${k}">${[1,2,3,4,5].map(n=>`<button type="button" class="star" data-n="${n}" role="radio" aria-checked="false" aria-label="${n} 星">★</button>`).join('')}</span></div><p class="prerev-err" hidden>請點選${k}的星等</p>`).join('')}
      <textarea class="prerev-note" maxlength="500" rows="2" placeholder="想對我們說的話（選填）"></textarea>
      <div class="cfm-btns"><button type="button" class="btn ghost" data-a="cancel">返回</button><button type="button" class="btn cta" data-a="ok">送出評價並關閉需求</button></div>`;
    const sc=[0,0,0];
    const paint=i=>{const row=$(`.prerev-row[data-i="${i}"]`,d);$$('.star',row).forEach(b=>{b.classList.toggle('on',Number(b.dataset.n)<=sc[i]);b.setAttribute('aria-checked',String(Number(b.dataset.n)===sc[i]));});};
    const done=v=>{d.close();d.remove();res(v);};
    d.addEventListener('cancel',e=>{e.preventDefault();done(null);});
    d.addEventListener('change',e=>{if(e.target.name==='closeReason')$('.reasonerr',d).hidden=true;});
    d.addEventListener('click',e=>{
      if(e.target===d)return done(null);
      const st=e.target.closest('.star');
      if(st){const row=st.closest('.prerev-row'),i=Number(row.dataset.i);sc[i]=Number(st.dataset.n);paint(i);row.nextElementSibling.hidden=true;return;}
      const b=e.target.closest('button[data-a]');if(!b)return;
      if(b.dataset.a==='cancel')return done(null);
      const r=$('input[name="closeReason"]:checked',d);let bad=!r;$('.reasonerr',d).hidden=!!r;
      sc.forEach((v,i)=>{const err=$(`.prerev-row[data-i="${i}"]`,d).nextElementSibling;err.hidden=!!v;if(!v)bad=true;});
      if(bad)return;
      done({reason:r.value,s1:sc[0],s2:sc[1],s3:sc[2],comment:$('.prerev-note',d).value.trim()});
    });
    document.body.appendChild(d);d.showModal();const h=$('h2',d);h.tabIndex=-1;h.focus();
  });
}
// 家長「查看我填的內容」：公開的需求只能看；聯絡資料可以改
async function showMyRequestDetail(r,saved){
  const d=document.createElement('dialog');d.className='cfm prerev mydetail';
  const start=r.start_asap?'盡快':(r.start_date||'');
  d.innerHTML=`<h2>我填的內容</h2><p class="note" style="margin:0 0 6px">${esc(r.case_no||'')}｜${esc(r.level)}／${esc(subjLabel(r.subject))}｜${esc(r.district)}</p><div class="mdbody">${loadingHTML}</div><div class="cfm-btns"><button type="button" class="btn ghost" data-a="close">關閉</button></div>`;
  const done=()=>{d.close();d.remove();};
  d.addEventListener('cancel',e=>{e.preventDefault();done();});
  d.addEventListener('click',e=>{if(e.target===d||e.target.closest('[data-a="close"]'))done();});
  document.body.appendChild(d);d.showModal();const h=$('h2',d);h.tabIndex=-1;h.focus();
  let x;try{x=await Store.myRequestDetail(r.id);}catch(e){$('.mdbody',d).innerHTML=errorHTML(e);return;}
  const v=t=>String(t||'').trim()?esc(t):'<span class="muted">未填寫</span>';
  const kv=rows=>`<div class="mdkv">${rows.map(([k,t])=>`<span>${k}</span><span>${t}</span>`).join('')}</div>`;
  $('.mdbody',d).innerHTML=`<div class="mdbox pub"><div class="mdhd">${IC_CLIP}公開的需求<small>${r.status==='open'?'所有老師都看得到，':''}發布後無法修改</small></div>
      ${kv([['上課方式',esc(r.mode)],['預算／上課頻率',`${Number(r.budget)} 元／時｜${esc(r.frequency)}`],['期望開始',esc(start)],['最多收到',`${Number(r.max_teachers)} 位老師的意願`]])}
      <div class="mdnote"><span class="muted">公開說明：</span>${v(x.pub.public_note)}</div></div>
    <div class="mdbox pv"><div class="mdhd">${IC_LOCK}您的聯絡資料<small>只有您選擇且同意的老師看得到</small></div>
      ${kv([['姓名',v(x.pv.parent_name)],['電話',v(x.pv.phone)],['Email',v(x.pv.email)],['LINE ID',v(x.pv.line_id)]])}
      <div class="mdnote"><span class="muted">私人說明：</span>${v(x.pv.note)}</div>
      ${['open','matched'].includes(r.status)?'<button type="button" class="btn cta sm mdedit">修改聯絡資料</button>':''}</div>`;
  if($('.mdedit',d))$('.mdedit',d).onclick=()=>{   // 只能改聯絡資料四項；已經不談的老師看不到新的（資料庫控制）
    $('h2',d).textContent='修改聯絡資料';
    $('.mdbody',d).innerHTML='<form id="mdForm" class="form" novalidate></form>';
    setupForm($('#mdForm'),reqFields().filter(f=>['parent','phone','email','line'].includes(f.name)),async f=>{
      await Store.updateContact(r.id,f);
      return {saved:true,message:'已更新聯絡資料。',after:()=>{done();showMyRequestDetail(r,true);}};
    },'儲存','',{demo:false,values:{parent:x.pv.parent_name,phone:x.pv.phone,email:x.pv.email,line:x.pv.line_id||''}});
    $('#mdForm button[type=submit]').insertAdjacentHTML('beforebegin','<p class="note" style="margin:0 0 10px">儲存後，正在談或媒合成功的老師會看到新的資料。</p>');
    $('[data-a="close"]',d).textContent='取消';d.scrollTop=0;
  };
  if(saved)$('.mdbody',d).insertAdjacentHTML('afterbegin','<p class="ok" role="status">已更新聯絡資料。</p>');
}
function askConfirm(text,{title='請確認',ok='確定',cancel='返回'}={}){
  return new Promise(res=>{
    const d=document.createElement('dialog');d.className='cfm';
    d.innerHTML=`<h2>${esc(title)}</h2><p class="cfm-text"></p><div class="cfm-btns"><button type="button" class="btn ghost" value="0">${esc(cancel)}</button><button type="button" class="btn cta" value="1">${esc(ok)}</button></div>`;
    $('.cfm-text',d).textContent=text;
    const done=v=>{d.close();d.remove();res(v);};
    d.addEventListener('cancel',e=>{e.preventDefault();done(false);});
    d.addEventListener('click',e=>{const b=e.target.closest('button');if(b)done(b.value==='1');else if(e.target===d)done(false);});
    document.body.appendChild(d);d.showModal();$('.btn.cta',d).focus();
  });
}
const APP_VERSION='2027-01-02 19:09';
let jumpToResults=false;
const PAGES=$$('[data-page]').map(s=>s.dataset.page);
async function route(){
  const raw=location.hash.replace(/^#/,'')||'home';
  const [path,qs]=raw.split('?');const [page,arg]=path.split('/');
  const name=PAGES.includes(page)?page:'notfound';
  const seq=++navSeq;
  if(path!=='request/new')pendingInvite=null;   // 離開「發布新需求」就取消自動邀請（家長改變主意時，回老師介紹頁或找老師即可）
  $$('[data-page]').forEach(s=>s.hidden=s.dataset.page!==name);
  $$('[data-nav]').forEach(a=>a.classList.toggle('active',a.dataset.nav===name||((name==='teacher'||name==='search')&&a.dataset.nav==='request')||(name==='dashboard'&&a.dataset.nav==='become')));
  $('#navLinks').classList.remove('open');$('#menuBtn').setAttribute('aria-expanded','false');
  if(name==='home')await renderHome();
  if(name==='login')renderLogin();
  if(name==='become')renderBecome(seq);
  if(name==='dashboard')renderDashboard(seq);
  if(name==='request')renderRequest(seq,arg);
  if(name==='admin')renderAdmin(seq);
  if(name==='teacher')await renderTeacher(+arg);
  if(name==='search'){$('#parentTabs').innerHTML=parentTabsHTML('search');loadParentCounts();const f=$('#filterForm');f.reset();f.elements.level.value='';f.elements.core.value='';syncOther('',f.elements.subject,'其他科目');const qp=new URLSearchParams(qs||'');
    let sv=qp.get('subject')||'',lv=qp.get('level')||'';const m=sv.match(/^(國小|國中|高中)(.+)$/);   // 連結帶「階段＋科目」時，同步階段；國／英／數改按對應按鈕
    if(m&&!lv)lv=m[1];if(lv)f.elements.level.value=lv;
    if(sv&&subjCore(subjLabel(sv))){const c=subjCore(subjLabel(sv));f.elements.core.value=c==='數A'||c==='數B'?(lv==='高中'?c:'數'):c;sv='';}
    else if(!qp.has('subject'))f.elements.core.value='國';   // 沒指定科目時，預設先選「國文」
    syncOther(f.elements.level.value,f.elements.subject,'其他科目');
    qp.forEach((v,k)=>{if(k!=='level'&&k!=='subject'&&f.elements[k])f.elements[k].value=v;});if(sv)f.elements.subject.value=sv;await runSearch();}
  const t={home:'',search:'找老師｜家長管理｜',teacher:'老師介紹｜',login:'登入／註冊｜',become:'我要當家教｜',dashboard:'老師管理｜',request:'家長管理｜',admin:'管理者後台｜',about:'關於我們｜'}[name];
  document.title=(t||(name==='home'?'':'快跑家教｜'))+(name==='home'?'快跑家教 FastRunTutor｜台北市面對面家教媒合平台':'快跑家教');
  window.scrollTo(0,0);$('#main').focus({preventScroll:true});
  if(name==='search'&&jumpToResults&&matchMedia('(max-width:860px)').matches){const r=$('#resultCount'),nav=$('.nav');
    window.scrollTo(0,r.getBoundingClientRect().top+window.scrollY-(nav?nav.offsetHeight:0)-8);}
  jumpToResults=false;
  updateReviewBar();
}
/* ---------- 重點提醒橫條：每一頁最上面；不處理就一直在，處理完自動消失（內容由資料庫 my_todos 決定） ---------- */
const TODO_KIND={   // 種類：[文字, 要去的頁面]
  p_pick:[x=>`有${Number(x.cnt)>0?` ${Number(x.cnt)} 位`:''}老師表達意願，請選擇`,'#request'],p_talk:[x=>`和${x.name||''}老師談好了嗎？`,'#request'],
  p_repick_ended:[x=>`${x.name?x.name+'老師':''}沒談好，請重選老師`,'#request'],p_repick:[()=>'請重選老師','#request'],
  t_unlock:[()=>'家長已選擇您，請解鎖','#dashboard/applications'],t_confirm:[()=>'請確認是否媒合成功','#dashboard/applications'],
  t_rejected:[()=>'審核未通過，請修改我的介紹','#dashboard/profile']};
const TODO_MAX=10;   // 橫條最多列出幾件
// 一件事一排：科目｜時薪｜（家長姓名，只有老師解鎖後才有）｜要做什麼；每一段不從中間斷開
const todoLine=x=>[x.subject?(x.level||'')+subjLabel(x.subject):'',Number(x.budget)>0?`${Number(x.budget)} 元／時`:'',x.parent_name||'',TODO_KIND[x.kind][0](x)].filter(Boolean).map((p,i,a)=>`<span class="tdp">${esc(p)}${i<a.length-1?'<span class="tds">｜</span>':''}</span>`).join('');
let todoSeq=0,todoCache=null;
// 首頁最上面的招募橫幅：點開時複製首頁那張招募卡的內容；按「加入創始會員」離開首頁時收起來
$('#recruitBar summary')?.insertAdjacentHTML('beforeend',FINGER);$('#menuBtn').insertAdjacentHTML('beforeend',FINGER);$$('.door>svg').forEach(v=>{const g=document.createElement('span');g.className='dgo';v.before(g);g.append(v);g.insertAdjacentHTML('beforeend',FINGER);});   // 首頁：「看福利」「選單」的小手
  {const rb=$('#recruitBar');if(rb){rb.addEventListener('toggle',()=>{const src=$('.founder-wrap .founder');if(rb.open&&src)$('#recruitBody').innerHTML=src.innerHTML;});$('#recruitBody').addEventListener('click',e=>{if(e.target.closest('a'))rb.open=false;});}}
async function updateReviewBar(){
  const my=++todoSeq,page=currentPage(),here=location.hash.split('?')[0];
  if(['request','dashboard'].includes(page))todoCache=null;   // 在這兩頁可能剛處理完，離開時重新讀取
  let l=[];
  if(DB&&Auth.user&&!['admin','login'].includes(page)){
    if(todoCache&&todoCache.uid===Auth.user.id&&Date.now()-todoCache.at<60000)l=todoCache.l;
    else try{l=(await Store.myTodos()).filter(x=>TODO_KIND[x.kind]);if(!['request','dashboard'].includes(page))todoCache={uid:Auth.user.id,at:Date.now(),l};}catch(e){}
  }
  if(my!==todoSeq)return;
  const at=here==='#dashboard'?(l.some(x=>x.kind==='t_rejected')?'#dashboard/profile':'#dashboard/applications'):here;
  l=l.filter(x=>TODO_KIND[x.kind][1]!==at);   // 已經在處理的那一頁就不重複提醒
  let bar=$('#todoBar');
  if(!l.length){if(bar)bar.remove();return;}
  const f=l[0],many=l.length>1;
  if(!bar){bar=document.createElement('a');bar.id='todoBar';bar.className='todobar';$('#main').prepend(bar);}
  bar.href=TODO_KIND[f.kind][1];
  bar.innerHTML=`<span class="wrap"><span class="tbn" aria-hidden="true">${l.length}</span><span class="tbt">${many?`您有 ${l.length} 件事要處理`:todoLine(f)}</span><span class="tbg">去處理 ›</span></span>${many?`<span class="wrap tdl">${l.slice(0,TODO_MAX).map(x=>`<span class="tdi">${todoLine(x)}</span>`).join('')}${l.length>TODO_MAX?`<span class="tdi">還有 ${l.length-TODO_MAX} 件</span>`:''}</span>`:''}`;
  fitTodo();
}
// 一件事一排：放不下時整份清單的字一起縮小（最小 12px），還是放不下才換行
function fitTodo(){
  const d=$('#todoBar .tdl');if(!d)return;
  d.style.fontSize='';d.classList.add('fit');
  const it=$$('.tdi',d),over=()=>it.some(e=>e.scrollWidth>e.clientWidth);
  let n=parseFloat(getComputedStyle(d).fontSize);
  while(over()&&n>12){n=Math.max(12,n-.25);d.style.fontSize=n+'px';}
  d.classList.remove('fit');
}
window.addEventListener('resize',fitTodo);
if(document.fonts&&document.fonts.ready)document.fonts.ready.then(fitTodo);
/* ---------- 網站版本：頁尾顯示目前版本；有新版時提示重新整理 ---------- */
function setupVersion(){
  const el=$('#siteVer');if(el)el.textContent=`網站版本：${APP_VERSION}`;
  const check=async()=>{try{
    const r=await fetch('version.json?t='+Date.now(),{cache:'no-store'});if(!r.ok)return;
    const v=(await r.json()).version;if(!v||v===APP_VERSION||$('#newVerBar'))return;
    const bar=document.createElement('div');bar.id='newVerBar';bar.className='newver';bar.setAttribute('role','status');
    bar.innerHTML=`<span>網站已更新（${esc(v)}），您看到的是舊版本。</span><button type="button" class="btn cta">重新整理</button>`;
    $('button',bar).onclick=()=>{location.href=location.pathname+'?v='+encodeURIComponent(v.replace(/\D/g,''))+location.hash;};
    document.body.prepend(bar);
  }catch(e){}};
  check();document.addEventListener('visibilitychange',()=>{if(!document.hidden)check();});
}
// 點目前所在頁面的連結（例如已經是藍色的「我有需求」）：網址沒變不會觸發 hashchange，這裡手動重新顯示並收起選單
document.addEventListener('click',e=>{const a=e.target.closest&&e.target.closest('a[href^="#"]');if(!a||e.defaultPrevented||e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey)return;
  const h=a.getAttribute('href');if(h.length<2||h!==location.hash)return;e.preventDefault();route();window.scrollTo(0,0);});
$('#filterForm button[type=submit]').insertAdjacentHTML('beforeend',FINGER);   // 找老師：搜尋按鈕的小手
// 選單「我有家教需求」：沒登入、或還沒發布過需求的人先到「找老師」；發布過的人到「我的發布」
$('#navLinks [data-nav="request"]').addEventListener('click',async e=>{
  if(!DB||e.ctrlKey||e.metaKey||e.shiftKey)return;
  e.preventDefault();const seq=navSeq;let h='#request';
  try{await Auth.whenReady;if(!Auth.user||!(await Store.listMyRequests()).length)h='#search';}catch(err){}   // 讀不到就照舊到「我的發布」
  if(seq!==navSeq)return;   // 等待時已經去別頁
  if(location.hash===h)route();else location.hash=h;
});
initStatic();loadCfg().catch(()=>{});window.addEventListener('hashchange',route);route();Auth.init();setupVersion();
})();
