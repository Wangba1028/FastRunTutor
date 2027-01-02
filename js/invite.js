/* 後台「邀請卡」：貼上老師的貼文 → 判讀成欄位 → 存檔 → 長圖＋文字傳給老師。只有管理者打開那一頁時才會載入；權限由資料庫的 admin_invite_* 函式把關 */
window.FRTInvite=({$,$$,arr,esc,DB,CONFIG,idLabel,normalizeTeacher,cardHTML,teacherMainHTML,errorHTML,loadingHTML,admError,askChoice,loadJS,noRate,seq:nowSeq})=>{
const CSS=`.ic .cols{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.08fr);gap:18px;align-items:start}
.ic .pane{background:#fff;border:1px solid var(--line);border-radius:16px;padding:16px}.ic .left{position:sticky;top:calc(var(--ivt,72px) + 84px)}.ic .pane>h2,.ic .ivlist>h2{font-size:1.1rem;margin:0 0 10px;display:flex;justify-content:space-between;align-items:center;gap:8px}
.ic textarea,.ic input[type=text],.ic select{width:100%;padding:8px 11px;border:1px solid #CBD5E1;border-radius:10px;font:inherit;font-size:.95rem;background:#fff;color:var(--ink)}
.ic #ivSrc,.ic #ivView{height:470px;width:100%;overflow:auto;line-height:1.85;font-size:1rem;padding:12px 14px;border:1px solid #CBD5E1;border-radius:12px;white-space:pre-wrap;word-break:break-word;resize:none;background:#fff}
#ivFs textarea{min-height:0!important;resize:vertical}.ic mark{background:#DBEAFE;color:inherit;border-radius:4px;padding:1px 0;cursor:pointer}.ic mark.chk{background:#FFEDD5}.ic mark.on{background:#1F5FD6;color:#fff}.ic s{color:#94A3B8}
.ic .fr{display:grid;grid-template-columns:86px minmax(0,1fr);gap:8px;padding:7px 8px;border-radius:10px;border-left:4px solid #16A34A;margin-bottom:5px}.ic .fr.f-chk{border-color:#F97316;background:#FFF7ED}.ic .fr.f-miss{border-color:#DC2626;background:#FEE2E2}.ic .fr.f-opt{border-color:#CBD5E1}.ic .fr.rq{background:#FEE2E2}.ic .fr.on{outline:2px solid #1F5FD6}
.ic .fr>b{font-size:.92rem;font-weight:600;padding-top:8px}.ic .why{grid-column:2;font-size:.84rem;color:#C2410C;line-height:1.4}.ic .fr.f-miss .why{color:#B91C1C;font-weight:600}
.ic .chips{display:flex;flex-wrap:wrap;gap:5px}.ic .chips button{font:inherit;font-size:.86rem;padding:3px 10px;border-radius:999px;border:1px solid #CBD5E1;background:#fff;color:#64748B;cursor:pointer}.ic .chips button.on{background:var(--blue);border-color:var(--blue);color:#fff}.ic .chips i{flex-basis:100%;font-style:normal;font-size:.8rem;color:#64748B;margin-top:3px}
.ic .sum{display:flex;gap:8px;flex-wrap:wrap;font-size:.88rem;margin-bottom:10px}.ic .sum span{border-radius:999px;padding:3px 11px;font-weight:700}

.ic .bar{position:sticky;top:var(--ivt,72px);z-index:5;background:var(--ivbg,#F6F9FF);padding:10px 0;margin:0 0 4px;display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.ic .btn[disabled]{opacity:.45}.ic .ivcard .tcxfr{max-width:440px;margin:22px auto 6px}
#ivFs textarea[data-i=intro]{line-height:1.6}.ic .rt{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}.ic .rt label{display:flex;flex-direction:column;align-items:stretch;gap:2px;font-size:.9rem;font-weight:400;margin:0}.ic .rt label span{flex:none}.ic .rt label.off{opacity:.45}.ic .rt input{min-width:0}
@media(max-width:800px){.ic .cols{grid-template-columns:minmax(0,1fr)}.ic .left{position:static}.ic #ivSrc,.ic #ivView{height:300px}.ic .fr{grid-template-columns:72px minmax(0,1fr)}}
.ic{margin-top:4px}.ic .lnk{font:inherit;font-size:.86rem;border:1px solid var(--blue);color:var(--blue);background:#fff;border-radius:999px;padding:4px 12px;cursor:pointer}.ic .lnk.del{border-color:#DC2626;color:#DC2626}
.ic .ivlater{display:flex;gap:6px;align-items:center;margin-top:8px;font-size:.92rem;font-weight:400}.ic .ivlater input{width:18px;height:18px;margin:0}.ic .ivtop{margin-bottom:10px}.ic .ivtop .why{display:block}.ic .ivcard a{pointer-events:none}.ic .ivdup{border-radius:12px;padding:12px 14px;margin:0 0 12px;background:#FEF3C7}.ic .ivdup b{font-size:1.05rem}.ic .ivdup p{margin:2px 0 8px;font-size:.92rem}.ic .ivdup.no{background:#FEE2E2}.ic .ivdup.in{background:#DCFCE7}.ic .ivbtns{display:flex;gap:8px;flex-wrap:wrap}
.ic .ivdone{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.15fr);gap:18px;align-items:start}.ic .ivimg{height:420px;overflow:hidden;border:1px solid #CBD5E1;border-radius:12px;margin:0 0 10px;position:relative}.ic .ivscale{transform-origin:0 0;width:520px}
.ic .ivmsg{white-space:pre-wrap;border:1px solid #CBD5E1;border-radius:12px;padding:12px 14px;margin:0 0 10px;font-size:.96rem;line-height:1.7;word-break:break-word}.ic .ivcode{color:#C2410C;font-weight:700;letter-spacing:1px}.ic .ivbar{display:flex;gap:10px;flex-wrap:wrap;align-items:center}.ic .ivbar .btn{margin:0;flex:0 1 170px}.ic .ivbarm span:empty{display:none}.ic .ivbar>span{display:flex;gap:8px;margin-left:auto}.ic .ivbarm{display:flex;gap:0 18px;flex-wrap:wrap;margin:8px 0 12px}#admBody{scroll-margin-top:84px}.ic #ivFs{scroll-margin-top:170px}
.ic .ivlist{margin-top:26px}.ic .ivrow{display:flex;gap:10px;align-items:center;flex-wrap:wrap;background:#fff;border:1px solid var(--line);border-radius:12px;padding:10px 14px;margin-bottom:8px}.ic .ivrow>div{flex:1 1 200px}.ic .ivrow small{display:block;color:var(--mute)}
@media(max-width:800px){.ic .ivdone{grid-template-columns:minmax(0,1fr)}.ic .ivbar{gap:8px}.ic .ivbar .btn{flex:1 1 30%;padding-left:6px;padding-right:6px;font-size:.95rem}.ic .ivbar>span{margin-left:0}}
.ivx{width:520px;background:#F5F8FF;color:#14213D}.ivx .k{background:#FFF7ED;text-align:center;padding:16px 22px}.ivx .k small{display:block;font-size:16px;color:#9A3412}.ivx .k b{display:block;font-size:38px;letter-spacing:4px;color:#C2410C;line-height:1.35}.ivx .k p{margin:2px 0 0;font-size:15px;color:#7C2D12;line-height:1.6}
.ivx .h{background:#1F5FD6;color:#fff;padding:14px 22px}.ivx .h b{font-size:24px;margin-right:12px}.ivx .h span{font-size:14px}.ivx .s{font-size:16px;font-weight:700;color:#14459E;padding:16px 22px 8px}.ivx .c{padding:4px 22px 0}.ivx .c a{pointer-events:none}.ivx .tpmain{padding:0 22px}
.ivx .f{background:#14213D;color:#fff;padding:14px 22px;margin-top:18px}.ivx .f b{display:block;font-size:20px}.ivx .f span{font-size:14px}`;
const SBL={'國小':['國語','英文','數學','自然','社會','作文','閱讀理解'],'國中':['國文','英文','數學','理化','生物','地球科學','歷史','地理','公民'],'高中':['國文','英文','數學A','數學B','物理','化學','生物','地球科學','歷史','地理','公民與社會']};
const DIST=['中正區','大同區','中山區','松山區','大安區','萬華區','信義區','士林區','北投區','內湖區','南港區','文山區'];
const SLOT=['平日白天','平日晚上','週六','週日','時間可討論'];
const UNI=[['國立臺灣師範大學','臺灣師範大學|台灣師範大學|臺師大|台師大|(?<![高彰])師大(?!附)'],['國立臺灣科技大學','臺灣科技大學|台灣科技大學|臺科大|台科大|台科'],['國立臺灣大學','臺灣大學|台灣大學|臺大|台大'],['國立政治大學','政治大學|政大(?!附)'],['國立臺北科技大學','臺北科技大學|台北科技大學|北科大|北科'],['國立臺北教育大學','臺北教育大學|台北教育大學|國北教大?|北教大'],['國立臺北大學','臺北大學|台北大學|北大(?!附)'],['國立陽明交通大學','陽明交通大學|陽明交大|陽交大|交通大學|陽明大學|交大'],['國立清華大學','清華大學|清大'],['國立成功大學','成功大學|成大'],['國立中央大學','中央大學'],['國立中興大學','中興大學|興大'],['國立中山大學','中山大學'],['國立中正大學','中正大學'],['東吳大學','東吳大學|東吳'],['淡江大學','淡江大學|淡江'],['輔仁大學','輔仁大學|輔大'],['世新大學','世新大學|世新'],['中國文化大學','文化大學|文大'],['實踐大學','實踐大學|實踐'],['銘傳大學','銘傳大學|銘傳'],['臺北醫學大學','臺北醫學大學|台北醫學大學|北醫']];
const HS=['建國中學','建國高中','建中','北一女中','北一女','中山女高','中山女中','師大附中','政大附中','成功高中','松山高中','大同高中','中正高中','內湖高中','麗山高中','大直高中','和平高中','延平中學','延平高中','薇閣','復興高中','武陵高中','新竹高中','竹中','新竹女中','竹女','臺中一中','台中一中','中一中','臺中女中','台中女中','臺南一中','台南一中','臺南女中','台南女中','高雄中學','雄中','高雄女中','雄女'];
function parse(raw){
  const t=raw.replace(/[\uFF01-\uFF5E]/g,c=>String.fromCharCode(c.charCodeAt(0)-0xFEE0)).replace(/\u3000/g,' ');   // 全形轉半形，字數不變
  const F={},M=[];const mark=(k,a,b)=>{if(b>a)M.push([a,b,k]);};
  const set=(k,v,st,why)=>{F[k]={v,st:st||'ok',why:why||''};};
  const lines=[];{let p=0;for(const l of t.split('\n')){lines.push({s:p,e:p+l.length,x:l,r:raw.slice(p,p+l.length)});p+=l.length+1;}}
  const used=new Set();const CONTACT=/(09\d{2}[ -]?\d{3}[ -]?\d{3}|line\s*(id)?\s*[:：]|賴\s*[:：]|加\s*line|@[\w.]+|[\w.]+@[\w.]+|私訊|私我|聯絡(電話|方式)|歡迎.{0,6}(詢問|聯絡|訊息)|https?:|ig\s*[:：])/i;
  const HARD=/(09\d{2}[ -]?\d{3}[ -]?\d{3}|line\s*(id)?\s*[:：]\s*[\w.@-]{3,}|賴\s*[:：]|@[\w.]+|[\w.]+@[\w.]+|https?:)/i;
  const contact=lines.filter(l=>CONTACT.test(l.x)&&(HARD.test(l.x)||!/地點|區|捷運|車站|成績|時間|科目|批改|價格|距離|試[教聽]/.test(l.x.replace(/^.*聯絡.*$/,''))));contact.forEach(l=>used.add(l));
  let m;
  // 小標題（單獨一行的「教學科目」「成績」…）底下的每一行都算那一段
  const HEAD=[['edu',/^(?:學歷|學經歷|(?:就學|求學|學習)經歷|就讀學校|學校|基本資料|個人資料|學歷背景)$/],['subrate',/^可?教學科目與時薪$/],['sub',/^(?:教學|授課|可教|任教|可教學)?(?:科目|範圍|項目)$/],['what',/^(?:教學|授課|上課|家教)內容$/],['score',/^(?:考試|學測|會考|個人|大考|各項|考試)?成績(?:背景|與語言檢定)?$|^(?:學業|學科|大考|高中學業)表現(?:經歷)?$|^檢定與學業表現$|^我的成績$/],['awards',/^(?:特殊|得獎|獲獎|其他|競賽|個人)?(?:經歷|獎項|事蹟|表現|紀錄)$/],['exp',/^(?:教學|家教|任教|過去)?(?:經驗|資歷)(?:僅.*)?$|^(?:教學|家教|授課|相關)經歷(?:僅.*)?$/],['rate',/^(?:期望|期待|希望)?(?:薪資|待遇|薪資待遇|時薪|費用|收費|收費標準|鐘點費?|授課費用|報價)(?:可議|線上.*|每堂.*)?$/],['area',/^(?:上課|授課|教學)?(?:地點|地區|區域)(?:其他.*)?$/],['time',/^(?:上課|可上課|授課|教學|可授課|可配合)?(?:時間|時段)$/],['intro',/^(?:自我介紹|關於我|簡介|自介|個人特質|特質|個人簡歷)$/],['philosophy',/^(?:教學理念|理念)(?:與自我介紹|及方法)?$|^個人特色與教學理念$/],['features',/^(?:教學特色|教學方式|教學方法|上課方式|特色|教學風格(?:與專長)?|教學方式與個人特質|我的教學方式|提供資源)$/],['contact',/^(?:聯絡方式|聯絡|聯絡資訊|聯絡我)$/]];
  {let sec='';lines.forEach(l=>{const c=l.x.replace(/\([^)]*\)?/g,'').replace(/[^\u4e00-\u9fa5a-z0-9]/gi,'');if(!c){if(l.x.trim())l.sec=sec;return;}const h=HEAD.find(x=>x[1].test(c));if(h&&(!/\d/.test(c)||/線上/.test(c))){sec=h[0];l.head=true;used.add(l);}else l.sec=sec;});}
  lines.forEach(l=>{if(l.sec==='sub'||l.sec==='subrate')l.x=l.x.replace(/高[一二三]/g,'高中').replace(/國[一二三]/g,'國中');if(/^\s*#/.test(l.r)||/^\s*[^\u4e00-\u9fa5]{0,4}(?:誠)?(?:徵|找)學生.{0,12}$/.test(l.x))used.add(l);});
  const inSec=k=>lines.filter(l=>l.sec===k&&l.x.trim()&&!contact.includes(l));
  lines.forEach(l=>{if(l.sec==='contact'&&l.x.trim()&&!contact.includes(l)){contact.push(l);used.add(l);}});
  const bad=/大學|學生|老師|台大|師大|政大|一位|一名|個|系|畢業|目前|來自|國立|家教|女生|男生|很|的/;
  for(const re of [/(?:姓名|名字|稱呼|老師姓名)\s*[:：|｜]\s*([\u4e00-\u9fa5]{2,4})/g,/(?:我是|我叫|我的名字是|敝姓)\s*([\u4e00-\u9fa5]{2,4}?)(?=[\s,.。!、()（\n~]|老師|目前|就讀|現|，|！|$)/g,/(?<=我是|我叫|[\s,，、~～:：【]|^)(?!我是|我叫)([\u4e00-\u9fa5]{1,3})老師/g]){
    if(F.name)break;while((m=re.exec(t)))if(!bad.test(m[1])&&!/^(各位|找|當|好|請|補習班|專業|女|男|數學|英文|國文|理化|物理|化學)/.test(m[1])){const a=m.index+m[0].indexOf(m[1]);const only=re.source.endsWith('老師');set('name',m[1]+(only&&m[1].length===1?'老師':''),only?'chk':'ok',only?'原文只寫稱呼，請確認全名':'');mark('name',a,a+m[1].length);break;}}
  // 學校科系
  let uni=null;for(const [n,re] of UNI){const r=new RegExp(re,'g');while((m=r.exec(t))){if(/^(附中|附屬|附近|站|捷運)/.test(t.slice(m.index+m[0].length)))continue;if(!uni||m.index<uni.a)uni={n,a:m.index,b:m.index+m[0].length};break;}}
  const gen=/([\u4e00-\u9fa5]{2,8}?大學)(?!生)/g;while((m=gen.exec(t))){const n=m[1].replace(/^.*(?:就讀於?|畢業於|現讀|目前|我是|是|讀)/,'');if(n.length>=4&&!/^(各|讀|上|考|念|的)/.test(n)){const a=m.index+m[0].length-n.length;if(!uni||a<uni.a-1)uni={n,a,b:m.index+m[0].length};break;}}
  if(uni){const rest=t.slice(uni.b,uni.b+22);const d=rest.match(/^[\s,()\/、-]*([\u4e00-\u9fa5]{1,10}?(?:學系|系|研究所|所|學程|學院))/);
    set('university',uni.n+(d?' '+d[1]:''),d?'ok':'chk',d?'':'沒看到科系');mark('university',uni.a,uni.b+(d?d[0].length:0));
    if(d&&(m=t.match(/(?:雙主修|輔修|輔系)[\s:]*[\u4e00-\u9fa5]{1,8}?(?:學系|系|學程)/))){F.university.v+=`（${m[0].replace(/\s/g,'')}）`;mark('university',m.index,m.index+m[0].length);}}
  // 身分
  if((m=t.match(/大[一二三四五](?![\u4e00-\u9fa5]*樓)|碩[一二三]|博[一二三四]|[一二三四]年級(?=[^\n]{0,4}(?:$|\n|,|，|的|學生))|研究生|研究所在學|碩士生|博士生|就讀|在學|大學生/)))set('grade','現役學生');
  else if((m=t.match(/社會人士|全職|在職|上班族|(?:大學|系|所|碩士|研究所)畢業?|專任|退休/)))set('grade','社會人士');
  else if((m=t.match(/(1[01]\d)\s*(?:年|學年度?)?\s*(?:學測|分科|指考)/))){const d=new Date(),ay=d.getFullYear()-1911-(d.getMonth()<7?1:0),y=ay-m[1]+1;if(y>=1&&y<=4){set('grade','現役學生','chk',`原文沒寫年級；${m[1]} 學測，推算現在大${'一二三四'[y-1]}`);}else m=null;}
  if(m)mark('grade',m.index,m.index+m[0].length);
  // 時薪
  const RL=[];{const re=/(國高中|國小|小學|國中|高中)(?:(?!國小|國中|高中)[^\d\n]){0,24}(\d{1,2},?\d{3}|\d{3})(?!\d|\s*(?:學年|學測|年|分))/g;let k;const rs=[...inSec('rate'),...inSec('subrate')];while((k=re.exec(t))){const l=lines.find(z=>z.s<=k.index&&k.index<=z.e);if(rs.includes(l)||/時薪|元|塊|\/\s*1?\s*(?:hr|h|小?時)|\$/i.test(l.x))RL.push([k[1],+k[2].replace(',',''),k.index,k.index+k[0].length]);}}
  const RT={},RLV={'國高中':['國中','高中'],'小學':['國小']};let RW='';
  RL.forEach(([l,n,a,b])=>{(RLV[l]||[l]).forEach(L=>{if(!RT[L])RT[L]=n;});mark('rates',a,b);});
  if(!RL.length){{const l=lines.find(l=>/時薪/.test(l.x)&&/國小|國中|高中/.test(l.x));}
    m=t.match(/(?:時薪|鐘點費?|費用|學費|薪資|[每一1]小時|價格|收費|報酬|待遇)[^\d\n]{0,10}(\d{1,2},?\d{3}|\d{3})(?:\s*[-~～至到]\s*\$?(\d{1,2},?\d{3}|\d{3}))?/)||t.match(/(\d{1,2},?\d{3}|\d{3})\+?(?:\s*[-~～至到]\s*\$?(\d{1,2},?\d{3}|\d{3}))?\s*(?:元|塊)?\s*(?:\/|每|一|per)\s*1?\s*(?:小時|時|hr|h)/i);
    if(m){const n=+m[1].replace(',',''),n2=m[2]&&+m[2].replace(',','');if(n>=100&&n<=9999){RT.all=n;RT.hi=n2||0;mark('rates',m.index,m.index+m[0].length);}}}
  // 高中
  let h=null;for(const n of HS){const i=t.indexOf(n);if(i>=0&&(!h||n.length>h.n.length&&i<=h.a+1||i<h.a)){h={n,a:i,b:i+n.length};}}
  if(!h&&(m=t.match(/([\u4e00-\u9fa5]{2,6}(?:高中|女中|一中|附中|中學|高商|高工))(?=\s*(?:畢業|校友|數理|語文|科學班|畢))/))){const n=m[1].replace(/^(?:高中)?(?:畢業於|就讀|讀|我是|是)/,'');h={n,a:m.index+m[1].length-n.length,b:m.index+m[1].length};}
  if(h){h.n=h.n.replace(/^(?:台|臺)北市立?/,'');const c=t.slice(h.b).match(/^\s*(數理資優班|語文資優班|數理班|語文班|科學班|資優班)/);set('high_school',({'建中':'建國中學','北一女':'北一女中','竹中':'新竹高中','竹女':'新竹女中','雄中':'高雄中學','雄女':'高雄女中'}[h.n]||h.n)+(c?' '+c[1]:''));mark('high_school',h.a,h.b+(c?c[0].length:0));}
  // 會考
  if(!F.high_school&&(m=t.match(/第一女子高級中學/))){set('high_school','北一女中');const l=lines.find(l=>l.s<=m.index&&m.index<=l.e);mark('high_school',l.s,l.e);used.add(l);}
  {const re=/([45])\s*A\s*(\d{1,2}\s*(?:\+|加)|\+{1,2})?/gi;let k;while((k=re.exec(t))){const l=lines.find(z=>z.s<=k.index&&k.index<=z.e);if(/模考|模擬考|四模/.test(l.x))continue;set('cap_score',k[1]==='4'?'4A 以上':'5A 以上');mark('cap_score',k.index,k.index+k[0].length);if(k[2])F.cap_score.raw='會考 '+k[0].replace(/\s/g,'').replace('加','+');break;}
   if(!F.cap_score){const l=lines.find(l=>/會考/.test(l.x)&&!/模考|模擬|複習|衝刺/.test(l.x)&&/[國英數自社]/.test(l.x)&&/A\+/.test(l.x));if(l){const c=['國','英','數','自','社'].filter(x=>l.x.includes(x)).length;const g=l.x.match(/A/g).length;if(c>=4&&!/[BC](?![a-z])/.test(l.x)){set('cap_score',c===5?'5A 以上':'4A 以上','chk',`原文是「${clean(l.r).slice(0,24)}」`);mark('cap_score',l.s,l.e);}}}}
  // 學測
  {const N={'國':'國文','國綜':'國文','英':'英文','數':'數學','數A':'數A','數B':'數B','自':'自然','社':'社會'};
    const i0=lines.findIndex(l=>/學測/.test(l.x)&&!/經驗|複習|家教|輔導|衝刺|模考|模擬/.test(l.x)&&!['exp','sub','philosophy','features','intro'].includes(l.sec));
    if(i0>=0){const out={};let used1=[];
      for(let i=i0;i<lines.length&&i<i0+7;i++){const l=lines[i];if(i>i0&&(l.head||/會考|分科|指考|多益|個人申請|學測\s*[國英]文?\s*[:：]/.test(l.x)))break;let seg=l.x;if(i===i0)seg=seg.slice(seg.indexOf('學測')).split(/會考|多益|指考|分科/)[0];
        let hit=0,k;const g=/((?:國文|英文|社會|自然|數學?[AB]?|[、,\s和]){3,})[皆都均]?\s*(1[0-5]|[5-9])\s*級/g;while((k=g.exec(seg))){const xs=k[1].match(/國文|英文|社會|自然|數學?[AB]?/g)||[];if(xs.length>1){xs.forEach(x=>{const n=N[x]||x;if(!out[n]){out[n]=k[2];hit=1;}});}}
        const r=/(國文|國綜|國|英文|英|數學[AB]?|數\s?[AB]?|自然|自|社會|社)\s*[:：|]?\s*(1[0-5]|[5-9])(?![\d.])/g;while((k=r.exec(seg))){const x=k[1].replace(/\s/g,'');const n=(N[x]||x).replace('數學A','數A').replace('數學B','數B');if(!out[n]){out[n]=k[2];hit=1;}}
        if(hit)used1.push(l);}
      let v=['國文','英文','數學','數A','數B','自然','社會'].filter(x=>out[x]).map(x=>x+out[x]).join(' '),st='ok',why='';
      if(!v&&(m=lines[i0].x.match(/(\d{2})\s*級/))){v=m[1]+' 級分';st='chk';why='只有總分，沒有各科';used1=[lines[i0]];}
      if(v){set('gsat',v.slice(0,40),st,why);used1.forEach(l=>{mark('gsat',l.s,l.e);if(!/會考|多益/.test(l.x))used.add(l);});}}}
  if(!F.gsat&&/學測/.test(t)){const l=lines.find(l=>/[頂前均]標/.test(l.x)&&!/會考/.test(l.x));if(l){let v=clean(l.r).replace(/^.*?學測\s*[:：]?\s*/,'').replace(/皆|都/g,'');const long=v.length>40;set('gsat',v.slice(0,40),'chk',long?'太長，只留前 40 字':'原文只寫幾標，沒有級分');mark('gsat',l.s,l.e);used.add(l);}}
  // 階段與科目
  const LV={'國小':['國小'],'小學':['國小'],'國中':['國中'],'高中':['高中'],'國高中':['國中','高中'],'中小學':['國小','國中'],'國中小':['國小','國中']};
  const SUB=[['國語','國'],['國文','國'],['英文','英'],['英語','英'],['美語','英'],['數學A','數A'],['數學B','數B'],['數學','數'],['數A','數A'],['數B','數B'],['自然','自'],['社會','社'],['作文','作'],['閱讀','讀'],['理化','理化'],['物理','物'],['化學','化'],['生物','生'],['地球科學','地科'],['地科','地科'],['歷史','歷'],['地理','地'],['公民','公'],['全科','全'],['各科','全'],['文科','文'],['理科','理']];
  const MAP={'國小':{國:['國語'],英:['英文'],數:['數學'],自:['自然'],社:['社會'],作:['作文'],讀:['閱讀理解'],全:SBL['國小'].slice(0,5)},'國中':{國:['國文'],英:['英文'],數:['數學'],自:['理化','生物','地球科學'],理:['數學','理化'],文:['國文','英文'],社:['歷史','地理','公民'],理化:['理化'],物:['理化'],化:['理化'],生:['生物'],地科:['地球科學'],歷:['歷史'],地:['地理'],公:['公民'],全:SBL['國中']},'高中':{國:['國文'],英:['英文'],數:['數學A','數學B'],'數A':['數學A'],'數B':['數學B'],自:['物理','化學','生物','地球科學'],理化:['物理','化學'],社:['歷史','地理','公民與社會'],物:['物理'],化:['化學'],生:['生物'],地科:['地球科學'],歷:['歷史'],地:['地理'],公:['公民與社會'],全:SBL['高中']}};
  const tok=new RegExp('(國高中|國中小|中小學|國小|小學|國中|高中)|('+SUB.map(x=>x[0]).join('|')+')','g');
  const subs=new Set(),lvAll=new Set(),loose=[];let allS=false;let anyLv=new Set();
  const skip=/級分|會考|學測|畢業|多益|指考|分科|獎|競賽|第[一二三]名|就讀|我是|[^師老]系/;
  const subOnly=[...inSec('sub'),...inSec('subrate')].some(l=>/[國英數自社理]/.test(l.x));const SH={'化學':'化','生物':'生','作文':'作','物理':'物','理化':'理化','國':'國','英':'英','數':'數','自':'自','社':'社','理':'理化','物':'物','化':'化','生':'生'};
  lines.forEach(l=>{if(used.has(l)||subOnly&&l.sec!=='sub'&&l.sec!=='subrate'||['exp','awards','rate','score','edu'].includes(l.sec))return;let cur=[],run=false;
    {const re=/(國高中|國中小|中小學|國小|小學|國中|高中)(?:家教)?\s*[:：|]?\s*(?:學測)?((?:數[AB]|物理|理化|化學|生物|作文|[國英數自社理物化生])(?:[、,\/\s]*(?:數[AB]|物理|理化|化學|生物|作文|[國英數自社理物化生]))+)(?![\u4e00-\u9fa5])/g;let k;while((k=re.exec(l.x))){const cs=k[2].match(/數[AB]|物理|理化|化學|生物|作文|[國英數自社理物化生]/g);if(cs.length<2)continue;LV[k[1]].forEach(L=>cs.forEach(c=>(MAP[L][SH[c]||c]||[]).forEach(n=>{subs.add(L+n);lvAll.add(L);anyLv.add(L);})));mark('subjects',l.s+k.index,l.s+k.index+k[0].length);}}tok.lastIndex=0;let k;const cl=i=>{const a=Math.max(...[',','。',';',' '].map(c=>l.x.lastIndexOf(c,i-1)))+1,m2=l.x.slice(i).search(/[,。; ]/);return l.x.slice(a,m2<0?l.x.length:i+m2);};
    while((k=tok.exec(l.x))){const s2=skip.test(l.x)&&(skip.test(cl(k.index))||!/教/.test(l.x));const pre=l.x[k.index-1]||'';
      if(k[1]){if(s2&&!/教|科目|輔導/.test(l.x))continue;if(s2&&/^(畢業|時)/.test(l.x.slice(k.index+k[0].length)))continue;if(h&&l.s+k.index<h.b&&l.s+k.index+k[0].length>h.a)continue;if(!run)cur=[];run=true;cur=[...new Set([...cur,...LV[k[1]]])];cur.forEach(x=>anyLv.add(x));mark('subjects',l.s+k.index,l.s+k.index+k[0].length);}
      else{run=false;if(l.x[k.index+k[0].length]==='系'||s2&&!/可教|可以教|能教|專教|教授|科目|教學範圍|授課/.test(l.x))continue;const c=SUB.find(x=>x[0]===k[2])[1];if(c==='全')allS=true;if(/經驗|教過/.test(l.x)&&!/可教|科目|教學範圍/.test(l.x)&&!cur.length)continue;
        if(cur.length){const ok=cur.filter(L=>MAP[L][c]);(ok.length?ok:[...anyLv].filter(L=>MAP[L][c])).forEach(L=>MAP[L][c].forEach(n=>{subs.add(L+n);lvAll.add(L);}));}else loose.push(c);mark('subjects',l.s+k.index,l.s+k.index+k[0].length);}}});
  let sst='ok',swhy='';
  if(loose.length){const L=(lvAll.size?[...lvAll]:[...anyLv]);if(!subs.size&&L.length){loose.forEach(c=>L.forEach(x=>(MAP[x][c]||[]).forEach(n=>{subs.add(x+n);lvAll.add(x);})));sst='chk';swhy='科目和階段分開寫，請確認';}else if(!subs.size){sst='chk';swhy='沒寫國小、國中還是高中';}}
  if([...subs].some(x=>x==='高中數學A')&&[...subs].some(x=>x==='高中數學B')&&!/數\s*(學)?[AB]/.test(t)){sst='chk';swhy='只寫「高中數學」，先勾 A 和 B';}
  if(allS&&subs.size){sst='chk';swhy='原文寫「全科」，已經全部勾起來，請確認';}
  const order=[];Object.keys(SBL).forEach(L=>SBL[L].forEach(n=>{if(subs.has(L+n))order.push(L+n);}));
  if(order.length)set('subjects',order,sst,swhy);else if(swhy)set('subjects',[],'miss',swhy);
  const lv=Object.keys(SBL).filter(x=>lvAll.has(x));if(lv.length)set('levels',lv,sst);
  // 地區
  {const ds=new Set();lines.forEach(l=>{if(used.has(l)||['edu','score','exp'].includes(l.sec)&&!/地點|地區/.test(l.x))return;const ctx=/地區|地點|區域|範圍|上課|可到|到府|捷運|台北|臺北/.test(l.x);DIST.forEach(d=>{const b=d.slice(0,2);let i=-1;while((i=l.x.indexOf(b,i+1))>=0){const af=l.x.slice(i+2);const full=af[0]==='區';if(!full&&(/^(大學|女|高中|高工|國中|國小|國際|紀念)/.test(af)))continue;const many=DIST.filter(z=>l.x.includes(z.slice(0,2))).length>=2;if(full||ctx||many){ds.add(d);mark('districts',l.s+i,l.s+i+2+(full?1:0));}}});});
    const ST=[['中正區',/公館|古亭|台電大樓|台大|臺大/],['大安區',/公館|大安站|師大|台大|臺大|信義安和|東門/],['文山區',/木柵|景美|萬芳|辛亥|政大|萬隆/],['北投區',/石牌|淡水|陽明校區|北投/],['士林區',/士林|劍潭|芝山/],['松山區',/小巨蛋|南京三民/],['信義區',/市政府站|象山|北醫/],['內湖區',/內湖|港墘|西湖/]];
    const AL=lines.filter(l=>(l.sec==='area'||/地點|地區|捷運|到府/.test(l.x))&&!['edu','score','exp','awards'].includes(l.sec)&&!/高中|高級|國小|國中/.test(l.x));
    if(!ds.size&&!AL.some(l=>/全(?:台|臺)北|(?:台|臺)北市?(?:皆|都|全區|[^\n、,]{0,8}(?:皆|都|均)可)/.test(l.x))){const xs=new Set();AL.forEach(l=>ST.forEach(([d,re])=>{if(re.test(l.x)){xs.add(d);mark('districts',l.s,l.e);}}));if(xs.size)set('districts',DIST.filter(d=>xs.has(d)),'chk','原文寫捷運站或學校，照位置先勾，請確認');}
    if(ds.size)set('districts',DIST.filter(d=>ds.has(d)));
    else if(!F.districts){const l=AL.find(l=>/台北|臺北|雙北|北捷/.test(l.x))||lines.find(l=>/^#|(?:台|臺)北市?(?:皆|都|全)/.test(l.x.trim())&&/台北|臺北|雙北/.test(l.x));if(l){set('districts',DIST.slice(),'chk',`原文是「${clean(l.r).slice(0,24)}」，先勾全部`);mark('districts',l.s,l.e);}}}
  // 時段
  {const ss=new Set();const hit=(re,...v)=>{const r=new RegExp(re,'g');let k;while((k=r.exec(t))){v.forEach(x=>ss.add(x));mark('slots',k.index,k.index+k[0].length);}};
    hit('(?:平日|週一[^\\n]{0,4}五|周一[^\\n]{0,4}五)[^\\n,。、]{0,4}(?:晚上?|晚間|傍晚)','平日晚上');hit('平日[^\\n,。、]{0,4}(?:白天|下午|早上|上午)','平日白天');hit('(?:週|周)一[^\\n]{0,3}(?:週|周)?[二三四五][^\\n]{0,2}晚','平日晚上');hit('平日(?:皆可|都可|均可|全天)','平日白天','平日晚上');
    hit('(?:週|周|星期|禮拜)六日|(?:週|周)末|假日|六日(?:皆|都|可|全)','週六','週日');hit('(?:週|周|星期|禮拜)六(?!日)','週六');hit('(?:週|周|星期|禮拜)(?:日|天)','週日');
    if(!ss.has('平日晚上')&&!ss.has('平日白天')){hit('晚上','平日晚上');hit('白天','平日白天');}
    if((m=t.match(/時間[^\n]{0,4}(?:彈性|可議)|時間(?:皆|都)可|時間[^\n]{0,8}(?:可|再|私訊後?|後)討論/))){ss.add('時間可討論');mark('slots',m.index,m.index+m[0].length);}if(ss.size)set('slots',SLOT.filter(x=>ss.has(x)));else set('slots',['時間可討論'],'chk','原文沒寫，先勾「時間可討論」');}
  // 試教
  if((m=t.match(/免費試[教聽上]|試[教聽]\s*(?:一次|1次|一堂)?\s*免費|(?:第一|首)[次堂節][^\n,。]{0,6}免費/)))set('trial','免費試教');
  else if((m=t.match(/(?:不提供|無|沒有)試[教聽]/)))set('trial','不提供');
  else if((m=t.match(/試[教聽][^\n,。]{0,8}(?:照|比照|正式|收費|原價)/)))set('trial','比照正式薪資');
  else if((m=t.match(/試[教聽][^\n,。]{0,8}(?:減半|半價|議|討論|\d{3})|可試[教聽]/)))set('trial','可討論','chk','請看原文');
  else if((m=t.match(/一小時試[教聽]|提供試[教聽]/)))set('trial','可討論','chk','原文有試教，但沒寫價錢');
  if(m)mark('trial',m.index,m.index+m[0].length);
  // 長文字：整行分類
  const pick=(k,re,not)=>{if(F[k])return;const o=[];lines.forEach(l=>{if(used.has(l)||!l.x.trim()||!re.test(l.x)||(not&&not.test(l.x)))return;used.add(l);o.push(clean(l.r));mark(k,l.s,l.e);});if(o.length)set(k,o.join('\n'));};
  function clean(x){return x.replace(/^[\s\-•·●◆★☆*#]+/u,'').replace(/^(?:\p{Extended_Pictographic}|\p{Emoji_Modifier}|\uFE0F|\u200D|[\s\-•·●◆★☆✦*#])+/u,'').replace(/^\d{1,2}\s*[.、)）]\s*(?=\D)/,'').replace(/^\d{1,2}[.、)）](?=1\d\d)/,'').replace(/^(?:自我介紹|教學經驗|經驗|經歷|教學特色|特色|獎項)\s*[:：]\s*/,'').trim();}
  const put=(k,ls,j)=>{if(!ls.length)return;const v=ls.map(l=>clean(l.r)).join(j||'\n');F[k]?F[k].v+='\n'+v:set(k,v);ls.forEach(l=>{used.add(l);mark(k,l.s,l.e);});};
  const free=k=>inSec(k).filter(l=>!used.has(l));const EX=/多益|托福|雅思|TOEIC|IELTS|TOEFL|英檢|JLPT|日檢|英聽|作文\s*\d/i;
  put('scores',[...free('score').filter(l=>!/學測\s*$/.test(l.x)&&!M.some(([a,b,k])=>(k==='gsat'||k==='cap_score')&&a<l.e&&b>l.s)),...free('awards').filter(l=>EX.test(l.x))]);
  put('awards',free('awards'));put('awards',free('edu').filter(l=>/獎|第[一二三]名|國中.*(?:資優|數理|語文|科學)班/.test(l.x)));
  {const ls=free('exp');put('exp',ls,ls.length>3&&ls.every(l=>l.x.trim().length<=12)?'、':'\n');}
  put('philosophy',free('philosophy'));put('features',free('features'));put('intro',free('intro'));
  ['score','edu','rate','sub','subrate','area','time'].forEach(k=>free(k).forEach(l=>used.add(l)));
  pick('scores',/多益|托福|雅思|TOEIC|IELTS|TOEFL|英檢|JLPT|日檢|N[1-5](?!\d)|分科測驗|指考/i,/科目|可教/);
  pick('awards',/獎|競賽|第[一二三]名|奧林匹亞|科展|書卷/,/經驗|教過/);
  pick('exp',/經驗|教過|家教[^\n]{0,6}年|補習班|安親|助教|帶過/);
  // 剩下的當自我介紹：已經被抓成欄位的短句不算
  const FK=['name','university','grade','rate','high_school','cap_score','gsat','subjects','districts','slots','trial'];const rest=[];
  lines.forEach(l=>{if(used.has(l)||!l.x.trim())return;let c=0;const on=new Uint8Array(l.x.length);M.forEach(([a,b,k])=>{if(FK.includes(k))for(let i=Math.max(a,l.s);i<Math.min(b,l.e);i++)on[i-l.s]=1;});c=on.reduce((x,y)=>x+y,0);
    const left=[...l.x].filter((ch,i)=>!on[i]&&/[\u4e00-\u9fa5a-z]/i.test(ch)).length;
    if(left>=9||c&&left>=3&&/不接|不教/.test(l.x)||(!c&&left>=5&&!/^[【\[#]/.test(l.x.trim()))){rest.push(clean(l.r));mark('intro',l.s,l.e);}});
  const V=k=>F[k]?F[k].v:'',box=(t,x)=>x.trim()?`【${t}】\n${x.trim()}`:'';
  const placeL=inSec('area').filter(l=>/捷運|到府|咖啡|公館|附近|站|圖書館/.test(l.x)).map(l=>clean(l.r)),trL=lines.filter(l=>/試[教聽]/.test(l.x)&&/半|減|\d{3}|小時/.test(l.x)&&!contact.includes(l)).map(l=>clean(l.r)),tmL=inSec('time').map(l=>clean(l.r));
  const arr=[...new Set([...placeL,...tmL,...trL])].map(x=>x.replace(/^線上[、,\/]\s*/,'').replace(/[、,，\/]?\s*(?:也可|可|亦可)?線上(?:教學|上課|授課)?(?:\([^)]*\)|（[^）]*）)?\s*$/,'').replace(/^(?:地點|時間|上課地點|上課時間)\s*[:：|｜]\s*/,'')).filter(x=>x&&!/^線上$/.test(x)).join('\n');
  for(let j=rest.length-1;j>=0;j--)if(/^(?:時薪|薪資|費用|地點|時間|地區)\s*[:：|｜]/.test(rest[j]))rest.splice(j,1);
  const extra=[];{for(let j=rest.length-1;j>=0;j--)if(/^(?:1\d\d)?\s*(?:會考|分科|分科測驗|.{0,4}模擬考)/.test(rest[j]))extra.unshift(rest.splice(j,1)[0]);}
  if(F.cap_score&&F.cap_score.raw&&![...extra,V('scores')].some(x=>/會考.*5A|會考.*4A/.test(x)))extra.unshift(F.cap_score.raw);
  const sc=[...extra,V('scores'),V('awards')].filter(Boolean).join('\n').split('\n').filter(x=>!/^.{0,10}[:：]$/.test(x)&&!/以上皆可提供證明|學測\d+\/60|^\d{3}\s*(?:會考|學測)$/.test(x)).join('\n');
  const intro=[box('教學經驗',V('exp')),box('教學方式',[V('philosophy'),V('features')].filter(Boolean).join('\n')),box('我的特色',[V('intro'),...rest].filter(Boolean).join('\n')),box('上課安排',arr)].filter(Boolean).join('\n\n');
  ['exp','philosophy','features','intro','scores','awards'].forEach(k=>delete F[k]);M.forEach(x=>{if(['exp','philosophy','features'].includes(x[2]))x[2]='intro';if(x[2]==='awards')x[2]='scores';});
  if(sc)set('scores',sc);if(intro)set('intro',intro,intro.length<20?'chk':'ok',intro.length<20?`只有 ${intro.length} 字，至少要 20 字`:'');
  // 時薪：只留有教的階段；只寫一個價錢就先填每一格
  {const lv=F.levels?F.levels.v:[];const o={};let st='ok',why='';if(RT.all){(lv.length?lv:[]).forEach(L=>o[L]=RT.all);if(RT.hi&&lv.length){st='chk';why=`原文是 ${RT.all}～${RT.hi}，先填低的`;}else if(lv.length>1){st='chk';why=`原文只寫 ${RT.all}，先填一樣的`;}}
    else ['國小','國中','高中'].forEach(L=>{if(RT[L])o[L]=RT[L];});const no=lv.filter(L=>!o[L]);if(Object.keys(o).length){if(no.length){st='chk';why=`${no.join('、')}沒寫時薪`;}set('rates',o,st,why);}else set('rates',{},'miss','原文沒寫時薪');}
  return {F,M,contact:contact.map(l=>l.r.trim()).filter(Boolean)};
}

/* ---------- 畫面 ---------- */
const FD=[['name','姓名',1,'t'],['university','學校科系',1,'t'],['grade','身分',1,'s',CONFIG.grades],['rates','時薪',1,'r'],['high_school','高中母校',0,'t'],['cap_score','會考成績',0,'s',['5A 以上','4A 以上','不提供']],['gsat','學測成績',0,'t',40],
  ['slots','上課時段',1,'c',SLOT],['trial','試教',0,'s',['免費試教','比照正式薪資','可討論','不提供']],['scores','成績與獎項',0,'a',2000],['intro','自我介紹',1,'a',2000],['subjects','可教科目',1,'sub'],['districts','上課地區',1,'c',DIST]];
const LV=['國小','國中','高中'],KEYS=FD.map(f=>f[0]);
const PHONE=/09\d{2}[ -]?\d{3}[ -]?\d{3}|line\s*(?:id)?\s*[:：]\s*[\w.@-]{3,}|賴\s*[:：]|[\w.]+@[\w.]+/i;
const day=x=>new Date(x).toLocaleDateString('zh-TW',{timeZone:'Asia/Taipei',month:'numeric',day:'numeric'}),left=x=>Math.max(1,Math.ceil((new Date(x)-Date.now())/864e5));
let D={},R=null,src='',group='',editId=null,force=false,dup=null,dupKey='',info={list:[],sent:0,joined:0,founder:false},box=null;
const q=s=>$(s,box);
const rpc=async(n,a)=>{const {data,error}=await DB.rpc(n,a);if(error)throw error;return data;};
const errText=e=>{const m=(e&&e.message)||'';
  if(/ERR_INVITE_DECLINED/.test(m))return '這位老師說過不需要，請不要再傳給他。';if(/ERR_INVITE_DUP/.test(m))return '這位老師已經有一張卡片了，請到下面的名單找。';
  if(/ERR_INVITE_GONE/.test(m))return '這張卡片已經過期或刪除了。';if(/ERR_INVITE_DATA/.test(m))return '有欄位不符合規定，請檢查後再存檔。';return admError(e);};
const lvs=()=>LV.filter(L=>arr(D.subjects).some(x=>x.startsWith(L)));
const okRate=n=>Number.isInteger(n)&&n>=100&&n<=9999;
const LT={rates:'rate_later',subjects:'subjects_later',districts:'districts_later'},lt=k=>!!(LT[k]&&D[LT[k]]);   // 留給老師加入時自己填
const has=k=>lt(k)||(k==='rates'?lvs().length>0&&lvs().every(L=>okRate((D.rates||{})[L])):Array.isArray(D[k])?D[k].length>0:!!String(D[k]||'').trim());
const bad=k=>(k==='intro'||k==='scores')&&PHONE.test(D[k]||'')?'裡面有電話、LINE 或 Email，請刪掉':k==='intro'&&has(k)&&D.intro.length<20?`只有 ${D.intro.length} 字，至少要 20 字`:'';
const stOf=f=>{const [k,,need]=f;if(bad(k))return 'miss';if(!has(k))return need?'miss':'opt';const x=R&&R.F[k];if(lt(k))return 'chk';return x&&x.st==='chk'&&!x.done?'chk':'ok';};
const whyOf=(f,st)=>{const k=f[0],x=R&&R.F[k];if(bad(k))return bad(k);
  if(st==='miss')return k==='rates'?(lvs().length?`請填${lvs().filter(L=>!okRate((D.rates||{})[L])).join('、')}的時薪（100～9999）`:'請先勾可教科目'):(x&&x.why)||'原文沒寫，請補上';
  return lt(k)?`圖片上會寫「${{rates:'時薪',subjects:'科目',districts:'地區'}[k]}由您填寫」，老師加入時一定要填`:st==='chk'?x.why:'';};
const teacher=d=>normalizeTeacher(Object.assign({id:5,is_founder:info.founder},d,{rate:Math.min(...Object.values(d.rates||{}).map(Number).filter(Boolean),99999)%99999,levels:LV.filter(L=>arr(d.subjects).some(x=>x.startsWith(L)))}));

async function load(){try{info=await rpc('admin_invite_list');info.list=arr(info.list);}catch(e){const m=q('#ivList');if(m)m.innerHTML=errorHTML(e);}}
async function render(el,seq){
  box=el;if(!$('#ivCss')){const s=document.createElement('style');s.id='ivCss';s.textContent=CSS;document.head.appendChild(s);}
  box.innerHTML=loadingHTML;await load();if(seq!==nowSeq()||!document.body.contains(el))return;form();
}
function form(){
  box.innerHTML=`<div class="ic"><p class="note">貼上老師的整段貼文，右邊會自動填好。檢查後存檔，就能下載圖片、複製文字傳給老師。老師加入前，家長看不到。</p>
  <div class="bar"><button class="btn cta" id="ivGo" type="button" style="margin:0">${editId?'存檔':'存檔，產生邀請碼'}</button><button class="lnk" id="ivPv" type="button">預覽圖片</button><button class="lnk" id="ivClr" type="button">全部清空</button><span class="note" id="ivMsg" role="status" style="margin:0"></span></div>
  <div id="ivDup"></div><div class="cols"><section class="pane left"><h2><span>貼上的整段文字</span><button class="lnk" id="ivEdit" type="button" hidden>修改原文</button></h2>
  <textarea id="ivSrc" aria-label="老師的貼文" placeholder="把老師的整段文字貼在這裡，右邊會自動判讀"></textarea><div id="ivView" hidden></div>
  <p style="margin:12px 0 0"><label for="ivGroup" style="font-weight:600">在哪個社團看到的（選填）</label><input type="text" id="ivGroup" maxlength="60" placeholder="例如：台北家教社團" value="${esc(group)}"></p></section>
  <section class="pane"><h2><span>判讀出來的資料</span></h2><div class="sum" id="ivSum"></div><div id="ivFs"></div><div id="ivSkip"></div><div id="ivCard" class="ivcard"></div></section></div><div id="ivList" class="ivlist"></div></div>`;
  const s=q('#ivSrc');s.value=src;
  s.addEventListener('paste',()=>setTimeout(run,0));s.addEventListener('change',run);
  q('#ivEdit').onclick=()=>{view(false);s.focus();};q('#ivGroup').oninput=e=>{group=e.target.value;};
  q('#ivView').onclick=e=>{const m=e.target.closest('mark');if(!m)return;const r=light(m.dataset.k);if(r&&r[1])r[1].scrollIntoView({block:'center',behavior:'smooth'});};
  const fs=q('#ivFs');
  fs.addEventListener('focusin',e=>{const f=e.target.closest('.fr');if(f){const r=light(f.dataset.f),p=q('#ivView');if(r[0]&&p.scrollHeight>p.clientHeight)p.scrollTop=r[0].offsetTop-p.offsetTop-60;}});
  fs.addEventListener('change',e=>{if('later' in e.target.dataset){const k=e.target.dataset.later,on=e.target.checked;D[LT[k]]=on;D[k]=k==='rates'?{}:[];if(k==='subjects'){D.rate_later=on;D.rates={};}draw();return;}const L=e.target.dataset.r,k=e.target.dataset.i;if(L){D.rates=Object.assign({},D.rates);const n=Number(e.target.value.replace(/[^\d]/g,''));if(n)D.rates[L]=n;else delete D.rates[L];done('rates');draw();}else if(k){D[k]=e.target.value.trim();done(k);draw();}});
  fs.addEventListener('click',e=>{const b=e.target.closest('[data-c]');if(!b)return;const k=b.dataset.c;if(lt(k)){D[LT[k]]=false;if(k==='subjects')D.rate_later=false;}const a=new Set(arr(D[k])),v=b.dataset.v;a.has(v)?a.delete(v):a.add(v);const all=k==='subjects'?LV.flatMap(L=>SBL[L].map(y=>L+y)):k==='slots'?SLOT:DIST;D[k]=all.filter(x=>a.has(x));done(k);draw();light(k);});
  const nv=$('.nav');if(nv)box.style.setProperty('--ivt',nv.offsetHeight+'px');box.style.setProperty('--ivbg',getComputedStyle(document.body).backgroundColor);q('#ivGo').onclick=save;q('#ivPv').onclick=preview;q('#ivClr').onclick=()=>{reset();form();q('#ivSrc').focus();};
  view(!!R&&!!src);draw();list();
}
function reset(){D={};R=null;src='';editId=null;force=false;dup=null;dupKey='';}
const done=k=>{if(R&&R.F[k])R.F[k].done=1;};
function run(){src=q('#ivSrc').value;if(!src.trim()){reset();view(false);draw();return;}R=parse(src);D={};KEYS.forEach(k=>{if(R.F[k])D[k]=R.F[k].v;});force=false;view(true);draw();}
function view(on){
  const s=q('#ivSrc'),w=q('#ivView');s.hidden=on;w.hidden=!on;q('#ivEdit').hidden=!on;if(!on)return;
  const v=src,own=new Array(v.length),lo=['intro','scores'];[...R.M].sort((a,b)=>lo.includes(b[2])-lo.includes(a[2])).forEach(([a,b,k])=>{for(let i=a;i<b;i++)own[i]=k;});
  let o='',i=0;while(i<v.length){let j=i;while(j<v.length&&own[j]===own[i])j++;const t=esc(v.slice(i,j));o+=own[i]?`<mark data-k="${own[i]}" class="${R.F[own[i]]&&R.F[own[i]].st==='chk'?'chk':''}">${t}</mark>`:t;i=j;}
  R.contact.forEach(c=>{o=o.replace(esc(c),()=>`<s title="聯絡方式不會放進老師介紹">${esc(c)}</s>`);});w.innerHTML=o;
}
function light(k){$$('mark.on,.fr.on',box).forEach(e=>e.classList.remove('on'));if(!k)return [];const a=$$(`mark[data-k="${k}"]`,box);a.forEach(e=>e.classList.add('on'));const f=q(`.fr[data-f="${k}"]`);if(f)f.classList.add('on');return [a[0],f];}
function draw(){
  const n={ok:0,chk:0,miss:0},on=!!(R||editId);
  q('#ivFs').innerHTML=FD.map(f=>{const [k,l,need,ty,op]=f,st=stOf(f),v=D[k];if(st in n)n[st]++;let x;const later=(k,empty)=>on&&(lt(k)||empty)?`<label class="ivlater"><input type="checkbox" data-later="${k}"${lt(k)?' checked':''}${k==='rates'&&lt('subjects')?' disabled':''}> 等老師加入時自己填</label>`:'';const lab=`aria-label="${l}"`;
    if(ty==='r'){const g=lvs();x=`<div class="rt">${LV.map(L=>`<label class="${g.includes(L)?'':'off'}"><span>${L}</span><input type="text" inputmode="numeric" maxlength="4" data-r="${L}" value="${esc((v||{})[L]||'')}" placeholder="${g.includes(L)?'':'沒有教'}"${D.rate_later?' disabled':''}></label>`).join('')}</div>${later(k,!Object.keys(v||{}).length)}`;}
    else if(ty==='t')x=`<input type="text" ${lab} data-i="${k}" maxlength="${op||100}" value="${esc(v||'')}">`;
    else if(ty==='a')x=`<textarea ${lab} data-i="${k}" maxlength="${op}" rows="${Math.min(k==='intro'?14:7,Math.max(2,String(v||'').split('\n').reduce((s,z)=>s+1+Math.floor(z.length/17),0)))}">${esc(v||'')}</textarea>`;
    else if(ty==='s')x=`<select ${lab} data-i="${k}"><option value="">${need?'請選擇':'沒有寫'}</option>${op.map(y=>`<option value="${y}"${y===v?' selected':''}>${esc(k==='grade'?idLabel(y):y)}</option>`).join('')}</select>`;
    else if(ty==='c')x=`<div class="chips">${op.map(y=>`<button type="button" aria-pressed="${arr(v).includes(y)}" data-c="${k}" data-v="${y}" class="${arr(v).includes(y)?'on':''}">${y}</button>`).join('')}</div>`;
    else x=`<div class="chips">${LV.map(L=>`<i>${L}</i>`+SBL[L].map(y=>`<button type="button" aria-pressed="${arr(v).includes(L+y)}" data-c="${k}" data-v="${L+y}" class="${arr(v).includes(L+y)?'on':''}">${y}</button>`).join('')).join('')}</div>`;
    let w=on?whyOf(f,st):'';if(k==='subjects'||k==='districts'){const t=later(k,!arr(v).length)+(w?`<span class="why">${esc(w)}</span>`:'');if(t)x=`<div class="ivtop">${t}</div>`+x;w='';}return `<div class="fr f-${on?st:'opt'}${need?' rq':''}" data-f="${k}"><b>${l}</b><div>${x}</div>${w?`<span class="why">${esc(w)}</span>`:''}</div>`;}).join('');
  q('#ivSum').innerHTML=on?`<span style="background:#DCFCE7;color:#15803D">抓到 ${n.ok} 項</span>${n.chk?`<span style="background:#FFEDD5;color:#C2410C">請確認 ${n.chk} 項</span>`:''}${n.miss?`<span style="background:#DC2626;color:#fff">要補 ${n.miss} 項</span>`:''}`:'<span style="background:#E2E8F0;color:#475569">還沒貼上文字</span>';
  q('#ivSkip').innerHTML=R&&R.contact.length?'<p class="note" style="margin:8px 0">左邊劃掉的是<strong>聯絡方式</strong>，不會放進老師介紹；電話等老師加入時自己填。</p>':'';
  q('#ivCard').innerHTML=on&&D.name?cardHTML(teacher(D))+'<p class="note" style="text-align:center;margin:4px 0 0">家長會看到的卡片</p>':'';noRate(q('#ivCard'),D);
  q('#ivGo').disabled=!on||n.miss>0||block();q('#ivPv').disabled=!on;q('#ivMsg').innerHTML=on&&n.miss?`<b style="color:#B91C1C">還有 ${n.miss} 項要補：${FD.filter(f=>stOf(f)==='miss').map(f=>f[1]).join('、')}</b>`:'';check();
}
/* 有沒有傳過：姓名＋學校都有時才查 */
const block=()=>!!dup&&dup.kind!=='none'&&!(dup.invite&&dup.invite.id===editId)&&(['teacher','declined','active','draft','joined'].includes(dup.kind)||!force);
async function check(){
  const n=String(D.name||'').trim(),u=String(D.university||'').trim(),key=n&&u?n+'|'+u:'';if(key===dupKey){dupDraw();return;}
  dupKey=key;dup=null;dupDraw();if(!key)return;
  try{const d=await rpc('admin_invite_check',{p_name:n,p_uni:u});if(dupKey!==key||!q('#ivGo'))return;dup=d;}catch(e){if(dupKey===key){dupKey='';const m=q('#ivMsg');if(m)m.textContent='沒有查到有沒有傳過，存檔時會再檢查一次。';}return;}
  q('#ivGo').disabled=q('#ivGo').disabled||block();dupDraw();
}
function dupDraw(){
  const el=q('#ivDup');if(!el)return;const d=dup;if(!d||d.kind==='none'||(d.invite&&d.invite.id===editId)){el.innerHTML='';return;}
  const nx='<button type="button" class="lnk" data-x="next">做下一位</button>',T={teacher:['in','這位已經是我們的老師',`老師編號 ${Number(d.teacher_id)}，${d.at?day(d.at)+' 登記':''}`,d.status==='approved'?`<a class="lnk" href="#teacher/${Number(d.teacher_id)}" target="_blank" rel="noopener">看他的介紹</a>`:''],
    joined:['in','這位已經加入過','不用再邀請',''],active:['',`這位 ${day(d.at)} 傳過了`,d.invite?`還沒加入，邀請碼 ${esc(d.invite.code)} 還有 ${left(d.invite.expires_at)} 天`:'','<button type="button" class="lnk" data-x="open">看上次的卡片</button>'],
    draft:['','這位的卡片已經做好了','還沒有傳出去','<button type="button" class="lnk" data-x="open">打開這張卡片</button>'],
    declined:['no','這位說過不需要',`${d.result_at?day(d.result_at)+' 刪除，':''}請不要再傳給他`,''],
    expired:['',`這位 ${day(d.at)} 傳過了`,'老師沒有加入，資料已經刪除',force?'':'<button type="button" class="lnk" data-x="force">還是要做</button>'],deleted:['',`這位 ${day(d.at)} 傳過了`,'後來您把卡片刪除了',force?'':'<button type="button" class="lnk" data-x="force">還是要做</button>']}[d.kind];
  if(!T){el.innerHTML='';return;}
  el.innerHTML=`<div class="ivdup ${T[0]}" role="alert"><b>${T[1]}</b><p>${T[2]}</p><div class="ivbtns">${T[3]}${nx}</div></div>`;
  el.onclick=e=>{const x=(e.target.closest('[data-x]')||{dataset:{}}).dataset.x;if(x==='next'){reset();form();q('#ivSrc').focus();}else if(x==='open')show(d.invite);else if(x==='force'){force=true;draw();}};
}
/* 存檔前先看老師會收到的長圖（邀請碼存檔後才有） */
function preview(){
  const d=document.createElement('dialog'),i={code:'存檔後產生',data:Object.assign({},D,{name:D.name||'（姓名）'})};d.className='pvw';d.setAttribute('aria-label','預覽圖片');
  d.innerHTML=`<div class="pvwh"><div><b>老師會收到的圖</b><small>這是預覽，還沒有存檔</small></div><button type="button" class="btn ghost sm" data-x>返回</button></div><div class="pvwb" style="overflow-x:hidden"><div data-w style="margin:0 auto;overflow:hidden"><div data-s style="width:520px;transform-origin:0 0">${longHTML(i)}</div></div></div>`;
  const off=()=>d.close(),fit=()=>{const k=Math.min(1,$('.pvwb',d).clientWidth/552),x=$('[data-s]',d);x.style.transform=`scale(${k})`;const w=$('[data-w]',d);w.style.width=520*k+'px';w.style.height=x.offsetHeight*k+'px';};
  d.addEventListener('click',e=>{if(e.target===d||e.target.closest('[data-x]'))d.close();else e.preventDefault();});
  d.addEventListener('close',()=>{removeEventListener('hashchange',off);removeEventListener('resize',fit);document.documentElement.classList.remove('pvwon');d.remove();});
  addEventListener('hashchange',off);addEventListener('resize',fit);noRate(d,i.data);
  document.documentElement.classList.add('pvwon');document.body.appendChild(d);d.showModal();fit();$('.pvwb',d).scrollTop=0;
}
async function save(){
  const b=q('#ivGo'),m=q('#ivMsg'),d={};KEYS.forEach(k=>{if(k==='rates'){d.rates={};if(D.rate_later)d.rate_later=true;else lvs().forEach(L=>{d.rates[L]=D.rates[L];});}else{if(lt(k))d[LT[k]]=true;d[k]=D[k]||(['slots','subjects','districts'].includes(k)?[]:'');}});
  b.disabled=true;m.textContent='存檔中…';
  try{const r=await rpc('admin_invite_save',{p_id:editId,p_data:d,p_group:group});await load();show(r);}
  catch(e){m.textContent=errText(e);b.disabled=false;dupKey='';check();}
}
/* 存檔後：長圖＋文字 */
const sur=n=>{n=String(n).trim();return n.length>=4?n.slice(0,2):n.slice(0,1);};
const msgOf=i=>`${sur(i.data.name)}老師您好，我們是「快跑家教 FastRunTutor」👋
我們是台北市的面對面家教媒合平台，希望幫助老師不只找到學生，更能逐步建立自己的教學品牌。
快跑家教提供您：
📌 累積個人品牌：建立專屬介紹頁，持續展示學經歷、教學專長與個人特色。
📌 不怕貼文被洗掉：擁有固定的曝光頁面，不必每次都重新發文招生。
📌 增加接案機會：除了等待家長聯絡，也能主動尋找適合的家教需求。
我們在${i.group_name?`「${i.group_name}」`:' Facebook '}看到您的徵學生貼文，因此特別依據您的公開資訊，免費製作了一份專屬介紹，邀請您看看！
👉 查看您的專屬介紹：
https://tutor.kcghq.com/?${i.code}
不想點連結也可以打開 tutor.kcghq.com，按「我要當家教」，再按「輸入邀請碼」：${i.code}
新平台推廣期間，老師免費註冊、免費刊登履歷，無論主動接案或主動聯絡家長，都不收取任何費用！
介紹尚未公開，經您同意後才會刊登。
若沒有需要也沒關係，7 天後會自動刪除。
快跑家教 FastRunTutor
讓好老師，被更多家長看見！`;
function longHTML(i){const t=teacher(i.data);const w=document.createElement('div');w.innerHTML=teacherMainHTML(t);$$('.card',w).forEach(c=>{const h=$('h2',c);if(h&&h.textContent==='家長評價')c.remove();});
  return `<div class="ivx" id="ivLong"><div class="k"><small>您的邀請碼</small><b>${esc(i.code)}</b><p>打開 tutor.kcghq.com，按「我要當家教」輸入<br>7 天內有效，只能用一次</p></div><div class="h"><b>快跑家教</b><span>台北市面對面家教媒合平台</span></div>
    <div class="s">家長搜尋時看到的字卡</div><div class="c">${cardHTML(t)}</div><div class="s">點進去看到的老師履歷</div><div class="tpmain">${w.innerHTML}</div><div class="f"><b>tutor.kcghq.com</b><span>這是預覽，還沒有公開。新平台推廣期間，老師免費註冊、免費刊登履歷，無論主動接案或主動聯絡家長，都不收取任何費用！</span></div></div>`;}
function show(i){
  box.innerHTML=`<div class="ic"><h2 style="font-size:1.3rem;margin:4px 0 2px">已存檔：${esc(i.data.name)}</h2><p class="note" id="ivSt" style="margin:0 0 10px"></p>
    <div class="ivbar"><button class="btn cta" type="button" id="ivDl">下載長圖</button><button class="btn cta" type="button" id="ivCp">複製文字</button><button class="btn ghost" type="button" data-a="next">做下一位</button><span><button class="lnk" type="button" data-a="edit">修改這一位</button><button class="lnk del" type="button" data-a="del">刪除</button></span></div>
    <p class="note ivbarm" role="status"><span id="ivDlM"></span><span id="ivCpM">按了「複製文字」，就會記住這位已經傳過。</span></p>
    <div class="ivdone"><section class="pane"><h2><span>1. 傳這張圖</span></h2><div class="ivimg"><div class="ivscale">${longHTML(i)}</div></div></section>
    <section class="pane"><h2><span>2. 再傳這段文字</span></h2><div class="ivmsg" id="ivTxt"></div></section></div></div>`;
  const st=()=>{q('#ivSt').innerHTML=`邀請碼 <span class="ivcode">${esc(i.code)}</span>　${i.sent_at?`${day(i.sent_at)} 傳過，還沒加入`:'還沒傳出去'}，${left(i.expires_at)} 天後自動刪除`;};st();
  noRate($('#ivLong'),i.data);q('#ivTxt').textContent=msgOf(i);const fit=()=>{const a=q('.ivimg');if(a)q('.ivscale').style.transform=`scale(${a.clientWidth/520})`;else removeEventListener('resize',fit);};fit();addEventListener('resize',fit);
  q('#ivDl').onclick=async()=>{const b=q('#ivDl'),m=q('#ivDlM');b.disabled=true;m.textContent='圖片製作中…';
    try{await lib();const bl=await window.htmlToImage.toBlob($('#ivLong'),{pixelRatio:2,skipFonts:true,backgroundColor:'#F5F8FF'});if(!bl)throw new Error('empty');const u=URL.createObjectURL(bl),a=document.createElement('a');a.href=u;a.download=`快跑家教_${i.data.name}_${i.code}.png`;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),60000);m.textContent='已下載，請到「下載」資料夾找。';}
    catch(e){m.textContent='圖片沒有做成功，請再按一次。';}b.disabled=false;};
  q('#ivCp').onclick=async()=>{const m=q('#ivCpM'),x=msgOf(i);let ok=false;try{await navigator.clipboard.writeText(x);ok=true;}catch(e){const t=document.createElement('textarea');t.value=x;t.style.cssText='position:fixed;opacity:0';document.body.appendChild(t);t.select();try{ok=document.execCommand('copy');}catch(e2){}t.remove();}
    if(!ok){m.textContent='沒有複製成功，請直接選取下面的文字複製。';return;}m.textContent='已複製，請貼給老師。';
    if(!i.sent_at)try{i=await rpc('admin_invite_sent',{p_id:i.id});st();m.textContent='已複製，請貼給老師。已記住這位傳過了。';}catch(e){m.textContent='文字已複製，但沒有記住傳過：'+errText(e);}};
  q('.ivbar').onclick=async e=>{const a=(e.target.closest('[data-a]')||{dataset:{}}).dataset.a;
    if(a==='next'){reset();await load();form();}else if(a==='edit')edit(i);else if(a==='del')del(i);};
  box.scrollIntoView({block:'start'});
}
function edit(i){reset();D=JSON.parse(JSON.stringify(i.data));group=i.group_name||'';editId=i.id;form();q('#ivFs').scrollIntoView({block:'start'});}
async function del(i){
  const c=await askChoice(`要刪除「${i.data.name}」的卡片嗎？刪除後，邀請碼就不能用了。`,{title:'刪除卡片',choices:[{value:'no',label:'老師說不需要'},{value:'del',label:'只是刪除（以後還可以再做）'}],cancel:'返回'});if(!c)return;
  try{await rpc('admin_invite_delete',{p_id:i.id,p_declined:c==='no'});reset();await load();form();const m=q('#ivMsg');if(m)m.textContent=c==='no'?'已刪除，以後遇到這位會提醒您不要再傳。':'已刪除。';}catch(e){alertBox(errText(e));}
}
const alertBox=t=>{const el=q('#ivSt')||q('#ivMsg');if(el)el.textContent=t;};
function list(){
  const l=info.list;q('#ivList').innerHTML=`<h2>還沒加入的老師（${l.length} 位）</h2><p class="note" style="margin:0 0 10px">總共傳過 ${Number(info.sent)||0} 位，加入 ${Number(info.joined)||0} 位。超過 7 天沒加入會自動刪除。</p>`+(l.length?l.map(i=>`<div class="ivrow"><div><b>${esc(i.data.name)}</b><small>${esc(i.data.university)}</small></div><div><span class="ivcode">${esc(i.code)}</span><small>${i.sent_at?day(i.sent_at)+' 傳的':'還沒傳出去'}，還有 ${left(i.expires_at)} 天</small></div><button type="button" class="lnk" data-o="${Number(i.id)}">打開</button></div>`).join(''):'<p class="note">目前沒有。</p>');
  q('#ivList').onclick=e=>{const b=e.target.closest('[data-o]');if(b){const i=info.list.find(x=>x.id===Number(b.dataset.o));if(i)show(i);}};
}
let libP=null;const lib=()=>libP||(libP=loadJS('js/html-to-image.js').catch(e=>{libP=null;throw e;}));
return {render};
};
