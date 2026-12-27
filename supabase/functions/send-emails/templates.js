// 信件內容與樣式。render(資料) → {subject, html, text}
const SITE='https://tutor.kcghq.com/';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const F="font-family:'PingFang TC','Microsoft JhengHei','Noto Sans TC',Arial,sans-serif;";
const subj=d=>String(d.subject||'').startsWith(d.level)?d.subject:`${d.level}${d.subject}`;
const RP={false_info:'資料不實',harass:'騷擾或不當言行',impersonate:'冒用他人身分或照片',fake_contact:'假資料或電話不通',mismatch:'實際情況跟需求不符',unpaid:'不付學費',other:'其他'};
export function content(d){
  if(d.kind==='report'){   // 寄給管理者。檢舉人與詳細經過不放信裡，只在後台看
    const p=d.direction==='p2t',who=p?`老師 ${d.teacher_name||''}`.trim():`家長（需求 ${d.case_no||'已刪除'}）`,rs=RP[d.reason]||'其他',n=Number(d.reporters)||1;
    return {subject:`【快跑家教】收到檢舉：${rs}｜${who}`,hi:'管理者您好',title:p?'有家長檢舉老師':'有老師檢舉家長',
      body:n>1?`${p?'這位老師':'這位家長'}已被 ${n} 位不同的${p?'家長':'老師'}檢舉，請優先處理。`:'請到後台看檢舉的詳細內容，並決定怎麼處理。',
      rows:[['被檢舉',who],['原因',rs]],btn:'到後台處理',url:SITE+'#admin/reports',tip:'為了保護隱私，檢舉人和詳細經過只在後台看得到。',why:'您是快跑家教的管理者'};
  }
  if(d.kind==='teacher_pending')return {subject:`【快跑家教】有老師等待審核：${d.teacher_name}`,hi:'管理者您好',title:'有老師等待審核',
    body:'請到後台看老師填寫的介紹，決定通過或退回。',rows:[['老師',d.teacher_name],['學校',d.school]].filter(r=>r[1]),btn:'到後台審核',url:SITE+'#admin/review',tip:'',why:'您是快跑家教的管理者'};
  if(d.kind==='teacher_result')return d.result==='approved'?{
    subject:'【快跑家教】審核通過，可以開始找學生了',hi:`${d.teacher_name}老師您好`,title:'您的介紹審核通過了',
    body:d.searchable===false?'您目前設定為不公開，家長搜尋不到您。您可以到「找學生」主動表達意願，也可以到「我的介紹」改成公開。':'家長現在可以找到您並送出邀請。您也可以到「找學生」，主動對需求表達意願。',
    rows:[],btn:'去找學生',url:SITE+'#dashboard/requests',tip:'',why:'您在快跑家教登記成為老師'}:{
    subject:'【快跑家教】審核未通過，請修改您的介紹',hi:`${d.teacher_name}老師您好`,title:'您的介紹審核未通過',
    body:'請依照下面的原因修改，儲存後會自動重新送審。',rows:[['原因',d.reason||'請查看我的介紹']],btn:'修改我的介紹',url:SITE+'#dashboard/profile',tip:'',why:'您在快跑家教登記成為老師'};
  const s=subj(d),list=(d.teachers||[]).slice(0,3).map(t=>[t.name,t.school]),n=(d.teachers||[]).length;
  const rows=[['學生',s],['地區',`台北市${d.district}`],['預算',`${d.budget} 元／時`],['上課頻率',d.frequency]].filter(r=>r[1]);
  if(d.kind==='teacher_selected')return d.reinvited?{
    subject:`【快跑家教】家長再次邀請您：${s}（${d.district}）`,hi:`${d.teacher_name}老師您好`,title:'家長再次邀請您',
    body:'家長希望再跟您談談這筆家教。您已經有家長的聯絡資料，請儘早聯絡。',rows,btn:'查看需求',url:SITE+'#dashboard/applications',
    tip:'時間不合適？可以在同一頁取消，家長就能改找其他老師。',why:'您在快跑家教有老師介紹'}:{
    subject:`【快跑家教】有家長選擇您：${s}（${d.district}）`,hi:`${d.teacher_name}老師您好`,title:'有家長選擇您了',
    body:'家長看過您的介紹，選擇由您來教。解鎖後就能取得聯絡資料，請儘早聯絡家長。',rows,
    fee:Number(d.fee)>0?`解鎖費用 NT$${Number(d.fee)}`:'推廣期間，解鎖不收費',btn:'查看並解鎖',url:SITE+'#dashboard/applications',
    tip:'時間不合適？可以在同一頁婉拒，家長就能改找其他老師。',why:'您在快跑家教有老師介紹'};
  if(d.kind==='parent_interest')return {
    subject:`【快跑家教】有 ${n} 位老師對您的需求表達意願：${s}`,hi:'您好',title:`有 ${n} 位老師對您的需求表達意願`,
    body:'請看看老師的介紹，選擇一位適合的老師。',list,rows:[rows[0],rows[1]],btn:'看介紹，選擇老師',url:SITE+'#request',
    tip:'您選擇的老師同意後，才可以取得您的聯絡資料。',why:'您在快跑家教有發布需求'};
  return {
    subject:`【快跑家教】請重選老師：${s}`,hi:'您好',title:'請重選老師',
    body:`${d.teacher_name?d.teacher_name+'老師':'這位老師'}這次沒辦法接您的家教。${n?`還有 ${n} 位老師對您的需求表達意願，可以直接選擇。`:'您的需求還在開放中，可以到「找老師」主動邀請其他老師。'}`,
    list,rows:[rows[0],rows[1]],btn:n?'重選老師':'去找老師',url:SITE+(n?'#request':'#search'),
    tip:d.close_days?`需求 ${d.close_days} 天沒有動靜會自動關閉。`:'需求太久沒有動靜會自動關閉。',why:'您在快跑家教有發布需求'};
}
const btn=c=>`<table role="presentation" cellpadding="0" cellspacing="0" width="100%"><tr><td align="center" bgcolor="#1F5FD6" style="border-radius:10px"><a href="${esc(c.url)}" style="${F}display:block;padding:15px 20px;color:#ffffff;font-size:18px;font-weight:bold;text-decoration:none">${esc(c.btn)}</a></td></tr></table>`;
const p=(t,st='')=>`<p style="${F}margin:0 0 14px;font-size:16px;line-height:1.7;color:#16233A;${st}">${esc(t)}</p>`;
const foot=c=>`<p style="${F}margin:18px 0 0;font-size:13px;line-height:1.7;color:#6B7A90">因為${esc(c.why)}，所以寄這封通知給您。有問題可以直接回覆這封信。<br>快跑家教　<a href="${SITE}" style="color:#1F5FD6">tutor.kcghq.com</a></p>`;
const logo=(sz)=>`<img src="${SITE}img/apple-touch-icon.png" width="${sz}" height="${sz}" alt="快跑家教" style="border-radius:8px;vertical-align:middle;border:0">`;
const wrap=(inner,test,bg='#EEF3FB')=>`<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;padding:0;background:${bg}"><table role="presentation" cellpadding="0" cellspacing="0" width="100%" bgcolor="${bg}"><tr><td align="center" style="padding:16px 12px"><table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:520px">${test?`<tr><td style="${F}padding:8px;font-size:13px;color:#B91C1C;text-align:center">【測試信】</td></tr>`:''}${inner}</table></td></tr></table></body></html>`;
// 版型：A 簡潔版（2026-12-25 選定）
const layout=c=>`<tr><td bgcolor="#ffffff" style="padding:24px 22px;border-radius:14px"><p style="${F}margin:0 0 20px;font-size:16px;font-weight:bold;color:#1F5FD6">${logo(28)}&nbsp; 快跑家教</p>${p(c.hi+'：')}<p style="${F}margin:0 0 10px;font-size:22px;font-weight:bold;color:#16233A">${esc(c.title)}</p>${p(c.body)}${c.rows.length?p(c.rows.map(r=>r[1]).join('｜'),'font-weight:bold'):''}${c.fee?p(c.fee,'color:#C2410C;font-weight:bold'):''}${btn(c)}${foot(c)}</td></tr>`;
export function render(d){
  const c=content(d);
  const text=[c.hi+'：',c.title,c.body,(c.list||[]).map(x=>`・${x[0]}（${x[1]}）`).join('\n'),c.rows.map(r=>`${r[0]}：${r[1]}`).join('\n'),c.fee||'',`${c.btn}：${c.url}`,c.tip,'快跑家教 https://tutor.kcghq.com/'].filter(Boolean).join('\n\n');
  return {subject:(d.test?'[測試] ':'')+c.subject,html:wrap(layout(c),d.test),text};
}
