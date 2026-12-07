/* 服務縣市與行政區設定。新增縣市：加入物件並將 enabled 設為 true，再把 CONFIG.activeCity 或縣市選單開放即可。 */
window.REGIONS = {
  taipei: { name: '台北市', enabled: true, districts: ['中正區','大同區','中山區','松山區','大安區','萬華區','信義區','士林區','北投區','內湖區','南港區','文山區'] },
  newtaipei: { name: '新北市', enabled: false, districts: [] },
  taoyuan: { name: '桃園市', enabled: false, districts: [] },
  taichung: { name: '台中市', enabled: false, districts: [] }
};
window.CONFIG = {
  activeCity: 'taipei',
  levels: ['國小','國中','高中'],
  subjects: ['國小數學','國中數學','高中數學','英文','自然','理化','國文','社會'],
  universities: ['國立臺灣大學','國立臺灣師範大學','國立政治大學','國立臺北大學','國立臺北科技大學','國立臺灣科技大學','國立陽明交通大學','國立臺北教育大學','東吳大學','淡江大學','輔仁大學','世新大學','中國文化大學','實踐大學','銘傳大學','其他台灣大專院校'],
  grades: ['大一','大二','大三','大四','碩士班']
};
