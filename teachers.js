/* 示範資料：全部為虛構，不代表任何真實教師或真實評價。
   未來改由 Supabase 提供（見 js/app.js 的 Store）。 */
(function(){
const R=(a,t,p,c,o,x)=>({from:'示範家長',scores:{教學態度:a,教學能力:t,準時程度:p,溝通能力:c},overall:o,text:x});
window.DEMO_TEACHERS=[
{id:1,name:'林子謙',gender:'男',university:'國立臺灣大學',dept:'數學系',grade:'大三',exp:'2 年國高中數學家教經驗',subjects:['國中數學','高中數學'],levels:['國中','高中'],districts:['大安區','中正區','信義區'],rate:600,intro:'喜歡把抽象概念畫成圖，陪你找出卡關的地方。',philosophy:'先理解、再練習，不靠死背。',reviews:[R(5,5,5,5,5,'講解清楚，孩子願意主動問問題。'),R(5,4,5,5,5,'會依進度調整題目難度。')]},
{id:2,name:'陳雅婷',gender:'女',university:'國立臺灣師範大學',dept:'英語系',grade:'大四',exp:'3 年英文家教及補習班助教經驗',subjects:['英文'],levels:['國小','國中','高中'],districts:['大安區','文山區','中正區','萬華區'],rate:550,intro:'重視英文閱讀與口說，讓孩子敢開口。',philosophy:'學語言要有趣，才能長久。',reviews:[R(5,5,4,5,5,'孩子開始喜歡英文課。'),R(4,5,5,4,4,'單字教學很有方法。')]},
{id:3,name:'王柏翰',gender:'男',university:'國立政治大學',dept:'教育系',grade:'大二',exp:'1 年國小課輔經驗',subjects:['國小數學','國文'],levels:['國小'],districts:['文山區','南港區','信義區'],rate:400,intro:'耐心陪伴國小學生建立學習習慣。',philosophy:'小步前進，每次都有成就感。',reviews:[R(5,4,5,5,5,'很有耐心，孩子很喜歡他。')]},
{id:4,name:'張佳琪',gender:'女',university:'國立臺北大學',dept:'社會學系',grade:'大三',exp:'2 年國高中社會科家教經驗',subjects:['社會','國文'],levels:['國中','高中'],districts:['中山區','大同區','松山區'],rate:500,intro:'擅長整理時事與歷史脈絡，幫助記憶。',philosophy:'把知識串成故事，就記得住。',reviews:[R(4,5,5,5,5,'筆記整理得很清楚。'),R(4,4,4,5,4,'作文批改很細心。')]},
{id:5,name:'李冠宏',gender:'男',university:'國立臺北科技大學',dept:'電機工程系',grade:'大四',exp:'2 年理化、數學家教經驗',subjects:['理化','國中數學'],levels:['國中','高中'],districts:['大安區','中正區','萬華區'],rate:650,intro:'用生活中的例子說明理化原理。',philosophy:'懂原理，公式自然會用。',reviews:[R(5,5,5,4,5,'理化觀念講得很透徹。')]},
{id:6,name:'黃思妤',gender:'女',university:'國立臺灣科技大學',dept:'應用外語系',grade:'碩士班',exp:'4 年英文家教經驗',subjects:['英文'],levels:['國中','高中'],districts:['松山區','南港區','內湖區'],rate:700,intro:'協助會考、學測英文，擅長寫作指導。',philosophy:'明確目標加上固定練習。',reviews:[R(5,5,5,5,5,'寫作進步很多。'),R(5,5,4,5,5,'規劃很有條理。')]},
{id:7,name:'吳承恩',gender:'男',university:'國立陽明交通大學',dept:'生物科技系',grade:'大三',exp:'2 年自然科家教經驗',subjects:['自然','國小數學'],levels:['國小','國中'],districts:['士林區','北投區','內湖區'],rate:500,intro:'喜歡做小實驗，讓自然課變好玩。',philosophy:'好奇心是最好的老師。',reviews:[R(4,5,5,5,5,'孩子期待上課。')]},
{id:8,name:'蔡宜珊',gender:'女',university:'國立臺北教育大學',dept:'數學暨資訊教育學系',grade:'大四',exp:'師資培育課程及 2 年國小家教經驗',subjects:['國小數學','國中數學'],levels:['國小','國中'],districts:['中正區','萬華區','大同區','中山區'],rate:450,intro:'接受師培訓練，擅長國小數學基礎建立。',philosophy:'用圖像和教具理解數學。',reviews:[R(5,5,5,5,5,'教法很適合低年級。'),R(5,4,5,5,5,'會跟家長回報進度。')]},
{id:9,name:'劉書豪',gender:'男',university:'東吳大學',dept:'中國文學系',grade:'大二',exp:'1 年國文及作文家教經驗',subjects:['國文','社會'],levels:['國中','高中'],districts:['士林區','北投區','中山區'],rate:420,intro:'陪你練閱讀理解與作文架構。',philosophy:'會讀、會想、再會寫。',reviews:[R(4,4,5,4,4,'作文有明顯進步。')]},
{id:10,name:'鄭欣怡',gender:'女',university:'淡江大學',dept:'化學系',grade:'大三',exp:'2 年理化家教經驗',subjects:['理化','自然'],levels:['國中','高中'],districts:['北投區','士林區','大同區'],rate:520,intro:'重視觀念與題型分類，考前複習有效率。',philosophy:'錯題是最好的教材。',reviews:[R(5,4,5,5,5,'講解有條理。'),R(4,4,5,5,4,'會整理錯題本。')]},
{id:11,name:'許家豪',gender:'男',university:'輔仁大學',dept:'資訊管理學系',grade:'大四',exp:'3 年數學家教經驗',subjects:['高中數學','國中數學'],levels:['國中','高中'],districts:['松山區','信義區','內湖區','南港區'],rate:600,intro:'擅長邏輯思考訓練與考前衝刺。',philosophy:'找到弱點，針對突破。',reviews:[R(5,5,4,4,5,'題目講解很快抓到重點。')]},
{id:12,name:'羅芷瑄',gender:'女',university:'世新大學',dept:'英語學系',grade:'大二',exp:'1 年國小英文家教經驗',subjects:['英文','國小數學'],levels:['國小'],districts:['萬華區','文山區','中正區'],rate:380,intro:'用遊戲與繪本帶孩子輕鬆學英文。',philosophy:'快樂學習，自然進步。',reviews:[R(5,4,5,5,5,'孩子上課很開心。')]}
];
window.DEMO_TEACHERS.forEach(t=>{t.demo=true;});
})();
