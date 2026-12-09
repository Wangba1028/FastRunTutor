/* 快跑家教 FastRunTutor v1（展示模式）
   分層：Config → Store(資料層) → Validate → Views → Router。
   未來接 Supabase 時，只需改寫 Store 內的方法。 */
(function(){
'use strict';
const $=(s,r=document)=>r.querySelector(s), $$=(s,r=document)=>[...r.querySelectorAll(s)];
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const CITY=REGIONS[CONFIG.activeCity], DISTRICTS=CITY.districts;
const opts=(arr,first)=>(first!==undefined?`<option value="">${first}</option>`:'')+arr.map(v=>`<option value="${esc(v)}">${esc(v)}</option>`).join('');

/* ---------- 資料層（Supabase） ---------- */
// 只使用 Publishable Key（見 js/supabase-config.js）；資料權限由資料庫 RLS 控管
const DB=(function(){
  try{
    const c=window.SUPABASE_CONFIG;
    if(!window.supabase||!c||!c.publishableKey||String(c.publishableKey).includes('PASTE_'))return null;
    return window.supabase.createClient(c.url,c.publishableKey,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
  }catch(e){return null;}
})();
const arr=v=>Array.isArray(v)?v:[];
// 資料庫欄位 → 畫面使用的格式（teachers_public 的 reviews 已是 {from,scores,overall,text}）
const normalizeTeacher=r=>({
  id:Number(r.id),name:r.name||'',gender:r.gender||'',university:r.university||'',dept:r.dept||'',grade:r.grade||'',
  exp:r.exp||'',intro:r.intro||'',philosophy:r.philosophy||'',rate:Number(r.rate)||0,photo_url:r.photo_url||null,
  levels:arr(r.levels),subjects:arr(r.subjects),districts:arr(r.districts),is_demo:!!r.is_demo,
  reviews:arr(r.reviews).map(x=>({from:x.from||'家長／學生',scores:x.scores||{},overall:Number(x.overall)||0,text:x.text||''}))
});
const friendlyError=e=>/fetch|network|failed|load/i.test((e&&e.message)||'')
  ?'無法連線到資料庫，請檢查網路後再試一次。':'資料暫時無法讀取，請稍後再試。';
const Store={
  DEMO_MODE:true, // 目前只有「表單送出」仍是展示模式；教師資料已改讀 Supabase
  _cache:{t:0,p:null},
  listTeachers(force){
    const c=this._cache;
    if(!force&&c.p&&Date.now()-c.t<60000)return c.p;
    if(!DB)return Promise.reject(new Error('Supabase 尚未設定'));
    c.t=Date.now();
    c.p=(async()=>{
      const {data,error}=await DB.from('teachers_public').select('*').order('id');
      if(error)throw error;
      return arr(data).map(normalizeTeacher);
    })();
    c.p.catch(()=>{c.p=null;});
    return c.p;
  },
  async getTeacher(id){
    if(!Number.isInteger(id)||id<1)return null;
    if(!DB)throw new Error('Supabase 尚未設定');
    const {data,error}=await DB.from('teachers_public').select('*').eq('id',id).maybeSingle();
    if(error)throw error;
    return data?normalizeTeacher(data):null;
  },
  // TODO 第四階段：insert 到 teachers、teacher_private（需 Google 登入）
  async submitTutor(data){return {saved:false};},
  // TODO 第五階段：insert 到 tutoring_requests
  async submitRequest(data){return {saved:false};},
  // TODO 第五階段：insert 到 teacher_reviews（需 Google 登入）
  async submitStudentReview(data){return {saved:false};},
  // 內部評價（老師評學生）：僅作者本人與管理者可讀（RLS 控管），前端不提供公開入口
  async submitTeacherReview(data){return {saved:false};}
};
/* 評價資料結構（供未來資料庫使用） */
const SCHEMA={
  studentReviewsTeacher:['教學態度','教學能力','準時程度','溝通能力','overall','comment'], // 公開
  teacherReviewsStudent:['學習態度','配合程度','準時程度','溝通情況','overall','comment']  // 內部，不公開
};
const avg=t=>t.reviews.length?t.reviews.reduce((a,r)=>a+r.overall,0)/t.reviews.length:0;

/* ---------- 驗證 ---------- */
const Validate={
  email:v=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v),
  phone:v=>/^(09\d{2}-?\d{3}-?\d{3}|0\d{1,2}-?\d{6,8})$/.test(v.trim()),
  run(form,fields){
    let ok=true,first=null;
    fields.forEach(f=>{
      const box=$(`[data-f="${f.name}"]`,form);let msg='';
      let val;
      if(f.type==='checks'){val=$$(`input[name="${f.name}"]:checked`,form);if(!val.length)msg=`請至少選擇一項${f.label}`;}
      else{const el=form.elements[f.name];val=(el.value||'').trim();
        if(f.required&&!val)msg=`請填寫${f.label}`;
        else if(val&&f.type==='email'&&!Validate.email(val))msg='電子郵件格式不正確';
        else if(val&&f.type==='tel'&&!Validate.phone(val))msg='電話格式不正確，例如 0912-345-678';
        else if(val&&f.min&&val.length<f.min)msg=`${f.label}至少需要 ${f.min} 個字`;
        if(el)el.setAttribute('aria-invalid',msg?'true':'false');}
      const e=$('.err',box);e.textContent=msg;
      if(msg){ok=false;first=first||box;}
    });
    if(first){const i=$('input,select,textarea',first);i&&i.focus();}
    return ok;
  }
};

/* ---------- 表單產生 ---------- */
const field=(f)=>{
  let c='';
  if(f.type==='select')c=`<select id="${f.name}" name="${f.name}">${opts(f.options,'請選擇')}</select>`;
  else if(f.type==='textarea')c=`<textarea id="${f.name}" name="${f.name}"></textarea>`;
  else if(f.type==='checks')c=`<div class="checks">${f.options.map(o=>`<label><input type="checkbox" name="${f.name}" value="${esc(o)}">${esc(o)}</label>`).join('')}</div>`;
  else c=`<input id="${f.name}" name="${f.name}" type="${f.type||'text'}" ${f.attrs||''}>`;
  const lbl=`${f.label}${f.required?'（必填）':'（選填）'}`;
  return f.type==='checks'
    ?`<fieldset data-f="${f.name}"><legend>${lbl}</legend>${c}<span class="err" role="alert"></span></fieldset>`
    :`<div data-f="${f.name}"><label for="${f.name}">${lbl}</label>${c}<span class="err" role="alert"></span></div>`;
};
const FREQ=['每週 1 次','每週 2 次','每週 3 次以上','每兩週 1 次','視需求而定'];
const TUTOR_FIELDS=[
 {name:'name',label:'姓名',required:true},{name:'gender',label:'性別',type:'select',options:['男','女','其他／不透露'],required:true},
 {name:'email',label:'電子郵件',type:'email',required:true},{name:'phone',label:'聯絡電話',type:'tel',required:true},
 {name:'photo',label:'個人照片',type:'file',attrs:'accept="image/*"'},
 {name:'university',label:'就讀大學',type:'select',options:CONFIG.universities,required:true},
 {name:'dept',label:'就讀科系',required:true},{name:'grade',label:'年級',type:'select',options:CONFIG.grades,required:true},
 {name:'levels',label:'可教授的學生階段',type:'checks',options:CONFIG.levels,required:true},
 {name:'subjects',label:'可教授科目',type:'checks',options:CONFIG.subjects,required:true},
 {name:'districts',label:`可教學行政區（${CITY.name}，可複選）`,type:'checks',options:DISTRICTS,required:true},
 {name:'rate',label:'希望鐘點費（元／小時）',type:'number',attrs:'min="200" max="3000" step="50"',required:true},
 {name:'exp',label:'教學經驗',type:'textarea',required:true},{name:'intro',label:'自我介紹',type:'textarea',required:true,min:20},
 {name:'philosophy',label:'教學理念',type:'textarea'}];
const REQ_FIELDS=[
 {name:'parent',label:'家長姓名',required:true},{name:'phone',label:'聯絡電話',type:'tel',required:true},
 {name:'email',label:'電子郵件',type:'email',required:true},{name:'level',label:'學生年級',type:'select',options:['國小','國中','高中'],required:true},
 {name:'subject',label:'希望教學科目',type:'select',options:CONFIG.subjects,required:true},
 {name:'district',label:`上課地區（${CITY.name}）`,type:'select',options:DISTRICTS,required:true},
 {name:'budget',label:'希望鐘點費（元／小時）',type:'number',attrs:'min="200" max="3000" step="50"',required:true},
 {name:'freq',label:'希望上課頻率',type:'select',options:FREQ,required:true},{name:'note',label:'其他需求說明',type:'textarea'}];

function setupForm(form,fields,submit,label,done){
  form.innerHTML=fields.map(field).join('')+`<div class="notice">展示模式：目前尚未串接資料庫，送出後資料不會被儲存。</div><button class="btn cta" type="submit">${label}</button><div id="${form.id}Msg" role="status" aria-live="polite"></div>`;
  form.addEventListener('submit',async e=>{
    e.preventDefault();const msg=$(`#${form.id}Msg`);
    if(!Validate.run(form,fields)){msg.innerHTML='<p class="err">表單有欄位需要修正，請查看紅字提示。</p>';return;}
    try{const r=await submit({});msg.innerHTML=r.saved?'<p class="ok">已儲存。</p>':`<p class="ok">${done}</p>`;}
    catch(err){msg.innerHTML='<p class="err">送出時發生錯誤，請稍後再試。</p>';}
  });
}

/* ---------- 畫面 ---------- */
const cardHTML=t=>{
  const d=t.districts.length>3?t.districts.slice(0,3).join('、')+`等 ${t.districts.length} 區`:t.districts.join('、');
  return `<article class="card tc"><div class="top"><span class="av" aria-hidden="true">${esc(t.name[0])}</span><div><h3>${esc(t.name)}</h3>${t.is_demo?'<span class="tag demo">示範資料</span>':''}</div></div>
  <p>${esc(t.university)}｜${esc(t.dept)}｜${esc(t.grade)}</p><p>科目：${t.subjects.map(esc).join('、')}</p><p>地區：${esc(d)}</p>
  <p class="price">${t.rate} 元／小時</p><p>${t.reviews.length?`<span class="star">★ ${avg(t).toFixed(1)}</span>（${t.reviews.length} 則評價）`:'尚無評價'}</p>
  <a class="btn ghost" href="#teacher/${t.id}">查看介紹</a></article>`;
};
const loadingHTML='<p class="note" role="status">載入中…</p>';
const errorHTML=e=>`<div class="card empty" role="alert"><h3>資料載入失敗</h3><p>${esc(friendlyError(e))}</p><button class="btn cta" type="button" data-retry>重新載入</button></div>`;
const emptyHTML='<div class="card empty"><h3>找不到符合條件的老師</h3><p>請放寬條件，或清除篩選後重新搜尋。</p></div>';

async function renderHome(){
  const box=$('#featured');box.innerHTML=loadingHTML;
  try{
    const list=(await Store.listTeachers()).slice().sort((a,b)=>avg(b)-avg(a)||a.id-b.id).slice(0,4);
    box.innerHTML=list.length?list.map(cardHTML).join(''):'<div class="card empty"><h3>目前還沒有老師</h3><p>老師審核通過後會顯示在這裡。</p></div>';
  }catch(e){box.innerHTML=errorHTML(e);}
}
async function renderTeacher(id){
  const v=$('#teacherView');v.innerHTML=loadingHTML;
  let t;
  try{t=await Store.getTeacher(id);}
  catch(e){v.innerHTML='<a href="#search">← 回到搜尋結果</a>'+errorHTML(e);return;}
  if(!t){v.innerHTML='<h1>找不到這位老師</h1><p class="notice">這位老師不存在或已下架。</p><a class="btn cta" href="#search">回到找家教</a>';return;}
  const keys=['教學態度','教學能力','準時程度','溝通能力'];
  v.innerHTML=`<a href="#search">← 回到搜尋結果</a>
  ${t.is_demo?'<div class="notice" style="margin:12px 0">此為示範資料，並非真實教師或真實評價。</div>':''}
  <div class="detail"><div class="card"><div class="top" style="display:flex;gap:16px;align-items:center"><span class="av lg" aria-hidden="true">${esc(t.name[0])}</span>
  <div><h1 style="margin:0">${esc(t.name)}</h1>${t.is_demo?'<span class="tag demo">示範資料</span>':''}<p class="star" style="margin:0">${t.reviews.length?`★ ${avg(t).toFixed(1)}（${t.reviews.length} 則公開評價）`:'尚無評價'}</p></div></div>
  <h2 style="margin-top:20px">基本資料</h2><div class="bars"><b>性別</b><span>${esc(t.gender)}</span><b>就讀大學</b><span>${esc(t.university)}</span><b>科系</b><span>${esc(t.dept)}</span><b>年級</b><span>${esc(t.grade)}</span><b>教學經驗</b><span>${esc(t.exp)}</span><b>教學科目</b><span>${t.subjects.map(esc).join('、')}</span><b>教學對象</b><span>${t.levels.join('、')}</span><b>可授課行政區</b><span>${t.districts.map(esc).join('、')}</span><b>鐘點費</b><span>${t.rate} 元／小時</span></div>
  <h2 style="margin-top:20px">自我介紹</h2><p>${esc(t.intro)}</p><h2>教學理念</h2><p>${esc(t.philosophy)}</p>
  <h2>學生公開評價</h2>${t.reviews.length?'':'<p class="note">目前還沒有評價。</p>'}${t.reviews.map(r=>`<div class="rev"><b>${esc(r.from)}　★ ${r.overall}</b><div class="bars">${keys.map(k=>`<span>${k}</span><span>${r.scores[k]} / 5</span>`).join('')}</div><p>${esc(r.text)}</p></div>`).join('')}</div>
  <aside class="card"><h2>聯絡老師</h2><p class="note">教師與家長自行聯絡，協調上課時間、地點與費用。平台不代收學費。</p>
  <button class="btn cta" id="contactBtn" type="button">聯絡老師</button><div id="contactMsg" role="status" aria-live="polite"></div>
  <hr><h2>評價這位老師</h2><form id="reviewForm" novalidate></form></aside></div>`;
  $('#contactBtn').onclick=()=>{$('#contactMsg').innerHTML='<p class="notice">聯絡功能尚未開放。之後會提供安全的聯絡方式，老師的電話與 Email 不會公開顯示。</p>';};
  const rf=[...keys.map(k=>({name:k,label:k,type:'select',options:['5','4','3','2','1'],required:true})),{name:'overall',label:'整體評分',type:'select',options:['5','4','3','2','1'],required:true},{name:'comment',label:'文字評論',type:'textarea',required:true,min:10}];
  setupForm($('#reviewForm'),rf,d=>Store.submitStudentReview(d),'送出評價','展示模式：評價並未送出，也不會公開顯示。');
}
let deptFilled=false;
function fillDeptList(all){
  if(deptFilled||!all.length)return;deptFilled=true;
  $('#deptList').innerHTML=[...new Set(all.map(t=>t.dept))].map(d=>`<option value="${esc(d)}">`).join('');
}
async function runSearch(){
  const f=$('#filterForm'),g=n=>f.elements[n].value.trim();
  const box=$('#results'),cnt=$('#resultCount');
  if(!Store._cache.p)box.innerHTML=loadingHTML;
  let all;
  try{all=await Store.listTeachers();}
  catch(e){cnt.textContent='';box.innerHTML=errorHTML(e);return;}
  fillDeptList(all);
  const note=$('#searchNote');note.hidden=!all.some(t=>t.is_demo);
  let list=all.filter(t=>
    (!g('level')||t.levels.includes(g('level')))&&(!g('subject')||t.subjects.includes(g('subject')))&&
    (!g('district')||t.districts.includes(g('district')))&&(!g('university')||t.university===g('university'))&&
    (!g('dept')||t.dept.includes(g('dept')))&&(!g('grade')||t.grade===g('grade'))&&
    (!g('min')||t.rate>=+g('min'))&&(!g('max')||t.rate<=+g('max'))&&(!g('gender')||t.gender===g('gender')));
  const s=g('sort');list.sort((a,b)=>s==='rateAsc'?a.rate-b.rate:s==='rateDesc'?b.rate-a.rate:avg(b)-avg(a));
  cnt.textContent=`共找到 ${list.length} 位老師（${CITY.name}）`;
  box.innerHTML=list.length?list.map(cardHTML).join(''):(all.length?emptyHTML:'<div class="card empty"><h3>目前還沒有老師</h3><p>老師審核通過後會顯示在這裡。</p></div>');
}
function initStatic(){
  $('#quickDistrict').innerHTML=opts(DISTRICTS,'不限行政區');$('#quickSubject').innerHTML=opts(CONFIG.subjects,'不限科目');
  $('#hotSubjects').innerHTML=CONFIG.subjects.map(s=>`<a href="#search?subject=${encodeURIComponent(s)}">${s}</a>`).join('');
  $('#uniList').innerHTML=CONFIG.universities.map(u=>`<span>${u}</span>`).join('');
  const f=$('#filterForm').elements;
  f.level.innerHTML=opts(CONFIG.levels,'不限');f.subject.innerHTML=opts(CONFIG.subjects,'不限');f.district.innerHTML=opts(DISTRICTS,'不限');
  f.university.innerHTML=opts(CONFIG.universities,'不限');f.grade.innerHTML=opts(CONFIG.grades,'不限');
  $('#filterForm').addEventListener('submit',e=>{e.preventDefault();runSearch();});
  $('#filterForm').addEventListener('change',runSearch);
  $('#clearBtn').onclick=()=>{$('#filterForm').reset();runSearch();};
  $('#quickForm').addEventListener('submit',e=>{e.preventDefault();
    location.hash=`#search?district=${encodeURIComponent($('#quickDistrict').value)}&subject=${encodeURIComponent($('#quickSubject').value)}`;});
  setupForm($('#tutorForm'),TUTOR_FIELDS,d=>Store.submitTutor(d),'送出登記','展示模式：登記資料並未儲存。正式開放後，資料會經平台審核才會刊登。');
  setupForm($('#requestForm'),REQ_FIELDS,d=>Store.submitRequest(d),'送出需求','展示模式：需求並未儲存，也不會有老師與您聯絡。');
  document.addEventListener('click',e=>{if(e.target.closest('[data-retry]')){Store._cache.p=null;route();}});
  $('#menuBtn').onclick=e=>{const o=$('#navLinks').classList.toggle('open');e.currentTarget.setAttribute('aria-expanded',o);};
}

/* ---------- 路由 ---------- */
const PAGES=$$('[data-page]').map(s=>s.dataset.page);
async function route(){
  const raw=location.hash.replace(/^#/,'')||'home';
  const [path,qs]=raw.split('?');const [page,arg]=path.split('/');
  const name=PAGES.includes(page)?page:'notfound';
  $$('[data-page]').forEach(s=>s.hidden=s.dataset.page!==name);
  $$('[data-nav]').forEach(a=>a.classList.toggle('active',a.dataset.nav===name||(name==='teacher'&&a.dataset.nav==='search')));
  $('#navLinks').classList.remove('open');$('#menuBtn').setAttribute('aria-expanded','false');
  if(name==='home')await renderHome();
  if(name==='teacher')await renderTeacher(+arg);
  if(name==='search'){const f=$('#filterForm');f.reset();new URLSearchParams(qs||'').forEach((v,k)=>{if(f.elements[k])f.elements[k].value=v;});await runSearch();}
  const t={home:'',search:'找家教｜',teacher:'教師介紹｜',become:'我要當家教｜',request:'家教需求｜',about:'關於我們｜'}[name];
  document.title=(t||(name==='home'?'':'快跑家教｜'))+(name==='home'?'快跑家教 FastRunTutor｜台北市大學生面對面家教媒合平台':'快跑家教');
  window.scrollTo(0,0);$('#main').focus({preventScroll:true});
}
initStatic();window.addEventListener('hashchange',route);route();
})();
