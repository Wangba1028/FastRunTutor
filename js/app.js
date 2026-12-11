/* 快跑家教 FastRunTutor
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
    return window.supabase.createClient(c.url,c.publishableKey,{auth:{flowType:'pkce',persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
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
const REVIEW_FIELDS=['name','university','dept','grade','exp','intro','philosophy']; // 修改後需重新審核（由資料庫觸發器實際執行）
const sameSet=(a,b)=>arr(a).slice().sort().join('\u0001')===arr(b).slice().sort().join('\u0001');
const normalizeOwn=r=>Object.assign(normalizeTeacher(r),{status:r.status||'pending',reject_reason:r.reject_reason||''});
// 只送出有變更的欄位；審核狀態等管理欄位永遠不由前端送出
function diffTeacher(t,d){
  const ch={};
  [...REVIEW_FIELDS,'gender'].forEach(k=>{if((d[k]||'')!==(t[k]||''))ch[k]=d[k]||'';});
  ['levels','subjects','districts'].forEach(k=>{if(!sameSet(d[k],t[k]))ch[k]=d[k];});
  if(Number(d.rate)!==Number(t.rate))ch.rate=Number(d.rate);
  return ch;
}
function friendlyWriteError(e){
  const code=e&&e.code,m=(e&&e.message)||'';
  if(/ERR_AUTH/.test(m))return '請先使用 Google 登入。';
  if(/ERR_CONSENT/.test(m))return '請勾選同意聯絡資料提供的說明。';
  if(/ERR_DATE/.test(m))return '開始日期不正確，需在今天起 180 天內。';
  if(/ERR_RATE/.test(m))return '請稍候一分鐘再發布下一筆需求。';
  if(/ERR_PUBLIC_NOTE/.test(m))return '公開說明不能包含電話、Email、LINE 等聯絡方式，且不能超過 200 字。';
  if(/ERR_NOT_APPROVED/.test(m))return '只有通過審核的老師可以接單。';
  if(/ERR_CLOSED/.test(m))return '這筆需求已關閉或下架，無法執行這個操作。';
  if(/ERR_ALREADY_SELECTED/.test(m))return '這筆需求已經選擇了一位老師，請先取消選擇或改選。';
  if(/ERR_NO_SELECTION/.test(m))return '目前沒有選擇中的老師，請重新整理頁面。';
  if(/ERR_SAME_TEACHER/.test(m))return '您已經選擇這位老師了。';
  if(/ERR_NOT_APPLIED/.test(m))return '這位老師目前沒有接單（可能已取消接單），清單已更新。';
  if(/ERR_TEACHER_UNAVAILABLE/.test(m))return '這位老師目前無法被選擇。';
  if(/ERR_UNLOCKED/.test(m))return '已進入聯絡資料解鎖階段，無法再取消或更換選擇。';
  if(/ERR_ALREADY_APPLIED/.test(m))return '您已經對這筆需求表達過接單意願了。';
  if(/ERR_OWN_REQUEST/.test(m))return '不能對自己發布的需求接單。';
  if(/ERR_NOT_FOUND/.test(m))return '找不到這筆需求或接單紀錄，請重新整理頁面。';
  if(/ERR_LIMIT\b/.test(m))return '今天的接單次數已達上限，請明天再試。';
  if(/ERR_LIMIT_OPEN/.test(m))return '您目前已有 3 筆開放中的需求，請先關閉或刪除一筆再發布。';
  if(code==='23505')return '這個帳號已經建立過教師履歷。';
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
  // 取得「自己」的教師履歷與私人資料（RLS：只能讀到自己的）
  async getMyTeacher(){
    if(!DB||!Auth.user)return {teacher:null,private:null};
    const {data:t,error}=await DB.from('teachers').select('*').eq('user_id',Auth.user.id).maybeSingle();
    if(error)throw error;
    if(!t)return {teacher:null,private:null};
    const {data:p,error:pe}=await DB.from('teacher_private').select('email,phone').eq('teacher_id',t.id).maybeSingle();
    if(pe)throw pe;
    return {teacher:normalizeOwn(t),private:p};
  },
  // 新註冊：不送 status，資料庫一律設為 pending
  async createTeacher(d){
    if(!DB||!Auth.user)throw new Error('請先登入');
    const row={user_id:Auth.user.id,name:d.name,gender:d.gender,university:d.university,dept:d.dept,grade:d.grade,exp:d.exp,intro:d.intro,
      philosophy:d.philosophy||'',levels:d.levels,subjects:d.subjects,city:CITY.name,districts:d.districts,rate:d.rate};
    const {data,error}=await DB.from('teachers').insert(row).select('id,status').single();
    if(error)throw error;
    const p=await DB.from('teacher_private').upsert({teacher_id:data.id,email:d.email,phone:d.phone},{onConflict:'teacher_id'});
    if(p.error){const e=new Error('私人資料儲存失敗');e.partial=true;throw e;}
    return data;
  },
  async updateMyTeacher(id,changes){
    const {data,error}=await DB.from('teachers').update(changes).eq('id',id).select('*').single();
    if(error)throw error;
    return normalizeOwn(data);
  },
  async savePrivate(teacherId,d){
    const {error}=await DB.from('teacher_private').upsert({teacher_id:teacherId,email:d.email,phone:d.phone},{onConflict:'teacher_id'});
    if(error)throw error;
  },
  // 發布家教需求：只能透過資料庫函式（伺服器端驗證：必須登入、必須同意、有數量與頻率限制）
  // 摘要與私人聯絡資料由函式分別寫入兩張表；前端沒有直接寫入需求資料表的權限
  async submitRequest(d){
    if(!DB||!Auth.user)throw new Error('ERR_AUTH');
    const asap=d.startMode==='盡快開始';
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
  async withdrawApplication(id){const {error}=await DB.rpc('withdraw_application',{p_request_id:id});if(error)throw error;},
  async listMyApplications(){
    if(!DB)throw new Error('尚未連線到資料庫');
    const {data,error}=await DB.from('my_applications').select('*').order('applied_at',{ascending:false});
    if(error)throw error;
    return arr(data);
  },
  // ----- 家長：看到向自己需求接單的老師（只含老師公開履歷欄位）-----
  async listSelections(){
    if(!DB||!Auth.user)return [];
    const {data,error}=await DB.from('request_selections').select('*').order('created_at',{ascending:false});
    if(error)throw error;
    return arr(data);
  },
  // 選擇、改選、取消：只能透過資料庫函式（只有需求發布者可以；被選的老師必須是有效接單且已審核）
  async selectTeacher(requestId,teacherId){const {error}=await DB.rpc('select_teacher',{p_request_id:requestId,p_teacher_id:teacherId});if(error)throw error;},
  async changeSelection(requestId,teacherId){const {error}=await DB.rpc('change_selection',{p_request_id:requestId,p_teacher_id:teacherId});if(error)throw error;},
  async cancelSelection(requestId){const {error}=await DB.rpc('cancel_selection',{p_request_id:requestId});if(error)throw error;},
  async listApplicants(){
    if(!DB||!Auth.user)return [];
    const {data,error}=await DB.from('request_applicants').select('*').order('applied_at',{ascending:true});
    if(error)throw error;
    return arr(data);
  },
  // 我發布的需求（只有摘要；RLS 只讓本人讀到自己的）
  async listMyRequests(){
    if(!DB||!Auth.user)return [];
    const {data,error}=await DB.from('tutoring_requests').select('id,level,subject,district,mode,budget,frequency,start_date,start_asap,max_teachers,status,created_at')
      .eq('user_id',Auth.user.id).order('created_at',{ascending:false});
    if(error)throw error;
    return arr(data);
  },
  async closeRequest(id){
    const {data,error}=await DB.from('tutoring_requests').update({status:'closed'}).eq('id',id).select('id,status');
    if(error)throw error;
    if(!arr(data).length)throw Object.assign(new Error('blocked'),{code:'BLOCKED'});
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
    if(error)throw error;
  },
  async getMyReview(teacherId){
    if(!DB||!Auth.user)return null;
    const {data,error}=await DB.from('teacher_reviews').select('id').eq('teacher_id',teacherId).eq('reviewer_id',Auth.user.id).maybeSingle();
    if(error)throw error;
    return data;
  },
  // 內部評價（老師評學生）：僅作者本人與管理者可讀（RLS 控管），前端不提供公開入口
  async submitTeacherReview(data){return {saved:false};}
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
    this.user=u;this.profileState='idle';
    if(u&&DB){
      try{
        const {data,error}=await DB.from('profiles').select('id,display_name').eq('id',u.id).maybeSingle();
        this.profileState=error?'error':(data?'ok':'missing');
      }catch(e){this.profileState='error';}
    }
    this.render(changed);
  },
  async signIn(){
    if(!DB)throw new Error('尚未連線到資料庫');
    try{sessionStorage.setItem('frt_return',location.hash||'#home');}catch(e){}
    const {error}=await DB.auth.signInWithOAuth({provider:'google',options:{redirectTo:this.redirectUrl()}});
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
    const a=$('#navLogin');
    if(a){const n=this.user?this.displayName():'';a.textContent=n?(n.length>8?n.slice(0,8)+'…':n):'登入／註冊';a.setAttribute('aria-label',n?'帳號：'+n:'登入／註冊');}
    const p=currentPage();
    if(p==='login')renderLogin();
    else if(pageRefresh&&p==='become')renderBecome(++navSeq);
    else if(pageRefresh&&p==='dashboard')renderDashboard(++navSeq);
    else if(pageRefresh&&p==='request')renderRequest(++navSeq);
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

/* ---------- 驗證 ---------- */
const Validate={
  email:v=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v),
  // 手機 09xx-xxx-xxx 或市話 02-2345-6789（可含空格、連字號）；與資料庫檢查規則相同
  phone:v=>/^[0-9 -]+$/.test(v.trim())&&/^(09\d{8}|0[2-8]\d{7,9})$/.test(v.replace(/[ -]/g,'')),
  run(form,fields){
    let ok=true,first=null;
    fields.forEach(f=>{
      const box=$(`[data-f="${f.name}"]`,form);let msg='';
      let val;
      if(f.type==='checks'){val=$$(`input[name="${f.name}"]:checked`,form);if(!val.length)msg=`請至少選擇一項${f.label}`;}
      else if(f.type==='agree'){val=form.elements[f.name].checked;if(f.required&&!val)msg='請勾選同意後才能送出';}
      else{const el=form.elements[f.name];val=(el.value||'').trim();
        const req=f.required||(f.requiredIf&&form.elements[f.requiredIf.name].value===f.requiredIf.value);
        if(req&&!val)msg=`請填寫${f.label}`;
        else if(val&&f.type==='date'&&(val<el.min||val>el.max))msg='日期需在今天起 180 天內';
        else if(val&&f.pattern&&!new RegExp(f.pattern).test(val))msg=f.patternMsg||'格式不正確';
        else if(val&&f.forbid&&new RegExp(f.forbid,'i').test(val))msg=f.forbidMsg||'內容不符合規定';
        else if(val&&f.type==='email'&&!Validate.email(val))msg='電子郵件格式不正確';
        else if(val&&f.type==='tel'&&!Validate.phone(val))msg='電話格式不正確，例如 0912-345-678 或 02-2345-6789';
        else if(val&&f.type==='number'&&f.nmin!==undefined&&(!/^\d+$/.test(val)||+val<f.nmin||+val>f.nmax))msg=`請輸入 ${f.nmin}～${f.nmax} 之間的整數`;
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
  else if(f.type==='textarea')c=`<textarea id="${f.name}" name="${f.name}"${f.max?` maxlength="${f.max}"`:''}></textarea>`;
  else if(f.type==='agree')c=`<label class="agree"><input type="checkbox" id="${f.name}" name="${f.name}" value="1"><span>${esc(f.text)}</span></label>`;
  else if(f.type==='checks')c=`<div class="checks">${f.options.map(o=>`<label><input type="checkbox" name="${f.name}" value="${esc(o)}">${esc(o)}</label>`).join('')}</div>`;
  else c=`<input id="${f.name}" name="${f.name}" type="${f.type||'text'}" ${f.attrs||''}>`;
  const lbl=f.type==='agree'?`<strong>${f.label}（必填）</strong>`:`${f.label}${f.required||f.requiredIf?'（'+(f.required?'必填':'視選擇')+'）':'（選填）'}`;
  const hint=f.hint?`<small class="note">${f.hint}</small>`:'';
  return f.type==='checks'
    ?`<fieldset data-f="${f.name}"><legend>${lbl}</legend>${c}${hint}<span class="err" role="alert"></span></fieldset>`
    :f.type==='agree'
    ?`<div data-f="${f.name}"><div>${lbl}</div>${c}${hint}<span class="err" role="alert"></span></div>`
    :`<div data-f="${f.name}"><label for="${f.name}">${lbl}</label>${c}${hint}<span class="err" role="alert"></span></div>`;
};
const FREQ=['每週 1 次','每週 2 次','每週 3 次以上','每兩週 1 次','視需求而定'];
const PRIVATE_HINT='僅供平台聯絡，不會公開顯示。';
const TUTOR_FIELDS=[
 {name:'name',label:'姓名',required:true,attrs:'maxlength="50" autocomplete="name"'},{name:'gender',label:'性別',type:'select',options:['男','女','其他／不透露'],required:true},
 {name:'email',label:'聯絡 Email',type:'email',required:true,hint:PRIVATE_HINT,attrs:'maxlength="100" autocomplete="email"'},
 {name:'phone',label:'聯絡電話',type:'tel',required:true,hint:PRIVATE_HINT,attrs:'maxlength="20" autocomplete="tel"'},
 {name:'university',label:'就讀大學',type:'select',options:CONFIG.universities,required:true},
 {name:'dept',label:'就讀科系',required:true,attrs:'maxlength="100"'},{name:'grade',label:'年級',type:'select',options:CONFIG.grades,required:true},
 {name:'levels',label:'可教授的學生階段',type:'checks',options:CONFIG.levels,required:true},
 {name:'subjects',label:'可教授科目',type:'checks',options:CONFIG.subjects,required:true},
 {name:'districts',label:`可教學行政區（${CITY.name}，可複選）`,type:'checks',options:DISTRICTS,required:true},
 {name:'rate',label:'希望鐘點費（元／小時）',type:'number',attrs:'min="200" max="3000" step="50"',nmin:200,nmax:3000,required:true},
 {name:'exp',label:'教學經驗',type:'textarea',required:true,max:1000},{name:'intro',label:'自我介紹',type:'textarea',required:true,min:20,max:2000},
 {name:'philosophy',label:'教學理念',type:'textarea',max:2000}];
const MODES=['到府面對面','外地點面對面（如圖書館、咖啡廳）','皆可'];
const CONSENT_VERSION='v1-2026-12';
const CONSENT_TEXT='我了解並同意：我填寫的聯絡資料（姓名、電話、Email、LINE ID 與其他需求說明）屬於私人資料，不會公開；只有在老師取得（購買）這筆需求的聯絡資料後，才會提供給該位老師，且人數不會超過我設定的上限。我可以隨時關閉或刪除這筆需求。';
const ymd=d=>new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10);
// 欄位在每次顯示頁面時產生，日期範圍才會是「今天起 180 天」
const reqFields=()=>{
  const t0=new Date(),t1=new Date(t0.getTime()+180*86400000);
  return [
 {name:'level',label:'學生年級',type:'select',options:CONFIG.levels,required:true},
 {name:'subject',label:'希望教學科目',type:'select',options:CONFIG.subjects,required:true},
 {name:'district',label:`上課地區（${CITY.name}）`,type:'select',options:DISTRICTS,required:true},
 {name:'mode',label:'上課方式',type:'select',options:MODES,required:true},
 {name:'budget',label:'每小時預算（元）',type:'number',attrs:'min="200" max="3000" step="50"',nmin:200,nmax:3000,required:true},
 {name:'freq',label:'希望上課頻率',type:'select',options:FREQ,required:true},
 {name:'startMode',label:'希望開始時間',type:'select',options:['盡快開始','指定日期'],required:true},
 {name:'start_date',label:'指定開始日期',type:'date',attrs:`min="${ymd(t0)}" max="${ymd(t1)}"`,requiredIf:{name:'startMode',value:'指定日期'},hint:'選擇「指定日期」時才需要填寫。'},
 {name:'maxT',label:'願意接受聯繫的教師人數上限',type:'select',options:['1','2','3','4','5'],required:true,hint:'最多只會有這麼多位老師取得您的聯絡資料。'},
 {name:'parent',label:'家長姓名',required:true,attrs:'maxlength="50" autocomplete="name"',hint:'私人資料，不會公開。'},
 {name:'phone',label:'聯絡電話',type:'tel',required:true,attrs:'maxlength="20" autocomplete="tel"',hint:'私人資料，不會公開。'},
 {name:'email',label:'電子郵件',type:'email',required:true,attrs:'maxlength="100" autocomplete="email"',hint:'私人資料，不會公開。'},
 {name:'line',label:'LINE ID',attrs:'maxlength="50" autocomplete="off"',pattern:'^[A-Za-z0-9._-]{1,50}$',patternMsg:'LINE ID 只能包含英文字母、數字、. _ -',hint:'選填。私人資料，不會公開。'},
 {name:'public_note',label:'給老師看的公開說明',type:'textarea',max:200,forbid:'(@|line|賴|\\d[ -]?\\d[ -]?\\d[ -]?\\d[ -]?\\d[ -]?\\d[ -]?\\d[ -]?\\d)',forbidMsg:'公開說明不能包含電話、Email、LINE 等聯絡方式',hint:'會顯示給所有通過審核的老師。可以寫希望的上課時段（例如平日晚上）、孩子目前的狀況。請勿填寫電話、Email、LINE 或孩子全名（最多 200 字）。'},
 {name:'note',label:'私人補充說明',type:'textarea',max:1000,hint:'私人資料，不會公開。請勿填寫孩子的全名、住址或學校。'},
 {name:'consent',label:'同意聯絡資料提供給購買案件的教師',type:'agree',text:CONSENT_TEXT,required:true}];
};

function collect(form,fields){
  const d={};
  fields.forEach(f=>{
    if(f.type==='checks')d[f.name]=$$(`input[name="${f.name}"]:checked`,form).map(i=>i.value);
    else if(f.type==='agree')d[f.name]=form.elements[f.name].checked;
    else{const v=(form.elements[f.name].value||'').trim();d[f.name]=f.type==='number'?(v===''?null:Number(v)):v;}
  });
  return d;
}
function fillForm(form,fields,values){
  fields.forEach(f=>{
    const v=values[f.name];if(v===undefined||v===null)return;
    if(f.type==='checks'){$$(`input[name="${f.name}"]`,form).forEach(i=>{i.checked=v.includes(i.value);});return;}
    const el=form.elements[f.name];
    if(el.tagName==='SELECT'&&![...el.options].some(o=>o.value===String(v))){const o=document.createElement('option');o.value=o.textContent=String(v);el.appendChild(o);}
    el.value=String(v);
  });
}
// opts：demo（預設 true，顯示展示模式提示）、values（預填）、disabled（唯讀）
// submit(data) 回傳 {saved,message,after} 或 {cancelled:true}；丟出錯誤時顯示友善訊息
function setupForm(form,fields,submit,label,done,opts){
  opts=opts||{};
  const notice=opts.demo===false?'':'<div class="notice">展示模式：目前尚未串接資料庫，送出後資料不會被儲存。</div>';
  const trap=opts.honeypot?'<div style="position:absolute;left:-9999px" aria-hidden="true"><label>請勿填寫<input name="website" tabindex="-1" autocomplete="off"></label></div>':'';
  form.innerHTML=fields.map(field).join('')+trap+notice+`<button class="btn cta" type="submit">${label}</button><div id="${form.id}Msg" role="status" aria-live="polite"></div>`;
  if(opts.values)fillForm(form,fields,opts.values);
  if(opts.disabled)$$('input,select,textarea,button',form).forEach(el=>{el.disabled=true;});
  form.addEventListener('submit',async e=>{
    e.preventDefault();const msg=$(`#${form.id}Msg`),btn=$('button[type=submit]',form);
    if(!Validate.run(form,fields)){msg.innerHTML='<p class="err">表單有欄位需要修正，請查看紅字提示。</p>';return;}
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
function renderLogin(){
  const v=$('#loginView');if(!v)return;
  const msg=Auth.error?`<p class="err" role="alert">${esc(Auth.error)}</p>`:'';
  if(!DB){v.innerHTML='<div class="notice" role="alert">登入功能暫時無法使用（尚未連線到資料庫）。您仍可瀏覽老師。</div>';return;}
  if(!Auth.ready){v.innerHTML=loadingHTML;return;}
  if(!Auth.user){
    v.innerHTML=`<div class="card form"><h2>使用 Google 帳號登入</h2>
      <p>家長、學生與大學生老師都使用 Google 帳號登入或註冊，不需要另外設定快跑家教密碼。</p>
      <button class="btn cta" type="button" id="googleBtn">使用 Google 登入</button>${msg}
      <p class="note">Google 登入只代表帳號登入成功，不代表已驗證大學生身分。想擔任家教的大學生，仍需經平台審核後才會公開刊登。</p></div>`;
    $('#googleBtn').onclick=async e=>{
      const b=e.currentTarget;b.disabled=true;b.textContent='前往 Google…';Auth.error='';
      try{await Auth.signIn();}
      catch(err){b.disabled=false;b.textContent='使用 Google 登入';Auth.error='無法啟動 Google 登入，請稍後再試。';renderLogin();}
    };
    return;
  }
  const name=Auth.displayName();
  const ps={ok:'<p class="ok">帳號資料已建立。</p>',missing:'<p class="notice">找不到帳號資料，請登出後重新登入；若持續發生請聯絡管理者。</p>',error:'<p class="notice">帳號資料暫時讀取失敗，不影響瀏覽網站。</p>',idle:''}[Auth.profileState];
  v.innerHTML=`<div class="card form"><div style="display:flex;gap:14px;align-items:center"><span class="av" aria-hidden="true">${esc(name[0]||'會')}</span>
    <div><h2 style="margin:0">已登入</h2><p style="margin:0">${esc(name)}</p><p class="note" style="margin:0">${esc(Auth.user.email||'')}</p></div></div>${ps}
    <div class="row"><a class="btn cta" href="#search">找家教</a><a class="btn ghost" href="#become">我要當家教／教師管理</a><button class="btn ghost" type="button" id="logoutBtn">登出</button></div><div id="logoutMsg" role="status"></div></div>`;
  $('#logoutBtn').onclick=async e=>{
    e.currentTarget.disabled=true;
    try{await Auth.signOut();}
    catch(err){e.currentTarget.disabled=false;$('#logoutMsg').innerHTML='<p class="err">登出失敗，請稍後再試。</p>';}
  };
}
function renderLoginPrompt(box,msg){
  box.innerHTML=`<div class="card form"><h2>請先使用 Google 登入</h2><p>${esc(msg)}</p>
    <button class="btn cta" type="button" id="promptLogin">使用 Google 登入</button><div id="promptMsg" role="alert"></div>
    <p class="note">Google 登入只代表帳號登入成功，不代表已驗證大學生身分，教師履歷仍需經平台審核後才會公開。</p></div>`;
  $('#promptLogin').onclick=async e=>{
    const b=e.currentTarget;b.disabled=true;b.textContent='前往 Google…';
    try{await Auth.signIn();}
    catch(err){b.disabled=false;b.textContent='使用 Google 登入';$('#promptMsg').innerHTML='<p class="err">無法啟動 Google 登入，請稍後再試。</p>';}
  };
}
async function renderBecome(seq){
  const v=$('#becomeView');if(!v)return;
  if(!DB){v.innerHTML='<div class="notice" role="alert">目前無法連線到資料庫，暫時無法登記。</div>';return;}
  v.innerHTML=loadingHTML;
  await Auth.whenReady;if(seq!==navSeq)return;
  if(!Auth.user){renderLoginPrompt(v,'登記成為家教前，請先使用 Google 帳號登入。');return;}
  let me;
  try{me=await Store.getMyTeacher();}catch(e){if(seq===navSeq)v.innerHTML=errorHTML(e);return;}
  if(seq!==navSeq)return;
  if(me.teacher){location.hash='#dashboard';return;}  // 已有履歷：直接進管理頁
  v.innerHTML='<form class="card form" id="tutorForm" novalidate></form>';
  const toDash=()=>{location.hash='#dashboard';};
  setupForm($('#tutorForm'),TUTOR_FIELDS,async d=>{
    try{await Store.createTeacher(d);}
    catch(e){
      if(e&&e.partial){flash='基本資料已建立，但聯絡資料（Email、電話）儲存失敗，請在下方重新填寫並儲存。';return {saved:true,message:flash,after:toDash};}
      if(e&&e.code==='23505')return {saved:true,message:'您已經建立過教師履歷，正在前往管理頁。',after:toDash};
      throw e;
    }
    flash='註冊成功！您的履歷目前是「審核中」，平台審核通過後才會出現在搜尋結果。';
    return {saved:true,message:flash,after:toDash};
  },'送出登記','',{demo:false,values:{name:Auth.displayName(),email:Auth.user.email||''}});
}
const TSTATUS={pending:'審核中',approved:'已通過',rejected:'未通過',suspended:'已停權'};
const startText=r=>r.start_asap?'盡快開始':(r.start_date||'');
const dateText=v=>String(v||'').slice(0,10);
// 公開課程需求：只有已審核老師看得到；沒有任何家長聯絡資料
async function renderBoard(t,seq){
  const box=$('#tabBody');if(!box)return;
  if(t.status!=='approved'){box.innerHTML=`<div class="notice">只有通過審核的老師可以瀏覽並接單公開課程需求。您目前的審核狀態是「${esc(TSTATUS[t.status]||t.status)}」。</div>`;return;}
  box.innerHTML=loadingHTML;
  const fetchList=async()=>{try{return await Store.listOpenRequests();}catch(e){return e;}};
  let list=await fetchList();
  if(seq!==navSeq||!$('#tabBody'))return;
  if(list instanceof Error||!Array.isArray(list)){$('#tabBody').innerHTML=errorHTML(list);return;}
  $('#tabBody').innerHTML=`<p class="note">這裡是家長公開的課程需求。您看不到家長的電話、Email 或 LINE，目前也尚未開放取得聯絡資料。按「我要接單」只是向家長表達意願，家長會在自己的頁面看到您的公開履歷。</p>
    <form class="card form" id="boardFilter" aria-label="篩選需求" novalidate>
      <div class="two"><label>學生年級<select name="level">${opts(CONFIG.levels,'不限')}</select></label><label>科目<select name="subject">${opts(CONFIG.subjects,'不限')}</select></label></div>
      <label>上課地區<select name="district">${opts(DISTRICTS,'不限')}</select></label></form>
    <div id="boardNotice" role="alert"></div><p id="boardCount" role="status" aria-live="polite" style="margin:12px 0 4px"></p><div id="boardList"></div>`;
  const draw=()=>{
    const f=$('#boardFilter'),g=n=>f.elements[n].value;
    const rows=list.filter(r=>(!g('level')||r.level===g('level'))&&(!g('subject')||r.subject===g('subject'))&&(!g('district')||r.district===g('district')));
    $('#boardCount').textContent=`共 ${rows.length} 筆開放中的需求`;
    $('#boardList').innerHTML=rows.length?rows.map(r=>`<article class="card" style="margin-bottom:12px" data-rid="${r.id}">
      <h3 style="margin:0 0 4px">${esc(r.level)}／${esc(r.subject)}　<span class="badge approved">開放中</span></h3>
      <p style="margin:0">${esc(r.district)}｜${esc(r.mode)}｜預算 ${r.budget} 元／小時</p>
      <p class="note" style="margin:0">上課頻率：${esc(r.frequency)}｜希望開始：${esc(startText(r))}｜發布於 ${esc(dateText(r.created_at))}｜已有 ${r.application_count} 位老師表達意願</p>
      ${r.public_note?`<p style="margin:6px 0 0">家長說明：${esc(r.public_note)}</p>`:''}
      <div class="row" style="margin-top:8px">${r.applied?'<span class="ok" style="padding:6px 14px;margin:0">您已表達接單意願</span><button class="btn ghost" type="button" data-act="withdraw">取消接單</button>':'<button class="btn cta" type="button" data-act="apply">我要接單</button>'}</div>
      <div class="rmsg" role="status"></div></article>`).join(''):(list.length?emptyHTML:'<div class="card empty"><h3>目前沒有開放中的需求</h3><p>有新的需求時會顯示在這裡。</p></div>');
    $$('#boardList [data-act]').forEach(b=>{b.onclick=async()=>{
      const card=b.closest('[data-rid]'),id=Number(card.dataset.rid),msg=$('.rmsg',card),apply=b.dataset.act==='apply';
      if(!apply&&!window.confirm('確定要取消對這筆需求的接單意願嗎？'))return;
      b.disabled=true;
      try{await (apply?Store.applyToRequest(id):Store.withdrawApplication(id));}
      catch(e){b.disabled=false;msg.innerHTML=`<p class="err">${esc(friendlyWriteError(e))}</p>`;
        if(/ERR_CLOSED|ERR_NOT_FOUND/.test((e&&e.message)||'')){const nl=await fetchList();if(Array.isArray(nl)&&$('#boardList')){list=nl;draw();$('#boardNotice').innerHTML=`<p class="err">${esc(friendlyWriteError(e))}（清單已更新）</p>`;}}return;}
      const nl=await fetchList();
      if(seq!==navSeq||!$('#boardList'))return;
      if(Array.isArray(nl))list=nl;
      draw();
      const again=$(`#boardList [data-rid="${id}"] .rmsg`);if(again)again.innerHTML=`<p class="ok">${apply?'已向家長表達接單意願。':'已取消接單。'}</p>`;
    };});
  };
  $('#boardFilter').addEventListener('change',draw);$('#boardFilter').addEventListener('submit',e=>e.preventDefault());
  draw();
}
async function renderMyApps(t,seq){
  const box=$('#tabBody');if(!box)return;
  box.innerHTML=loadingHTML;
  let list;
  try{list=await Store.listMyApplications();}catch(e){if(seq===navSeq&&$('#tabBody'))$('#tabBody').innerHTML=errorHTML(e);return;}
  if(seq!==navSeq||!$('#tabBody'))return;
  if(!list.length){$('#tabBody').innerHTML='<div class="card empty"><h3>您還沒有接過單</h3><p>到「公開課程需求」看看有沒有適合的案件。</p><a class="btn cta" href="#dashboard/requests">瀏覽公開課程需求</a></div>';return;}
  const RS={open:['開放中','approved'],closed:['已關閉','suspended'],hidden:['已下架','rejected']};
  const selBanner=a=>({
    selected:'<div class="ok selbanner" role="status">家長已選擇您</div><p class="note" style="margin:4px 0 0">目前尚未正式成立家教合作。家長的聯絡資料尚未開放，後續將由平台處理聯絡資訊解鎖流程。</p>',
    other_selected:'<p class="notice" style="margin:6px 0">家長已選擇其他老師</p>',
    cancelled:'<p class="notice" style="margin:6px 0">家長已取消選擇</p>'}[a.selection_state]||'');
  list=list.slice().sort((x,y)=>(y.selection_state==='selected')-(x.selection_state==='selected'));
  $('#tabBody').innerHTML=`<p class="note">這裡是您接過的案件。目前尚未開放取得家長的聯絡資料。</p>`+list.map(a=>{
    const rs=RS[a.request_status]||[a.request_status,'pending'],active=a.application_status==='active';
    return `<article class="card" style="margin-bottom:12px" data-rid="${Number(a.request_id)}">
      <h3 style="margin:0 0 4px">${esc(a.level)}／${esc(a.subject)}　<span class="badge ${active?'approved':'suspended'}">${active?'已接單':'已取消接單'}</span></h3>
      ${selBanner(a)}
      <p style="margin:0">${esc(a.district)}｜${esc(a.mode)}｜預算 ${Number(a.budget)} 元／小時｜${esc(a.frequency)}</p>
      <p class="note" style="margin:0">需求狀態：${esc(rs[0])}｜希望開始：${esc(startText(a))}｜接單於 ${esc(dateText(a.applied_at))}</p>
      ${a.public_note?`<p style="margin:6px 0 0">家長說明：${esc(a.public_note)}</p>`:''}
      ${active?'<div class="row" style="margin-top:8px"><button class="btn ghost" type="button" data-act="withdraw">取消接單</button></div>':''}
      <div class="rmsg" role="status"></div></article>`;}).join('');
  $$('#tabBody [data-act]').forEach(b=>{b.onclick=async()=>{
    const card=b.closest('[data-rid]'),id=Number(card.dataset.rid),msg=$('.rmsg',card);
    if(!window.confirm('確定要取消對這筆需求的接單意願嗎？'))return;
    b.disabled=true;
    try{await Store.withdrawApplication(id);renderMyApps(t,navSeq);}
    catch(e){b.disabled=false;msg.innerHTML=`<p class="err">${esc(friendlyWriteError(e))}</p>`;}
  };});
}
async function renderDashboard(seq){
  const v=$('#dashboardView');if(!v)return;
  if(!DB){v.innerHTML='<div class="notice" role="alert">目前無法連線到資料庫。</div>';return;}
  v.innerHTML=loadingHTML;
  await Auth.whenReady;if(seq!==navSeq)return;
  if(!Auth.user){renderLoginPrompt(v,'教師管理頁需要先使用 Google 登入。');return;}
  let me;
  try{me=await Store.getMyTeacher();}catch(e){if(seq===navSeq)v.innerHTML=errorHTML(e);return;}
  if(seq!==navSeq)return;
  const t=me.teacher;
  if(!t){v.innerHTML='<div class="notice">您還沒有建立教師履歷。</div><p><a class="btn cta" href="#become">建立教師履歷</a></p>';return;}
  const tab=location.hash.replace(/^#/,'').split('?')[0].split('/')[1]||'profile';
  let selN=0;  // 被家長選擇的案件數（讓老師登入後一眼看到）
  if(t.status==='approved'){try{selN=(await Store.listMyApplications()).filter(a=>a.selection_state==='selected').length;}catch(e){}}
  if(seq!==navSeq)return;
  const tabsHTML=`<nav class="tabs" aria-label="教師管理選單">${[['profile','我的履歷','#dashboard'],['requests','公開課程需求','#dashboard/requests'],['applications','我的接單','#dashboard/applications']].map(x=>`<a href="${x[2]}" class="${tab===x[0]?'active':''}"${tab===x[0]?' aria-current="page"':''}>${x[1]}${x[0]==='applications'&&selN?`<span class="count" aria-label="${selN} 筆案件被家長選擇">${selN}</span>`:''}</a>`).join('')}</nav>`;
  if(tab==='requests'){v.innerHTML=tabsHTML+'<div id="tabBody"></div>';renderBoard(t,seq);return;}
  if(tab==='applications'){v.innerHTML=tabsHTML+'<div id="tabBody"></div>';renderMyApps(t,seq);return;}
  const ST={
    pending:['審核中','pending','您的履歷正在等待平台審核。審核通過後才會出現在家長的搜尋結果。'],
    approved:['已通過','approved','您的履歷已公開，家長可以在搜尋中找到您。'],
    rejected:['未通過','rejected','審核未通過。'+(t.reject_reason?'原因：'+t.reject_reason+'。':'')+'修改履歷內容後會自動重新送審。'],
    suspended:['已停權','suspended','您的帳號已被停權，目前無法修改資料。如有疑問請聯絡平台管理者。']
  }[t.status]||[t.status,'pending',''];
  const p=me.private;
  const selTop=selN?`<div class="ok" role="status">有 ${selN} 筆需求的家長選擇了您，<a href="#dashboard/applications">到「我的接單」查看</a>。</div>`:'';
  v.innerHTML=`${tabsHTML}${selTop}${flash?`<div class="ok" role="status">${esc(flash)}</div>`:''}
    <div class="card"><h2>審核狀態　<span class="badge ${ST[1]}">${esc(ST[0])}</span></h2><p>${esc(ST[2])}</p>
    ${t.status==='approved'?`<a class="btn ghost" href="#teacher/${t.id}">查看我的公開頁面</a>`:''}</div>
    <p class="note">修改姓名、學校、科系、年級、家教經驗、自我介紹、教學理念後，需要重新審核，審核期間不會出現在搜尋結果；修改時薪、教學階段、科目與授課地區會立即生效。電話與 Email 不會公開。</p>
    ${p?'':'<div class="notice">尚未儲存聯絡資料（Email、電話），請填寫後按「儲存修改」。</div>'}
    <form class="card form" id="dashForm" novalidate></form>
    <div class="row"><button class="btn ghost" type="button" id="dashLogout">登出</button></div><div id="dashLogoutMsg" role="status"></div>`;
  flash='';
  setupForm($('#dashForm'),TUTOR_FIELDS,async d=>{
    const ch=diffTeacher(t,d),pc=!p||d.email!==p.email||d.phone!==p.phone;
    if(!Object.keys(ch).length&&!pc)return {saved:true,message:'沒有任何變更。'};
    if(t.status==='approved'&&REVIEW_FIELDS.some(k=>k in ch)&&!window.confirm('您修改了需要審核的履歷內容。儲存後會重新進入「審核中」，審核通過前不會出現在搜尋結果。確定要儲存嗎？'))return {cancelled:true};
    let status=t.status;
    if(Object.keys(ch).length)status=(await Store.updateMyTeacher(t.id,ch)).status;
    if(pc)await Store.savePrivate(t.id,{email:d.email,phone:d.phone});
    flash=(status==='pending'&&t.status!=='pending')?'已儲存。修改的履歷內容已送出重新審核，審核通過前不會出現在搜尋結果。':'已儲存。';
    return {saved:true,message:flash,after:()=>renderDashboard(++navSeq)};
  },'儲存修改','',{demo:false,disabled:t.status==='suspended',values:{
    name:t.name,gender:t.gender,email:(p&&p.email)||Auth.user.email||'',phone:(p&&p.phone)||'',university:t.university,dept:t.dept,grade:t.grade,
    levels:t.levels,subjects:t.subjects,districts:t.districts,rate:t.rate,exp:t.exp,intro:t.intro,philosophy:t.philosophy}});
  $('#dashLogout').onclick=async e=>{
    e.currentTarget.disabled=true;
    try{await Auth.signOut();}catch(err){e.currentTarget.disabled=false;$('#dashLogoutMsg').innerHTML='<p class="err">登出失敗，請稍後再試。</p>';}
  };
}
let reqFlash='';
const REQ_ST={open:['開放中','approved'],closed:['已關閉','suspended'],hidden:['已下架','rejected']};
async function renderRequest(seq){
  const v=$('#requestView');if(!v)return;
  if(!DB){v.innerHTML='<div class="notice" role="alert">目前無法連線到資料庫，暫時無法發布需求。</div>';return;}
  v.innerHTML=loadingHTML;
  await Auth.whenReady;if(seq!==navSeq)return;
  if(!Auth.user){renderLoginPrompt(v,'發布家教需求前，請先使用 Google 帳號登入。');return;}
  v.innerHTML=`${reqFlash?`<div class="ok" role="status">${esc(reqFlash)}</div>`:''}
    <form class="card form" id="requestForm" novalidate></form>
    <h2 style="margin-top:28px">我發布的需求</h2><div id="myRequests">${loadingHTML}</div>`;
  reqFlash='';
  setupForm($('#requestForm'),reqFields(),async d=>{
    await Store.submitRequest(d);
    const msg='需求已發布！您的聯絡資料不會公開。目前尚未開放老師取得聯絡資料，開放前不會有老師聯絡您。';
    return {saved:true,message:msg,after:()=>{reqFlash=msg;renderRequest(++navSeq);}};
  },'發布需求','',{demo:false,values:{startMode:'盡快開始',maxT:'3',email:Auth.user.email||'',parent:Auth.displayName()}});
  loadMyRequests(seq);
}
const avatarHTML=a=>/^https:\/\//.test(a.photo_url||'')?`<img class="avs" src="${esc(a.photo_url)}" alt="${esc(a.name)} 的照片" loading="lazy">`:`<span class="av" aria-hidden="true">${esc((a.name||'?')[0])}</span>`;
const ratingText=a=>Number(a.review_count)>0?`★ ${Number(a.rating).toFixed(1)}（${Number(a.review_count)} 則評價）`:'尚無評價';
const expText=a=>{const x=String(a.exp||'').trim();return x?(x.length>80?x.slice(0,80)+'…':x):'未填寫';};
// 一位家長對一筆需求只能選一位老師：沒選時顯示「選擇這位老師」；已選時，被選者可「取消選擇」，其他人顯示「目前未選擇」並可「改選」
function applicantsHTML(r,list,sels,failed){
  if(failed)return '<p class="note" style="margin:6px 0 0">接單老師名單暫時無法載入。</p>';
  const active=sels.find(x=>x.status==='active');
  let head='';
  if(active)head=`<div class="ok selbanner" role="status">已選擇老師：${esc(active.teacher_name)}</div><p class="note" style="margin:4px 0 0">目前尚未正式成立家教合作，您的聯絡資料也不會公開；後續將由平台處理聯絡資訊解鎖流程。</p>`;
  else if(sels[0]&&['teacher_withdrew','teacher_unavailable'].includes(sels[0].cancel_reason))
    head=`<p class="notice" style="margin:6px 0">原本選擇的老師（${esc(sels[0].teacher_name)}）${sels[0].cancel_reason==='teacher_withdrew'?'已取消接單':'目前無法被選擇'}，請重新選擇。</p>`;
  if(!list.length)return head+'<p class="note" style="margin:6px 0 0">目前還沒有老師表達接單意願。</p>';
  const open=r.status==='open';
  return head+`<p style="margin:8px 0 2px"><strong>已有 ${list.length} 位老師表達接單意願</strong></p><ul class="applicants">${list.map(a=>{
    const tid=Number(a.teacher_id),isSel=!!active&&Number(active.teacher_id)===tid;
    let action='';
    if(open){
      if(!active)action=`<button class="btn cta" type="button" data-act="select" data-tid="${tid}" data-tname="${esc(a.name)}">選擇這位老師</button>`;
      else if(isSel)action=`<span class="badge approved">已選擇</span> <button class="btn ghost" type="button" data-act="cancelsel">取消選擇</button>`;
      else action=`<span class="note">目前未選擇</span> <button class="btn ghost" type="button" data-act="change" data-tid="${tid}" data-tname="${esc(a.name)}">改選這位老師</button>`;
    }
    return `<li class="appl${isSel?' picked':''}"><div class="applhead">${avatarHTML(a)}<div><a class="applname" href="#teacher/${tid}">${esc(a.name)}</a>　<span class="star">${esc(ratingText(a))}</span><br><span class="note">${esc(a.university)}／${esc(a.dept)}（${esc(a.grade)}）｜${Number(a.rate)} 元／小時</span></div></div>
      <p class="note" style="margin:4px 0 0">教學科目：${arr(a.subjects).map(esc).join('、')||'未填寫'}</p><p class="note" style="margin:2px 0 0">教學經驗：${esc(expText(a))}</p>
      <div class="row" style="margin-top:6px;align-items:center"><a class="btn ghost" href="#teacher/${tid}">查看完整履歷</a>${action}</div></li>`;}).join('')}</ul><p class="note" style="margin:2px 0 0">目前尚未開放老師取得您的聯絡資料。</p>`;
}
let lastReqMsg=null;
async function loadMyRequests(seq){
  const box=$('#myRequests');if(!box)return;
  let list;
  try{list=await Store.listMyRequests();}catch(e){if(seq===navSeq&&$('#myRequests'))$('#myRequests').innerHTML=errorHTML(e);return;}
  if(seq!==navSeq||!$('#myRequests'))return;
  if(!list.length){$('#myRequests').innerHTML='<p class="note">您還沒有發布過需求。</p>';return;}
  let apps=[],sels=[],appsErr=false;
  try{[apps,sels]=await Promise.all([Store.listApplicants(),Store.listSelections()]);}catch(e){appsErr=true;}
  if(seq!==navSeq||!$('#myRequests'))return;
  const byReq={},selReq={};apps.forEach(a=>{(byReq[a.request_id]=byReq[a.request_id]||[]).push(a);});sels.forEach(x=>{(selReq[x.request_id]=selReq[x.request_id]||[]).push(x);});
  $('#myRequests').innerHTML=list.map(r=>{
    const st=REQ_ST[r.status]||[r.status,'pending'];
    const start=r.start_asap?'盡快開始':(r.start_date||'');
    return `<article class="card" style="margin-bottom:12px" data-rid="${r.id}">
      <h3 style="margin:0 0 4px">${esc(r.level)}／${esc(r.subject)}　<span class="badge ${st[1]}">${esc(st[0])}</span></h3>
      <p style="margin:0">${esc(r.district)}｜${esc(r.mode)}｜${r.budget} 元／小時｜${esc(r.frequency)}</p>
      <p class="note" style="margin:0">開始：${esc(start)}｜教師人數上限：${r.max_teachers}｜發布於 ${esc(String(r.created_at||'').slice(0,10))}</p>
      ${applicantsHTML(r,byReq[r.id]||[],selReq[r.id]||[],appsErr)}
      ${r.status==='hidden'?'<p class="note">這筆需求已被管理者下架，如有疑問請聯絡平台。</p>':`<div class="row" style="margin-top:8px">${r.status==='open'?'<button class="btn ghost" type="button" data-act="close">關閉需求</button>':''}<button class="btn ghost" type="button" data-act="delete">刪除</button></div>`}
      <div class="rmsg" role="status"></div></article>`;}).join('');
  if(lastReqMsg){const c=$(`#myRequests [data-rid="${lastReqMsg.id}"] .rmsg`);if(c)c.innerHTML=lastReqMsg.html;lastReqMsg=null;}
  $$('#myRequests [data-act]').forEach(b=>{b.onclick=async()=>{
    const card=b.closest('[data-rid]'),id=Number(card.dataset.rid),msg=$('.rmsg',card);
    if(['select','change','cancelsel'].includes(b.dataset.act)){
      const act=b.dataset.act,tid=Number(b.dataset.tid||0),tname=b.dataset.tname||'';
      const text={
        select:`確定選擇「${tname}」嗎？\n\n• 選擇老師代表希望與該老師進一步洽談。\n• 目前尚未正式成立家教合作。\n• 您的聯絡資訊不會立即公開。\n• 後續將由平台處理聯絡資訊解鎖流程。`,
        change:`確定要改選「${tname}」嗎？\n\n目前選擇的老師會被取消，並看到「家長已選擇其他老師」。\n（目前尚未正式成立家教合作，您的聯絡資訊也不會公開。）`,
        cancelsel:'確定要取消目前選擇的老師嗎？該老師會看到「家長已取消選擇」。'}[act];
      if(!window.confirm(text))return;
      b.disabled=true;
      try{
        await (act==='select'?Store.selectTeacher(id,tid):act==='change'?Store.changeSelection(id,tid):Store.cancelSelection(id));
        lastReqMsg={id,html:`<p class="ok">${act==='select'?'已選擇這位老師。':act==='change'?'已改選這位老師。':'已取消選擇。'}</p>`};
      }catch(e){lastReqMsg={id,html:`<p class="err">${esc(friendlyWriteError(e))}</p>`};}
      loadMyRequests(navSeq);return;
    }
    const close=b.dataset.act==='close';
    if(!window.confirm(close?'關閉後，老師就不會再看到這筆需求。確定要關閉嗎？':'刪除後無法復原，這筆需求與您的聯絡資料都會被刪除。確定要刪除嗎？'))return;
    b.disabled=true;
    try{await (close?Store.closeRequest(id):Store.deleteRequest(id));loadMyRequests(navSeq);}
    catch(e){b.disabled=false;msg.innerHTML=`<p class="err">${esc(e&&e.code==='BLOCKED'?(close?'無法關閉這筆需求，請重新整理頁面。':'無法刪除：可能已有老師取得這筆需求的聯絡資料，或需求已被下架。您可以先關閉需求。'):friendlyWriteError(e))}</p>`;}
  };});
}
let reviewThanks=false;
const SCORE_KEYS=['教學態度','教學能力','準時程度','溝通能力'];
async function renderReviewBox(t){
  const here=()=>{const b=$('#reviewBox');return b&&b.dataset.tid===String(t.id)?b:null;};
  if(!here())return;
  if(!DB){here().innerHTML='';return;}
  if(t.is_demo){here().innerHTML='<p class="note">這是示範老師，不開放評價。</p>';return;}
  await Auth.whenReady;if(!here())return;
  if(!Auth.user){
    here().innerHTML='<p class="note">使用 Google 帳號登入後，才能評價這位老師。評價會公開顯示，但不會顯示您的姓名或 Email。</p><button class="btn ghost" type="button" id="reviewLogin">使用 Google 登入</button><div id="reviewLoginMsg" role="alert"></div>';
    $('#reviewLogin').onclick=async e=>{const b=e.currentTarget;b.disabled=true;
      try{await Auth.signIn();}catch(err){b.disabled=false;$('#reviewLoginMsg').innerHTML='<p class="err">無法啟動 Google 登入，請稍後再試。</p>';}};
    return;
  }
  here().innerHTML=loadingHTML;
  let mine,me;
  try{[mine,me]=await Promise.all([Store.getMyReview(t.id),Store.getMyTeacher()]);}
  catch(e){if(here())here().innerHTML='<p class="note">暫時無法載入評價表單，請稍後再試。</p>';return;}
  const box=here();if(!box)return;
  if(me.teacher&&me.teacher.id===t.id){box.innerHTML='<p class="note">這是您自己的履歷，不能評價自己。</p>';return;}
  if(mine){box.innerHTML=`<p class="ok">${reviewThanks?'謝謝您的評價！已顯示在左側的公開評價中。':'您已經評價過這位老師了。'}</p>`;reviewThanks=false;return;}
  box.innerHTML='<p class="note">評價會公開顯示為「家長／學生」，不會顯示您的姓名或 Email。每位老師只能評價一次。</p><form id="reviewForm" novalidate></form>';
  const rf=[...SCORE_KEYS.map(k=>({name:k,label:k,type:'select',options:['5','4','3','2','1'],required:true})),
    {name:'overall',label:'整體評分',type:'select',options:['5','4','3','2','1'],required:true},{name:'comment',label:'文字評論',type:'textarea',required:true,min:10,max:1000}];
  setupForm($('#reviewForm'),rf,async d=>{
    try{await Store.submitStudentReview({teacher_id:t.id,a:+d['教學態度'],b:+d['教學能力'],c:+d['準時程度'],d:+d['溝通能力'],overall:+d.overall,comment:d.comment});}
    catch(e){
      if(e&&e.code==='23505'){reviewThanks=false;return {saved:true,message:'您已經評價過這位老師了。',after:()=>renderTeacher(t.id)};}
      if(e&&(e.code==='42501'||/row-level security/i.test(e.message||'')))return {error:'目前無法評價這位老師（可能是老師尚未通過審核，或這是您自己的履歷）。'};
      throw e;
    }
    reviewThanks=true;
    return {saved:true,message:'謝謝您的評價！',after:()=>renderTeacher(t.id)};
  },'送出評價','',{demo:false});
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
  <hr><h2>評價這位老師</h2><div id="reviewBox" data-tid="${t.id}"></div></aside></div>`;
  $('#contactBtn').onclick=()=>{$('#contactMsg').innerHTML='<p class="notice">聯絡功能尚未開放。之後會提供安全的聯絡方式，老師的電話與 Email 不會公開顯示。</p>';};
  renderReviewBox(t);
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
  document.addEventListener('click',e=>{if(e.target.closest('[data-retry]')){Store._cache.p=null;route();}});
  $('#menuBtn').onclick=e=>{const o=$('#navLinks').classList.toggle('open');e.currentTarget.setAttribute('aria-expanded',o);};
}

/* ---------- 路由 ---------- */
const PAGES=$$('[data-page]').map(s=>s.dataset.page);
async function route(){
  const raw=location.hash.replace(/^#/,'')||'home';
  const [path,qs]=raw.split('?');const [page,arg]=path.split('/');
  const name=PAGES.includes(page)?page:'notfound';
  const seq=++navSeq;
  $$('[data-page]').forEach(s=>s.hidden=s.dataset.page!==name);
  $$('[data-nav]').forEach(a=>a.classList.toggle('active',a.dataset.nav===name||(name==='teacher'&&a.dataset.nav==='search')||(name==='dashboard'&&a.dataset.nav==='become')));
  $('#navLinks').classList.remove('open');$('#menuBtn').setAttribute('aria-expanded','false');
  if(name==='home')await renderHome();
  if(name==='login')renderLogin();
  if(name==='become')renderBecome(seq);
  if(name==='dashboard')renderDashboard(seq);
  if(name==='request')renderRequest(seq);
  if(name==='teacher')await renderTeacher(+arg);
  if(name==='search'){const f=$('#filterForm');f.reset();new URLSearchParams(qs||'').forEach((v,k)=>{if(f.elements[k])f.elements[k].value=v;});await runSearch();}
  const t={home:'',search:'找家教｜',teacher:'教師介紹｜',login:'登入／註冊｜',become:'我要當家教｜',dashboard:'教師管理｜',request:'家教需求｜',about:'關於我們｜'}[name];
  document.title=(t||(name==='home'?'':'快跑家教｜'))+(name==='home'?'快跑家教 FastRunTutor｜台北市大學生面對面家教媒合平台':'快跑家教');
  window.scrollTo(0,0);$('#main').focus({preventScroll:true});
}
initStatic();window.addEventListener('hashchange',route);route();Auth.init();
})();
